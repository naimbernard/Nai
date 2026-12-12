-- JFM V14 setup, part 2 of 18. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 2 of 18 done
begin;

-- child tables log against their task's building
create or replace function public.log_task_child() returns trigger
language plpgsql security definer set search_path = public as $$
declare t record; r jsonb; o jsonb;
begin
  r := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  o := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  select org_id, building_id into t from public.tasks where id = coalesce((r->>'task_id')::uuid, (o->>'task_id')::uuid);
  if t.org_id is not null then
    insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
    values (t.org_id, t.building_id, tg_table_name, coalesce((r->>'task_id')::uuid, (o->>'task_id')::uuid), lower(tg_op), auth.uid(), o, r);
  end if;
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['clients','buildings','units','budget_lines','tasks','notifications'] loop
    execute format('drop trigger if exists fill_org on public.%I', t);
    execute format('create trigger fill_org before insert on public.%I for each row execute function public.fill_org()', t);
  end loop;
  foreach t in array array['buildings','units','budget_lines','tasks','building_staff'] loop
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
  end loop;
  foreach t in array array['task_steps','task_notes','task_files'] loop
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_task_child()', t);
  end loop;
end $$;

drop trigger if exists touch_task on public.tasks;

create trigger touch_task before insert or update on public.tasks for each row execute function public.touch_task();

-- ---------- row level security ----------
alter table public.organisations enable row level security;

alter table public.profiles enable row level security;

alter table public.clients enable row level security;

alter table public.buildings enable row level security;

alter table public.building_staff enable row level security;

alter table public.units enable row level security;

alter table public.budget_lines enable row level security;

alter table public.tasks enable row level security;

alter table public.task_steps enable row level security;

alter table public.task_notes enable row level security;

alter table public.task_files enable row level security;

alter table public.notifications enable row level security;

alter table public.activity enable row level security;

-- organisations
drop policy if exists org_read on public.organisations;

create policy org_read on public.organisations for select to authenticated using (id = public.my_org());

-- profiles: everyone in the company can see names and positions; only top level or yourself can change
drop policy if exists profiles_read on public.profiles;

create policy profiles_read on public.profiles for select to authenticated using (org_id = public.my_org());

drop policy if exists profiles_update_self on public.profiles;

create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid() or (public.is_top() and org_id = public.my_org()))
  with check (org_id = public.my_org() and (public.is_top() or (role = public.my_role() and sees_all = (select sees_all from public.profiles where id = auth.uid()))));

drop policy if exists profiles_insert_top on public.profiles;

create policy profiles_insert_top on public.profiles for insert to authenticated with check (public.is_top() and org_id = public.my_org());

-- clients: top level only
drop policy if exists clients_read on public.clients;

create policy clients_read on public.clients for select to authenticated using (org_id = public.my_org() and public.is_staff());

drop policy if exists clients_write on public.clients;

create policy clients_write on public.clients for all to authenticated using (org_id = public.my_org() and public.is_top()) with check (org_id = public.my_org() and public.is_top());

-- buildings
drop policy if exists buildings_read on public.buildings;

create policy buildings_read on public.buildings for select to authenticated using (public.can_see_building(id));

drop policy if exists buildings_write on public.buildings;

create policy buildings_write on public.buildings for all to authenticated using (org_id = public.my_org() and public.is_top()) with check (org_id = public.my_org() and public.is_top());

-- who works on which building
drop policy if exists staff_read on public.building_staff;

create policy staff_read on public.building_staff for select to authenticated using (public.is_staff() and public.can_see_building(building_id));

drop policy if exists staff_write on public.building_staff;

create policy staff_write on public.building_staff for all to authenticated
  using (public.is_top() and exists (select 1 from public.buildings b where b.id = building_id and b.org_id = public.my_org()))
  with check (public.is_top() and exists (select 1 from public.buildings b where b.id = building_id and b.org_id = public.my_org()));

-- units: staff on the building; a leaseholder only their own flat; tenants never (balances are money)
drop policy if exists units_read on public.units;

create policy units_read on public.units for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id))
  or (public.my_role() = 'leaseholder' and id = (select unit_id from public.profiles where id = auth.uid())));

drop policy if exists units_write on public.units;

create policy units_write on public.units for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id));

-- budget: staff on the building and that building's leaseholders; never tenants
drop policy if exists budget_read on public.budget_lines;

create policy budget_read on public.budget_lines for select to authenticated using (
  public.can_see_building(building_id) and public.my_role() <> 'tenant');

drop policy if exists budget_write on public.budget_lines;

create policy budget_write on public.budget_lines for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id));

-- tasks: staff on the building, personal tasks for their owner, residents only tasks shared with them
drop policy if exists tasks_read on public.tasks;

create policy tasks_read on public.tasks for select to authenticated using (
  (building_id is null and owner_id = auth.uid())
  or (building_id is not null and public.is_staff() and public.can_see_building(building_id))
  or (building_id is not null and not public.is_staff() and visibility = 'Residents' and public.can_see_building(building_id))
  or (assign->>'to')::uuid = auth.uid());

drop policy if exists tasks_insert on public.tasks;

create policy tasks_insert on public.tasks for insert to authenticated with check (
  public.is_staff() and org_id = public.my_org() and
  ((building_id is null and owner_id = auth.uid()) or public.can_edit_building(building_id)));

drop policy if exists tasks_update on public.tasks;

create policy tasks_update on public.tasks for update to authenticated using (
  (building_id is null and owner_id = auth.uid()) or public.can_edit_building(building_id) or (assign->>'to')::uuid = auth.uid())
  with check (org_id = public.my_org());

drop policy if exists tasks_delete on public.tasks;

create policy tasks_delete on public.tasks for delete to authenticated using (
  (building_id is null and owner_id = auth.uid()) or (public.is_top() and public.can_see_building(building_id)));

-- task children follow the task
drop policy if exists steps_read on public.task_steps;

create policy steps_read on public.task_steps for select to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));

drop policy if exists steps_write on public.task_steps;

create policy steps_write on public.task_steps for all to authenticated
  using (public.is_staff() and exists (select 1 from public.tasks t where t.id = task_id))
  with check (public.is_staff() and exists (select 1 from public.tasks t where t.id = task_id));

drop policy if exists notes_read on public.task_notes;

create policy notes_read on public.task_notes for select to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));

drop policy if exists notes_insert on public.task_notes;

create policy notes_insert on public.task_notes for insert to authenticated
  with check (public.is_staff() and author_id = auth.uid() and exists (select 1 from public.tasks t where t.id = task_id));

drop policy if exists files_read on public.task_files;

create policy files_read on public.task_files for select to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));

drop policy if exists files_write on public.task_files;

create policy files_write on public.task_files for all to authenticated
  using (public.is_staff() and exists (select 1 from public.tasks t where t.id = task_id))
  with check (public.is_staff() and exists (select 1 from public.tasks t where t.id = task_id));

-- notifications: your own; staff can send to anyone in the company
drop policy if exists notes_own on public.notifications;

create policy notes_own on public.notifications for select to authenticated using (to_id = auth.uid());

drop policy if exists notes_mark on public.notifications;

create policy notes_mark on public.notifications for update to authenticated using (to_id = auth.uid()) with check (to_id = auth.uid());

drop policy if exists notes_send on public.notifications;

create policy notes_send on public.notifications for insert to authenticated with check (public.is_staff() and org_id = public.my_org());

-- activity: read only, staff on the building or top level
drop policy if exists activity_read on public.activity;

create policy activity_read on public.activity for select to authenticated using (
  org_id = public.my_org() and public.is_staff() and (public.is_top() or (building_id is not null and public.can_see_building(building_id))));

-- ---------- grants ----------
grant usage on schema public to authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;

revoke insert, update, delete on public.activity from authenticated;

grant execute on all functions in schema public to authenticated;

-- ---------- live updates ----------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.tasks, public.task_steps, public.task_notes, public.notifications, public.buildings, public.building_staff, public.units;
    exception when duplicate_object then null; end;
  end if;
end $$;

-- ===== 20261208000002_storage.sql =====
-- Private store for task files (quotes, photos, certificates). Path: <org_id>/<task_id>/<file>
insert into storage.buckets (id, name, public, file_size_limit)
values ('task-files', 'task-files', false, 10485760)
on conflict (id) do nothing;

drop policy if exists task_files_read on storage.objects;

create policy task_files_read on storage.objects for select to authenticated using (
  bucket_id = 'task-files'
  and exists (select 1 from public.tasks t where t.id::text = (storage.foldername(name))[2]));

drop policy if exists task_files_write on storage.objects;

create policy task_files_write on storage.objects for insert to authenticated with check (
  bucket_id = 'task-files' and public.is_staff()
  and (storage.foldername(name))[1] = public.my_org()::text
  and exists (select 1 from public.tasks t where t.id::text = (storage.foldername(name))[2]));

commit;
select 'Part 2 of 18 done' as result;
-- END OF PART 2 OF 18
