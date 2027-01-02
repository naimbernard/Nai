-- JFM V23.12 update. Run this once, on top of V23.10. It holds V23.11 and V23.12, so nothing else is needed:
-- Works and Tasks, calendar alerts, documents that keep their file, and budgets that never lose spend.
-- It is safe to run again, and safe if the V23.11 file has already been run. Paste it all into the Supabase SQL Editor and press Run.
begin;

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


-- JFM V23.12: Documents keep the file itself, and a new budget never loses spend.

/* ---------- Documents ---------- */
alter table public.documents add column if not exists size_bytes bigint;
create or replace function public.document_file_check() returns trigger language plpgsql set search_path = public as $$
begin
  if new.storage_path is null then
    if tg_op = 'UPDATE' and old.storage_path is not null then raise exception 'The file of a document cannot be taken off. Remove the document instead.'; end if;
    return new; end if;
  if tg_op = 'UPDATE' and old.storage_path is not null and new.storage_path is distinct from old.storage_path then raise exception 'This document already has its file. Add the new one as its own document.'; end if;
  if new.storage_path not like new.building_id::text || '/%' then raise exception 'The file must be uploaded to this building.'; end if;
  return new;
end $$;
drop trigger if exists document_file_check on public.documents;
create trigger document_file_check before insert or update of storage_path, building_id on public.documents for each row execute function public.document_file_check();
create index if not exists documents_path_idx on public.documents (storage_path) where storage_path is not null;

-- A private store. Whoever may see the document may open its file, and nobody else.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit) values ('v23-documents', 'v23-documents', false, 26214400) on conflict (id) do nothing;
    execute $p$drop policy if exists doc_up on storage.objects$p$;
    execute $p$create policy doc_up on storage.objects for insert to authenticated with check (bucket_id = 'v23-documents' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$drop policy if exists doc_read on storage.objects$p$;
    execute $p$create policy doc_read on storage.objects for select to authenticated using (bucket_id = 'v23-documents' and (
      (public.is_staff() and public.can_see_building(((storage.foldername(name))[1])::uuid)) or exists (select 1 from public.documents d where d.storage_path = storage.objects.name)))$p$;
    execute $p$drop policy if exists doc_del on storage.objects$p$;
    execute $p$create policy doc_del on storage.objects for delete to authenticated using (bucket_id = 'v23-documents' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

/* ---------- A new budget keeps every pound already spent ----------
   Spend follows its heading: the same schedule number and name (capitals and spaces do not matter), or the same name from before the building had schedules.
   A heading that is not in the new budget but has spend, or an order or invoice still waiting, stays as its own line with no budget, and its schedule keeps
   its flats' shares, so the year end can still share it out. */
create or replace function public.import_budget(b uuid, ye date, sched jsonb, lines jsonb, apps jsonb, new_units jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s jsonb; sid uuid; l jsonb; a jsonb; uid uuid; n_l int := 0; n_a int := 0; n_u int := 0; o uuid; keep jsonb; norm jsonb; named jsonb := '{}'; kept jsonb := '[]';
  no_ text; h text; nk text; ek text; x jsonb; r record; before_ numeric; after_ numeric; cur boolean;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change its budget.'; end if;
  select org_id into o from public.buildings where id = b;
  if jsonb_array_length(coalesce(sched, '[]')) = 0 then raise exception 'The upload has no schedules.'; end if;
  if jsonb_array_length(coalesce(sched, '[]')) > 200 then raise exception 'A building can have 200 schedules at most.'; end if;
  cur := ye = public.year_end_for(b, current_date);

  for a in select * from jsonb_array_elements(coalesce(new_units, '[]')) loop
    insert into public.units (org_id, building_id, unit, unit_code, unit_type, area_sqft)
    values (o, b, left(coalesce(nullif(trim(a->>'unit'), ''), a->>'unit_code'), 80), a->>'unit_code', left(a->>'unit_type', 60), nullif(a->>'area_sqft', '')::numeric);
    n_u := n_u + 1;
  end loop;

  -- every line of that year as it is now, by schedule number and heading
  select coalesce(jsonb_object_agg(t.k, t.j), '{}'), coalesce(jsonb_object_agg(t.n, t.k), '{}'), coalesce(sum(t.actual), 0) into keep, norm, before_ from (
    select coalesce(sc.no::text, '0') || '|' || l2.heading k, coalesce(sc.no::text, '0') || '|' || lower(regexp_replace(trim(l2.heading), '\s+', ' ', 'g')) n, l2.actual,
           jsonb_build_object('sid', l2.schedule_id, 'no', sc.no, 'h', l2.heading, 'a', l2.actual, 'b', l2.brought, 'code', l2.code, 'grp', l2.grp, 'res', coalesce(l2.reserve, false)) j
      from public.budget_lines l2 left join public.schedules sc on sc.id = l2.schedule_id where l2.building_id = b and l2.year_end = ye) t;
  delete from public.budget_lines where building_id = b and year_end = ye;

  for s in select * from jsonb_array_elements(sched) loop
    insert into public.schedules (org_id, building_id, no, name) values (o, b, (s->>'no')::int, left(trim(s->>'name'), 80))
    on conflict (building_id, no) do update set name = excluded.name;
  end loop;

  for l in select * from jsonb_array_elements(coalesce(lines, '[]')) loop
    no_ := l->>'no'; h := left(trim(l->>'heading'), 120); nk := lower(regexp_replace(h, '\s+', ' ', 'g'));
    if not exists (select 1 from jsonb_array_elements(sched) z where (z->>'no')::int = no_::int) then raise exception 'Budget line "%" is for schedule %, which is not in the upload.', l->>'heading', no_; end if;
    select id into sid from public.schedules where building_id = b and no = no_::int;
    x := null;
    if named ? (no_ || '|' || nk) then h := named->>(no_ || '|' || nk);
    else
      ek := case when keep ? (no_ || '|' || h) then no_ || '|' || h when keep ? (norm->>(no_ || '|' || nk)) then norm->>(no_ || '|' || nk)
                 when keep ? ('0|' || h) then '0|' || h when keep ? (norm->>('0|' || nk)) then norm->>('0|' || nk) end;
      if ek is not null then x := keep->ek; h := x->>'h'; keep := keep - ek; end if;
      named := named || jsonb_build_object(no_ || '|' || nk, h);
    end if;
    insert into public.budget_lines (org_id, building_id, year_end, schedule_id, heading, code, grp, budget, actual, brought, reserve)
    values (o, b, ye, sid, h, nullif(left(trim(coalesce(l->>'code', '')), 20), ''), nullif(left(trim(coalesce(l->>'grp', '')), 60), ''),
            round(coalesce((l->>'budget')::numeric, 0), 2), coalesce((x->>'a')::numeric, 0), coalesce((x->>'b')::numeric, 0), coalesce((l->>'reserve')::boolean, false))
    on conflict (building_id, year_end, coalesce(schedule_id, '00000000-0000-0000-0000-000000000000'::uuid), heading)
    do update set budget = public.budget_lines.budget + excluded.budget;
    n_l := n_l + 1;
  end loop;

  -- what is left was not in the upload
  for r in select value v from jsonb_each(keep) order by key loop
    h := r.v->>'h';
    if (r.v->>'a')::numeric <> 0 or coalesce((r.v->>'b')::numeric, 0) <> 0
       or (cur and not exists (select 1 from public.budget_lines z where z.building_id = b and z.year_end = ye and z.heading = h)
           and (exists (select 1 from public.purchase_orders p where p.building_id = b and p.heading = h and p.status in ('Awaiting approval', 'Issued'))
             or exists (select 1 from public.invoices i where i.building_id = b and i.status = 'Awaiting approval' and (i.heading = h or i.splits @> jsonb_build_array(jsonb_build_object('heading', h)))))) then
      insert into public.budget_lines (org_id, building_id, year_end, schedule_id, heading, code, grp, budget, actual, brought, reserve)
      values (o, b, ye, (r.v->>'sid')::uuid, h, r.v->>'code', r.v->>'grp', 0, (r.v->>'a')::numeric, coalesce((r.v->>'b')::numeric, 0), (r.v->>'res')::boolean);
      kept := kept || jsonb_build_array(jsonb_build_object('no', r.v->'no', 'heading', h, 'spent', (r.v->>'a')::numeric));
    end if;
  end loop;
  select coalesce(sum(actual), 0) into after_ from public.budget_lines where building_id = b and year_end = ye;
  if after_ <> before_ then raise exception 'The spend would have changed from % to %, so nothing was saved.', before_, after_; end if;

  -- shares come from the upload, except for a schedule kept only because money was spent on it
  delete from public.apportionments ap using public.schedules sc where sc.id = ap.schedule_id and ap.building_id = b
     and (exists (select 1 from jsonb_array_elements(sched) z where (z->>'no')::int = sc.no) or not exists (select 1 from public.budget_lines z where z.schedule_id = sc.id and z.year_end = ye));
  delete from public.schedules where building_id = b and no not in (select (z->>'no')::int from jsonb_array_elements(sched) z)
    and not exists (select 1 from public.budget_lines l3 where l3.schedule_id = schedules.id);

  for a in select * from jsonb_array_elements(coalesce(apps, '[]')) loop
    select id into uid from public.units where org_id = o and building_id = b and lower(unit_code) = lower(a->>'unit_code');
    if uid is null then raise exception 'Unit code % is not a flat in this building.', a->>'unit_code'; end if;
    select id into sid from public.schedules where building_id = b and no = (a->>'no')::int;
    if sid is null then raise exception 'Schedule % is not in the upload.', a->>'no'; end if;
    insert into public.apportionments (org_id, building_id, unit_id, schedule_id, pct) values (o, b, uid, sid, (a->>'pct')::numeric)
    on conflict (unit_id, schedule_id) do update set pct = excluded.pct;
    n_a := n_a + 1;
  end loop;

  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'budget_lines', null, 'IMPORT', auth.uid(), null, jsonb_build_object('summary',
    format('Budget and apportionments set up for the year ending %s: %s schedules, %s budget lines, %s flat shares%s%s', to_char(ye, 'FMDD Mon YYYY'), jsonb_array_length(sched), n_l, n_a,
      case when n_u > 0 then format(', %s flats added', n_u) else '' end,
      case when jsonb_array_length(kept) > 0 then format(', %s kept with no budget: %s', jsonb_array_length(kept), (select string_agg(z->>'heading', ', ') from jsonb_array_elements(kept) z)) else '' end)));
  return jsonb_build_object('schedules', jsonb_array_length(sched), 'lines', n_l, 'apportionments', n_a, 'units', n_u, 'kept', kept);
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


commit;
