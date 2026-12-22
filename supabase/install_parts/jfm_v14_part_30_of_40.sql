-- JFM V14 setup, part 30 of 40. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 30 of 40 done
begin;

create or replace function public.rmc_set_access(b uuid, co text, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare k text; clean jsonb := '{}'::jsonb; bname text;
begin
  if not (public.is_ceo_level() and public.can_see_building(b)) then raise exception 'Only the CEO can set RMC access.'; end if;
  foreach k in array array['works','works_comment','works_request','compliance','budget','reports','invoices','arrears'] loop
    clean := clean || jsonb_build_object(k, coalesce((p->>k)::boolean, false));
  end loop;
  if not (clean->>'works')::boolean then clean := clean || '{"works_comment":false}'::jsonb; end if;
  insert into public.rmc_access (building_id, org_id, company, perms, updated_by, updated_at)
  values (b, (select org_id from public.buildings where id = b), trim(coalesce(co, '')), clean, auth.uid(), now())
  on conflict (building_id) do update set company = excluded.company, perms = excluded.perms, updated_by = excluded.updated_by, updated_at = now();
  select name into bname from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, after)
  values ((select org_id from public.buildings where id = b), b, 'rmc_access', b, 'update', auth.uid(), jsonb_build_object('summary', 'RMC access for ' || bname || ' set', 'perms', clean));
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select p2.org_id, p2.id, 'JFM updated what your RMC account can see for ' || bname || '.', false, '/rmc'
    from public.rmc_members m join public.profiles p2 on p2.id = m.profile_id where m.building_id = b and m.active;
end $$;

/* Called once the sign in exists (the invite-employee function creates it, CEO only). */
create or replace function public.rmc_member_add(pid uuid, b uuid, pos text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_ceo_level() and public.can_see_building(b)) then raise exception 'Only the CEO can add an RMC account.'; end if;
  if exists (select 1 from public.profiles where id = pid and (role::text <> 'leaseholder' or unit_id is not null)) then raise exception 'That sign in is not an RMC account.'; end if;
  update public.profiles set building_id = b where id = pid;
  insert into public.rmc_members (profile_id, building_id, position, added_by) values (pid, b, coalesce(nullif(trim(pos), ''), 'Director'), auth.uid())
  on conflict (profile_id) do update set building_id = excluded.building_id, position = excluded.position, active = true;
  insert into public.rmc_access (building_id, org_id) values (b, (select org_id from public.buildings where id = b)) on conflict (building_id) do nothing;
end $$;

create or replace function public.rmc_member_active(pid uuid, on_ boolean) returns void language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  select building_id into b from public.rmc_members where profile_id = pid;
  if b is null or not (public.is_ceo_level() and public.can_see_building(b)) then raise exception 'Only the CEO can change RMC accounts.'; end if;
  update public.rmc_members set active = on_ where profile_id = pid;
end $$;

/* ---------- The RMC portal ---------- */
create or replace function public.rmc_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b uuid; a public.rmc_access; bl public.buildings; ye date; r jsonb; me record;
begin
  b := public.my_rmc(); if b is null then return null; end if;
  select * into a from public.rmc_access where building_id = b;
  select * into bl from public.buildings where id = b;
  select p.*, m.position into me from public.profiles p join public.rmc_members m on m.profile_id = p.id where p.id = auth.uid();
  r := jsonb_build_object('building', jsonb_build_object('id', bl.id, 'name', bl.name, 'address', coalesce(nullif(bl.address, ''), bl.site->>'address', ''), 'units', bl.units_count),
    'company', a.company, 'position', me.position, 'perms', a.perms,
    'manager', (select jsonb_build_object('name', full_name, 'title', title, 'phone', phone, 'email', email) from public.profiles where id = bl.lead_id));
  if (a.perms->>'works')::boolean then
    r := r || jsonb_build_object('works', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'ref', t.ref, 'title', t.title, 'category', t.category, 'priority', t.priority,
        'stage', t.stage, 'due', t.due, 'description', t.description, 'updated_at', t.updated_at,
        'comments', (select count(*) from public.rmc_comments c where c.task_id = t.id)) order by t.stage = 4, t.due nulls last)
      from public.tasks t where t.building_id = b and (t.stage < 4 or t.updated_at > now() - interval '30 days')), '[]'::jsonb));
  end if;
  if (a.perms->>'compliance')::boolean then
    r := r || jsonb_build_object('compliance', coalesce((select jsonb_agg(jsonb_build_object('item', c.item, 'due', c.due, 'last_done', c.last_done,
        'status', case when c.due is null then 'Missing' when c.due < current_date then 'Overdue' when c.due < current_date + 30 then 'Due soon' else 'OK' end) order by c.due nulls first)
      from public.compliance c where c.building_id = b), '[]'::jsonb),
      'inspections', coalesce((select jsonb_agg(x order by x->>'completed_at' desc) from (select jsonb_build_object('completed_at', i.completed_at,
        'issues', (select count(*) from jsonb_each(coalesce(i.items, '{}'::jsonb)) e where e.value->>'st' = 'issue'),
        'checks', (select count(*) from jsonb_each(coalesce(i.items, '{}'::jsonb)))) x
        from public.inspections i where i.building_id = b and i.status = 'Completed' order by i.completed_at desc limit 6) s), '[]'::jsonb));
  end if;
  if (a.perms->>'budget')::boolean then
    ye := public.year_end_for(b, current_date);
    r := r || jsonb_build_object('budget', jsonb_build_object('year_end', ye, 'lines', coalesce((select jsonb_agg(jsonb_build_object('heading', l.heading, 'budget', l.budget, 'spent', l.actual) order by l.heading)
      from public.budget_lines l where l.building_id = b and l.year_end = ye), '[]'::jsonb), 'reserve', bl.reserve));
  end if;
  if (a.perms->>'reports')::boolean then
    r := r || jsonb_build_object('reports', coalesce((select jsonb_agg(jsonb_build_object('ref', x.ref, 'category', x.category, 'location', x.location, 'subject', x.subject,
        'urgency', x.urgency, 'status', x.status, 'created_at', x.created_at, 'from_rmc', x.raised_by = auth.uid() or x.raised_by in (select profile_id from public.rmc_members where building_id = b)) order by x.created_at desc)
      from public.resident_reports x where x.building_id = b and (x.status not in ('Resolved','Closed') or x.updated_at > now() - interval '60 days')), '[]'::jsonb));
  end if;
  if (a.perms->>'invoices')::boolean then
    r := r || jsonb_build_object('invoices', coalesce((select jsonb_agg(jsonb_build_object('date', i.date, 'supplier', i.supplier, 'heading', i.heading, 'amount', i.amount, 'status', i.status, 'paid_on', i.paid_on) order by i.date desc)
      from public.invoices i where i.building_id = b and i.date > current_date - 365), '[]'::jsonb));
  end if;
  if (a.perms->>'arrears')::boolean then
    r := r || jsonb_build_object('arrears', jsonb_build_object('total', coalesce((select sum(balance) from public.units where building_id = b and balance > 0), 0),
      'flats', (select count(*) from public.units where building_id = b and balance > 0)));
  end if;
  if (a.perms->>'works_request')::boolean then
    r := r || jsonb_build_object('my_requests', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'ref', x.ref, 'subject', x.subject, 'status', x.status, 'response', x.response, 'created_at', x.created_at) order by x.created_at desc)
      from public.resident_reports x where x.raised_by = auth.uid()), '[]'::jsonb));
  end if;
  return r;
end $$;

/* The RMC's conversation on a work: RMC accounts of the building (if allowed) and staff on the building. */
create or replace function public.rmc_thread(t uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tk public.tasks;
begin
  select * into tk from public.tasks where id = t;
  if tk.id is null then return '[]'::jsonb; end if;
  if not ((public.is_staff() and public.can_see_building(tk.building_id)) or (public.my_rmc() = tk.building_id and public.rmc_can('works'))) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'at', c.created_at, 'mine', c.author_id = auth.uid(),
      'staff', exists (select 1 from public.profiles x where x.id = c.author_id and x.role::text not in ('leaseholder','tenant','contractor')),
      'who', coalesce(p.short_name, 'JFM') || coalesce(' (' || coalesce((select position from public.rmc_members where profile_id = p.id) || ', RMC', p.title) || ')', '')) order by c.created_at)
    from public.rmc_comments c join public.profiles p on p.id = c.author_id where c.task_id = t), '[]'::jsonb);
end $$;

create or replace function public.rmc_comment_add(t uuid, msg text) returns void language plpgsql security definer set search_path = public as $$
declare tk public.tasks; me record; co text;
begin
  select * into tk from public.tasks where id = t;
  select * into me from public.profiles where id = auth.uid();
  if tk.id is null then raise exception 'Work not found.'; end if;
  if length(trim(coalesce(msg, ''))) = 0 then raise exception 'Write a comment.'; end if;
  if length(msg) > 1000 then raise exception 'Keep a comment under 1000 characters.'; end if;
  if public.my_rmc() = tk.building_id then
    if not (public.rmc_can('works') and public.rmc_can('works_comment')) then raise exception 'Comments on works are not part of your RMC access. Contact your property manager.'; end if;
    insert into public.rmc_comments (task_id, body) values (t, trim(msg));
    select coalesce(nullif(company, ''), 'The RMC') into co from public.rmc_access where building_id = tk.building_id;
    insert into public.notifications (org_id, to_id, body, urgent, task_id)
    select distinct p.org_id, p.id, me.full_name || ' (' || co || ') commented on "' || tk.title || '": ' || left(trim(msg), 120), false, t
      from public.profiles p where p.id in (tk.owner_id, (select lead_id from public.buildings where id = tk.building_id)) or p.id in (select profile_id from public.building_staff where building_id = tk.building_id);
  elsif public.is_staff() and public.can_edit_building(tk.building_id) then
    insert into public.rmc_comments (task_id, body) values (t, trim(msg));
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'JFM replied on "' || tk.title || '": ' || left(trim(msg), 120), false, '/rmc'
      from public.rmc_members m join public.profiles p on p.id = m.profile_id where m.building_id = tk.building_id and m.active;
  else raise exception 'You cannot comment on this work.'; end if;
end $$;

/* An RMC request for a new job goes through Reports (BR) like a resident's, but only with works_request. */
create or replace function public.rmc_request_check() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.my_rmc() is not null and not public.rmc_can('works_request') then raise exception 'Requesting jobs is not part of your RMC access. Contact your property manager.'; end if;
  return new;
end $$;

drop trigger if exists rmc_request_check on public.resident_reports;

create trigger rmc_request_check before insert on public.resident_reports for each row execute function public.rmc_request_check();

commit;
select 'Part 30 of 40 done' as result;
-- END OF PART 30 OF 40
