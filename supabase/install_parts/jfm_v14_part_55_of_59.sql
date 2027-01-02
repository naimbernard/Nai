-- JFM V14 setup, part 55 of 59. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 55 of 59 done
begin;

-- A quote's comment shows in the alert to JFM.
create or replace function public.cx_quote_submit(q uuid, amt numeric, items jsonb, msg text, valid date, start_on date, fname text, fpath text, takes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; tot numeric; cn text; again boolean;
begin
  select * into x from public.quotes where id = q and contractor_id = public.my_contractor() for update;
  if x.id is null then raise exception 'Quote request not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if x.status not in ('Invited', 'Submitted', 'Declined') then raise exception 'JFM has already decided on this quote.'; end if;
  tot := public.quote_lines_ok(coalesce(items, '[]'::jsonb));
  tot := coalesce(tot, round(amt, 2));
  if coalesce(tot, 0) <= 0 then raise exception 'Enter your price.'; end if;
  if valid is not null and valid < current_date then raise exception 'The quote cannot already have expired.'; end if;
  if fpath is not null and split_part(fpath, '/', 1) <> public.my_contractor()::text then raise exception 'Upload the quote first.'; end if;
  again := x.status = 'Submitted';
  update public.quotes set status = 'Submitted', amount = tot, lines = coalesce(items, '[]'::jsonb), note = nullif(left(trim(coalesce(msg, '')), 1000), ''), valid_until = valid, start_by = start_on, duration = nullif(left(trim(coalesce(takes, '')), 60), ''),
    file_name = coalesce(nullif(trim(fname), ''), file_name), file_path = coalesce(fpath, file_path), reason = null, submitted_at = now() where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s %s quote for %s (%s): %s + VAT%s%s%s%s', cn, case when again then 'sent an updated' else 'sent a' end, r.title, r.ref, to_char(tot, 'FM£999,999,990.00'), case when r.kind = 'Contract' then ' a year' else '' end, coalesce(', can start ' || to_char(start_on, 'DD Mon'), ''), coalesce(', takes ' || nullif(trim(takes), ''), ''), coalesce('. "' || left(nullif(trim(coalesce(msg, '')), ''), 120) || '"', '')), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

-- Who may run each function, set again now that there are new ones.
do $$ declare f record; auth_ boolean; srv boolean; has_srv boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  for f in select p.oid, p.oid::regprocedure sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and pg_has_role(current_user, p.proowner, 'usage')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    auth_ := has_function_privilege('authenticated', f.oid, 'execute');
    srv := has_srv and has_function_privilege('service_role', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.sig);
    if auth_ then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if srv then execute format('grant execute on function %s to service_role', f.sig); end if;
    if f.proname = 'privacy_public' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;

-- ===== 20270102000054_works_and_tasks.sql =====
-- JFM V23.11: the Works tab of a building is split in two.
-- Work: a repair or job that may need a contractor, a quote or a works order. Task: an everyday job for the team.
-- A task becomes a work by itself when an order or a quote request is raised for it. The directors of a resident company see works, not tasks.

alter table public.tasks add column if not exists kind text check (kind in ('Work', 'Task'));

create or replace function public.task_kind_guess(cat text, insp text, vis text, src text) returns text language sql immutable set search_path = public as $$
  select case when cat in ('Maintenance', 'Safety', 'Cleaning') or insp is not null or vis = 'Residents'
      or (coalesce(src, '') like 'Raised from %' and src not like 'Raised from email%' and src <> 'Raised from site inspection') then 'Work' else 'Task' end $$;

/* A works order that is still standing, or quotes still being collected. */
create or replace function public.task_ordered(t uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.purchase_orders p where p.task_id = t and p.status not in ('Rejected', 'Cancelled'))
      or exists (select 1 from public.quote_requests q where q.task_id = t and q.status = 'Open') $$;

create or replace function public.task_kind_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.building_id is null then new.kind := 'Task'; return new; end if;
  if new.kind is null then new.kind := case when tg_op = 'UPDATE' and public.task_ordered(new.id) then 'Work' else public.task_kind_guess(new.category, new.insp_key, new.visibility, new.source) end; end if;
  if tg_op = 'UPDATE' and new.kind = 'Task' and old.kind = 'Work' and public.task_ordered(new.id) then
    raise exception 'This has a works order or quotes being collected, so it stays under Works.'; end if;
  return new;
end $$;

/* Everything already here is sorted once, without marking it as changed today. */
do $$ begin
  if exists (select 1 from public.tasks where kind is null) then
    alter table public.tasks disable trigger user;
    update public.tasks t set kind = case when t.building_id is null then 'Task'
      when exists (select 1 from public.purchase_orders p where p.task_id = t.id) or exists (select 1 from public.quote_requests q where q.task_id = t.id) then 'Work'
      else public.task_kind_guess(t.category, t.insp_key, t.visibility, t.source) end where t.kind is null;
    alter table public.tasks enable trigger user;
  end if;
end $$;

drop trigger if exists task_kind_rules on public.tasks;

create trigger task_kind_rules before insert or update of kind, building_id on public.tasks for each row execute function public.task_kind_rules();

alter table public.tasks alter column kind set not null;

create or replace function public.task_is_work() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.task_id is not null and new.status not in ('Rejected', 'Cancelled') then update public.tasks set kind = 'Work' where id = new.task_id and kind = 'Task'; end if;
  return new;
end $$;

drop trigger if exists task_is_work on public.purchase_orders;

create trigger task_is_work after insert or update of task_id on public.purchase_orders for each row execute function public.task_is_work();

drop trigger if exists task_is_work on public.quote_requests;

create trigger task_is_work after insert or update of task_id on public.quote_requests for each row execute function public.task_is_work();

/* The next one of a repeating task stays where the last one was. */
create or replace function public.spawn_repeat() returns trigger language plpgsql security definer set search_path = public as $$
declare nid uuid := gen_random_uuid();
begin
  if new.repeat is null or new.stage <> 4 or old.stage = 4 or new.next_id is not null then return new; end if;
  insert into public.tasks (id, org_id, building_id, ref, title, category, priority, stage, due, owner_id, visibility, description, internal_note, repeat, created_by, source, kind)
  values (nid, new.org_id, new.building_id, new.ref, new.title, new.category, new.priority, 0, public.next_due(coalesce(new.due, current_date), new.repeat), new.owner_id, new.visibility, new.description, new.internal_note, new.repeat, auth.uid(), 'Repeats every ' || new.repeat, new.kind);
  insert into public.task_steps (task_id, position, body) select nid, position, body from public.task_steps where task_id = new.id;
  new.next_id := nid;
  return new;
end $$;

/* What the directors see: works, and a task only if residents can see it or they already talked about it. */
do $$ declare f text := pg_get_functiondef('public.rmc_portal()'::regprocedure); g text;
begin
  if f like '%t.kind = %' then return; end if;
  g := replace(f, 'from public.tasks t where t.building_id = b and (', 'from public.tasks t where t.building_id = b and (t.kind = ''Work'' or t.visibility = ''Residents'' or exists (select 1 from public.rmc_comments k where k.task_id = t.id)) and (');
  if g = f then raise exception 'The list of works for directors has changed, so this update stopped. Nothing was saved.'; end if;
  execute g;
end $$;

/* The building's calendar shows every open work and task on its due date. This tells the team about the ones somebody just added:
   one message however many were added together, not to the person who added them, nor to a colleague who was just asked to take it on. */
create or replace function public.calendar_tell(ids uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare me public.profiles; g record; n int := 0; k int; msg text;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or not public.is_staff() or public.is_auditor() then return 0; end if;
  for g in select t.building_id b, bl.name, bl.org_id, bl.lead_id, count(*) c, (array_agg(t.id order by t.due, t.created_at))[1] id, min(t.due) due, (array_agg(t.title order by t.due, t.created_at))[1] title,
                  (array_agg(t.kind order by t.due, t.created_at))[1] kind, count(*) filter (where t.kind = 'Task') tasks, array_agg(t.owner_id) filter (where t.owner_id is not null) owners,
                  array_agg((t.assign->>'to')::uuid) filter (where t.assign->>'status' = 'Sent') asked
             from public.tasks t join public.buildings bl on bl.id = t.building_id
            where t.id = any (ids) and t.created_by = me.id and t.created_at > now() - interval '15 minutes' and t.due is not null and t.stage < 4
              and not (coalesce(t.source, '') = 'Raised from site inspection' and t.insp_key is null)
            group by 1, 2, 3, 4 loop
    if not public.can_edit_building(g.b) then continue; end if;
    msg := case when g.c = 1 then format('%s added to the %s calendar: %s (%s), due %s.', me.short_name, g.name, g.title, lower(g.kind), to_char(g.due, 'FMDD FMMonth YYYY'))
      else format('%s added %s %s to the %s calendar. The first is due %s.', me.short_name, g.c, case when g.tasks = g.c then 'tasks' when g.tasks = 0 then 'works' else 'works and tasks' end, g.name, to_char(g.due, 'FMDD FMMonth YYYY')) end;
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select g.org_id, p.id, msg, false, '/buildings/' || g.b || '?tab=calendar&spot=' || g.id from public.profiles p
     where p.org_id = g.org_id and p.id <> me.id and coalesce(p.active, true) and p.role::text not in ('contractor', 'leaseholder', 'tenant') and coalesce(p.finance, '') <> 'auditor'
       and (p.id = g.lead_id or p.id = any (coalesce(g.owners, '{}')) or p.id in (select profile_id from public.building_staff where building_id = g.b)) and (g.c > 1 or not p.id = any (coalesce(g.asked, '{}')));
    get diagnostics k = row_count; n := n + k;
  end loop;
  return n;
end $$;

revoke execute on function public.calendar_tell(uuid[]) from public, anon;

grant execute on function public.calendar_tell(uuid[]) to authenticated;

commit;
select 'Part 55 of 59 done' as result;
-- END OF PART 55 OF 59
