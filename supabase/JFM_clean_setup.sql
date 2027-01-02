-- JFM V19.4 clean setup: clears any half finished V14 setup, then sets V14 up from the start.
-- Paste all of this into Supabase: SQL Editor, New query, Run, then choose "Run without RLS" (every table gets RLS from the script itself).
-- It only removes V14's own tables, functions and schedules. It does not touch V13's records table, V13's storage, or anyone's sign in.
-- When it works, the last result shows: V20 setup done
begin;

-- ===== clear a half finished V14 setup =====
do $$ declare r record; begin
  begin perform cron.unschedule(j) from unnest(array['jfm-assignment-reminders','jfm-task-reminders']) j where exists (select 1 from cron.job where jobname = j);
  exception when others then null; end;
  for r in select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname in ('nf_up','nf_read','accfiles_read','accfiles_write','cx_inv_read','cx_inv_upload','task_files_delete','task_files_read','task_files_write') loop
    execute format('drop policy if exists %I on storage.objects', r.policyname);
  end loop;
  for r in select tablename from pg_tables where schemaname = 'public' and tablename in ('privacy_notice','detail_requests','building_private','accounts_versions','blocks','rmc_comments','rmc_members','rmc_access','work_comments','work_flats','resident_reports','poll_votes','polls','quote_requests','quotes','activity','apportionments','assets','bank_accounts','bank_tx','budget_lines','building_staff','buildings','clients','complaints','compliance','contractors','contracts','cx_msgs','documents','emails','inspections','invoices','key_dates','legal_matters','letters','manual_payments','notice_reads','notices','notifications','organisations','profiles','purchase_orders','reconciliations','schedules','task_files','task_notes','task_steps','tasks','units','demands','year_end_accounts','push_config','push_subscriptions','commercial_leases','ledger_entries','ledger_lines','ledger_periods') loop
    execute format('drop table if exists public.%I cascade', r.tablename);
  end loop;
  drop sequence if exists public.works_order_no; drop sequence if exists public.quote_request_no; drop sequence if exists public.resident_report_no;
  for r in select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('add_invoice_to_budget','apply_accounts','approval_limit','assign_rules','assignment_reminders','bank_tx_delete','bank_tx_rules','budget_line_for','building_code_rules','building_spend','can_edit_building','can_see_building','check_splits','complaint_rules','contract_keep','contract_rules','cx_all','cx_invoice','cx_msg','cx_on_issue','cx_portal','cx_progress','cx_seen','cx_staff_msg','cx_tell_staff','cx_workers','email_rules','fill_org','import_budget','import_frequency','invoice_parts','invoice_rules','is_staff','is_top','ledger_hash','ledger_locked','log_activity','log_task_child','manual_delete','manual_rules','mentions_money','my_contractor','my_org','my_role','next_due','next_unit_code','no_future_done','no_future_service','no_money_to_tenants','notice_rules','platform_balance','po_rules','protect_roles','recon_rules','remind_reset','save_unit_schedules','seal_activity','set_building_info','set_year_end','spawn_repeat','task_reminders','touch_task','unit_charge','unit_code_rules','verify_ledger','want_direct_debit','year_end_for','year_end_m','year_end_of') loop
    begin execute 'drop function ' || r.fn; exception when dependent_objects_still_exist then raise notice 'kept % (used elsewhere)', r.fn; end;
  end loop;
  begin drop type if exists public.app_role; exception when dependent_objects_still_exist then raise notice 'kept app_role'; end;
end $$;

do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available: reminders run when the app is open'; end $$;


do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available: reminders run when the app is open'; end $$;

-- ===== 20261208000001_core.sql =====
-- JFM Property Platform: core schema
-- Built to scale from one company (JFM) to the whole group (PHM, 297 companies):
-- every row belongs to an organisation, and row level security decides who sees what.

-- gen_random_uuid() is built into Postgres 13 and later, no extension needed

-- ---------- types ----------
do $$ begin
  create type public.app_role as enum ('admin','ceo','senior','kcm','staff','leaseholder','tenant','contractor');
exception when duplicate_object then null; end $$;

-- ---------- tables ----------
create table if not exists public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  full_name text not null,
  short_name text not null,
  role public.app_role not null default 'staff',
  title text,                                  -- position shown to people, e.g. Accounts
  sees_all boolean not null default false,     -- staff who see every building
  away boolean not null default false,
  cover_id uuid references public.profiles (id),
  building_id uuid,                            -- residents only
  unit_id uuid,                                -- residents only
  phone text,
  created_at timestamptz not null default now()
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  name text not null,
  kind text,
  contact text, email text, phone text, address text, company_no text,
  client_since date, renewal date,
  fee numeric(12,2),
  manager_id uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create table if not exists public.buildings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  client_id uuid references public.clients (id),
  name text not null,
  address text,
  units_count integer not null default 0,
  lead_id uuid references public.profiles (id),  -- key client manager who leads it
  year_end text not null default '31 March',
  reserve numeric(12,2) not null default 0,
  inbox_email text,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);

alter table public.profiles drop constraint if exists profiles_building_fk;
alter table public.profiles add constraint profiles_building_fk foreign key (building_id) references public.buildings (id);

create table if not exists public.building_staff (
  building_id uuid not null references public.buildings (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (building_id, profile_id)
);

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit text not null,
  leaseholder text,
  tenant text,
  balance numeric(12,2) not null default 0,
  lease_start date,
  lease_term integer,
  ground_rent numeric(10,2),
  details jsonb not null default '{}'::jsonb,  -- contacts, occupants, fire help, emergency contact
  unique (building_id, unit)
);

alter table public.profiles drop constraint if exists profiles_unit_fk;
alter table public.profiles add constraint profiles_unit_fk foreign key (unit_id) references public.units (id);

create table if not exists public.budget_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  year_end date not null,
  heading text not null,
  budget numeric(12,2) not null default 0,
  actual numeric(12,2) not null default 0,
  unique (building_id, year_end, heading)
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid references public.buildings (id) on delete cascade, -- null = personal task
  ref text,
  title text not null check (length(title) between 1 and 200),
  category text not null default 'Maintenance',
  priority text not null default 'Medium' check (priority in ('Low','Medium','High','Critical')),
  stage smallint not null default 0 check (stage between 0 and 4),  -- 0 logged .. 4 completed
  due date,
  owner_id uuid references public.profiles (id),
  visibility text not null default 'Internal' check (visibility in ('Internal','Residents')),
  description text,
  internal_note text,
  repeat text check (repeat in ('week','month','quarter','year')),
  prev_id uuid references public.tasks (id),
  assign jsonb,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);

create table if not exists public.task_steps (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  position integer not null default 0,
  body text not null check (length(body) between 1 and 120),
  done boolean not null default false,
  done_by uuid references public.profiles (id),
  done_at timestamptz
);

create table if not exists public.task_notes (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  author_id uuid not null references public.profiles (id) default auth.uid(),
  body text not null check (length(body) between 1 and 140),
  created_at timestamptz not null default now()
);

create table if not exists public.task_files (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  name text not null,
  size_bytes bigint not null check (size_bytes <= 10485760),
  storage_path text not null,
  uploaded_by uuid not null references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  to_id uuid not null references public.profiles (id) on delete cascade,
  body text not null,
  urgent boolean not null default false,
  task_id uuid references public.tasks (id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Every change, who made it and when. Written only by triggers.
create table if not exists public.activity (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  building_id uuid,
  table_name text not null,
  row_id uuid,
  action text not null,
  actor_id uuid,
  at timestamptz not null default now(),
  before jsonb,
  after jsonb
);

-- ---------- indexes ----------
create index if not exists profiles_org_idx on public.profiles (org_id);
create index if not exists buildings_org_idx on public.buildings (org_id);
create index if not exists building_staff_profile_idx on public.building_staff (profile_id);
create index if not exists units_building_idx on public.units (building_id);
create index if not exists budget_building_idx on public.budget_lines (building_id);
create index if not exists tasks_building_stage_idx on public.tasks (building_id, stage);
create index if not exists tasks_owner_idx on public.tasks (owner_id);
create index if not exists tasks_due_idx on public.tasks (due);
create index if not exists task_steps_task_idx on public.task_steps (task_id, position);
create index if not exists task_notes_task_idx on public.task_notes (task_id);
create index if not exists task_files_task_idx on public.task_files (task_id);
create index if not exists notifications_to_idx on public.notifications (to_id, read_at);
create index if not exists activity_building_idx on public.activity (building_id, at desc);
create index if not exists activity_row_idx on public.activity (row_id);

-- ---------- who is asking ----------
create or replace function public.my_org() returns uuid
language sql stable security definer set search_path = public as
$$ select org_id from public.profiles where id = auth.uid() $$;

create or replace function public.my_role() returns public.app_role
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select role not in ('leaseholder','tenant') from public.profiles where id = auth.uid()), false) $$;

create or replace function public.is_top() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select role in ('admin','ceo','senior') or sees_all from public.profiles where id = auth.uid()), false) $$;

create or replace function public.can_see_building(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.buildings bl on bl.id = b and bl.org_id = p.org_id
    where p.id = auth.uid() and (
      (p.role not in ('leaseholder','tenant') and (
         p.role in ('admin','ceo','senior') or p.sees_all or bl.lead_id = p.id
         or exists (select 1 from public.building_staff s where s.building_id = b and s.profile_id = p.id)))
      or (p.role in ('leaseholder','tenant') and p.building_id = b)))
$$;

create or replace function public.can_edit_building(b uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select public.is_staff() and public.can_see_building(b) $$;

-- ---------- triggers ----------
create or replace function public.fill_org() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.org_id is null then new.org_id := public.my_org(); end if;
  return new;
end $$;

create or replace function public.touch_task() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if tg_op = 'INSERT' and new.created_by is null then new.created_by := auth.uid(); end if;
  return new;
end $$;

create or replace function public.log_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb; o jsonb; b uuid; org uuid;
begin
  r := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  o := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  b := coalesce((r->>'building_id')::uuid, (o->>'building_id')::uuid,
                case when tg_table_name = 'buildings' then coalesce((r->>'id')::uuid, (o->>'id')::uuid) end);
  org := coalesce((r->>'org_id')::uuid, (o->>'org_id')::uuid, public.my_org());
  if org is null and b is not null then select org_id into org from public.buildings where id = b; end if;
  if org is null then return coalesce(new, old); end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (org, b, tg_table_name, coalesce((r->>'id')::uuid, (o->>'id')::uuid), lower(tg_op), auth.uid(), o, r);
  return coalesce(new, old);
end $$;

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

drop policy if exists task_files_delete on storage.objects;
create policy task_files_delete on storage.objects for delete to authenticated using (
  bucket_id = 'task-files' and public.is_staff()
  and exists (select 1 from public.tasks t where t.id::text = (storage.foldername(name))[2]));


-- ===== 20261209000001_operations.sql =====
-- JFM Property Platform V14 alpha 2: site, assets, key dates, compliance, inspections, documents.
-- Every table belongs to a company and a building. Staff on the building read and write;
-- residents only see what is meant for them.

alter table public.buildings add column if not exists site jsonb not null default '{}'::jsonb;   -- access, bins, meters, contacts
alter table public.buildings add column if not exists facts jsonb not null default '{}'::jsonb;  -- last accounts issued, last H&S, last FRA

alter table public.tasks add column if not exists source text;     -- where it came from, e.g. "Raised from Fire risk assessment: FRA 2026.pdf"
alter table public.tasks add column if not exists insp_key text;   -- which inspection check raised it
alter table public.tasks add column if not exists insp_id uuid;

alter table public.task_steps add column if not exists owner_id uuid references public.profiles (id);
alter table public.task_steps add column if not exists due date;
alter table public.task_notes add column if not exists file_id uuid references public.task_files (id) on delete set null;

create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  category text not null default 'Other',
  location text, make text,
  installed date,
  last_service date,
  interval_months integer not null default 12 check (interval_months between 1 and 120),
  contractor text,
  warranty_end date,
  condition text not null default 'Good' check (condition in ('Good','Fair','Poor','Out of use')),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.key_dates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  what text not null check (length(what) between 1 and 80),
  date date not null,
  every text check (every in ('year')),
  kind text not null default 'Key date' check (kind in ('Key date','Planned maintenance')),
  created_at timestamptz not null default now()
);

create table if not exists public.compliance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  item text not null,
  due date,
  last_done date,
  interval_months integer not null default 12,
  unique (building_id, item)
);

create table if not exists public.inspections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  sop text not null default 'Standard site inspection SOP, version 1',
  status text not null default 'In progress' check (status in ('In progress','Completed')),
  items jsonb not null default '{}'::jsonb,     -- check key -> { st: ok|issue|na, note, by, at, media: [] }
  result jsonb,                                  -- { raised: [], updated: [], closed: [] }
  started_by uuid references public.profiles (id) default auth.uid(),
  started_at timestamptz not null default now(),
  completed_by uuid references public.profiles (id),
  completed_at timestamptz
);
create unique index if not exists inspections_one_open on public.inspections (building_id) where status = 'In progress';

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null,
  category text not null default 'General',
  visibility text not null default 'Staff' check (visibility in ('Staff','Leaseholders','All residents')),
  date date not null default current_date,
  storage_path text,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists assets_building_idx on public.assets (building_id);
create index if not exists key_dates_building_idx on public.key_dates (building_id, date);
create index if not exists compliance_building_idx on public.compliance (building_id, due);
create index if not exists inspections_building_idx on public.inspections (building_id, completed_at desc);
create index if not exists documents_building_idx on public.documents (building_id, date desc);

-- company filled in, every change logged, and the standard staff rules on every new table
do $$ declare t text; begin
  foreach t in array array['assets','key_dates','compliance','inspections','documents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists fill_org on public.%I', t);
    execute format('create trigger fill_org before insert on public.%I for each row execute function public.fill_org()', t);
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org())', t || '_write', t);
    if t <> 'documents' then
      execute format('drop policy if exists %I on public.%I', t || '_read', t);
      execute format('create policy %I on public.%I for select to authenticated using (public.is_staff() and public.can_see_building(building_id))', t || '_read', t);
    end if;
  end loop;
end $$;

-- documents: staff see all; leaseholders see Leaseholders and All residents; tenants only All residents
drop policy if exists documents_read on public.documents;
create policy documents_read on public.documents for select to authenticated using (
  public.can_see_building(building_id) and (
    public.is_staff()
    or (public.my_role() = 'leaseholder' and visibility in ('Leaseholders','All residents'))
    or (public.my_role() = 'tenant' and visibility = 'All residents')));

-- Service and completion dates cannot be in the future
create or replace function public.no_future_service() returns trigger language plpgsql as $$
begin
  if new.last_service > current_date then raise exception 'The last service date cannot be in the future.'; end if;
  return new;
end $$;
create or replace function public.no_future_done() returns trigger language plpgsql as $$
begin
  if new.last_done > current_date then raise exception 'The date done cannot be in the future.'; end if;
  return new;
end $$;
drop trigger if exists no_future on public.assets;
create trigger no_future before insert or update on public.assets for each row execute function public.no_future_service();
drop trigger if exists no_future on public.compliance;
create trigger no_future before insert or update on public.compliance for each row execute function public.no_future_done();

-- Staff on a building may change its site information and facts, but nothing else about the building
-- (changing the lead, client or name stays with the CEO and senior managers).
create or replace function public.set_building_info(b uuid, new_site jsonb default null, new_facts jsonb default null)
returns public.buildings language plpgsql security definer set search_path = public as $$
declare r public.buildings; f text;
begin
  if not public.can_edit_building(b) then raise exception 'You are not on this building.'; end if;
  if new_facts is not null then
    foreach f in array array['acc_issued','hs','fra'] loop
      if (new_facts->>f) is not null and (new_facts->>f)::date > current_date then raise exception 'Dates cannot be in the future.'; end if;
    end loop;
  end if;
  update public.buildings set site = coalesce(new_site, site), facts = coalesce(new_facts, facts) where id = b returning * into r;
  return r;
end $$;
grant execute on function public.set_building_info(uuid, jsonb, jsonb) to authenticated;

grant select, insert, update, delete on public.assets, public.key_dates, public.compliance, public.inspections, public.documents to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.assets, public.key_dates, public.compliance, public.inspections, public.documents;
    exception when duplicate_object then null; end;
  end if;
end $$;


-- ===== 20261209000002_people.sql =====
-- JFM Property Platform V14 alpha 3: people, leaseholder record, mail merge letters.
-- units.details (from the core schema) holds contact details, who lives there, fire help and emergency contact.

create table if not exists public.letters (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  kind text not null check (kind in ('leaseholder','tenant')),
  to_name text not null,
  address text,
  subject text not null check (length(subject) between 1 and 200),
  body text not null,
  template text,
  batch uuid,
  emailed boolean not null default false,
  date date not null default current_date,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists letters_unit_idx on public.letters (unit_id, date desc);
create index if not exists letters_building_idx on public.letters (building_id, date desc);

alter table public.letters enable row level security;
drop trigger if exists fill_org on public.letters;
create trigger fill_org before insert on public.letters for each row execute function public.fill_org();
drop trigger if exists log_activity on public.letters;
create trigger log_activity after insert or update or delete on public.letters for each row execute function public.log_activity();

-- Staff on the building see and write every letter. A resident sees only letters addressed to them:
-- the leaseholder of the flat for leaseholder letters, the tenant of the flat for tenant letters.
drop policy if exists letters_read on public.letters;
create policy letters_read on public.letters for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id))
  or (unit_id = (select unit_id from public.profiles where id = auth.uid()) and kind::text = public.my_role()::text));
drop policy if exists letters_write on public.letters;
create policy letters_write on public.letters for all to authenticated
  using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());

-- Letters that mention money can never go to a tenant.
create or replace function public.no_money_to_tenants() returns trigger language plpgsql as $$
begin
  if new.kind = 'tenant' and (new.subject || ' ' || new.body) ~* '(£|\mservice charge\M|\mbalance\M|\marrears\M|\minvoice\M|\mpayment\M|\mbudget\M)' then
    raise exception 'Tenants cannot be sent letters about money.';
  end if;
  return new;
end $$;
drop trigger if exists no_money on public.letters;
create trigger no_money before insert or update on public.letters for each row execute function public.no_money_to_tenants();

grant select, insert, update, delete on public.letters to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.letters; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===== 20261209000003_accounts.sql =====
-- JFM Property Platform V14 alpha 4: contractors, supplier invoices with approvals, purchase orders, previous years.
-- Managers approve up to £5,000. Anything above goes to the CEO or a senior manager. The database enforces it.

create table if not exists public.contractors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  name text not null check (length(name) between 1 and 120),
  trade text, email text, phone text,
  insurance_expiry date,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  ref text,
  task_id uuid references public.tasks (id) on delete set null,
  contractor_id uuid not null references public.contractors (id),
  scope text not null check (length(scope) between 1 and 500),
  heading text not null,
  amount numeric(12,2) not null check (amount > 0),     -- excluding VAT
  needed_by date,
  status text not null default 'Awaiting approval' check (status in ('Awaiting approval','Issued','Rejected','Invoiced','Cancelled')),
  raised_by uuid references public.profiles (id) default auth.uid(),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  supplier text not null,
  contractor_id uuid references public.contractors (id),
  po_id uuid references public.purchase_orders (id),
  heading text not null,
  description text,
  amount numeric(12,2) not null check (amount > 0),
  date date not null default current_date,
  status text not null default 'Awaiting approval' check (status in ('Awaiting approval','Approved','Rejected','Paid')),
  approver_id uuid references public.profiles (id),      -- named approver for anything over the limit
  requested_by uuid references public.profiles (id) default auth.uid(),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  reason text,
  paid_on date,
  created_at timestamptz not null default now()
);

create index if not exists po_building_idx on public.purchase_orders (building_id, created_at desc);
create index if not exists invoices_building_idx on public.invoices (building_id, date desc);
create index if not exists invoices_approver_idx on public.invoices (approver_id, status);

create or replace function public.approval_limit() returns numeric language sql immutable as $$ select 5000::numeric $$;
create or replace function public.year_end_of(d date) returns date language sql immutable as $$
  select make_date(extract(year from d)::int + case when extract(month from d) >= 4 then 1 else 0 end, 3, 31) $$;

-- Purchase orders: issued straight away up to the limit, otherwise sent for approval. Expired insurance blocks the order.
create or replace function public.po_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare ins date;
begin
  if tg_op = 'INSERT' then
    select insurance_expiry into ins from public.contractors where id = new.contractor_id;
    if ins is not null and ins < current_date then raise exception 'This contractor''s insurance expired on %. Update it before raising an order.', ins; end if;
    new.status := case when new.amount <= public.approval_limit() then 'Issued' else 'Awaiting approval' end;
    new.raised_by := coalesce(auth.uid(), new.raised_by);
    if new.status = 'Issued' then new.decided_by := new.raised_by; new.decided_at := now(); end if;
    if new.ref is null then new.ref := 'PO' || to_char(now(), 'YYMMDD') || '-' || upper(substr(new.id::text, 1, 4)); end if;
    return new;
  end if;
  if new.amount <> old.amount and old.status <> 'Awaiting approval' then raise exception 'An issued order cannot change its amount. Cancel it and raise a new one.'; end if;
  if old.status = 'Awaiting approval' and new.status in ('Issued','Rejected') then
    if not public.is_top() then raise exception 'Only the CEO or a senior manager can decide orders over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;
drop trigger if exists po_rules on public.purchase_orders;
create trigger po_rules before insert or update on public.purchase_orders for each row execute function public.po_rules();

-- Invoices: over the limit needs a named approver who is the CEO or a senior manager.
-- Approving adds the amount to that heading's actual spend for the year, once. Paid dates cannot be in the future.
create or replace function public.invoice_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.date > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
    new.status := 'Awaiting approval'; new.requested_by := coalesce(auth.uid(), new.requested_by);
    if new.amount > public.approval_limit() and (new.approver_id is null or not exists
      (select 1 from public.profiles p where p.id = new.approver_id and (p.role in ('ceo','senior') or (p.role = 'admin')))) then
      raise exception 'Invoices over £5,000 need a named approver: the CEO or a senior manager.';
    end if;
    if new.po_id is not null then update public.purchase_orders set status = 'Invoiced' where id = new.po_id and status = 'Issued'; end if;
    return new;
  end if;
  if new.amount <> old.amount and old.status <> 'Awaiting approval' then raise exception 'A decided invoice cannot change its amount.'; end if;
  if old.status = 'Awaiting approval' and new.status in ('Approved','Rejected') then
    if old.amount > public.approval_limit() and not public.is_top() then raise exception 'Only the CEO or a senior manager can decide invoices over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
    if new.status = 'Approved' then
      update public.budget_lines set actual = actual + new.amount
       where building_id = new.building_id and heading = new.heading and year_end = public.year_end_of(new.date);
    end if;
  end if;
  if new.status = 'Paid' and old.status <> 'Paid' then
    if old.status <> 'Approved' then raise exception 'Only approved invoices can be paid.'; end if;
    if new.paid_on is null then new.paid_on := current_date; end if;
    if new.paid_on > current_date then raise exception 'The paid date cannot be in the future.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists invoice_rules on public.invoices;
create trigger invoice_rules before insert or update on public.invoices for each row execute function public.invoice_rules();

do $$ declare t text; begin
  foreach t in array array['contractors','purchase_orders','invoices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists fill_org on public.%I', t);
    execute format('create trigger fill_org before insert on public.%I for each row execute function public.fill_org()', t);
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
  end loop;
end $$;

-- contractors: every staff member in the company can see and add them
drop policy if exists contractors_read on public.contractors;
create policy contractors_read on public.contractors for select to authenticated using (org_id = public.my_org() and public.is_staff());
drop policy if exists contractors_write on public.contractors;
create policy contractors_write on public.contractors for all to authenticated using (org_id = public.my_org() and public.is_staff()) with check (org_id = public.my_org() and public.is_staff());

-- orders and invoices: staff on the building; the named approver can see and decide theirs. Never residents.
drop policy if exists po_read on public.purchase_orders;
create policy po_read on public.purchase_orders for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
drop policy if exists po_write on public.purchase_orders;
create policy po_write on public.purchase_orders for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());

drop policy if exists invoices_read on public.invoices;
create policy invoices_read on public.invoices for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id)) or approver_id = auth.uid());
drop policy if exists invoices_write on public.invoices;
create policy invoices_write on public.invoices for all to authenticated
  using (public.can_edit_building(building_id) or approver_id = auth.uid())
  with check ((public.can_edit_building(building_id) or approver_id = auth.uid()) and org_id = public.my_org());

grant select, insert, update, delete on public.contractors, public.purchase_orders, public.invoices to authenticated;
grant execute on function public.approval_limit(), public.year_end_of(date) to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.contractors, public.purchase_orders, public.invoices; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===== 20261209000004_client_account.sql =====
-- JFM Property Platform V14 alpha 5: client money account per building, bank statement import and matching,
-- cheques and cash entered by hand (checked by a second person), and bank reconciliation.
-- Leaseholder balances change only through the database, so a payment can never be counted twice.

create table if not exists public.bank_accounts (
  building_id uuid primary key references public.buildings (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  bank text, account_name text, sort_code text, account_no text,
  opening_balance numeric(12,2) not null default 0,
  opening_date date not null default date_trunc('year', current_date)::date,
  updated_at timestamptz not null default now()
);

create table if not exists public.manual_payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id),
  amount numeric(12,2) not null check (amount > 0),
  received date not null,
  method text not null check (method in ('Cheque','Cash','Other')),
  cheque_no text,
  note text,
  entered_by uuid references public.profiles (id) default auth.uid(),
  entered_at timestamptz not null default now(),
  checked_by uuid references public.profiles (id),
  checked_at timestamptz,
  reversed_by uuid references public.profiles (id),
  reversed_at timestamptz,
  reversed_reason text,
  bank_tx_id uuid,                                      -- set when it appears on an imported statement (cleared)
  check (method <> 'Cheque' or coalesce(trim(cheque_no), '') <> '')
);

create table if not exists public.bank_tx (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  date date not null,
  description text not null,
  amount numeric(12,2) not null check (amount <> 0),
  fingerprint text not null,                            -- date|amount|description, so the same line is never imported twice
  batch uuid, file_name text,
  status text not null default 'Needs review' check (status in ('Matched','Suggested','Needs review','Not leaseholder','Bank charge')),
  how text,                                             -- Reference, Name, By hand, Invoice, Cheque entered by hand
  unit_id uuid references public.units (id),
  invoice_id uuid references public.invoices (id),
  manual_id uuid references public.manual_payments (id),
  imported_by uuid references public.profiles (id) default auth.uid(),
  imported_at timestamptz not null default now(),
  matched_by uuid references public.profiles (id),
  matched_at timestamptz,
  unique (building_id, fingerprint)
);
alter table public.manual_payments drop constraint if exists manual_payments_bank_tx_fk;
alter table public.manual_payments add constraint manual_payments_bank_tx_fk foreign key (bank_tx_id) references public.bank_tx (id) on delete set null deferrable initially deferred;

create table if not exists public.reconciliations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  statement_date date not null,
  bank_balance numeric(12,2) not null,
  platform_balance numeric(12,2) not null,
  difference numeric(12,2) generated always as (bank_balance - platform_balance) stored,
  done_by uuid references public.profiles (id) default auth.uid(),
  done_at timestamptz not null default now()
);

create index if not exists bank_tx_building_idx on public.bank_tx (building_id, date desc);
create index if not exists manual_building_idx on public.manual_payments (building_id, received desc);
create index if not exists recon_building_idx on public.reconciliations (building_id, statement_date desc);

/* What the platform says the account holds on a date: opening balance plus every imported line up to that date. */
create or replace function public.platform_balance(b uuid, d date) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select opening_balance from public.bank_accounts where building_id = b), 0)
       + coalesce((select sum(amount) from public.bank_tx where building_id = b and date <= d), 0)
$$;

/* Bank lines: a money in line matched to a flat (and not already counted as a hand entry) reduces that flat's balance. */
create or replace function public.bank_tx_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare was boolean := false; now_ boolean;
begin
  if tg_op = 'UPDATE' then
    was := old.status = 'Matched' and old.unit_id is not null and old.manual_id is null and old.amount > 0;
    if new.date <> old.date or new.amount <> old.amount or new.description <> old.description then raise exception 'Imported bank lines cannot be edited.'; end if;
  end if;
  if new.date > current_date then raise exception 'Bank lines cannot be dated in the future.'; end if;
  now_ := new.status = 'Matched' and new.unit_id is not null and new.manual_id is null and new.amount > 0;
  if new.status = 'Matched' and (tg_op = 'INSERT' or old.status is distinct from 'Matched') then new.matched_by := auth.uid(); new.matched_at := now(); end if;
  if new.status <> 'Matched' then new.matched_by := null; new.matched_at := null; end if;
  if was and (not now_ or new.unit_id <> old.unit_id) then update public.units set balance = balance + old.amount where id = old.unit_id; end if;
  if now_ and (not was or new.unit_id <> old.unit_id) then update public.units set balance = balance - new.amount where id = new.unit_id; end if;
  if new.invoice_id is not null and new.status = 'Matched' and (tg_op = 'INSERT' or old.invoice_id is distinct from new.invoice_id) then
    update public.invoices set status = 'Paid', paid_on = new.date where id = new.invoice_id and status = 'Approved';
  end if;
  if new.manual_id is not null and (tg_op = 'INSERT' or old.manual_id is distinct from new.manual_id) then
    update public.manual_payments set bank_tx_id = new.id where id = new.manual_id;
  end if;
  if tg_op = 'UPDATE' and old.manual_id is not null and new.manual_id is distinct from old.manual_id then
    update public.manual_payments set bank_tx_id = null where id = old.manual_id;
  end if;
  return new;
end $$;
drop trigger if exists bank_tx_rules on public.bank_tx;
create trigger bank_tx_rules before insert or update on public.bank_tx for each row execute function public.bank_tx_rules();
create or replace function public.bank_tx_delete() returns trigger language plpgsql security definer set search_path = public as $$
begin raise exception 'Imported bank lines are never deleted. Mark them instead.'; end $$;
drop trigger if exists bank_tx_delete on public.bank_tx;
create trigger bank_tx_delete before delete on public.bank_tx for each row execute function public.bank_tx_delete();

/* Hand entries: reduce the balance when entered, a different colleague checks, reversals put it back. Never deleted. */
create or replace function public.manual_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.received > current_date then raise exception 'The date received cannot be in the future.'; end if;
    new.entered_by := coalesce(auth.uid(), new.entered_by); new.entered_at := now(); new.checked_by := null; new.checked_at := null; new.reversed_by := null; new.reversed_at := null; new.bank_tx_id := null;
    update public.units set balance = balance - new.amount where id = new.unit_id;
    return new;
  end if;
  if new.amount <> old.amount or new.unit_id <> old.unit_id or new.received <> old.received or new.entered_by <> old.entered_by then
    raise exception 'A hand entry cannot be changed. Reverse it with a reason and enter it again.';
  end if;
  if new.checked_by is not null and old.checked_by is null then
    if old.reversed_at is not null then raise exception 'This entry was reversed.'; end if;
    if auth.uid() = old.entered_by then raise exception 'A different colleague must check this entry.'; end if;
    new.checked_by := auth.uid(); new.checked_at := now();
  end if;
  if new.reversed_at is not null and old.reversed_at is null then
    if coalesce(trim(new.reversed_reason), '') = '' then raise exception 'Give a reason for reversing.'; end if;
    if old.bank_tx_id is not null then raise exception 'This payment has cleared on the bank statement. Unmatch the bank line first.'; end if;
    new.reversed_by := auth.uid(); new.reversed_at := now();
    update public.units set balance = balance + old.amount where id = old.unit_id;
  end if;
  return new;
end $$;
drop trigger if exists manual_rules on public.manual_payments;
create trigger manual_rules before insert or update on public.manual_payments for each row execute function public.manual_rules();
create or replace function public.manual_delete() returns trigger language plpgsql as $$
begin raise exception 'Hand entries are never deleted. Reverse them with a reason.'; end $$;
drop trigger if exists manual_delete on public.manual_payments;
create trigger manual_delete before delete on public.manual_payments for each row execute function public.manual_delete();

/* Reconciliation: the platform balance is worked out by the database, never typed in. */
create or replace function public.recon_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.statement_date > current_date then raise exception 'The statement date cannot be in the future.'; end if;
  new.platform_balance := public.platform_balance(new.building_id, new.statement_date);
  new.done_by := coalesce(auth.uid(), new.done_by); new.done_at := now();
  return new;
end $$;
drop trigger if exists recon_rules on public.reconciliations;
create trigger recon_rules before insert on public.reconciliations for each row execute function public.recon_rules();

do $$ declare t text; begin
  foreach t in array array['bank_accounts','bank_tx','manual_payments','reconciliations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists fill_org on public.%I', t);
    execute format('create trigger fill_org before insert on public.%I for each row execute function public.fill_org()', t);
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_staff() and public.can_see_building(building_id))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org())', t || '_write', t);
  end loop;
end $$;

-- Leaseholders see their own flat's payments (for their statement), and the account details to pay into.
drop policy if exists bank_tx_mine on public.bank_tx;
create policy bank_tx_mine on public.bank_tx for select to authenticated using (public.my_role() = 'leaseholder' and unit_id = (select unit_id from public.profiles where id = auth.uid()) and status = 'Matched');
drop policy if exists manual_mine on public.manual_payments;
create policy manual_mine on public.manual_payments for select to authenticated using (public.my_role() = 'leaseholder' and unit_id = (select unit_id from public.profiles where id = auth.uid()) and reversed_at is null);
drop policy if exists bank_accounts_lh on public.bank_accounts;
create policy bank_accounts_lh on public.bank_accounts for select to authenticated using (public.my_role() = 'leaseholder' and public.can_see_building(building_id));

grant select, insert, update, delete on public.bank_accounts, public.bank_tx, public.manual_payments, public.reconciliations to authenticated;
grant execute on function public.platform_balance(uuid, date) to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.bank_accounts, public.bank_tx, public.manual_payments, public.reconciliations; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===== 20261209000005_team.sql =====
-- JFM Property Platform V14 alpha 6: team management, task assignment between colleagues, notifications, clients.

alter table public.profiles add column if not exists active boolean not null default true;
alter table public.profiles add column if not exists email text;
alter table public.clients add column if not exists notes text;

-- The CEO and senior managers already manage the team through profiles_update_self (core). Extra rules below.

-- Nobody makes themselves or anyone else a master admin unless they already are one, and nobody changes their own role.
create or replace function public.protect_roles() returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role then
    if old.id = auth.uid() then raise exception 'You cannot change your own role.'; end if;
    if (new.role = 'admin' or old.role = 'admin') and public.my_role() <> 'admin' then raise exception 'Only a master admin can change a master admin.'; end if;
    if new.role in ('leaseholder','tenant') <> (old.role in ('leaseholder','tenant')) then raise exception 'Staff and residents cannot be swapped.'; end if;
  end if;
  if new.sees_all is distinct from old.sees_all and not public.is_top() then raise exception 'Only the CEO or a senior manager can change who sees every building.'; end if;
  return new;
end $$;
drop trigger if exists protect_roles on public.profiles;
create trigger protect_roles before update on public.profiles for each row execute function public.protect_roles();

-- Task assignment lives on tasks.assign:
--   { status: Sent | Accepted | Declined | Escalated, from, to, note, at, seen_at, reason, new_due, escalated_to }
-- Who may move it on is checked here, so the rules hold whatever app is used.
create or replace function public.assign_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare a jsonb := new.assign; o jsonb := old.assign; st text; ost text; me uuid := auth.uid(); target public.profiles;
begin
  if a is not distinct from o or a is null then return new; end if;
  st := a->>'status'; ost := o->>'status';
  if st = 'Sent' and (ost is distinct from 'Sent' or (a->>'to') is distinct from (o->>'to')) then
    if not (public.can_edit_building(new.building_id) or public.is_top() or (o->>'to')::uuid = me) then raise exception 'You cannot assign this work.'; end if;
    select * into target from public.profiles where id = (a->>'to')::uuid;
    if target.id is null or target.role in ('leaseholder','tenant') or not target.active then raise exception 'Choose a colleague.'; end if;
    if target.away then raise exception '% is away. Send it to their cover instead.', target.short_name; end if;
    if target.id = me then raise exception 'You cannot assign work to yourself. Make yourself responsible instead.'; end if;
    if ost = 'Escalated' and coalesce(trim(a->>'note'), '') = '' then raise exception 'Write a note when you choose who takes it.'; end if;
    new.assign := a || jsonb_build_object('from', me, 'at', now(), 'seen_at', null);
  elsif st in ('Accepted','Declined') and ost = 'Sent' then
    if (o->>'to')::uuid is distinct from me then raise exception 'Only the person it was sent to can answer.'; end if;
    if st = 'Declined' and coalesce(trim(a->>'reason'), '') = '' then raise exception 'Say why you are declining.'; end if;
    new.assign := a || jsonb_build_object('answered_at', now());
    if st = 'Accepted' then new.owner_id := me; end if;
  elsif st = 'Escalated' then
    if (o->>'from')::uuid is distinct from me and not public.is_top() then raise exception 'Only the sender can send this to a manager.'; end if;
    new.assign := a || jsonb_build_object('escalated_at', now());
  elsif st = 'Taken back' then
    if (o->>'from')::uuid is distinct from me and not public.is_top() then raise exception 'Only the sender can take this back.'; end if;
    new.owner_id := me;
  elsif st = 'Handed back' and ost = 'Accepted' then
    if (o->>'to')::uuid is distinct from me then raise exception 'Only the person doing the work can hand it back.'; end if;
    if coalesce(trim(a->>'reason'), '') = '' then raise exception 'Say why you are handing it back.'; end if;
    new.owner_id := (o->>'from')::uuid;
  elsif st = ost and (a->>'seen_at') is not null and (o->>'seen_at') is null then
    null; -- marking a pop up as seen
  elsif st = ost and (a->>'new_due_ok') is not null then
    if (o->>'from')::uuid is distinct from me then raise exception 'Only the sender can agree a new date.'; end if;
    if (a->>'new_due_ok')::boolean then new.due := (o->>'new_due')::date; end if;
  else
    raise exception 'That change to the assignment is not allowed.';
  end if;
  return new;
end $$;
drop trigger if exists assign_rules on public.tasks;
create trigger assign_rules before update on public.tasks for each row execute function public.assign_rules();

grant select, update on public.profiles to authenticated;


-- ===== 20261209000006_comms.sql =====
-- JFM Property Platform V14 alpha 7: building and personal inboxes, notices, residents reporting issues, personal settings.

alter table public.profiles add column if not exists prefs jsonb not null default '{}'::jsonb;  -- theme, reduce motion, phone alerts

create table if not exists public.emails (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid references public.buildings (id) on delete cascade,   -- building inbox
  owner_id uuid references public.profiles (id) on delete cascade,       -- personal inbox
  dir text not null check (dir in ('in','out')),
  from_name text, from_email text,
  to_text text,
  rcpts jsonb not null default '[]'::jsonb,                               -- [{ name, email, kind: leaseholder | tenant | other, unit }]
  subject text not null default '(no subject)',
  body text not null default '',
  status text not null default 'Received' check (status in ('Received','Draft','Queued','Sent','Failed')),
  sent_by uuid references public.profiles (id),
  read_at timestamptz,
  task_ids uuid[] not null default '{}',
  reply_to uuid references public.emails (id),
  created_at timestamptz not null default now(),
  check ((building_id is null) <> (owner_id is null))
);
create index if not exists emails_building_idx on public.emails (building_id, created_at desc);
create index if not exists emails_owner_idx on public.emails (owner_id, created_at desc);

create table if not exists public.notices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  body text not null,
  audience text not null default 'All residents' check (audience in ('All residents','Leaseholders')),
  pinned boolean not null default false,
  ends date,
  emailed boolean not null default false,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.notice_reads (
  notice_id uuid not null references public.notices (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  read_at timestamptz not null default now(),
  primary key (notice_id, profile_id)
);

/* Money never goes to tenants: an email with a tenant on it, or a notice for all residents, cannot mention money. */
create or replace function public.mentions_money(t text) returns boolean language sql immutable as $$
  select t ~* '(£|\mservice charge\M|\mbalance\M|\marrears\M|\minvoice\M|\mpayment\M|\mbudget\M)' $$;
create or replace function public.email_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.dir = 'out' then
    if exists (select 1 from jsonb_array_elements(new.rcpts) r where r->>'kind' = 'tenant') and public.mentions_money(new.subject || ' ' || new.body) then
      raise exception 'This email mentions money and has tenants on it. Send it to leaseholders only.';
    end if;
    if tg_op = 'INSERT' then new.sent_by := auth.uid(); end if;
  end if;
  if tg_op = 'INSERT' and new.dir = 'in' and auth.uid() is not null and not public.is_staff() then
    -- a resident reporting an issue: always to their own building's inbox, from themselves
    if new.building_id is distinct from (select building_id from public.profiles where id = auth.uid()) then raise exception 'You can only write to your own building.'; end if;
    new.from_name := (select full_name from public.profiles where id = auth.uid()); new.status := 'Received'; new.owner_id := null;
  end if;
  return new;
end $$;
drop trigger if exists email_rules on public.emails;
create trigger email_rules before insert or update on public.emails for each row execute function public.email_rules();

create or replace function public.notice_rules() returns trigger language plpgsql as $$
begin
  if new.audience = 'All residents' and public.mentions_money(new.title || ' ' || new.body) then
    raise exception 'Notices for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  return new;
end $$;
drop trigger if exists notice_rules on public.notices;
create trigger notice_rules before insert or update on public.notices for each row execute function public.notice_rules();

do $$ declare t text; begin
  foreach t in array array['emails','notices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists fill_org on public.%I', t);
    execute format('create trigger fill_org before insert on public.%I for each row execute function public.fill_org()', t);
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
  end loop;
end $$;
alter table public.notice_reads enable row level security;

drop policy if exists emails_read on public.emails;
create policy emails_read on public.emails for select to authenticated using (
  (building_id is not null and public.is_staff() and public.can_see_building(building_id)) or owner_id = auth.uid());
drop policy if exists emails_write on public.emails;
create policy emails_write on public.emails for all to authenticated
  using ((building_id is not null and public.can_edit_building(building_id)) or owner_id = auth.uid())
  with check (org_id = public.my_org() and ((building_id is not null and public.can_edit_building(building_id)) or owner_id = auth.uid()));
drop policy if exists emails_report on public.emails;
create policy emails_report on public.emails for insert to authenticated with check (
  not public.is_staff() and dir = 'in' and org_id = public.my_org() and building_id = (select building_id from public.profiles where id = auth.uid()));

drop policy if exists notices_read on public.notices;
create policy notices_read on public.notices for select to authenticated using (
  public.can_see_building(building_id) and (public.is_staff()
    or ((ends is null or ends >= current_date) and (audience = 'All residents' or public.my_role() = 'leaseholder'))));
drop policy if exists notices_write on public.notices;
create policy notices_write on public.notices for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());

drop policy if exists reads_own on public.notice_reads;
create policy reads_own on public.notice_reads for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
drop policy if exists reads_staff on public.notice_reads;
create policy reads_staff on public.notice_reads for select to authenticated using (
  public.is_staff() and exists (select 1 from public.notices n where n.id = notice_id and public.can_see_building(n.building_id)));

grant select, insert, update, delete on public.emails, public.notices, public.notice_reads to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.emails, public.notices, public.notice_reads; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===== 20261209000007_tasks_more.sql =====
-- JFM Property Platform V14 alpha 10: repeating works, reminders for unanswered assignments, mentions.

alter table public.tasks add column if not exists next_id uuid references public.tasks (id) on delete set null;
alter table public.task_notes add column if not exists mentions uuid[] not null default '{}';

/* Repeating works: when one is completed, the next is created with the due date moved on and the checklist reset. Only once per work. */
create or replace function public.next_due(d date, every text) returns date language sql immutable as $$
  select (case every when 'week' then d + 7 when 'month' then (d + interval '1 month')::date when 'quarter' then (d + interval '3 months')::date when 'year' then (d + interval '1 year')::date end)
$$;
create or replace function public.spawn_repeat() returns trigger language plpgsql security definer set search_path = public as $$
declare nid uuid := gen_random_uuid();
begin
  if new.repeat is null or new.stage <> 4 or old.stage = 4 or new.next_id is not null then return new; end if;
  insert into public.tasks (id, org_id, building_id, ref, title, category, priority, stage, due, owner_id, visibility, description, internal_note, repeat, created_by, source)
  values (nid, new.org_id, new.building_id, new.ref, new.title, new.category, new.priority, 0, public.next_due(coalesce(new.due, current_date), new.repeat), new.owner_id, new.visibility, new.description, new.internal_note, new.repeat, auth.uid(), 'Repeats every ' || new.repeat);
  insert into public.task_steps (task_id, position, body) select nid, position, body from public.task_steps where task_id = new.id;
  new.next_id := nid;
  return new;
end $$;
drop trigger if exists spawn_repeat on public.tasks;
create trigger spawn_repeat before update on public.tasks for each row execute function public.spawn_repeat();

/* Assignment reminders, run every 15 minutes by pg_cron:
   24 hours unanswered: remind the colleague. 48 hours: flag urgent to the managers.
   Sent to a manager and not reassigned within 4 hours: remind the managers and tell the sender. */
create or replace function public.assignment_reminders() returns integer language plpgsql security definer set search_path = public as $$
declare t record; n integer := 0; tops uuid[];
begin
  for t in select * from public.tasks where stage < 4 and assign->>'status' in ('Sent','Escalated') loop
    select array_agg(id) into tops from public.profiles where org_id = t.org_id and role in ('ceo','senior') and not away and active;
    if t.assign->>'status' = 'Sent' and (t.assign->>'at')::timestamptz < now() - interval '24 hours' and (t.assign->>'r24') is null then
      insert into public.notifications (org_id, to_id, body, task_id) values (t.org_id, (t.assign->>'to')::uuid, 'Reminder: ' || t.title || ' is waiting for you to accept or decline.', t.id);
      update public.tasks set assign = assign || jsonb_build_object('r24', now()) where id = t.id; n := n + 1;
    end if;
    if t.assign->>'status' = 'Sent' and (t.assign->>'at')::timestamptz < now() - interval '48 hours' and (t.assign->>'r48') is null then
      insert into public.notifications (org_id, to_id, body, task_id, urgent) select t.org_id, x, 'Urgent: ' || t.title || ' has had no answer for 48 hours.', t.id, true from unnest(tops) x;
      update public.tasks set assign = assign || jsonb_build_object('r48', now()) where id = t.id; n := n + 1;
    end if;
    if t.assign->>'status' = 'Escalated' and (t.assign->>'escalated_at')::timestamptz < now() - interval '4 hours' and (t.assign->>'r4') is null then
      insert into public.notifications (org_id, to_id, body, task_id, urgent) select t.org_id, x, 'Still waiting: choose who takes ' || t.title || '.', t.id, true from unnest(tops) x;
      insert into public.notifications (org_id, to_id, body, task_id) values (t.org_id, (t.assign->>'from')::uuid, t.title || ' is still waiting for a manager. They have been reminded.', t.id);
      update public.tasks set assign = assign || jsonb_build_object('r4', now()) where id = t.id; n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.assignment_reminders() from public, authenticated;

/* The reminder job marks tasks with no signed in user, so the assignment rules apply to people only. */
drop trigger if exists assign_rules on public.tasks;
create trigger assign_rules before update on public.tasks for each row when (auth.uid() is not null) execute function public.assign_rules();

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('jfm-assignment-reminders', '*/15 * * * *', 'select public.assignment_reminders()');
  end if;
end $$;


-- ===== 20261209000008_accounts_more.sql =====
-- JFM Property Platform V14 alpha 11: accounts upload with versions, leaseholders seeing what their money pays for, Direct Debit interest.

create table if not exists public.accounts_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  n integer not null,
  year_end date not null,
  figs jsonb not null,               -- { reserve, budget: [{ heading, budget, actual }] }
  changes text[] not null default '{}',
  file_name text, file_path text,
  restored_from integer,
  by_id uuid references public.profiles (id),
  at timestamptz not null default now(),
  unique (building_id, n)
);
alter table public.accounts_versions enable row level security;
drop policy if exists accver_read on public.accounts_versions;
create policy accver_read on public.accounts_versions for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
grant select on public.accounts_versions to authenticated;

/* Applies new budget figures for this year in one step, keeping a version of each. Version 1 is the figures before the first upload.
   Leaseholder balances are not changed here: they only move through payments and the client account. */
create or replace function public.apply_accounts(b uuid, new_figs jsonb, change_list text[], file_name text default null, file_path text default null, restored_from integer default null)
returns integer language plpgsql security definer set search_path = public as $$
declare ye date := public.year_end_for(b, current_date); n_ integer; cur jsonb; h jsonb; o uuid := (select org_id from public.buildings where id = b);
begin
  if not public.can_edit_building(b) then raise exception 'You are not on this building.'; end if;
  select jsonb_build_object('reserve', (select reserve from public.buildings where id = b),
    'budget', coalesce(jsonb_agg(jsonb_build_object('id', id, 'heading', heading, 'budget', budget, 'actual', actual) order by heading), '[]'::jsonb))
    into cur from public.budget_lines where building_id = b and year_end = ye;
  if not exists (select 1 from public.accounts_versions where building_id = b) then
    insert into public.accounts_versions (org_id, building_id, n, year_end, figs, changes, by_id) values (o, b, 1, ye, cur, '{}', null);
  end if;
  for h in select * from jsonb_array_elements(new_figs->'budget') loop
    if (h->>'budget')::numeric < 0 or (h->>'actual')::numeric < 0 then raise exception 'Budget and actual must be 0 or more.'; end if;
    update public.budget_lines set budget = (h->>'budget')::numeric, actual = (h->>'actual')::numeric
     where building_id = b and year_end = ye and (case when h ? 'id' then id = (h->>'id')::uuid else heading = h->>'heading' end);
    if not found then raise exception '"%" is not a budget heading for this building.', h->>'heading'; end if;
  end loop;
  if new_figs ? 'reserve' then
    if (new_figs->>'reserve')::numeric < 0 then raise exception 'The reserve fund must be 0 or more.'; end if;
    update public.buildings set reserve = (new_figs->>'reserve')::numeric where id = b;
  end if;
  select coalesce(max(n), 0) + 1 into n_ from public.accounts_versions where building_id = b;
  insert into public.accounts_versions (org_id, building_id, n, year_end, figs, changes, file_name, file_path, restored_from, by_id)
  values (o, b, n_, ye, new_figs, change_list, file_name, file_path, restored_from, auth.uid());
  return n_;
end $$;
grant execute on function public.apply_accounts(uuid, jsonb, text[], text, text, integer) to authenticated;

-- accounts files kept alongside each version (skipped where there is no storage, as in the local test database)
do $do$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public) values ('v14-accounts-files', 'v14-accounts-files', false) on conflict do nothing;
    drop policy if exists accfiles_read on storage.objects;
    create policy accfiles_read on storage.objects for select to authenticated using (bucket_id = 'v14-accounts-files' and public.can_edit_building(((storage.foldername(name))[2])::uuid));
    drop policy if exists accfiles_write on storage.objects;
    create policy accfiles_write on storage.objects for insert to authenticated with check (bucket_id = 'v14-accounts-files' and (storage.foldername(name))[1] = public.my_org()::text and public.can_edit_building(((storage.foldername(name))[2])::uuid));
  end if;
end $do$;

/* Leaseholders see the approved invoices behind their service charge: supplier, heading, what for, amount and date only.
   Nothing awaiting a decision, no approver, no reasons. */
drop function if exists public.building_spend(uuid);
create or replace function public.building_spend(b uuid)
returns table (heading text, supplier text, description text, amount numeric, date date)
language sql stable security definer set search_path = public as $$
  select i.heading, i.supplier, i.description, i.amount, i.date from public.invoices i
   where i.building_id = b and i.status in ('Approved','Paid') and i.date > public.year_end_of(current_date) - interval '1 year'
     and public.my_role() = 'leaseholder' and public.can_see_building(b)
   order by i.date desc $$;
grant execute on function public.building_spend(uuid) to authenticated;

-- Direct Debit interest: a leaseholder can say they would like Direct Debit; staff count how many asked.
alter table public.units add column if not exists wants_dd timestamptz;
create or replace function public.want_direct_debit(yes boolean default true) returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'leaseholder' then raise exception 'Only leaseholders can ask for Direct Debit.'; end if;
  update public.units set wants_dd = case when yes then now() else null end where id = (select unit_id from public.profiles where id = auth.uid());
end $$;
grant execute on function public.want_direct_debit(boolean) to authenticated;

do $do$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.accounts_versions; exception when duplicate_object then null; end;
  end if;
end $do$;


-- ===== 20261209000009_reminders.sql =====
-- JFM Property Platform V14 alpha 13: reminders on personal tasks.

alter table public.tasks add column if not exists remind timestamptz, add column if not exists reminded boolean not null default false;

-- A new reminder time fires once more.
create or replace function public.remind_reset() returns trigger language plpgsql as $$
begin
  if new.remind is distinct from old.remind then new.reminded := false; end if;
  return new;
end $$;
drop trigger if exists remind_reset on public.tasks;
create trigger remind_reset before update of remind on public.tasks for each row execute function public.remind_reset();

/* Sends each due reminder once, to the bell of the person whose task it is. Run every minute by pg_cron where it is available. */
create or replace function public.task_reminders() returns integer language plpgsql security definer set search_path = public as $$
declare t record; n integer := 0;
begin
  for t in select * from public.tasks where remind is not null and not reminded and remind <= now() and stage < 4 loop
    insert into public.notifications (org_id, to_id, body, task_id)
    values (t.org_id, coalesce(t.owner_id, t.created_by), 'Reminder: ' || t.title || coalesce(', due ' || to_char(t.due, 'FMDD Mon YYYY'), ''), t.id);
    update public.tasks set reminded = true where id = t.id; n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.task_reminders() from public, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('jfm-task-reminders', '* * * * *', 'select public.task_reminders()');
  end if;
end $$;

-- Legal matters: Section 20 consultations, arrears recovery, insurance claims, lease queries, disputes. Staff only.
create table if not exists public.legal_matters (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  type text not null check (type in ('Section 20','Arrears recovery','Insurance claim','Lease query','Dispute')),
  title text not null check (length(title) between 1 and 140),
  stage smallint not null default 0 check (stage between 0 and 3),
  next_action date,
  note text,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists legal_building_idx on public.legal_matters (building_id);
do $$ begin
  alter table public.legal_matters enable row level security;
  drop trigger if exists fill_org on public.legal_matters;
  create trigger fill_org before insert on public.legal_matters for each row execute function public.fill_org();
  drop trigger if exists log_activity on public.legal_matters;
  create trigger log_activity after insert or update or delete on public.legal_matters for each row execute function public.log_activity();
end $$;
drop policy if exists legal_read on public.legal_matters;
create policy legal_read on public.legal_matters for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
drop policy if exists legal_write on public.legal_matters;
create policy legal_write on public.legal_matters for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());
grant select, insert, update, delete on public.legal_matters to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.legal_matters; exception when duplicate_object then null; end;
  end if;
end $$;

-- A resident's report keeps who sent it (sent_by), so they can be told when it is being handled.
create or replace function public.email_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.dir = 'out' then
    if exists (select 1 from jsonb_array_elements(new.rcpts) r where r->>'kind' = 'tenant') and public.mentions_money(new.subject || ' ' || new.body) then
      raise exception 'This email mentions money and has tenants on it. Send it to leaseholders only.';
    end if;
    if tg_op = 'INSERT' then new.sent_by := auth.uid(); end if;
  end if;
  if tg_op = 'INSERT' and new.dir = 'in' and auth.uid() is not null and not public.is_staff() then
    if new.building_id is distinct from (select building_id from public.profiles where id = auth.uid()) then raise exception 'You can only write to your own building.'; end if;
    new.from_name := (select full_name from public.profiles where id = auth.uid()); new.status := 'Received'; new.owner_id := null; new.sent_by := auth.uid();
  end if;
  return new;
end $$;


-- ===== 20261209000010_live_ledger.sql =====
-- V14 alpha 15: the platform is now the task manager (instead of Asana) and the finance system (instead of Blockman).
-- Every change to accounts and works is sealed into a tamper evident ledger, confirmed back live to the person who
-- made it, and stamped with the exact date and time from the database clock.

-- 1. Seal: each activity entry carries a hash of the previous entry for the same company plus its own content.
--    Changing or removing any past entry breaks every hash after it, which verify_ledger() reports.
alter table public.activity add column if not exists seq bigint;
alter table public.activity add column if not exists hash text;
create index if not exists activity_org_seq_idx on public.activity (org_id, seq desc);
create index if not exists activity_actor_idx on public.activity (actor_id, at desc);

create or replace function public.ledger_hash(prev text, a public.activity) returns text
language sql immutable as $$
  select encode(sha256(convert_to(concat_ws('|', coalesce(prev, 'start'), a.seq::text, a.org_id::text, coalesce(a.building_id::text, ''),
    a.table_name, coalesce(a.row_id::text, ''), a.action, coalesce(a.actor_id::text, ''),
    to_char(a.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), coalesce(a.before::text, ''), coalesce(a.after::text, '')), 'UTF8')), 'hex')
$$;

create or replace function public.seal_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare last record;
begin
  perform pg_advisory_xact_lock(hashtext('ledger:' || new.org_id::text));
  select seq, hash into last from public.activity where org_id = new.org_id and seq is not null order by seq desc limit 1;
  new.at := clock_timestamp();
  new.seq := coalesce(last.seq, 0) + 1;
  new.hash := public.ledger_hash(last.hash, new);
  return new;
end $$;
drop trigger if exists seal_activity on public.activity;
create trigger seal_activity before insert on public.activity for each row execute function public.seal_activity();

-- Nothing, not even the database owner by accident, may rewrite or remove the record.
create or replace function public.ledger_locked() returns trigger language plpgsql as $$
begin raise exception 'The change record cannot be edited or deleted.'; end $$;
drop trigger if exists ledger_locked on public.activity;
create trigger ledger_locked before update or delete on public.activity for each row execute function public.ledger_locked();

-- Seal any entries written before this migration, oldest first.
do $$ declare r public.activity; prev text; n bigint; o uuid; begin
  alter table public.activity disable trigger ledger_locked;
  for r in select * from public.activity where seq is null order by org_id, at, id loop
    if o is distinct from r.org_id then o := r.org_id; prev := null; n := 0; end if;
    n := n + 1; r.seq := n;
    update public.activity set seq = n, hash = public.ledger_hash(prev, r) where id = r.id;
    prev := public.ledger_hash(prev, r);
  end loop;
  alter table public.activity enable trigger ledger_locked;
end $$;

-- Checks the whole chain for your company. Top level only.
create or replace function public.verify_ledger() returns table (entries bigint, intact boolean, broken_at bigint, last_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare r public.activity; prev text; n bigint := 0; bad bigint; expect bigint := 1; lst timestamptz;
begin
  if not public.is_top() then raise exception 'Only the CEO and senior managers can check the change record.'; end if;
  for r in select * from public.activity where org_id = public.my_org() order by seq loop
    n := n + 1; lst := r.at;
    if bad is null and (r.seq <> expect or r.hash is distinct from public.ledger_hash(prev, r)) then bad := r.seq; end if;
    prev := r.hash; expect := r.seq + 1;
  end loop;
  return query select n, bad is null, bad, lst;
end $$;

-- 2. More finance records are logged: published accounts versions.
drop trigger if exists log_activity on public.accounts_versions;
create trigger log_activity after insert or update or delete on public.accounts_versions for each row execute function public.log_activity();

-- 3. Who can read the record. You always see your own changes (so they can be confirmed back to you);
--    building changes go to staff on that building and top level; personal tasks stay private to their author.
drop policy if exists activity_read on public.activity;
create policy activity_read on public.activity for select to authenticated using (
  org_id = public.my_org() and (
    actor_id = auth.uid()
    or (public.is_staff() and building_id is not null and (public.is_top() or public.can_see_building(building_id)))
    or (public.is_top() and building_id is null and table_name not in ('tasks','task_steps','task_notes','task_files'))));

-- 4. Live: the record itself is streamed, so the person who saved sees the database confirm it.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.activity; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===== 20261209000011_contracts.sql =====
-- V14.1: invoice numbers on every invoice, and live contracts for each building, linked to compliance.

-- 1. The supplier's own invoice number. The same number from the same supplier on the same building is refused,
--    so an invoice can never be entered (and paid) twice.
alter table public.invoices add column if not exists inv_no text check (inv_no is null or length(inv_no) between 1 and 40);
create unique index if not exists invoices_no_once on public.invoices (building_id, lower(coalesce(contractor_id::text, supplier)), lower(inv_no)) where inv_no is not null;

-- 2. Contracts: who holds each service contract for the building, for how long, and what it is worth.
create table if not exists public.contracts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  contractor_id uuid not null references public.contractors (id),
  service text not null check (length(service) between 1 and 120),
  ref text check (ref is null or length(ref) <= 40),
  heading text,                                        -- budget heading the contract is paid from
  start_date date not null,
  end_date date,                                       -- null: rolling with no fixed end
  renewal text not null default 'Fixed term' check (renewal in ('Fixed term', 'Rolls yearly', 'Rolls monthly')),
  notice_days integer not null default 90 check (notice_days between 0 and 365),
  annual_value numeric(12,2) check (annual_value is null or annual_value >= 0),
  contact_name text, contact_phone text, contact_email text,
  notes text check (notes is null or length(notes) <= 500),
  ended_on date, ended_reason text,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index if not exists contracts_building_idx on public.contracts (building_id, end_date);

alter table public.compliance add column if not exists contract_id uuid references public.contracts (id) on delete set null;

-- Staff on the building see and manage contracts. Residents never see them (they carry values).
alter table public.contracts enable row level security;
drop policy if exists contracts_read on public.contracts;
create policy contracts_read on public.contracts for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
drop policy if exists contracts_write on public.contracts;
create policy contracts_write on public.contracts for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());
grant select, insert, update, delete on public.contracts to authenticated;

create or replace function public.contract_rules() returns trigger language plpgsql as $$
begin
  if new.ended_on is not null and (new.ended_reason is null or length(trim(new.ended_reason)) = 0) then
    raise exception 'Give a reason for ending the contract.';
  end if;
  if new.ended_on is not null and new.ended_on > current_date then raise exception 'The end date cannot be in the future.'; end if;
  return new;
end $$;
drop trigger if exists contract_rules on public.contracts;
create trigger contract_rules before insert or update on public.contracts for each row execute function public.contract_rules();
-- A contract is ended with a reason, never deleted, so its history stays.
create or replace function public.contract_keep() returns trigger language plpgsql as $$
begin raise exception 'Contracts are never deleted. End the contract with a reason instead.'; end $$;
drop trigger if exists contract_keep on public.contracts;
create trigger contract_keep before delete on public.contracts for each row execute function public.contract_keep();

drop trigger if exists fill_org on public.contracts;
create trigger fill_org before insert on public.contracts for each row execute function public.fill_org();
drop trigger if exists log_activity on public.contracts;
create trigger log_activity after insert or update or delete on public.contracts for each row execute function public.log_activity();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.contracts; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===== 20261209000012_works_orders.sql =====
-- V14.2: works orders in the JFM format. Raised from an email, a site inspection issue, a work or Accounts.
-- Line items with quantity and price, the contractor's quote reference, a deadline, special terms, the expense account
-- (budget heading) and who the invoice goes to. Numbered like JFM's works orders (23408 and so on).

alter table public.purchase_orders add column if not exists lines jsonb not null default '[]'::jsonb;
alter table public.purchase_orders add column if not exists quote_ref text check (quote_ref is null or length(quote_ref) <= 40);
alter table public.purchase_orders add column if not exists terms text check (terms is null or length(terms) <= 500);
alter table public.purchase_orders add column if not exists invoice_to text check (invoice_to is null or length(invoice_to) <= 120);
alter table public.purchase_orders add column if not exists email_id uuid references public.emails (id) on delete set null;
alter table public.purchase_orders add column if not exists insp_id uuid references public.inspections (id) on delete set null;
alter table public.purchase_orders add column if not exists insp_key text;

create sequence if not exists public.works_order_no start 23501;
grant usage on sequence public.works_order_no to authenticated;

create or replace function public.po_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare ins date; total numeric; bad int;
begin
  -- Line items decide the amount, so the order and its lines always agree.
  if jsonb_typeof(new.lines) = 'array' and jsonb_array_length(new.lines) > 0 then
    select count(*) into bad from jsonb_array_elements(new.lines) l
      where coalesce(trim(l->>'d'), '') = '' or (l->>'qty')::numeric <= 0 or (l->>'price')::numeric < 0;
    if bad > 0 then raise exception 'Every line needs a description, a quantity above 0 and a price.'; end if;
    select round(sum((l->>'qty')::numeric * (l->>'price')::numeric), 2) into total from jsonb_array_elements(new.lines) l;
    if total <= 0 then raise exception 'The order total must be above £0.'; end if;
    if tg_op = 'INSERT' or new.lines is distinct from old.lines then new.amount := total; end if;
  end if;
  if tg_op = 'INSERT' then
    select insurance_expiry into ins from public.contractors where id = new.contractor_id;
    if ins is not null and ins < current_date then raise exception 'This contractor''s insurance expired on %. Update it before raising an order.', ins; end if;
    new.status := case when new.amount <= public.approval_limit() then 'Issued' else 'Awaiting approval' end;
    new.raised_by := coalesce(auth.uid(), new.raised_by);
    if new.status = 'Issued' then new.decided_by := new.raised_by; new.decided_at := now(); end if;
    if new.ref is null then new.ref := nextval('public.works_order_no')::text; end if;
    return new;
  end if;
  if new.amount <> old.amount and old.status <> 'Awaiting approval' then raise exception 'An issued order cannot change its amount. Cancel it and raise a new one.'; end if;
  if old.status = 'Awaiting approval' and new.status in ('Issued','Rejected') then
    if not public.is_top() then raise exception 'Only the CEO or a senior manager can decide orders over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;


-- ===== 20261209000013_complaints.sql =====
-- V14.2: complaints. Residents raise them from their building's notice board and follow their progress;
-- only the JFM team moves them on. Every step is kept, with who and when, for the resident to see.

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  raised_by uuid not null references public.profiles (id) default auth.uid(),
  category text not null default 'Other' check (category in ('Repairs','Cleaning','Noise','Security','Parking','Bins and rubbish','Lifts','Staff or service','Other')),
  subject text not null check (length(trim(subject)) between 3 and 120),
  details text not null check (length(trim(details)) between 3 and 2000),
  status text not null default 'Received' check (status in ('Received','Acknowledged','In progress','Resolved','Closed')),
  response text check (response is null or length(response) <= 1000),
  task_id uuid references public.tasks (id) on delete set null,
  history jsonb not null default '[]'::jsonb,   -- [{at, status, note, by}] shown to the resident
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists complaints_building_idx on public.complaints (building_id, created_at desc);

alter table public.complaints enable row level security;
-- Residents see their own; staff on the building see all of that building's.
drop policy if exists complaints_read on public.complaints;
create policy complaints_read on public.complaints for select to authenticated using (
  org_id = public.my_org() and (raised_by = auth.uid() or (public.is_staff() and public.can_see_building(building_id))));
-- Residents raise them for their own building only.
drop policy if exists complaints_raise on public.complaints;
create policy complaints_raise on public.complaints for insert to authenticated with check (
  raised_by = auth.uid() and building_id = (select building_id from public.profiles where id = auth.uid()));
-- Only staff on the building move them on.
drop policy if exists complaints_staff on public.complaints;
create policy complaints_staff on public.complaints for update to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id));
grant select, insert, update on public.complaints to authenticated;

create or replace function public.complaint_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare me record; lead uuid; who text;
begin
  select * into me from public.profiles where id = auth.uid();
  who := coalesce(me.short_name || coalesce(' (' || me.title || ')', ''), 'JFM');
  if tg_op = 'INSERT' then
    new.org_id := coalesce(new.org_id, me.org_id); new.unit_id := coalesce(new.unit_id, me.unit_id);
    new.status := 'Received'; new.response := null; new.task_id := null;
    new.history := jsonb_build_array(jsonb_build_object('at', now(), 'status', 'Received', 'note', 'Complaint received', 'by', coalesce(me.short_name, 'Resident')));
    new.created_at := now(); new.updated_at := now();
    select lead_id into lead from public.buildings where id = new.building_id;
    if lead is not null then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, lead, 'New complaint at ' || (select name from public.buildings where id = new.building_id) || ': ' || new.subject, false);
    end if;
    return new;
  end if;
  -- Residents cannot change a complaint after raising it; staff cannot change what the resident wrote.
  if new.subject <> old.subject or new.details <> old.details or new.raised_by <> old.raised_by or new.building_id <> old.building_id then
    raise exception 'What the resident wrote cannot be changed.';
  end if;
  if new.status in ('Resolved','Closed') and new.status <> old.status and coalesce(trim(new.response), '') = '' then
    raise exception 'Say what was done before marking it %.', lower(new.status);
  end if;
  if new.status is distinct from old.status or new.response is distinct from old.response or new.task_id is distinct from old.task_id then
    new.history := old.history || jsonb_build_array(jsonb_build_object('at', now(), 'status', new.status,
      'note', coalesce(nullif(trim(new.response), ''), case when new.task_id is distinct from old.task_id and new.task_id is not null then 'Linked to a work' else 'Status changed' end), 'by', who));
    new.updated_at := now();
    if new.raised_by <> auth.uid() then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, new.raised_by, 'Your complaint "' || new.subject || '" is now ' || lower(new.status) || coalesce(': ' || nullif(trim(new.response), ''), ''), false);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists complaint_rules on public.complaints;
create trigger complaint_rules before insert or update on public.complaints for each row execute function public.complaint_rules();
drop trigger if exists log_activity on public.complaints;
create trigger log_activity after insert or update or delete on public.complaints for each row execute function public.log_activity();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.complaints; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===== 20261210000014_invoice_amend.sql =====
-- V14.3: invoices can be amended while they wait for approval, split across budget headings and service charge schedules,
-- and every invoice is against a works order. Where there was no order, one is raised retrospectively from the invoice.
-- Every amendment is kept with who, when, why and what changed (amend_log), on top of the sealed activity record.

alter table public.invoices add column if not exists splits jsonb;
alter table public.invoices add column if not exists amend_note text check (amend_note is null or length(amend_note) <= 300);
alter table public.invoices add column if not exists amended_by uuid references public.profiles (id);
alter table public.invoices add column if not exists amended_at timestamptz;
alter table public.invoices add column if not exists amend_log jsonb not null default '[]'::jsonb;

alter table public.purchase_orders add column if not exists retro boolean not null default false;
alter table public.purchase_orders add column if not exists retro_inv text check (retro_inv is null or length(retro_inv) <= 60);

/* The parts of an invoice: its split lines, or the whole amount on its one heading. */
create or replace function public.invoice_parts(i public.invoices)
returns table (heading text, schedule text, amount numeric) language sql immutable as $$
  select coalesce(x->>'heading', i.heading), nullif(trim(coalesce(x->>'schedule', '')), ''), coalesce((x->>'amount')::numeric, i.amount)
    from (select i.splits sp) t left join lateral jsonb_array_elements(case when jsonb_typeof(t.sp) = 'array' then t.sp else '[]'::jsonb end) x on true $$;

create or replace function public.check_splits(s jsonb, total numeric) returns text language plpgsql immutable as $$
declare n int; bad int; sm numeric;
begin
  if s is null or jsonb_typeof(s) <> 'array' or jsonb_array_length(s) = 0 then return null; end if;
  n := jsonb_array_length(s);
  if n > 12 then raise exception 'An invoice can be split into 12 parts at most.'; end if;
  select count(*) into bad from jsonb_array_elements(s) x
   where coalesce(trim(x->>'heading'), '') = '' or coalesce((x->>'amount')::numeric, 0) <= 0 or length(coalesce(x->>'schedule', '')) > 60;
  if bad > 0 then raise exception 'Every part of the split needs a budget heading and an amount above £0.'; end if;
  select round(sum((x->>'amount')::numeric), 2) into sm from jsonb_array_elements(s) x;
  if sm <> round(total, 2) then raise exception 'The split adds up to £% but the invoice is £%. Make them match.', sm, round(total, 2); end if;
  -- the heading kept on the invoice itself is its largest part
  return (select x->>'heading' from jsonb_array_elements(s) x order by (x->>'amount')::numeric desc limit 1);
end $$;

-- Retrospective orders: the work is already done, so an expired insurance is recorded rather than blocking the order.
create or replace function public.po_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare ins date; total numeric; bad int;
begin
  if jsonb_typeof(new.lines) = 'array' and jsonb_array_length(new.lines) > 0 then
    select count(*) into bad from jsonb_array_elements(new.lines) l
      where coalesce(trim(l->>'d'), '') = '' or (l->>'qty')::numeric <= 0 or (l->>'price')::numeric < 0;
    if bad > 0 then raise exception 'Every line needs a description, a quantity above 0 and a price.'; end if;
    select round(sum((l->>'qty')::numeric * (l->>'price')::numeric), 2) into total from jsonb_array_elements(new.lines) l;
    if total <= 0 then raise exception 'The order total must be above £0.'; end if;
    if tg_op = 'INSERT' or new.lines is distinct from old.lines then new.amount := total; end if;
  end if;
  if tg_op = 'INSERT' then
    select insurance_expiry into ins from public.contractors where id = new.contractor_id;
    if ins is not null and ins < current_date and not new.retro then raise exception 'This contractor''s insurance expired on %. Update it before raising an order.', ins; end if;
    if new.retro and coalesce(trim(new.retro_inv), '') = '' then raise exception 'A retrospective order must name the invoice it covers.'; end if;
    new.status := case when new.amount <= public.approval_limit() then 'Issued' else 'Awaiting approval' end;
    new.raised_by := coalesce(auth.uid(), new.raised_by);
    if new.status = 'Issued' then new.decided_by := new.raised_by; new.decided_at := now(); end if;
    if new.ref is null then new.ref := nextval('public.works_order_no')::text; end if;
    return new;
  end if;
  if new.retro is distinct from old.retro or new.retro_inv is distinct from old.retro_inv then raise exception 'Whether an order was raised retrospectively cannot be changed.'; end if;
  if new.amount <> old.amount and old.status <> 'Awaiting approval' then raise exception 'An issued order cannot change its amount. Cancel it and raise a new one.'; end if;
  if old.status = 'Awaiting approval' and new.status in ('Issued','Rejected') then
    if not public.is_top() then raise exception 'Only the CEO or a senior manager can decide orders over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;

create or replace function public.invoice_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare top_heading text; changed text[] := '{}'; p record; po_status text;
begin
  if tg_op = 'INSERT' then
    if new.date > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
    if new.po_id is null then raise exception 'Every invoice must be against a works order. If there was none, raise one retrospectively from the invoice.'; end if;
    top_heading := public.check_splits(new.splits, new.amount);
    if top_heading is not null then new.heading := top_heading; else new.splits := null; end if;
    new.status := 'Awaiting approval'; new.requested_by := coalesce(auth.uid(), new.requested_by);
    new.amended_by := null; new.amended_at := null; new.amend_note := null; new.amend_log := '[]'::jsonb;
    if new.amount > public.approval_limit() and (new.approver_id is null or not exists
      (select 1 from public.profiles pr where pr.id = new.approver_id and pr.role in ('ceo','senior','admin'))) then
      raise exception 'Invoices over £5,000 need a named approver: the CEO or a senior manager.';
    end if;
    update public.purchase_orders set status = 'Invoiced' where id = new.po_id and status = 'Issued';
    return new;
  end if;

  if new.amend_log is distinct from old.amend_log then raise exception 'The amendment record cannot be edited.'; end if;
  if new.supplier is distinct from old.supplier then changed := array_append(changed, 'supplier'); end if;
  if new.contractor_id is distinct from old.contractor_id then changed := array_append(changed, 'contractor'); end if;
  if new.inv_no is distinct from old.inv_no then changed := array_append(changed, 'invoice number'); end if;
  if new.date is distinct from old.date then changed := array_append(changed, 'invoice date'); end if;
  if new.description is distinct from old.description then changed := array_append(changed, 'description'); end if;
  if new.amount is distinct from old.amount then changed := array_append(changed, 'amount'); end if;
  if new.heading is distinct from old.heading then changed := array_append(changed, 'heading'); end if;
  if new.splits is distinct from old.splits then changed := array_append(changed, 'split'); end if;
  if new.po_id is distinct from old.po_id then changed := array_append(changed, 'works order'); end if;
  if new.approver_id is distinct from old.approver_id then changed := array_append(changed, 'approver'); end if;

  if array_length(changed, 1) > 0 then
    if old.status <> 'Awaiting approval' then raise exception 'Only invoices waiting for approval can be amended. This one is %.', lower(old.status); end if;
    if new.status <> old.status then raise exception 'Amend the invoice first, then approve or reject it.'; end if;
    if coalesce(trim(new.amend_note), '') = '' then raise exception 'Say why the invoice is being amended.'; end if;
    if new.date > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
    if new.po_id is null then raise exception 'Every invoice must be against a works order.'; end if;
    if new.amount <= 0 then raise exception 'The amount must be above £0.'; end if;
    top_heading := public.check_splits(new.splits, new.amount);
    if top_heading is not null then new.heading := top_heading; else new.splits := null; end if;
    if new.amount > public.approval_limit() and (new.approver_id is null or not exists
      (select 1 from public.profiles pr where pr.id = new.approver_id and pr.role in ('ceo','senior','admin'))) then
      raise exception 'Over £5,000 it needs a named approver: the CEO or a senior manager.';
    end if;
    new.amended_by := auth.uid(); new.amended_at := now();
    new.amend_log := old.amend_log || jsonb_build_array(jsonb_build_object('at', now(), 'by', auth.uid(), 'note', trim(new.amend_note), 'changed', to_jsonb(changed),
      'before', jsonb_build_object('supplier', old.supplier, 'inv_no', old.inv_no, 'date', old.date, 'amount', old.amount, 'heading', old.heading, 'splits', old.splits, 'po_id', old.po_id, 'description', old.description)));
    if new.po_id is distinct from old.po_id then update public.purchase_orders set status = 'Invoiced' where id = new.po_id and status = 'Issued'; end if;
  elsif new.amend_note is distinct from old.amend_note or new.amended_by is distinct from old.amended_by or new.amended_at is distinct from old.amended_at then
    raise exception 'The amendment details are set by the database.';
  end if;

  if old.status = 'Awaiting approval' and new.status in ('Approved','Rejected') then
    if old.amount > public.approval_limit() and not public.is_top() then raise exception 'Only the CEO or a senior manager can decide invoices over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    if new.status = 'Approved' then
      if new.po_id is null then raise exception 'This invoice has no works order. Amend it and link one, or raise one retrospectively, before approving.'; end if;
      select status into po_status from public.purchase_orders where id = new.po_id;
      if po_status = 'Awaiting approval' then raise exception 'Its works order is still waiting for approval. Decide the order first.'; end if;
      if po_status in ('Rejected','Cancelled') then raise exception 'Its works order was %. Link a valid order before approving.', lower(po_status); end if;
    end if;
    new.decided_by := auth.uid(); new.decided_at := now();
    if new.status = 'Approved' then
      perform public.add_invoice_to_budget(new);   -- each part on its own schedule's line (V14.4, schedules migration)
    end if;
  end if;
  if new.status = 'Paid' and old.status <> 'Paid' then
    if old.status <> 'Approved' then raise exception 'Only approved invoices can be paid.'; end if;
    if new.paid_on is null then new.paid_on := current_date; end if;
    if new.paid_on > current_date then raise exception 'The paid date cannot be in the future.'; end if;
  end if;
  return new;
end $$;

/* Leaseholders see each part of a split invoice under its own heading and schedule. */
drop function if exists public.building_spend(uuid);
create or replace function public.building_spend(b uuid)
returns table (heading text, supplier text, description text, amount numeric, date date, schedule text)
language sql stable security definer set search_path = public as $$
  select coalesce(x->>'heading', i.heading), i.supplier, i.description, coalesce((x->>'amount')::numeric, i.amount), i.date, nullif(trim(coalesce(x->>'schedule', '')), '')
    from public.invoices i left join lateral jsonb_array_elements(case when jsonb_typeof(i.splits) = 'array' then i.splits else '[]'::jsonb end) x on true
   where i.building_id = b and i.status in ('Approved','Paid') and i.date > public.year_end_of(current_date) - interval '1 year'
     and public.my_role() = 'leaseholder' and public.can_see_building(b)
   order by i.date desc $$;
grant execute on function public.building_spend(uuid) to authenticated;
grant execute on function public.invoice_parts(public.invoices) to authenticated;


-- ===== 20261210000015_contractor_portal.sql =====
-- V14.3: contractor records for JFM staff and the contractor's own account.
-- Staff keep each contractor's details, insurance, health and safety, certificates and workers, and message them.
-- A contractor signs in to see only their own works orders, post progress, upload their invoice (which closes the order
-- and goes to Invoice approvals), keep their workers list and message JFM. They never see any other contractor or building data.
-- Works orders also carry a service charge schedule.

alter table public.profiles add column if not exists contractor_id uuid references public.contractors (id);
alter table public.contractors add column if not exists details jsonb not null default '{}'::jsonb;
alter table public.contractors add column if not exists workers jsonb not null default '[]'::jsonb;
alter table public.purchase_orders add column if not exists schedule text check (schedule is null or length(schedule) <= 60);
alter table public.purchase_orders add column if not exists cx_sent timestamptz;
alter table public.purchase_orders add column if not exists cx_status text;
alter table public.purchase_orders add column if not exists cx_pct int check (cx_pct is null or cx_pct between 0 and 100);
alter table public.purchase_orders add column if not exists cx_updates jsonb not null default '[]'::jsonb;
alter table public.purchase_orders add column if not exists cx_closed timestamptz;
alter table public.invoices add column if not exists file_name text;
alter table public.invoices add column if not exists file_path text;
alter table public.invoices add column if not exists from_contractor boolean not null default false;

create table if not exists public.cx_msgs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  contractor_id uuid not null references public.contractors (id) on delete cascade,
  from_id uuid references public.profiles (id),
  from_name text not null,
  side text not null check (side in ('jfm','contractor')),
  body text not null check (length(body) between 1 and 2000),
  at timestamptz not null default now()
);
create index if not exists cx_msgs_con_idx on public.cx_msgs (contractor_id, at);
alter table public.cx_msgs enable row level security;

-- Contractors are not staff, and see no building.
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select role::text not in ('leaseholder','tenant','contractor') from public.profiles where id = auth.uid()), false) $$;
create or replace function public.my_contractor() returns uuid language sql stable security definer set search_path = public as
$$ select contractor_id from public.profiles where id = auth.uid() and role::text = 'contractor' $$;

drop policy if exists contractors_self on public.contractors;
create policy contractors_self on public.contractors for select to authenticated using (id = public.my_contractor());
drop policy if exists po_contractor on public.purchase_orders;
create policy po_contractor on public.purchase_orders for select to authenticated using (contractor_id = public.my_contractor() and (cx_sent is not null or status in ('Issued','Invoiced')));
drop policy if exists invoices_contractor on public.invoices;
create policy invoices_contractor on public.invoices for select to authenticated using (contractor_id = public.my_contractor() and from_contractor);
drop policy if exists cx_msgs_read on public.cx_msgs;
create policy cx_msgs_read on public.cx_msgs for select to authenticated using ((public.is_staff() and org_id = public.my_org()) or contractor_id = public.my_contractor());
grant select on public.cx_msgs to authenticated;

-- Issuing an order shows it in the contractor's account straight away and tells them.
create or replace function public.cx_on_issue() returns trigger language plpgsql security definer set search_path = public as $$
declare b text;
begin
  if new.status = 'Issued' and new.cx_sent is null and not new.retro then
    new.cx_sent := now(); new.cx_status := coalesce(new.cx_status, 'New');
    new.cx_updates := coalesce(new.cx_updates, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'by', 'JFM', 'status', 'New', 'note', 'Works order issued to you'));
    select name into b from public.buildings where id = new.building_id;
    insert into public.notifications (org_id, to_id, body)
      select p.org_id, p.id, format('New works order %s at %s: %s. %s + VAT%s.', new.ref, coalesce(b, 'a building'), new.scope, to_char(new.amount, 'FM£999,999,990.00'),
        case when new.needed_by is not null then ', needed by ' || to_char(new.needed_by, 'FMDD Mon YYYY') else '' end)
        from public.profiles p where p.contractor_id = new.contractor_id and p.role::text = 'contractor';
  end if;
  return new;
end $$;
drop trigger if exists zz_cx_on_issue on public.purchase_orders;
create trigger zz_cx_on_issue before insert or update on public.purchase_orders for each row execute function public.cx_on_issue();

-- Tell JFM: the building lead, staff on the building, the CEO and senior managers.
create or replace function public.cx_tell_staff(b uuid, msg text) returns void language sql security definer set search_path = public as $$
  insert into public.notifications (org_id, to_id, body)
  select distinct p.org_id, p.id, msg from public.profiles p
   where p.org_id = public.my_org() and p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
     and (p.role::text in ('ceo','senior') or p.id = (select lead_id from public.buildings where id = b)
          or p.id in (select profile_id from public.building_staff where building_id = b)) $$;

/* The contractor's own account in one read. */
create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) from public.contractors x where x.id = c),
    'me', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, '')) order by o.created_at desc)
       from public.purchase_orders o join public.buildings b on b.id = o.building_id where o.contractor_id = c and (o.cx_sent is not null or o.status in ('Issued','Invoiced'))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(v)) from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 30) n), '[]'::jsonb));
end $$;

create or replace function public.cx_seen() returns void language sql security definer set search_path = public as $$
  update public.notifications set read_at = now() where to_id = auth.uid() and read_at is null $$;

create or replace function public.cx_progress(po uuid, st text, note text, pct int) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); o public.purchase_orders; cn text; me text;
begin
  select * into o from public.purchase_orders where id = po and contractor_id = c;
  if not found then raise exception 'Works order not found.'; end if;
  if o.status <> 'Issued' then raise exception 'This works order is closed.'; end if;
  if st not in ('Accepted','Scheduled','On site','In progress','Waiting for parts','Completed') then raise exception 'Choose a status.'; end if;
  select name into cn from public.contractors where id = c; select short_name into me from public.profiles where id = auth.uid();
  update public.purchase_orders set cx_status = st, cx_pct = greatest(0, least(100, coalesce(pct, 0))),
    cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', me || ', ' || cn, 'status', st, 'note', left(trim(coalesce(note, '')), 500), 'pct', greatest(0, least(100, coalesce(pct, 0)))))
   where id = po returning * into o;
  perform public.cx_tell_staff(o.building_id, format('%s updated works order %s: %s%s', cn, o.ref, st, case when coalesce(trim(note), '') <> '' then ' · ' || left(trim(note), 80) else '' end));
  return to_jsonb(o);
end $$;

-- The contractor's invoice: always against their own open order, closes the order, and waits in Invoice approvals.
create or replace function public.cx_invoice(po uuid, no text, d date, amt numeric, note text, fname text, fpath text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); o public.purchase_orders; cn text; me text; v public.invoices; ceo uuid;
begin
  select * into o from public.purchase_orders where id = po and contractor_id = c;
  if not found then raise exception 'Works order not found.'; end if;
  if o.status <> 'Issued' then raise exception 'This works order is closed.'; end if;
  if coalesce(trim(no), '') = '' then raise exception 'Enter your invoice number.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter the invoice amount.'; end if;
  if d is null or d > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
  if coalesce(trim(fname), '') = '' then raise exception 'Attach the invoice as a PDF.'; end if;
  select name into cn from public.contractors where id = c; select short_name into me from public.profiles where id = auth.uid();
  select id into ceo from public.profiles where org_id = o.org_id and role = 'ceo' limit 1;
  insert into public.invoices (org_id, building_id, supplier, contractor_id, po_id, heading, splits, description, amount, date, inv_no, approver_id, file_name, file_path, from_contractor)
  values (o.org_id, o.building_id, cn, c, o.id, o.heading,
    case when o.schedule is not null then jsonb_build_array(jsonb_build_object('heading', o.heading, 'schedule', o.schedule, 'amount', round(amt, 2))) end,
    coalesce(nullif(left(trim(coalesce(note, '')), 200), ''), 'Uploaded by ' || cn || ' from their contractor account'), round(amt, 2), d, trim(no),
    case when amt > public.approval_limit() then ceo end, trim(fname), fpath, true)
  returning * into v;
  update public.purchase_orders set status = 'Invoiced', cx_status = 'Completed', cx_pct = 100, cx_closed = now(),
    cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', me || ', ' || cn, 'status', 'Completed', 'note', 'Job complete. Invoice ' || trim(no) || ' uploaded, works order closed.', 'pct', 100))
   where id = po;
  perform public.cx_tell_staff(o.building_id, format('%s finished works order %s and uploaded invoice %s. It is waiting in Invoice approvals.', cn, o.ref, trim(no)));
  return to_jsonb(v);
end $$;

create or replace function public.cx_msg(body text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); cn text; me text; m public.cx_msgs;
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  if coalesce(trim(body), '') = '' then raise exception 'Write a message.'; end if;
  select name into cn from public.contractors where id = c; select short_name into me from public.profiles where id = auth.uid();
  insert into public.cx_msgs (org_id, contractor_id, from_id, from_name, side, body) values (public.my_org(), c, auth.uid(), me || ', ' || cn, 'contractor', left(trim(body), 2000)) returning * into m;
  perform public.cx_tell_staff(null, format('Message from %s: %s', cn, left(trim(body), 90)));
  return to_jsonb(m);
end $$;

create or replace function public.cx_staff_msg(cid uuid, body text) returns jsonb language plpgsql security definer set search_path = public as $$
declare me text; m public.cx_msgs;
begin
  if not public.is_staff() then raise exception 'Only JFM staff can do this.'; end if;
  if not exists (select 1 from public.contractors where id = cid and org_id = public.my_org()) then raise exception 'Contractor not found.'; end if;
  if coalesce(trim(body), '') = '' then raise exception 'Write a message.'; end if;
  select short_name into me from public.profiles where id = auth.uid();
  insert into public.cx_msgs (org_id, contractor_id, from_id, from_name, side, body) values (public.my_org(), cid, auth.uid(), me || ' (JFM)', 'jfm', left(trim(body), 2000)) returning * into m;
  insert into public.notifications (org_id, to_id, body) select org_id, id, format('Message from %s at JFM: %s', me, left(trim(body), 90)) from public.profiles where contractor_id = cid and role::text = 'contractor';
  return to_jsonb(m);
end $$;

create or replace function public.cx_workers(list jsonb, contact jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); r public.contractors;
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  update public.contractors set
    workers = coalesce((select jsonb_agg(jsonb_build_object('name', left(trim(w->>'name'), 80), 'role', left(trim(coalesce(w->>'role', '')), 60), 'phone', left(trim(coalesce(w->>'phone', '')), 30),
      'card', left(trim(coalesce(w->>'card', '')), 40), 'card_expiry', nullif(w->>'card_expiry', ''))) from jsonb_array_elements(coalesce(list, '[]'::jsonb)) w where coalesce(trim(w->>'name'), '') <> ''), '[]'::jsonb),
    phone = case when contact ? 'phone' then left(trim(contact->>'phone'), 30) else phone end,
    email = case when contact ? 'email' then left(trim(contact->>'email'), 120) else email end,
    details = case when contact ? 'contact' then details || jsonb_build_object('contact', left(trim(contact->>'contact'), 80)) else details end
   where id = c returning * into r;
  return to_jsonb(r);
end $$;

/* Everything about contractors for JFM staff in one read. Usernames are the sign in names. */
create or replace function public.cx_all() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Only JFM staff can do this.'; end if;
  return jsonb_build_object(
    'cons', coalesce((select jsonb_agg(to_jsonb(c) order by c.name) from public.contractors c where c.org_id = public.my_org()), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(to_jsonb(p)) from public.profiles p where p.org_id = public.my_org() and p.role::text = 'contractor'), '[]'::jsonb),
    'logins', coalesce((select jsonb_agg(jsonb_build_array(split_part(coalesce(p.email, ''), '@', 1), p.id)) from public.profiles p where p.org_id = public.my_org() and p.role::text = 'contractor'), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name)) from public.purchase_orders o join public.buildings b on b.id = o.building_id where public.can_see_building(o.building_id)), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(v)) from public.invoices v where v.contractor_id is not null and public.can_see_building(v.building_id)), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.org_id = public.my_org()), '[]'::jsonb));
end $$;

grant execute on function public.my_contractor(), public.cx_portal(), public.cx_seen(), public.cx_progress(uuid, text, text, int), public.cx_invoice(uuid, text, date, numeric, text, text, text),
  public.cx_msg(text), public.cx_staff_msg(uuid, text), public.cx_workers(jsonb, jsonb), public.cx_all() to authenticated;
revoke execute on function public.cx_tell_staff(uuid, text) from public, anon, authenticated;

do $$ begin
  execute 'drop trigger if exists fill_org on public.cx_msgs';
  execute 'create trigger fill_org before insert on public.cx_msgs for each row execute function public.fill_org()';
  begin alter publication supabase_realtime add table public.cx_msgs; exception when others then null; end;
end $$;

-- Contractors upload their invoice PDF to their own folder; staff can read them.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('v14-contractor-invoices', 'v14-contractor-invoices', false) on conflict (id) do nothing;
    execute $p$drop policy if exists cx_inv_upload on storage.objects$p$;
    execute $p$create policy cx_inv_upload on storage.objects for insert to authenticated with check (bucket_id = 'v14-contractor-invoices' and (storage.foldername(name))[1] = public.my_contractor()::text)$p$;
    execute $p$drop policy if exists cx_inv_read on storage.objects$p$;
    execute $p$create policy cx_inv_read on storage.objects for select to authenticated using (bucket_id = 'v14-contractor-invoices' and (public.is_staff() or (storage.foldername(name))[1] = public.my_contractor()::text))$p$;
  end if;
end $$;


-- ===== 20261211000016_schedules.sql =====
-- V14.4: service charge schedules, apportionments and unique unit codes (from Kadri's notes, 11 Dec 2026).
-- A building (or a whole development, such as Battersea Reach with 65 schedules and 1,400 units) has numbered schedules.
-- Each schedule has its own budget headings with expense codes, including its reserve fund contribution.
-- Each flat pays a percentage of every schedule it contributes to. The leaseholder sees exactly which schedules,
-- the percentage and the amount. Every flat has a unit code that is unique across the whole company.

-- Unit codes ------------------------------------------------------------------------------------------------------
alter table public.buildings add column if not exists code text check (code is null or code ~ '^[A-Z0-9]{2,8}$');
alter table public.units add column if not exists unit_code text check (unit_code is null or length(unit_code) between 1 and 40);
alter table public.units add column if not exists unit_type text check (unit_type is null or length(unit_type) <= 60);
alter table public.units add column if not exists area_sqft numeric(10,2);

update public.buildings b set code = upper(left(regexp_replace(b.name, '[^A-Za-z]', '', 'g'), 3)) where b.code is null;
-- keep building codes unique within the company
do $$ declare r record; n int;
begin
  for r in select id, org_id, code from public.buildings order by created_at nulls last, id loop
    n := 1;
    while exists (select 1 from public.buildings x where x.org_id = r.org_id and x.code = (select code from public.buildings where id = r.id) and x.id <> r.id) loop
      n := n + 1; update public.buildings set code = left(r.code, 3) || n where id = r.id;
    end loop;
  end loop;
end $$;
create unique index if not exists buildings_code_once on public.buildings (org_id, code);

-- a new building gets a short code from its name (SAF, SPL, BAT…), numbered if the letters are taken
create or replace function public.building_code_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare base text; n int := 1;
begin
  if new.code is null or trim(new.code) = '' then
    base := upper(left(regexp_replace(coalesce(new.name, 'JFM'), '[^A-Za-z]', '', 'g') || 'XXX', 3)); new.code := base;
    while exists (select 1 from public.buildings x where x.org_id = new.org_id and x.code = new.code and x.id <> new.id) loop n := n + 1; new.code := base || n; end loop;
  end if;
  new.code := upper(new.code);
  return new;
end $$;
drop trigger if exists zb_building_code on public.buildings;
create trigger zb_building_code before insert or update of code on public.buildings for each row execute function public.building_code_rules();

create or replace function public.next_unit_code(b uuid, u text) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select code from public.buildings where id = b), 'JFM') || '-' ||
         case when u ~ '^[0-9]+$' then lpad(u, 4, '0') else upper(regexp_replace(u, '[^A-Za-z0-9]+', '', 'g')) end $$;
update public.units set unit_code = public.next_unit_code(building_id, unit) where unit_code is null;
create unique index if not exists units_code_once on public.units (org_id, lower(unit_code));

create or replace function public.unit_code_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.unit_code is null or trim(new.unit_code) = '' then new.unit_code := public.next_unit_code(new.building_id, new.unit); end if;
  new.unit_code := upper(trim(new.unit_code));
  if exists (select 1 from public.units x where x.org_id = new.org_id and lower(x.unit_code) = lower(new.unit_code) and x.id <> new.id) then
    raise exception 'Unit code % is already used by another flat. Every flat needs its own code.', new.unit_code;
  end if;
  return new;
end $$;
drop trigger if exists unit_code_rules on public.units;
create trigger unit_code_rules before insert or update of unit_code, unit on public.units for each row execute function public.unit_code_rules();

-- Schedules ---------------------------------------------------------------------------------------------------------
create table if not exists public.schedules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  no int not null check (no between 1 and 200),
  name text not null check (length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (building_id, no)
);
alter table public.schedules enable row level security;

alter table public.budget_lines add column if not exists schedule_id uuid references public.schedules (id) on delete cascade;
alter table public.budget_lines add column if not exists code text check (code is null or length(code) <= 20);
alter table public.budget_lines add column if not exists grp text check (grp is null or length(grp) <= 60);
alter table public.budget_lines add column if not exists reserve boolean not null default false;
alter table public.budget_lines drop constraint if exists budget_lines_building_id_year_end_heading_key;
create unique index if not exists budget_lines_once on public.budget_lines (building_id, year_end, coalesce(schedule_id, '00000000-0000-0000-0000-000000000000'::uuid), heading);

create table if not exists public.apportionments (
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  pct numeric(12,8) not null check (pct > 0 and pct <= 100),
  primary key (unit_id, schedule_id)
);
create index if not exists apportionments_building_idx on public.apportionments (building_id, schedule_id);
alter table public.apportionments enable row level security;

drop policy if exists schedules_read on public.schedules;
create policy schedules_read on public.schedules for select to authenticated using (public.can_see_building(building_id));
drop policy if exists schedules_write on public.schedules;
create policy schedules_write on public.schedules for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id));
-- Staff see every flat's share; a leaseholder sees only their own flat's. Tenants never see money.
drop policy if exists apportionments_read on public.apportionments;
create policy apportionments_read on public.apportionments for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id))
  or (public.my_role() = 'leaseholder' and unit_id = (select unit_id from public.profiles where id = auth.uid())));
drop policy if exists apportionments_write on public.apportionments;
create policy apportionments_write on public.apportionments for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id));
grant select, insert, update, delete on public.schedules, public.apportionments to authenticated;

do $$ begin
  execute 'drop trigger if exists fill_org on public.schedules';
  execute 'create trigger fill_org before insert on public.schedules for each row execute function public.fill_org()';
  execute 'drop trigger if exists fill_org on public.apportionments';
  execute 'create trigger fill_org before insert on public.apportionments for each row execute function public.fill_org()';
  execute 'drop trigger if exists log_activity on public.schedules';
  execute 'create trigger log_activity after insert or update or delete on public.schedules for each row execute function public.log_activity()';
end $$;

-- Which budget line an invoice part counts against: the same heading in the named schedule, or with no schedule
-- named, the first schedule that has that heading.
create or replace function public.budget_line_for(b uuid, ye date, h text, sched text) returns uuid language sql stable security definer set search_path = public as $$
  select l.id from public.budget_lines l left join public.schedules s on s.id = l.schedule_id
   where l.building_id = b and l.year_end = ye and l.heading = h
   order by (sched is not null and s.name = sched) desc, (l.schedule_id is null) desc, s.no nulls first limit 1 $$;

-- Approving an invoice adds each part to its own schedule's line (redefines the approval step of invoice_rules).
create or replace function public.add_invoice_to_budget(v public.invoices) returns void language plpgsql security definer set search_path = public as $$
declare p record; lid uuid;
begin
  for p in select x.heading, x.schedule, sum(x.amount) amount from public.invoice_parts(v) x group by x.heading, x.schedule loop
    lid := public.budget_line_for(v.building_id, public.year_end_of(v.date), p.heading, p.schedule);
    if lid is not null then update public.budget_lines set actual = actual + p.amount where id = lid; end if;
  end loop;
end $$;

-- A flat's share of every schedule it pays towards, for one year.
drop function if exists public.unit_charge(uuid, date);
create or replace function public.unit_charge(u uuid, ye date)
returns table (schedule_id uuid, no int, name text, pct numeric, budget numeric, reserve numeric, share numeric)
language sql stable security definer set search_path = public as $$
  select s.id, s.no, s.name, a.pct,
         coalesce((select sum(l.budget) from public.budget_lines l where l.schedule_id = s.id and l.year_end = ye), 0),
         coalesce((select sum(l.budget) from public.budget_lines l where l.schedule_id = s.id and l.year_end = ye and l.reserve), 0),
         round(coalesce((select sum(l.budget) from public.budget_lines l where l.schedule_id = s.id and l.year_end = ye), 0) * a.pct / 100, 2)
    from public.apportionments a join public.schedules s on s.id = a.schedule_id join public.units un on un.id = a.unit_id
   where a.unit_id = u
     and ((public.is_staff() and public.can_see_building(un.building_id))
          or (public.my_role() = 'leaseholder' and u = (select unit_id from public.profiles where id = auth.uid())))
   order by s.no $$;
grant execute on function public.unit_charge(uuid, date) to authenticated;

/* Sets up a year's schedules, budget and apportionments in one step, from the budget upload.
   sched: [{no, name}], lines: [{no, heading, code, grp, budget, reserve}], apps: [{unit_code, no, pct}],
   new_units: [{unit_code, unit, unit_type, area_sqft}] are created first when asked. Actual spend already recorded is kept.
   Nothing changes unless every row is valid. */
create or replace function public.import_budget(b uuid, ye date, sched jsonb, lines jsonb, apps jsonb, new_units jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s jsonb; sid uuid; l jsonb; a jsonb; uid uuid; n_l int := 0; n_a int := 0; n_u int := 0; o uuid; old_actual numeric; keep jsonb;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change its budget.'; end if;
  select org_id into o from public.buildings where id = b;
  if jsonb_array_length(coalesce(sched, '[]')) = 0 then raise exception 'The upload has no schedules.'; end if;
  if jsonb_array_length(coalesce(sched, '[]')) > 200 then raise exception 'A building can have 200 schedules at most.'; end if;

  for a in select * from jsonb_array_elements(coalesce(new_units, '[]')) loop
    insert into public.units (org_id, building_id, unit, unit_code, unit_type, area_sqft)
    values (o, b, left(coalesce(nullif(trim(a->>'unit'), ''), a->>'unit_code'), 80), a->>'unit_code', left(a->>'unit_type', 60), nullif(a->>'area_sqft', '')::numeric);
    n_u := n_u + 1;
  end loop;

  -- actual spend so far this year, by schedule number and heading, so it survives the new budget
  select coalesce(jsonb_object_agg(coalesce(sc.no::text, '0') || '|' || l2.heading, l2.actual), '{}'::jsonb) into keep
    from public.budget_lines l2 left join public.schedules sc on sc.id = l2.schedule_id where l2.building_id = b and l2.year_end = ye;
  delete from public.budget_lines where building_id = b and year_end = ye;
  delete from public.apportionments where building_id = b;

  for s in select * from jsonb_array_elements(sched) loop
    insert into public.schedules (org_id, building_id, no, name) values (o, b, (s->>'no')::int, left(trim(s->>'name'), 80))
    on conflict (building_id, no) do update set name = excluded.name returning id into sid;
  end loop;
  delete from public.schedules where building_id = b and no not in (select (x->>'no')::int from jsonb_array_elements(sched) x)
    and not exists (select 1 from public.budget_lines l3 where l3.schedule_id = schedules.id);

  for l in select * from jsonb_array_elements(coalesce(lines, '[]')) loop
    select id into sid from public.schedules where building_id = b and no = (l->>'no')::int;
    if sid is null then raise exception 'Budget line "%" is for schedule %, which is not in the upload.', l->>'heading', l->>'no'; end if;
    old_actual := coalesce((keep->>((l->>'no') || '|' || (l->>'heading')))::numeric, 0);
    insert into public.budget_lines (org_id, building_id, year_end, schedule_id, heading, code, grp, budget, actual, reserve)
    values (o, b, ye, sid, left(trim(l->>'heading'), 120), nullif(left(trim(coalesce(l->>'code', '')), 20), ''), nullif(left(trim(coalesce(l->>'grp', '')), 60), ''),
            round(coalesce((l->>'budget')::numeric, 0), 2), old_actual, coalesce((l->>'reserve')::boolean, false))
    on conflict (building_id, year_end, coalesce(schedule_id, '00000000-0000-0000-0000-000000000000'::uuid), heading)
    do update set budget = public.budget_lines.budget + excluded.budget;
    n_l := n_l + 1;
  end loop;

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
    format('Budget and apportionments set up for the year ending %s: %s schedules, %s budget lines, %s flat shares%s', to_char(ye, 'FMDD Mon YYYY'), jsonb_array_length(sched), n_l, n_a,
      case when n_u > 0 then format(', %s flats added', n_u) else '' end)));
  return jsonb_build_object('schedules', jsonb_array_length(sched), 'lines', n_l, 'apportionments', n_a, 'units', n_u);
end $$;
grant execute on function public.import_budget(uuid, date, jsonb, jsonb, jsonb, jsonb) to authenticated;


-- ===== 20261211000017_lease_schedules.sql =====
-- V14.5: a flat's lease schedules as MyBlockman shows them (from Kadri's screenshot, 11 Dec 2026).
-- For every schedule a flat belongs to: the method (a percentage, a fixed amount or an equal share), how often it is
-- charged (yearly, half yearly or quarterly), and whether it is charged at all ("Unit not charged" is kept and shown).
-- The yearly charge is split into Q1 to Q4 of the service charge year.

alter table public.apportionments drop constraint if exists apportionments_pct_check;
alter table public.apportionments add constraint apportionments_pct_check check (pct >= 0 and pct <= 100);
alter table public.apportionments add column if not exists method text not null default 'Percentage' check (method in ('Percentage','Fixed','Equal'));
alter table public.apportionments add column if not exists fixed numeric(12,2) check (fixed is null or fixed >= 0);
alter table public.apportionments add column if not exists frequency text not null default 'Quarterly' check (frequency in ('Yearly','Half yearly','Quarterly'));
alter table public.apportionments add column if not exists charged boolean not null default true;

/* A flat's lease schedules for one year: method, frequency, whether charged, the lease text, the yearly charge and Q1 to Q4. */
drop function if exists public.unit_charge(uuid, date);
create or replace function public.unit_charge(u uuid, ye date)
returns table (schedule_id uuid, no int, name text, method text, frequency text, charged boolean, pct numeric, fixed numeric,
               budget numeric, reserve numeric, share numeric, q1 numeric, q2 numeric, q3 numeric, q4 numeric)
language plpgsql stable security definer set search_path = public as $$
declare r record; bud numeric; res numeric; sh numeric; n int; q numeric;
begin
  if not exists (select 1 from public.units un where un.id = u and ((public.is_staff() and public.can_see_building(un.building_id))
       or (public.my_role() = 'leaseholder' and u = (select unit_id from public.profiles where id = auth.uid())))) then return; end if;
  for r in select a.*, s.no s_no, s.name s_name from public.apportionments a join public.schedules s on s.id = a.schedule_id where a.unit_id = u order by s.no loop
    select coalesce(sum(l.budget), 0), coalesce(sum(l.budget) filter (where l.reserve), 0) into bud, res from public.budget_lines l where l.schedule_id = r.schedule_id and l.year_end = ye;
    if not r.charged then sh := 0;
    elsif r.method = 'Fixed' then sh := coalesce(r.fixed, 0);
    elsif r.method = 'Equal' then select count(*) into n from public.apportionments x where x.schedule_id = r.schedule_id and x.charged and x.method = 'Equal'; sh := round(bud / greatest(n, 1), 2);
    else sh := round(bud * r.pct / 100, 2); end if;
    schedule_id := r.schedule_id; no := r.s_no; name := r.s_name; method := r.method; frequency := r.frequency; charged := r.charged; pct := r.pct; fixed := r.fixed;
    budget := bud; reserve := res; share := sh;
    if r.frequency = 'Yearly' then q1 := sh; q2 := 0; q3 := 0; q4 := 0;
    elsif r.frequency = 'Half yearly' then q1 := round(sh / 2, 2); q2 := 0; q3 := sh - round(sh / 2, 2); q4 := 0;
    else q := round(sh / 4, 2); q1 := q; q2 := q; q3 := q; q4 := sh - 3 * q; end if;
    return next;
  end loop;
end $$;
grant execute on function public.unit_charge(uuid, date) to authenticated;

/* Staff set a flat's lease schedules in one step ("Edit unit lease schedules"). rows: [{schedule_id, method, pct, fixed, frequency, charged}].
   A schedule left out is removed from the flat. Every change is kept in the history. */
create or replace function public.save_unit_schedules(u uuid, rows jsonb) returns int language plpgsql security definer set search_path = public as $$
declare b uuid; o uuid; x jsonb; n int := 0; before jsonb;
begin
  select building_id, org_id into b, o from public.units where id = u;
  if b is null then raise exception 'Flat not found.'; end if;
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change its lease schedules.'; end if;
  select coalesce(jsonb_agg(to_jsonb(a) - 'org_id' - 'building_id'), '[]'::jsonb) into before from public.apportionments a where a.unit_id = u;
  for x in select * from jsonb_array_elements(coalesce(rows, '[]')) loop
    if not exists (select 1 from public.schedules s where s.id = (x->>'schedule_id')::uuid and s.building_id = b) then raise exception 'That schedule is not on this building.'; end if;
    if coalesce(x->>'method', 'Percentage') = 'Percentage' and coalesce((x->>'pct')::numeric, 0) <= 0 and coalesce((x->>'charged')::boolean, true) then raise exception 'Enter the percentage for each schedule that is charged.'; end if;
    if x->>'method' = 'Fixed' and coalesce((x->>'fixed')::numeric, -1) < 0 then raise exception 'Enter the fixed yearly amount.'; end if;
  end loop;
  delete from public.apportionments where unit_id = u and schedule_id not in (select (e->>'schedule_id')::uuid from jsonb_array_elements(coalesce(rows, '[]')) e);
  for x in select * from jsonb_array_elements(coalesce(rows, '[]')) loop
    insert into public.apportionments (org_id, building_id, unit_id, schedule_id, pct, method, fixed, frequency, charged)
    values (o, b, u, (x->>'schedule_id')::uuid, coalesce((x->>'pct')::numeric, 0), coalesce(x->>'method', 'Percentage'), (x->>'fixed')::numeric,
            coalesce(x->>'frequency', 'Quarterly'), coalesce((x->>'charged')::boolean, true))
    on conflict (unit_id, schedule_id) do update set pct = excluded.pct, method = excluded.method, fixed = excluded.fixed, frequency = excluded.frequency, charged = excluded.charged;
    n := n + 1;
  end loop;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'apportionments', u, 'update', auth.uid(), jsonb_build_object('schedules', before),
          jsonb_build_object('schedules', coalesce(rows, '[]'), 'summary', format('Lease schedules updated for %s', (select coalesce(unit_code, unit) from public.units where id = u))));
  return n;
end $$;
grant execute on function public.save_unit_schedules(uuid, jsonb) to authenticated;

-- The budget upload also takes how often each share is charged (default quarterly).
create or replace function public.import_frequency(b uuid, freq text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change its budget.'; end if;
  if freq not in ('Yearly','Half yearly','Quarterly') then raise exception 'Choose yearly, half yearly or quarterly.'; end if;
  update public.apportionments set frequency = freq where building_id = b;
end $$;
grant execute on function public.import_frequency(uuid, text) to authenticated;


-- ===== 20261211000018_year_end.sql =====
-- V14.6: each building has its own service charge year end, set by the terms of its lease (Kadri, 11 Dec 2026).
-- Battersea Reach and Tamesis Place run January to December; others differ. The year always ends on the last day of a month.
-- Budgets, spend, approvals, statements and demands all follow the building's own year.

alter table public.buildings add column if not exists ye_month int not null default 3 check (ye_month between 1 and 12);
update public.buildings set ye_month = case lower(split_part(coalesce(year_end, ''), ' ', 2))
  when 'january' then 1 when 'february' then 2 when 'march' then 3 when 'april' then 4 when 'may' then 5 when 'june' then 6
  when 'july' then 7 when 'august' then 8 when 'september' then 9 when 'october' then 10 when 'november' then 11 when 'december' then 12 else 3 end;

/** The last day of the service charge year that contains date d, for a year ending in month m. */
create or replace function public.year_end_m(d date, m int) returns date language sql immutable as $$
  select (make_date(extract(year from d)::int + case when extract(month from d) > m then 1 else 0 end, m, 1) + interval '1 month - 1 day')::date $$;
/** The same, for a building. */
create or replace function public.year_end_for(b uuid, d date) returns date language sql stable security definer set search_path = public as $$
  select public.year_end_m(d, coalesce((select ye_month from public.buildings where id = b), 3)) $$;
grant execute on function public.year_end_m(date, int), public.year_end_for(uuid, date) to authenticated;

-- Approving an invoice counts it in its building's own year.
create or replace function public.add_invoice_to_budget(v public.invoices) returns void language plpgsql security definer set search_path = public as $$
declare p record; lid uuid;
begin
  for p in select x.heading, x.schedule, sum(x.amount) amount from public.invoice_parts(v) x group by x.heading, x.schedule loop
    lid := public.budget_line_for(v.building_id, public.year_end_for(v.building_id, v.date), p.heading, p.schedule);
    if lid is not null then update public.budget_lines set actual = actual + p.amount where id = lid; end if;
  end loop;
end $$;

-- What a leaseholder sees spent: this service charge year of their own building.
drop function if exists public.building_spend(uuid);
create or replace function public.building_spend(b uuid)
returns table (heading text, supplier text, description text, amount numeric, date date, schedule text)
language sql stable security definer set search_path = public as $$
  select coalesce(x->>'heading', i.heading), i.supplier, i.description, coalesce((x->>'amount')::numeric, i.amount), i.date, nullif(trim(coalesce(x->>'schedule', '')), '')
    from public.invoices i left join lateral jsonb_array_elements(case when jsonb_typeof(i.splits) = 'array' then i.splits else '[]'::jsonb end) x on true
   where i.building_id = b and i.status in ('Approved','Paid') and i.date > public.year_end_for(b, current_date) - interval '1 year'
     and public.my_role() = 'leaseholder' and public.can_see_building(b)
   order by i.date desc $$;

/* Sets a building's year end. Budget years already on the platform move with it: the current year becomes the year
   ending on the new date, and each earlier year the one before. Kept in the history. */
create or replace function public.set_year_end(b uuid, m int) returns date language plpgsql security definer set search_path = public as $$
declare old_m int; o uuid; cur date; r record;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change its year end.'; end if;
  if m is null or m < 1 or m > 12 then raise exception 'Choose the month the service charge year ends.'; end if;
  select ye_month, org_id into old_m, o from public.buildings where id = b;
  if old_m = m then return public.year_end_m(current_date, m); end if;
  cur := public.year_end_m(current_date, m);
  -- relabel each budget year, newest first, so nothing clashes on the way
  create temporary table if not exists _ye_map (old date, new date) on commit drop; delete from _ye_map;
  insert into _ye_map select y, (cur - make_interval(years => (rank() over (order by y desc))::int - 1))::date
    from (select distinct year_end y from public.budget_lines where building_id = b and year_end <= public.year_end_m(current_date, old_m)) t;
  update public.budget_lines l set year_end = l.year_end + interval '400 years' where building_id = b and year_end in (select old from _ye_map);
  update public.budget_lines l set year_end = mp.new from _ye_map mp where l.building_id = b and l.year_end = (mp.old + interval '400 years')::date;
  update public.accounts_versions v set year_end = mp.new from _ye_map mp where v.building_id = b and v.year_end = mp.old;
  update public.buildings set ye_month = m, year_end = to_char(make_date(2000, m, 1) + interval '1 month - 1 day', 'FMDD FMMonth') where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'buildings', b, 'update', auth.uid(), jsonb_build_object('ye_month', old_m),
          jsonb_build_object('ye_month', m, 'summary', format('Service charge year end changed to %s', to_char(cur, 'FMDD FMMonth'))));
  return cur;
end $$;
grant execute on function public.set_year_end(uuid, int) to authenticated;


-- ===== 20261213000019_demands.sql =====
-- JFM Property Platform V15: issuing service charge demands.
-- A demand is issued per flat for one quarter of the building's service charge year, from the flat's lease schedules
-- (the same figures the leaseholder sees in their breakdown). Issuing posts it to the flat's balance; a wrong demand is
-- cancelled with a reason, never deleted, and the balance goes back down. Every run is kept in the history.
-- The law (England): a residential demand must carry the landlord's name and address (LTA 1987 s47), an address for
-- notices (s48) and the prescribed Summary of tenants' rights and obligations (SI 2007/1257). The platform will not issue
-- a residential demand until the building has the first two and the company has entered the summary.

alter table public.buildings add column if not exists landlord_name text;
alter table public.buildings add column if not exists landlord_address text;
alter table public.buildings add column if not exists notices_address text;

alter table public.organisations add column if not exists demand_summary text;
alter table public.organisations add column if not exists demand_summary_by uuid references public.profiles (id);
alter table public.organisations add column if not exists demand_summary_at timestamptz;

-- Residential flats need the summary of rights; commercial units do not.
alter table public.units add column if not exists use text not null default 'Residential';
do $$ begin
  alter table public.units add constraint units_use_check check (use in ('Residential', 'Commercial'));
exception when duplicate_object then null; end $$;

create table if not exists public.demands (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  ref text not null,
  kind text not null default 'Service charge' check (kind in ('Service charge', 'Balancing charge', 'Rent', 'Other')),
  year_end date not null,
  period text not null,                       -- Q1 to Q4, YE for a balancing charge, or a rent period
  issue_date date not null default current_date,
  due_date date not null,
  lines jsonb not null default '[]',          -- [{no, name, amount}]
  amount numeric(12,2) not null check (amount <> 0),
  status text not null default 'Issued' check (status in ('Issued', 'Cancelled')),
  issued_by uuid references public.profiles (id) default auth.uid(),
  issued_at timestamptz not null default now(),
  cancelled_by uuid references public.profiles (id),
  cancelled_at timestamptz,
  cancelled_reason text,
  emailed_at timestamptz,
  check (status <> 'Cancelled' or coalesce(trim(cancelled_reason), '') <> '')
);
create index if not exists demands_building_idx on public.demands (building_id, year_end, period);
create index if not exists demands_unit_idx on public.demands (unit_id, issue_date);
create unique index if not exists demands_once on public.demands (unit_id, kind, year_end, period) where status = 'Issued';

alter table public.demands enable row level security;
drop policy if exists demands_read on public.demands;
create policy demands_read on public.demands for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id))
  or (public.my_role() = 'leaseholder' and unit_id = (select unit_id from public.profiles where id = auth.uid())));
-- No write policies: demands change only through the functions below.
grant select on public.demands to authenticated;

-- A demand counts on the balance while it is issued (a credit, with a negative amount, lowers it).
create or replace function public.demand_balance() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.status = 'Issued' then update public.units set balance = balance + new.amount where id = new.unit_id; end if;
  if tg_op = 'UPDATE' and old.status = 'Issued' and new.status = 'Cancelled' then update public.units set balance = balance - old.amount where id = old.unit_id; end if;
  return new;
end $$;
drop trigger if exists demand_balance on public.demands;
create trigger demand_balance after insert or update on public.demands for each row execute function public.demand_balance();

/* What a quarter's demands would be, without issuing anything: one row per flat with something to pay.
   Flats already demanded for that quarter are marked done. Staff only. */
create or replace function public.demand_preview(b uuid, ye date, q int)
returns table (unit_id uuid, unit text, unit_code text, leaseholder text, use text, lines jsonb, amount numeric, done boolean)
language plpgsql stable security definer set search_path = public as $$
declare r record; l jsonb; t numeric;
begin
  if not (public.is_staff() and public.can_see_building(b)) then return; end if;
  if q not between 1 and 4 then raise exception 'Choose quarter 1, 2, 3 or 4.'; end if;
  for r in select * from public.units un where un.building_id = b order by un.unit_code nulls last, un.unit loop
    select coalesce(jsonb_agg(jsonb_build_object('no', c.no, 'name', c.name, 'amount', (case q when 1 then c.q1 when 2 then c.q2 when 3 then c.q3 else c.q4 end)) order by c.no), '[]'),
           coalesce(sum(case q when 1 then c.q1 when 2 then c.q2 when 3 then c.q3 else c.q4 end), 0)
      into l, t
      from public.unit_charge(r.id, ye) c where c.charged and (case q when 1 then c.q1 when 2 then c.q2 when 3 then c.q3 else c.q4 end) > 0;
    if t > 0 then
      unit_id := r.id; unit := r.unit; unit_code := r.unit_code; leaseholder := r.leaseholder; use := r.use; lines := l; amount := t;
      done := exists (select 1 from public.demands d where d.unit_id = r.id and d.kind = 'Service charge' and d.year_end = ye and d.period = 'Q' || q and d.status = 'Issued');
      return next;
    end if;
  end loop;
end $$;
grant execute on function public.demand_preview(uuid, date, int) to authenticated;

/* Issues a quarter's service charge demands for every flat not yet demanded. Returns how many and the total. */
create or replace function public.issue_demands(b uuid, ye date, q int, issued date, due date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid; bl record; p record; n int := 0; tot numeric := 0; code text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can issue demands.'; end if;
  select * into bl from public.buildings where id = b; o := bl.org_id;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then
    raise exception 'Add the landlord''s name and address for this building first (the law requires them on every demand).'; end if;
  if due < issued then raise exception 'The due date cannot be before the issue date.'; end if;
  if exists (select 1 from public.demand_preview(b, ye, q) x where not x.done and x.use = 'Residential')
     and coalesce(trim((select demand_summary from public.organisations where id = o)), '') = '' then
    raise exception 'Enter the Summary of tenants'' rights and obligations in Settings first. A residential demand without it can be withheld.'; end if;
  code := coalesce(bl.code, upper(left(regexp_replace(bl.name, '[^A-Za-z]', '', 'g'), 3)));
  for p in select * from public.demand_preview(b, ye, q) x where not x.done loop
    insert into public.demands (org_id, building_id, unit_id, ref, kind, year_end, period, issue_date, due_date, lines, amount)
    values (o, b, p.unit_id, format('%s/%s/Q%s/%s', code, to_char(ye, 'YY'), q, coalesce(p.unit_code, p.unit)), 'Service charge', ye, 'Q' || q, issued, due, p.lines, p.amount);
    n := n + 1; tot := tot + p.amount;
  end loop;
  if n = 0 then raise exception 'Nothing to issue: every flat with a charge this quarter already has its demand.'; end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'demands', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Issued %s service charge demand%s, quarter %s of the year to %s, £%s in total, due %s',
            n, case when n = 1 then '' else 's' end, q, to_char(ye, 'FMDD FMMonth YYYY'), to_char(tot, 'FM999,999,990.00'), to_char(due, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('issued', n, 'total', tot);
end $$;
grant execute on function public.issue_demands(uuid, date, int, date, date) to authenticated;

/* Cancels one demand with a reason. It stays on record; the flat's balance goes back down. */
create or replace function public.cancel_demand(d uuid, reason text) returns void language plpgsql security definer set search_path = public as $$
declare r public.demands;
begin
  select * into r from public.demands where id = d;
  if r.id is null then raise exception 'Demand not found.'; end if;
  if not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can cancel a demand.'; end if;
  if r.status = 'Cancelled' then raise exception 'That demand is already cancelled.'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Give the reason for cancelling.'; end if;
  update public.demands set status = 'Cancelled', cancelled_by = auth.uid(), cancelled_at = now(), cancelled_reason = left(trim(reason), 300) where id = d;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'demands', d, 'update', auth.uid(), jsonb_build_object('status', 'Issued'),
          jsonb_build_object('status', 'Cancelled', 'summary', format('Cancelled demand %s, £%s: %s', r.ref, to_char(r.amount, 'FM999,999,990.00'), left(trim(reason), 300))));
end $$;
grant execute on function public.cancel_demand(uuid, text) to authenticated;

/* Records that demands were emailed. */
create or replace function public.demands_emailed(ids uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.demands d set emailed_at = now() where d.id = any(ids) and public.can_edit_building(d.building_id);
  get diagnostics n = row_count; return n;
end $$;
grant execute on function public.demands_emailed(uuid[]) to authenticated;

/* The company's Summary of tenants' rights and obligations, as printed on every residential demand.
   Only the CEO or a master admin can change it; each change is kept in the history. */
create or replace function public.set_demand_summary(t text) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; old text;
begin
  if public.my_role() not in ('ceo', 'senior', 'admin') then raise exception 'Only the CEO, a senior manager or a master admin can change the summary of rights.'; end if;
  select org_id into o from public.profiles where id = auth.uid();
  if length(coalesce(trim(t), '')) < 200 then raise exception 'Paste the full summary of rights; that looks too short.'; end if;
  select demand_summary into old from public.organisations where id = o;
  update public.organisations set demand_summary = trim(t), demand_summary_by = auth.uid(), demand_summary_at = now() where id = o;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, null, 'organisations', o, 'update', auth.uid(), jsonb_build_object('had_summary', old is not null),
          jsonb_build_object('summary', 'Summary of tenants'' rights and obligations updated'));
end $$;
grant execute on function public.set_demand_summary(text) to authenticated;

/* Staff read the company's demand settings. */
create or replace function public.demand_settings() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('summary', o.demand_summary, 'by', p.short_name, 'at', o.demand_summary_at, 'org', o.name)
    from public.organisations o left join public.profiles p on p.id = o.demand_summary_by
   where o.id = (select org_id from public.profiles where id = auth.uid()) and (public.is_staff() or public.my_role() = 'leaseholder');
$$;
grant execute on function public.demand_settings() to authenticated;

/* Staff on the building set the landlord's name and address and the address for notices. Kept in the history. */
create or replace function public.set_landlord(b uuid, l_name text, l_address text, n_address text) returns void language plpgsql security definer set search_path = public as $$
declare old jsonb; o uuid;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change the landlord details.'; end if;
  if coalesce(trim(l_name), '') = '' or coalesce(trim(l_address), '') = '' then raise exception 'Enter the landlord''s name and address.'; end if;
  select org_id, jsonb_build_object('landlord_name', landlord_name, 'landlord_address', landlord_address, 'notices_address', notices_address) into o, old from public.buildings where id = b;
  update public.buildings set landlord_name = left(trim(l_name), 160), landlord_address = left(trim(l_address), 300), notices_address = nullif(left(trim(coalesce(n_address, '')), 300), '') where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'buildings', b, 'update', auth.uid(), old, jsonb_build_object('landlord_name', trim(l_name), 'summary', 'Landlord details for demands updated'));
end $$;
grant execute on function public.set_landlord(uuid, text, text, text) to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.demands;
exception when others then null; end $$;


-- ===== 20261213000020_year_end_accounts.sql =====
-- JFM Property Platform V15.1: year end service charge accounts.
-- For a finished service charge year: budget against actual spend for each schedule (reserve fund contributions count as
-- spent as budgeted), and each flat's share of the difference as its lease schedules say (percentage or equal share;
-- a fixed charge has no balancing). Once the accountant has certified the accounts, staff issue the balancing charges
-- (a deficit) and credits (a surplus) as demands, posted to each flat's balance. Figures are kept as certified.

create table if not exists public.year_end_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  year_end date not null,
  status text not null default 'Certified' check (status in ('Certified', 'Balancing issued')),
  accountant text not null,
  certified_on date not null,
  figures jsonb not null,
  certified_by uuid references public.profiles (id) default auth.uid(),
  certified_at timestamptz not null default now(),
  issued_by uuid references public.profiles (id),
  issued_at timestamptz,
  unique (building_id, year_end)
);
alter table public.year_end_accounts enable row level security;
drop policy if exists yea_read on public.year_end_accounts;
create policy yea_read on public.year_end_accounts for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
grant select on public.year_end_accounts to authenticated;

/* The year's figures: each schedule, and each flat's balancing charge (positive) or credit (negative). Staff only. */
create or replace function public.year_end_figures(b uuid, ye date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sch jsonb; fl jsonb;
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  with s as (
    select sc.id, sc.no, sc.name,
           coalesce(sum(l.budget), 0) budget,
           coalesce(sum(l.budget) filter (where l.reserve), 0) reserve,
           coalesce(sum(l.actual) filter (where not coalesce(l.reserve, false)), 0) + coalesce(sum(l.budget) filter (where l.reserve), 0) actual
      from public.schedules sc left join public.budget_lines l on l.year_end = ye and l.building_id = b
           and (l.schedule_id = sc.id or (l.schedule_id is null and sc.no = (select min(z.no) from public.schedules z where z.building_id = b)))  -- lines with no schedule count in the first
     where sc.building_id = b group by sc.id, sc.no, sc.name),
  f as (
    select a.unit_id, s.no, s.name,
           case when not a.charged or a.method = 'Fixed' then 0
                when a.method = 'Equal' then round((s.actual - s.budget) / greatest((select count(*) from public.apportionments x where x.schedule_id = a.schedule_id and x.charged and x.method = 'Equal'), 1), 2)
                else round((s.actual - s.budget) * a.pct / 100, 2) end amount
      from public.apportionments a join s on s.id = a.schedule_id),
  q as (
    select jsonb_build_object('unit_id', u.id, 'unit', u.unit, 'code', u.unit_code, 'leaseholder', u.leaseholder, 'use', u.use,
             'lines', coalesce(jsonb_agg(jsonb_build_object('no', f.no, 'name', f.name, 'amount', f.amount) order by f.no) filter (where f.amount <> 0), '[]'),
             'amount', coalesce(sum(f.amount), 0)) x
      from public.units u join f on f.unit_id = u.id where u.building_id = b
     group by u.id, u.unit, u.unit_code, u.leaseholder, u.use having coalesce(sum(f.amount), 0) <> 0)
  select (select coalesce(jsonb_agg(jsonb_build_object('no', s.no, 'name', s.name, 'budget', s.budget, 'reserve', s.reserve, 'actual', s.actual, 'variance', s.actual - s.budget) order by s.no), '[]') from s),
         (select coalesce(jsonb_agg(q.x order by q.x->>'code', q.x->>'unit'), '[]') from q)
    into sch, fl;
  return jsonb_build_object('year_end', ye, 'schedules', sch, 'flats', fl);
end $$;
grant execute on function public.year_end_figures(uuid, date) to authenticated;

/* Records that the accountant has certified the year's accounts, keeping the figures as certified. */
create or replace function public.certify_year_end(b uuid, ye date, accountant text, certified date) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid; f jsonb;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can record certified accounts.'; end if;
  if ye >= current_date then raise exception 'That service charge year has not ended yet.'; end if;
  if coalesce(trim(accountant), '') = '' then raise exception 'Enter who certified the accounts.'; end if;
  if certified is null or certified > current_date then raise exception 'Enter the date the accounts were certified.'; end if;
  if exists (select 1 from public.year_end_accounts where building_id = b and year_end = ye and status = 'Balancing issued') then
    raise exception 'Balancing charges for that year are already issued.'; end if;
  select org_id into o from public.buildings where id = b;
  f := public.year_end_figures(b, ye);
  insert into public.year_end_accounts (org_id, building_id, year_end, accountant, certified_on, figures)
  values (o, b, ye, left(trim(accountant), 160), certified, f)
  on conflict (building_id, year_end) do update set accountant = excluded.accountant, certified_on = excluded.certified_on, figures = excluded.figures,
    certified_by = auth.uid(), certified_at = now();
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'year_end_accounts', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Accounts for the year to %s certified by %s on %s', to_char(ye, 'FMDD FMMonth YYYY'), trim(accountant), to_char(certified, 'FMDD FMMonth YYYY'))));
end $$;
grant execute on function public.certify_year_end(uuid, date, text, date) to authenticated;

/* Issues the certified balancing charges and credits as demands. */
create or replace function public.issue_balancing(b uuid, ye date, issued date, due date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare y public.year_end_accounts; bl record; x jsonb; n int := 0; chg numeric := 0; cr numeric := 0; code text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can issue balancing charges.'; end if;
  select * into y from public.year_end_accounts where building_id = b and year_end = ye;
  if y.id is null then raise exception 'Record the certified accounts for that year first.'; end if;
  if y.status = 'Balancing issued' then raise exception 'Balancing charges for that year are already issued.'; end if;
  if due < issued then raise exception 'The due date cannot be before the issue date.'; end if;
  select * into bl from public.buildings where id = b;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then
    raise exception 'Add the landlord''s name and address for this building first (the law requires them on every demand).'; end if;
  if exists (select 1 from jsonb_array_elements(y.figures->'flats') f where (f->>'amount')::numeric > 0 and coalesce(f->>'use', 'Residential') = 'Residential')
     and coalesce(trim((select demand_summary from public.organisations where id = bl.org_id)), '') = '' then
    raise exception 'Enter the Summary of tenants'' rights and obligations in Settings first.'; end if;
  code := coalesce(bl.code, upper(left(regexp_replace(bl.name, '[^A-Za-z]', '', 'g'), 3)));
  for x in select * from jsonb_array_elements(y.figures->'flats') loop
    if (x->>'amount')::numeric = 0 then continue; end if;
    insert into public.demands (org_id, building_id, unit_id, ref, kind, year_end, period, issue_date, due_date, lines, amount)
    values (bl.org_id, b, (x->>'unit_id')::uuid, format('%s/%s/YE/%s', code, to_char(ye, 'YY'), coalesce(x->>'code', x->>'unit')), 'Balancing charge', ye, 'YE', issued, due, x->'lines', (x->>'amount')::numeric);
    n := n + 1;
    if (x->>'amount')::numeric > 0 then chg := chg + (x->>'amount')::numeric; else cr := cr - (x->>'amount')::numeric; end if;
  end loop;
  update public.year_end_accounts set status = 'Balancing issued', issued_by = auth.uid(), issued_at = now() where id = y.id;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (bl.org_id, b, 'demands', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Issued year end balancing for the year to %s: %s flats, £%s charged, £%s credited',
            to_char(ye, 'FMDD FMMonth YYYY'), n, to_char(chg, 'FM999,999,990.00'), to_char(cr, 'FM999,999,990.00'))));
  return jsonb_build_object('issued', n, 'charged', chg, 'credited', cr);
end $$;
grant execute on function public.issue_balancing(uuid, date, date, date) to authenticated;


-- ===== 20261213000021_push.sql =====
-- JFM Property Platform V15.2: phone and computer alerts when JFM is closed (Web Push).
-- Each device that turns alerts on saves its push subscription. When a notification is written for someone, the database
-- asks the send-push function to deliver it to their devices. The function makes its own keys the first time a master
-- admin sets it up (Settings), so no secret has to be copied anywhere. Private keys never leave the database and function.

create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_key text not null,
  hook_secret text not null,
  fn_url text not null,
  set_by uuid references public.profiles (id),
  set_at timestamptz not null default now()
);
alter table public.push_config enable row level security;   -- no policies: only the database itself and the function (service role) read it
revoke all on public.push_config from anon, authenticated;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for select to authenticated using (profile_id = auth.uid());
drop policy if exists push_own_delete on public.push_subscriptions;
create policy push_own_delete on public.push_subscriptions for delete to authenticated using (profile_id = auth.uid());
grant select, delete on public.push_subscriptions to authenticated;

/* The public key the browser needs to subscribe. Null until a master admin has set alerts up. */
create or replace function public.push_public_key() returns text language sql stable security definer set search_path = public as $$
  select public_key from public.push_config where id = 1 and auth.uid() is not null;
$$;
grant execute on function public.push_public_key() to authenticated;

/* Saves this device for the signed in person (or moves it to them if someone else used the device before). */
create or replace function public.save_push_subscription(ep text, key text, au text, dev text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if coalesce(ep, '') !~ '^https://' or coalesce(key, '') = '' or coalesce(au, '') = '' then raise exception 'That device could not be registered for alerts.'; end if;
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth, device) values (auth.uid(), ep, key, au, left(dev, 120))
  on conflict (endpoint) do update set profile_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device, created_at = now();
end $$;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

/* Removes this device (alerts turned off, or signing out). */
create or replace function public.drop_push_subscription(ep text) returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = ep and profile_id = auth.uid();
$$;
grant execute on function public.drop_push_subscription(text) to authenticated;

-- pg_net lets the database call the function. Supabase has it; elsewhere alerts simply stay in the app.
do $$ begin create extension if not exists pg_net; exception when others then null; end $$;

/* After a notification is written: if the person has a device saved and alerts are set up, ask send-push to deliver it.
   Never blocks the notification itself. */
create or replace function public.push_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare c public.push_config;
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.to_id) then return new; end if;
  select * into c from public.push_config where id = 1; if c.fn_url is null then return new; end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using c.fn_url, jsonb_build_object('notification_id', new.id), jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret);
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists push_notify on public.notifications;
create trigger push_notify after insert on public.notifications for each row execute function public.push_notify();


-- ===== 20261213000022_commercial.sql =====
-- JFM Property Platform V15.3: commercial leases (shops, offices), as Re-Leased keeps them.
-- A unit marked Commercial can have a lease: tenant company, term, rent and how often it is paid, VAT if the landlord has
-- opted to tax, rent reviews, break options and the deposit. Rent demands are issued for the usual quarter days (or monthly),
-- posted to the unit's balance like any demand. Lease ends, breaks and reviews show as coming up.

create table if not exists public.commercial_leases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null unique references public.units (id) on delete cascade,
  tenant text not null,
  contact_email text,
  start_date date not null,
  end_date date not null,
  rent numeric(12,2) not null check (rent >= 0),               -- a year, before VAT
  frequency text not null default 'Quarterly' check (frequency in ('Quarterly', 'Monthly')),
  vat boolean not null default false,                         -- landlord has opted to tax: 20% VAT on rent
  review_date date, review_basis text check (review_basis in ('Open market', 'RPI', 'CPI', 'Fixed increase', 'Turnover')),
  break_date date, break_notice_months int check (break_notice_months between 0 and 36),
  deposit numeric(12,2), notes text,
  updated_by uuid references public.profiles (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  check (end_date > start_date)
);
alter table public.commercial_leases enable row level security;
drop policy if exists cl_read on public.commercial_leases;
create policy cl_read on public.commercial_leases for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
grant select on public.commercial_leases to authenticated;

/* Saves a commercial unit's lease (new or changed). Staff on the building only; kept in the history. */
create or replace function public.save_commercial_lease(u uuid, l jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare un record; old jsonb; id_ uuid;
begin
  select * into un from public.units where id = u; if un.id is null then raise exception 'Unit not found.'; end if;
  if not public.can_edit_building(un.building_id) then raise exception 'Only staff on this building can change a lease.'; end if;
  if coalesce(trim(l->>'tenant'), '') = '' then raise exception 'Enter the tenant.'; end if;
  if (l->>'start_date') is null or (l->>'end_date') is null or (l->>'end_date')::date <= (l->>'start_date')::date then raise exception 'The lease must end after it starts.'; end if;
  if coalesce((l->>'rent')::numeric, -1) < 0 then raise exception 'Enter the yearly rent.'; end if;
  if (l->>'break_date') is not null and ((l->>'break_date')::date <= (l->>'start_date')::date or (l->>'break_date')::date >= (l->>'end_date')::date) then raise exception 'A break date must fall within the lease.'; end if;
  update public.units set use = 'Commercial' where id = u and use <> 'Commercial';
  select to_jsonb(c) - 'org_id' into old from public.commercial_leases c where c.unit_id = u;
  insert into public.commercial_leases (org_id, building_id, unit_id, tenant, contact_email, start_date, end_date, rent, frequency, vat, review_date, review_basis, break_date, break_notice_months, deposit, notes)
  values (un.org_id, un.building_id, u, left(trim(l->>'tenant'), 160), nullif(trim(l->>'contact_email'), ''), (l->>'start_date')::date, (l->>'end_date')::date, (l->>'rent')::numeric,
          coalesce(l->>'frequency', 'Quarterly'), coalesce((l->>'vat')::boolean, false), (l->>'review_date')::date, nullif(l->>'review_basis', ''), (l->>'break_date')::date,
          (l->>'break_notice_months')::int, (l->>'deposit')::numeric, nullif(left(trim(l->>'notes'), 1000), ''))
  on conflict (unit_id) do update set tenant = excluded.tenant, contact_email = excluded.contact_email, start_date = excluded.start_date, end_date = excluded.end_date, rent = excluded.rent,
    frequency = excluded.frequency, vat = excluded.vat, review_date = excluded.review_date, review_basis = excluded.review_basis, break_date = excluded.break_date,
    break_notice_months = excluded.break_notice_months, deposit = excluded.deposit, notes = excluded.notes, updated_by = auth.uid(), updated_at = now()
  returning id into id_;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (un.org_id, un.building_id, 'commercial_leases', id_, case when old is null then 'insert' else 'update' end, auth.uid(), old,
          jsonb_build_object('summary', format('%s commercial lease for unit %s: %s, £%s a year', case when old is null then 'Added' else 'Changed' end, un.unit, trim(l->>'tenant'), to_char((l->>'rent')::numeric, 'FM999,999,990.00'))));
  return id_;
end $$;
grant execute on function public.save_commercial_lease(uuid, jsonb) to authenticated;

/* Issues rent demands for one rent period to every commercial unit whose lease covers that date.
   rent_day: the date the rent falls due (a quarter day, or the first of the month for monthly rent). */
create or replace function public.issue_rent_demands(b uuid, rent_day date, due date) returns jsonb language plpgsql security definer set search_path = public as $$
declare bl record; c record; n int := 0; tot numeric := 0; net numeric; code text; per int;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can issue rent demands.'; end if;
  select * into bl from public.buildings where id = b;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then
    raise exception 'Add the landlord''s name and address for this building first.'; end if;
  code := coalesce(bl.code, upper(left(regexp_replace(bl.name, '[^A-Za-z]', '', 'g'), 3)));
  for c in select l.*, u.unit, u.unit_code from public.commercial_leases l join public.units u on u.id = l.unit_id
            where l.building_id = b and rent_day >= l.start_date and rent_day < l.end_date and l.rent > 0
              and ((l.frequency = 'Quarterly' and to_char(rent_day, 'MM-DD') in ('03-25', '06-24', '09-29', '12-25')) or (l.frequency = 'Monthly' and extract(day from rent_day) = 1)) loop
    if exists (select 1 from public.demands d where d.unit_id = c.unit_id and d.kind = 'Rent' and d.period = to_char(rent_day, 'YYYY-MM-DD') and d.status = 'Issued') then continue; end if;
    per := case when c.frequency = 'Monthly' then 12 else 4 end; net := round(c.rent / per, 2);
    insert into public.demands (org_id, building_id, unit_id, ref, kind, year_end, period, issue_date, due_date, lines, amount)
    values (bl.org_id, b, c.unit_id, format('%s/RENT/%s/%s', code, to_char(rent_day, 'YYMMDD'), coalesce(c.unit_code, c.unit)), 'Rent', rent_day, to_char(rent_day, 'YYYY-MM-DD'), current_date, due,
            jsonb_build_array(jsonb_build_object('no', 1, 'name', format('Rent, %s from %s', lower(c.frequency), to_char(rent_day, 'FMDD FMMonth YYYY')), 'amount', net))
              || case when c.vat then jsonb_build_array(jsonb_build_object('no', 2, 'name', 'VAT at 20%', 'amount', round(net * 0.2, 2))) else '[]'::jsonb end,
            net + case when c.vat then round(net * 0.2, 2) else 0 end);
    n := n + 1; tot := tot + net + case when c.vat then round(net * 0.2, 2) else 0 end;
  end loop;
  if n = 0 then raise exception 'No commercial lease has rent due on that date that is not already demanded. Quarterly rent falls on 25 March, 24 June, 29 September and 25 December; monthly rent on the 1st.'; end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (bl.org_id, b, 'demands', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Issued %s rent demand%s for %s, £%s in total', n, case when n = 1 then '' else 's' end, to_char(rent_day, 'FMDD FMMonth YYYY'), to_char(tot, 'FM999,999,990.00'))));
  return jsonb_build_object('issued', n, 'total', tot);
end $$;
grant execute on function public.issue_rent_demands(uuid, date, date) to authenticated;


-- ===== 20261214000023_setup_alerts.sql =====
-- JFM Property Platform V15.2: urgent set up alerts for the CEO.
-- Until the company's Summary of tenants' rights and obligations is entered, the CEO gets an urgent notification
-- (red pop up, and a phone alert if they are on). Tapping it opens Settings at the right place. It clears itself once saved.

alter table public.notifications add column if not exists link text;

/* Run by the app when a staff member opens it. Sends the CEO the urgent reminder once (not again while it is unread). */
create or replace function public.setup_check() returns int language plpgsql security definer set search_path = public as $$
declare o uuid; n int := 0; p record; msg constant text := 'Action needed before any demand can be issued: enter the Summary of tenants'' rights and obligations. Tap to do it now.';
begin
  if not public.is_staff() then return 0; end if;
  select org_id into o from public.profiles where id = auth.uid();
  if coalesce(trim((select demand_summary from public.organisations where id = o)), '') <> '' then return 0; end if;
  for p in select id from public.profiles where org_id = o and role = 'ceo' and coalesce(active, true) loop
    if not exists (select 1 from public.notifications x where x.to_id = p.id and x.link = '/settings?sec=demands' and x.read_at is null) then
      insert into public.notifications (org_id, to_id, body, urgent, link) values (o, p.id, msg, true, '/settings?sec=demands'); n := n + 1;
    end if;
  end loop;
  return n;
end $$;
grant execute on function public.setup_check() to authenticated;

/* Once the summary is saved, the reminder is marked done for everyone. */
create or replace function public.setup_done() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(new.demand_summary), '') <> '' then
    update public.notifications set read_at = now() where org_id = new.id and link = '/settings?sec=demands' and read_at is null;
  end if;
  return new;
end $$;
drop trigger if exists setup_done on public.organisations;
create trigger setup_done after update of demand_summary on public.organisations for each row execute function public.setup_done();


-- ===== 20261215000024_monthly_inspections.sql =====
-- JFM Property Platform V15.3: every building is inspected once a month, as standard.
-- At the start of each month every building gets a "Monthly site inspection: <month>" work, owned by its lead and due
-- on the last day of the month. Finishing a site inspection in that month completes the work by itself.
-- The check runs when staff open the app, and every morning where the database has pg_cron.

create or replace function public.inspection_task_title(d date) returns text language sql immutable as $$
  select 'Monthly site inspection: ' || to_char(d, 'FMMonth YYYY');
$$;

/* Creates this month's inspection work for every building that has none and is not yet inspected this month. */
create or replace function public.inspection_check() returns int language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; m date := date_trunc('month', current_date)::date; t text := public.inspection_task_title(current_date);
begin
  if auth.uid() is not null and not public.is_staff() then return 0; end if;
  for b in select bl.id, bl.org_id, bl.lead_id from public.buildings bl where auth.uid() is null or bl.org_id = public.my_org() loop
    if exists (select 1 from public.inspections i where i.building_id = b.id and i.status = 'Completed' and i.completed_at >= m) then continue; end if;
    if exists (select 1 from public.tasks x where x.building_id = b.id and x.title = t) then continue; end if;
    insert into public.tasks (org_id, building_id, title, category, priority, due, owner_id, visibility, description)
    values (b.org_id, b.id, t, 'Compliance', 'Medium', (m + interval '1 month' - interval '1 day')::date, b.lead_id, 'Internal',
            'Every building is inspected once a month as standard. Do it on the building''s Site inspection tab; this work completes itself when the inspection is finished.');
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.inspection_check() to authenticated;

/* Finishing a site inspection completes that month's inspection work for the building. */
create or replace function public.inspection_done() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'Completed' and (tg_op = 'INSERT' or old.status is distinct from 'Completed') then
    update public.tasks set stage = 4 where building_id = new.building_id and stage < 4
       and title = public.inspection_task_title(coalesce(new.completed_at, now())::date);
  end if;
  return new;
end $$;
drop trigger if exists inspection_done on public.inspections;
create trigger inspection_done after insert or update of status on public.inspections for each row execute function public.inspection_done();

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.unschedule('jfm-monthly-inspections'); exception when others then null; end;
    perform cron.schedule('jfm-monthly-inspections', '5 6 * * *', 'select public.inspection_check()');
  end if;
exception when others then raise notice 'Monthly inspection schedule not set: %', sqlerrm;
end $$;


-- ===== 20261216000025_ledger.sql =====
-- JFM Property Platform V16: a double entry ledger for each building.
-- Three funds are kept apart in every entry: SC (service charge), RF (reserve fund) and GR (ground rent and rent).
-- Every entry balances within each fund (debits positive, credits negative, adding up to nil), is numbered per
-- building and can never be changed or deleted. A change to a source (a demand cancelled, a bank line rematched)
-- posts a reversal and, where needed, a fresh entry, so the full trail stays.
-- Entries are posted automatically by the database from demands, invoices, bank lines, payments entered by hand and
-- the client account's opening balance. Staff can transfer between funds; the CEO, a senior manager or a master admin
-- can post a manual journal and close a year, which carries each fund's balance (the reserve included) forward.
-- Ground rent is demanded with its own notice (Commonhold and Leasehold Reform Act 2002, s166). The prescribed notes
-- are pasted once by the company in Settings, as with the summary of rights; the platform never writes them itself.

-- Chart of accounts -------------------------------------------------------------------------------------------------
create or replace function public.ledger_accounts() returns jsonb language sql immutable as $$ select '[
  {"code":"1000","name":"Client bank account","type":"Asset"},
  {"code":"1050","name":"Payments received, not yet banked","type":"Asset"},
  {"code":"1060","name":"Supplier payments, not yet on the statement","type":"Asset"},
  {"code":"1100","name":"Leaseholder debtors","type":"Asset"},
  {"code":"2000","name":"Supplier creditors","type":"Liability"},
  {"code":"2200","name":"VAT on rent","type":"Liability"},
  {"code":"2900","name":"Bank lines to identify","type":"Liability"},
  {"code":"3000","name":"Fund brought forward","type":"Fund"},
  {"code":"3100","name":"Transfers between funds","type":"Fund"},
  {"code":"4000","name":"Service charge demanded","type":"Income"},
  {"code":"4100","name":"Reserve fund contributions","type":"Income"},
  {"code":"4200","name":"Ground rent","type":"Income"},
  {"code":"4210","name":"Commercial rent","type":"Income"},
  {"code":"4300","name":"Balancing charges and credits","type":"Income"},
  {"code":"4900","name":"Other income","type":"Income"},
  {"code":"5000","name":"Expenditure","type":"Expense"},
  {"code":"5900","name":"Bank charges","type":"Expense"}]'::jsonb $$;

create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id),
  no bigint not null,
  date date not null,
  memo text not null,
  src_type text not null check (src_type in ('opening','balance','demand','invoice','invoice_paid','bank','manual','transfer','journal','close')),
  src_id uuid,
  src_key text,                         -- the state of the source this entry reflects; null on reversals
  reversal boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (building_id, no)
);
create index if not exists ledger_entries_src on public.ledger_entries (src_type, src_id, no desc);
create index if not exists ledger_entries_date on public.ledger_entries (building_id, date);

create table if not exists public.ledger_lines (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.ledger_entries (id),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id),
  account text not null check (account in ('1000','1050','1060','1100','2000','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5900')),
  fund text not null check (fund in ('SC','RF','GR')),
  unit_id uuid,
  heading text,
  amount numeric(14,2) not null check (amount <> 0)  -- debit positive, credit negative
);
create index if not exists ledger_lines_entry on public.ledger_lines (entry_id);
create index if not exists ledger_lines_acct on public.ledger_lines (building_id, account, fund);
create index if not exists ledger_lines_unit on public.ledger_lines (unit_id) where unit_id is not null;

create table if not exists public.ledger_periods (
  building_id uuid not null references public.buildings (id),
  org_id uuid not null references public.organisations (id),
  year_end date not null,
  entry_id uuid references public.ledger_entries (id),
  closed_by uuid references public.profiles (id) default auth.uid(),
  closed_at timestamptz not null default now(),
  primary key (building_id, year_end)
);

create or replace function public.ledger_locked_rows() returns trigger language plpgsql as $$
begin raise exception 'Ledger entries are never changed or deleted. Post a correcting entry instead.'; end $$;
drop trigger if exists ledger_entries_locked on public.ledger_entries;
create trigger ledger_entries_locked before update or delete on public.ledger_entries for each row execute function public.ledger_locked_rows();
drop trigger if exists ledger_lines_locked on public.ledger_lines;
create trigger ledger_lines_locked before update or delete on public.ledger_lines for each row execute function public.ledger_locked_rows();
drop trigger if exists ledger_periods_locked on public.ledger_periods;
create trigger ledger_periods_locked before update or delete on public.ledger_periods for each row execute function public.ledger_locked_rows();

alter table public.ledger_entries enable row level security;
alter table public.ledger_lines enable row level security;
alter table public.ledger_periods enable row level security;
drop policy if exists ledger_entries_read on public.ledger_entries;
create policy ledger_entries_read on public.ledger_entries for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
drop policy if exists ledger_lines_read on public.ledger_lines;
create policy ledger_lines_read on public.ledger_lines for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
drop policy if exists ledger_periods_read on public.ledger_periods;
create policy ledger_periods_read on public.ledger_periods for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
-- No write policies: the ledger is written only by the functions below.
grant select on public.ledger_entries, public.ledger_lines, public.ledger_periods to authenticated;

-- Invoices are paid from the service charge or the reserve fund.
alter table public.invoices add column if not exists fund text not null default 'SC';
do $$ begin alter table public.invoices add constraint invoices_fund_check check (fund in ('SC','RF'));
exception when duplicate_object then null; end $$;

create or replace function public.invoice_fund_rule() returns trigger language plpgsql as $$
begin
  if new.fund is distinct from old.fund and old.status <> 'Awaiting approval' then raise exception 'Which fund pays an invoice can only be changed while it waits for approval.'; end if;
  return new;
end $$;
drop trigger if exists invoice_fund_rule on public.invoices;
create trigger invoice_fund_rule before update of fund on public.invoices for each row execute function public.invoice_fund_rule();

-- Ground rent demands and the company's s166 notes.
alter table public.demands drop constraint if exists demands_kind_check;
alter table public.demands add constraint demands_kind_check check (kind in ('Service charge', 'Balancing charge', 'Rent', 'Ground rent', 'Other'));
alter table public.organisations add column if not exists ground_rent_notes text;
alter table public.organisations add column if not exists ground_rent_notes_by uuid references public.profiles (id);
alter table public.organisations add column if not exists ground_rent_notes_at timestamptz;

-- Posting --------------------------------------------------------------------------------------------------------
/* Posts one entry. lines: [{account, fund, unit_id, heading, amount}]. Refuses an entry that does not balance in every
   fund. An entry dated in a closed year is dated the day after the last closed year end instead. */
create or replace function public.ledger_post(b uuid, d date, memo text, st text, sid uuid, k text, lines jsonb, rev boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare o uuid; e uuid; n bigint; last date; bad text;
begin
  if not exists (select 1 from jsonb_array_elements(coalesce(lines, '[]')) x where round(coalesce((x->>'amount')::numeric, 0), 2) <> 0) then return null; end if;
  select t.f into bad from (select x->>'fund' f, sum(round((x->>'amount')::numeric, 2)) s from jsonb_array_elements(lines) x group by 1) t where t.s <> 0 or t.f not in ('SC','RF','GR') limit 1;
  if bad is not null then raise exception 'Ledger entry does not balance in the % fund.', bad; end if;
  select org_id into o from public.buildings where id = b;
  perform pg_advisory_xact_lock(hashtext('ledger-gl:' || b::text));
  select max(year_end) into last from public.ledger_periods where building_id = b;
  if last is not null and d <= last then d := last + 1; end if;
  select coalesce(max(no), 0) + 1 into n from public.ledger_entries where building_id = b;
  insert into public.ledger_entries (org_id, building_id, no, date, memo, src_type, src_id, src_key, reversal)
  values (o, b, n, coalesce(d, current_date), left(memo, 300), st, sid, k, rev) returning id into e;
  insert into public.ledger_lines (entry_id, org_id, building_id, account, fund, unit_id, heading, amount)
  select e, o, b, x->>'account', x->>'fund', nullif(x->>'unit_id', '')::uuid, nullif(x->>'heading', ''), round((x->>'amount')::numeric, 2)
    from jsonb_array_elements(lines) x where round((x->>'amount')::numeric, 2) <> 0;
  return e;
end $$;
revoke execute on function public.ledger_post(uuid, date, text, text, uuid, text, jsonb, boolean) from public, authenticated;

/* What the ledger holds for one source, net. */
create or replace function public.ledger_net(st text, sid uuid)
returns table (account text, fund text, unit_id uuid, heading text, amount numeric) language sql stable security definer set search_path = public as $$
  select l.account, l.fund, l.unit_id, l.heading, sum(l.amount) from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where e.src_type = st and e.src_id = sid group by 1, 2, 3, 4 having sum(l.amount) <> 0 $$;
revoke execute on function public.ledger_net(text, uuid) from public, authenticated;

/* Brings the ledger in line with a source: nothing if it already reflects state k; otherwise reverses what it holds
   and posts the lines for k (none when k is null). */
create or replace function public.ledger_set(b uuid, d date, memo text, st text, sid uuid, k text, lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare cur text; found_ boolean; rv jsonb;
begin
  select e.src_key, true into cur, found_ from public.ledger_entries e where e.src_type = st and e.src_id = sid order by e.no desc limit 1;
  if coalesce(found_, false) and cur is not distinct from k then return; end if;
  if not coalesce(found_, false) and k is null then return; end if;
  select jsonb_agg(jsonb_build_object('account', n.account, 'fund', n.fund, 'unit_id', n.unit_id, 'heading', n.heading, 'amount', -n.amount)) into rv from public.ledger_net(st, sid) n;
  if rv is not null then perform public.ledger_post(b, greatest(d, current_date), 'Reversed: ' || memo, st, sid, null, rv, true); end if;
  if k is not null then perform public.ledger_post(b, d, memo, st, sid, k, lines); end if;
end $$;
revoke execute on function public.ledger_set(uuid, date, text, text, uuid, text, jsonb) from public, authenticated;

/* Splits money received from a flat across the funds it owes, in proportion to what it owes each; anything over goes
   to the service charge as a credit. */
create or replace function public.ledger_alloc(u uuid, amt numeric) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare sc numeric; rf numeric; gr numeric; pos numeric; a_rf numeric; a_gr numeric;
begin
  select greatest(coalesce(sum(amount) filter (where fund = 'SC'), 0), 0), greatest(coalesce(sum(amount) filter (where fund = 'RF'), 0), 0), greatest(coalesce(sum(amount) filter (where fund = 'GR'), 0), 0)
    into sc, rf, gr from public.ledger_lines where account = '1100' and unit_id = u;
  pos := sc + rf + gr;
  if amt <= 0 or pos <= 0 then return jsonb_build_object('SC', amt, 'RF', 0, 'GR', 0); end if;
  if amt >= pos then return jsonb_build_object('SC', amt - rf - gr, 'RF', rf, 'GR', gr); end if;
  a_rf := round(amt * rf / pos, 2); a_gr := round(amt * gr / pos, 2);
  return jsonb_build_object('SC', amt - a_rf - a_gr, 'RF', a_rf, 'GR', a_gr);
end $$;
revoke execute on function public.ledger_alloc(uuid, numeric) from public, authenticated;

-- Lines for two accounts, one per fund in a split: debit account a, credit account c.
create or replace function public.ledger_pair(a text, c text, split jsonb, ua uuid, uc uuid) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select jsonb_build_object('account', a, 'fund', f, 'unit_id', ua, 'amount', (split->>f)::numeric) x from unnest(array['SC','RF','GR']) f where coalesce((split->>f)::numeric, 0) <> 0
    union all
    select jsonb_build_object('account', c, 'fund', f, 'unit_id', uc, 'amount', -(split->>f)::numeric) from unnest(array['SC','RF','GR']) f where coalesce((split->>f)::numeric, 0) <> 0) t $$;

-- Sources --------------------------------------------------------------------------------------------------------
create or replace function public.ledger_sync_demand(d uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.demands; un text; res numeric := 0; vat numeric := 0; l jsonb; frac numeric; lines jsonb; k text;
begin
  select * into r from public.demands where id = d; if r.id is null then return; end if;
  select coalesce(unit_code, unit) into un from public.units where id = r.unit_id;
  k := case when r.status = 'Issued' then 'issued' end;
  if k is not null then
    if r.kind = 'Service charge' then
      for l in select * from jsonb_array_elements(r.lines) loop
        select case when sum(bl.budget) > 0 then coalesce(sum(bl.budget) filter (where bl.reserve), 0) / sum(bl.budget) else 0 end into frac
          from public.schedules s join public.budget_lines bl on bl.schedule_id = s.id and bl.year_end = r.year_end
         where s.building_id = r.building_id and s.no = (l->>'no')::int;
        res := res + round(coalesce((l->>'amount')::numeric, 0) * coalesce(frac, 0), 2);
      end loop;
      lines := public.ledger_pair('1100', '4000', jsonb_build_object('SC', r.amount - res), r.unit_id, null)
            || public.ledger_pair('1100', '4100', jsonb_build_object('RF', res), r.unit_id, null);
    elsif r.kind = 'Balancing charge' then lines := public.ledger_pair('1100', '4300', jsonb_build_object('SC', r.amount), r.unit_id, null);
    elsif r.kind = 'Ground rent' then lines := public.ledger_pair('1100', '4200', jsonb_build_object('GR', r.amount), r.unit_id, null);
    elsif r.kind = 'Rent' then
      select coalesce(sum((x->>'amount')::numeric), 0) into vat from jsonb_array_elements(r.lines) x where x->>'name' ilike 'VAT%';
      lines := public.ledger_pair('1100', '4210', jsonb_build_object('GR', r.amount - vat), r.unit_id, null)
            || public.ledger_pair('1100', '2200', jsonb_build_object('GR', vat), r.unit_id, null);
    else lines := public.ledger_pair('1100', '4900', jsonb_build_object('SC', r.amount), r.unit_id, null); end if;
  end if;
  perform public.ledger_set(r.building_id, r.issue_date, format('%s demand %s, %s', r.kind, r.ref, un), 'demand', d, k, lines);
end $$;

create or replace function public.ledger_sync_invoice(i uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.invoices; lines jsonb; t uuid; memo text;
begin
  select * into r from public.invoices where id = i; if r.id is null then return; end if;
  memo := format('Invoice %s, %s', coalesce(nullif(trim(r.inv_no), ''), 'no number'), r.supplier);
  if r.status in ('Approved', 'Paid') then
    select jsonb_agg(jsonb_build_object('account', '5000', 'fund', r.fund, 'heading', p.heading, 'amount', p.amount)) || jsonb_build_array(jsonb_build_object('account', '2000', 'fund', r.fund, 'amount', -r.amount))
      into lines from public.invoice_parts(r) p;
  end if;
  perform public.ledger_set(r.building_id, coalesce(r.decided_at::date, r.date), memo, 'invoice', i,
    case when r.status in ('Approved', 'Paid') then 'approved:' || r.fund || ':' || r.amount || ':' || md5(coalesce(r.splits::text, r.heading)) end, lines);
  perform public.ledger_set(r.building_id, coalesce(r.paid_on, current_date), memo || ', paid', 'invoice_paid', i,
    case when r.status = 'Paid' then 'paid:' || r.fund || ':' || r.amount end,
    public.ledger_pair('2000', '1060', jsonb_build_object(r.fund, r.amount), null, null));
  for t in select id from public.bank_tx where invoice_id = i loop perform public.ledger_sync_bank(t); end loop;
end $$;

create or replace function public.ledger_sync_bank(t uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.bank_tx; k text; lines jsonb; f text; sp jsonb; m record; tot numeric;
begin
  select * into r from public.bank_tx where id = t; if r.id is null then return; end if;
  if r.manual_id is not null then
    select coalesce(sum(n.amount) filter (where n.fund = 'SC'), 0) sc, coalesce(sum(n.amount) filter (where n.fund = 'RF'), 0) rf, coalesce(sum(n.amount) filter (where n.fund = 'GR'), 0) gr
      into m from public.ledger_net('manual', r.manual_id) n where n.account = '1050';
    tot := greatest(m.sc, 0) + greatest(m.rf, 0) + greatest(m.gr, 0);
    if tot <= 0 then sp := jsonb_build_object('SC', r.amount);
    else sp := jsonb_build_object('RF', round(r.amount * greatest(m.rf, 0) / tot, 2), 'GR', round(r.amount * greatest(m.gr, 0) / tot, 2));
         sp := sp || jsonb_build_object('SC', r.amount - (sp->>'RF')::numeric - (sp->>'GR')::numeric); end if;
    k := 'manual:' || r.manual_id; lines := public.ledger_pair('1000', '1050', sp, null, null);
  elsif r.invoice_id is not null and r.status = 'Matched' then
    select fund into f from public.invoices where id = r.invoice_id;
    k := 'invoice:' || r.invoice_id || ':' || coalesce(f, 'SC'); lines := public.ledger_pair('1000', '1060', jsonb_build_object(coalesce(f, 'SC'), r.amount), null, null);
  elsif r.status = 'Matched' and r.unit_id is not null and r.amount > 0 then
    k := 'unit:' || r.unit_id;
    if exists (select 1 from public.ledger_entries e where e.src_type = 'bank' and e.src_id = t and e.src_key = k and e.no = (select max(no) from public.ledger_entries x where x.src_type = 'bank' and x.src_id = t)) then return; end if;
    lines := public.ledger_pair('1000', '1100', public.ledger_alloc(r.unit_id, r.amount), null, r.unit_id);
  elsif r.status = 'Bank charge' then k := 'charge'; lines := public.ledger_pair('1000', '5900', jsonb_build_object('SC', r.amount), null, null);
  elsif r.status = 'Not leaseholder' then k := 'other'; lines := public.ledger_pair('1000', '4900', jsonb_build_object('SC', r.amount), null, null);
  else k := 'identify'; lines := public.ledger_pair('1000', '2900', jsonb_build_object('SC', r.amount), null, null); end if;
  perform public.ledger_set(r.building_id, r.date, format('Bank %s: %s', to_char(r.date, 'DD/MM/YYYY'), left(r.description, 120)), 'bank', t, k, lines);
end $$;

create or replace function public.ledger_sync_manual(mid uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.manual_payments; k text; lines jsonb; un text;
begin
  select * into r from public.manual_payments where id = mid; if r.id is null then return; end if;
  k := case when r.reversed_at is null then 'entered' end;
  if k is not null and exists (select 1 from public.ledger_entries e where e.src_type = 'manual' and e.src_id = mid and e.src_key = 'entered'
       and e.no = (select max(no) from public.ledger_entries x where x.src_type = 'manual' and x.src_id = mid)) then return; end if;
  select coalesce(unit_code, unit) into un from public.units where id = r.unit_id;
  if k is not null then lines := public.ledger_pair('1050', '1100', public.ledger_alloc(r.unit_id, r.amount), null, r.unit_id); end if;
  perform public.ledger_set(r.building_id, r.received, format('%s received from %s%s', r.method, un, case when r.cheque_no is not null then ', cheque ' || r.cheque_no else '' end), 'manual', mid, k, lines);
end $$;

/* The client account's opening balance: the building's reserve is the reserve fund's share (up to the balance), the rest the service charge's. */
create or replace function public.ledger_sync_opening(b uuid) returns void language plpgsql security definer set search_path = public as $$
declare ob numeric; od date; rf numeric;
begin
  select coalesce(opening_balance, 0), opening_date into ob, od from public.bank_accounts where building_id = b;
  select greatest(coalesce(reserve, 0), 0) into rf from public.buildings where id = b;
  ob := coalesce(ob, 0); rf := least(rf, greatest(ob, 0));
  perform public.ledger_set(b, coalesce(od, current_date), 'Opening balance of the client account', 'opening', b, ob || '|' || rf || '|' || coalesce(od::text, ''),
    public.ledger_pair('1000', '3000', jsonb_build_object('SC', ob - rf, 'RF', rf), null, null));
end $$;

do $$ declare f text; begin
  foreach f in array array['ledger_sync_demand','ledger_sync_invoice','ledger_sync_bank','ledger_sync_manual','ledger_sync_opening'] loop
    execute format('revoke execute on function public.%I(uuid) from public, authenticated', f);
  end loop;
end $$;

create or replace function public.ledger_on_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'demands' then perform public.ledger_sync_demand(new.id);
  elsif tg_table_name = 'invoices' then perform public.ledger_sync_invoice(new.id);
  elsif tg_table_name = 'bank_tx' then perform public.ledger_sync_bank(new.id);
  elsif tg_table_name = 'manual_payments' then perform public.ledger_sync_manual(new.id);
  elsif tg_table_name = 'bank_accounts' then perform public.ledger_sync_opening(new.building_id);
  elsif tg_table_name = 'buildings' then
    if new.reserve is distinct from old.reserve then perform public.ledger_sync_opening(new.id); end if;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['demands','invoices','bank_tx','manual_payments','bank_accounts'] loop
    execute format('drop trigger if exists ledger_on_change on public.%I', t);
    execute format('create trigger ledger_on_change after insert or update on public.%I for each row execute function public.ledger_on_change()', t);
  end loop;
end $$;
drop trigger if exists ledger_on_change on public.buildings;
create trigger ledger_on_change after update of reserve on public.buildings for each row execute function public.ledger_on_change();

/* Posts everything for a building that is not in the ledger yet, then brings each flat's debtor balance in line with
   the flat's balance on the platform (an opening balance the first time, an adjustment after). */
create or replace function public.ledger_bring_in(b uuid, memo text) returns int language plpgsql security definer set search_path = public as $$
declare x record; n int := 0; od date;
begin
  perform public.ledger_sync_opening(b);
  for x in select id from public.demands where building_id = b order by issued_at loop perform public.ledger_sync_demand(x.id); end loop;
  for x in select id from public.invoices where building_id = b order by created_at loop perform public.ledger_sync_invoice(x.id); end loop;
  for x in select id from public.manual_payments where building_id = b order by entered_at loop perform public.ledger_sync_manual(x.id); end loop;
  for x in select id from public.bank_tx where building_id = b order by date, imported_at loop perform public.ledger_sync_bank(x.id); end loop;
  select coalesce((select opening_date from public.bank_accounts where building_id = b), current_date) into od;
  for x in select u.id, coalesce(u.unit_code, u.unit) un, u.balance - coalesce((select sum(l.amount) from public.ledger_lines l where l.account = '1100' and l.unit_id = u.id), 0) diff
             from public.units u where u.building_id = b loop
    if x.diff <> 0 then
      perform public.ledger_post(b, case when exists (select 1 from public.ledger_entries e where e.src_type = 'balance' and e.src_id = x.id) then current_date else od end,
        format('%s, %s', memo, x.un), 'balance', x.id, null, public.ledger_pair('1100', '3000', jsonb_build_object('SC', x.diff), x.id, null));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.ledger_bring_in(uuid, text) from public, authenticated;

-- Reports ----------------------------------------------------------------------------------------------------------
/* Trial balance for a period: each account and fund (expenditure by heading), with the balance before, the debits and
   credits in the period (leaving out the year end closing entry, so a closed year still shows its income and
   expenditure), and the balance at the end (after closing). Staff on the building. */
create or replace function public.ledger_trial(b uuid, dfrom date, dto date)
returns table (account text, fund text, heading text, opening numeric, debit numeric, credit numeric, closing numeric)
language sql stable security definer set search_path = public as $$
  select l.account, l.fund, case when l.account = '5000' then coalesce(l.heading, 'Other') else '' end,
         coalesce(sum(l.amount) filter (where e.date < dfrom), 0),
         coalesce(sum(l.amount) filter (where e.date between dfrom and dto and l.amount > 0 and e.src_type <> 'close'), 0),
         coalesce(-sum(l.amount) filter (where e.date between dfrom and dto and l.amount < 0 and e.src_type <> 'close'), 0),
         coalesce(sum(l.amount) filter (where e.date <= dto), 0)
    from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where l.building_id = b and public.is_staff() and public.can_see_building(b)
   group by 1, 2, 3 order by 1, 2, 3 $$;
grant execute on function public.ledger_trial(uuid, date, date) to authenticated;

/* Journal: newest first, with their lines. Filters by fund, account and flat. */
create or replace function public.ledger_journal(b uuid, f text default null, acct text default null, u uuid default null, lim int default 100, before_no bigint default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(j order by (j->>'no')::bigint desc), '[]'::jsonb) from (
    select jsonb_build_object('id', e.id, 'no', e.no, 'date', e.date, 'memo', e.memo, 'src_type', e.src_type, 'src_id', e.src_id, 'reversal', e.reversal,
             'by', p.short_name, 'at', e.created_at,
             'lines', (select jsonb_agg(jsonb_build_object('account', l.account, 'fund', l.fund, 'unit_id', l.unit_id, 'unit', coalesce(un.unit_code, un.unit), 'heading', l.heading, 'amount', l.amount) order by l.amount desc)
                         from public.ledger_lines l left join public.units un on un.id = l.unit_id where l.entry_id = e.id)) j
      from public.ledger_entries e left join public.profiles p on p.id = e.created_by
     where e.building_id = b and public.is_staff() and public.can_see_building(b)
       and (before_no is null or e.no < before_no)
       and (f is null and acct is null and u is null or exists (select 1 from public.ledger_lines l where l.entry_id = e.id
             and (f is null or l.fund = f) and (acct is null or l.account = acct) and (u is null or l.unit_id = u)))
     order by e.no desc limit least(greatest(coalesce(lim, 100), 1), 500)) t $$;
grant execute on function public.ledger_journal(uuid, text, text, uuid, int, bigint) to authenticated;

/* Checks: every fund balances; the ledger's bank balance equals the client account on the platform; each flat's
   debtor balance equals its balance on the platform. Also the closed years. */
create or replace function public.ledger_check(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare funds jsonb; bank numeric; plat numeric; units_ jsonb; nbad int; periods jsonb; n bigint;
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('fund', f, 'debits', d, 'credits', c) order by f), '[]') into funds
    from (select l.fund f, coalesce(sum(l.amount) filter (where l.amount > 0), 0) d, coalesce(-sum(l.amount) filter (where l.amount < 0), 0) c from public.ledger_lines l where l.building_id = b group by 1) t;
  select coalesce(sum(amount), 0) into bank from public.ledger_lines where building_id = b and account = '1000';
  plat := public.platform_balance(b, current_date);
  with x as (select u.id, coalesce(u.unit_code, u.unit) unit, u.balance, coalesce((select sum(l.amount) from public.ledger_lines l where l.account = '1100' and l.unit_id = u.id), 0) ledger
               from public.units u where u.building_id = b)
  select (select count(*) from x where x.balance <> x.ledger),
         coalesce((select jsonb_agg(jsonb_build_object('unit_id', id, 'unit', unit, 'balance', balance, 'ledger', ledger)) from (select * from x where x.balance <> x.ledger order by unit limit 50) y), '[]')
    into nbad, units_;
  select coalesce(jsonb_agg(jsonb_build_object('year_end', p.year_end, 'at', p.closed_at, 'by', pr.short_name) order by p.year_end desc), '[]') into periods
    from public.ledger_periods p left join public.profiles pr on pr.id = p.closed_by where p.building_id = b;
  select count(*) into n from public.ledger_entries where building_id = b;
  return jsonb_build_object('funds', funds, 'bank_ledger', bank, 'bank_platform', plat, 'units_out', nbad, 'units', units_, 'periods', periods, 'entries', n);
end $$;
grant execute on function public.ledger_check(uuid) to authenticated;

/* What a flat owes in each fund. Staff, or the flat's own leaseholder. */
create or replace function public.unit_funds(u uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('SC', coalesce(sum(amount) filter (where fund = 'SC'), 0), 'RF', coalesce(sum(amount) filter (where fund = 'RF'), 0), 'GR', coalesce(sum(amount) filter (where fund = 'GR'), 0))
    from public.ledger_lines l
   where l.account = '1100' and l.unit_id = u
     and exists (select 1 from public.units un where un.id = u and ((public.is_staff() and public.can_see_building(un.building_id))
                 or (public.my_role() = 'leaseholder' and u = (select unit_id from public.profiles where id = auth.uid())))) $$;
grant execute on function public.unit_funds(uuid) to authenticated;

-- Actions ----------------------------------------------------------------------------------------------------------
create or replace function public.fund_name(f text) returns text language sql immutable as $$
  select case f when 'SC' then 'service charge' when 'RF' then 'reserve fund' when 'GR' then 'ground rent' else f end $$;

/* Moves money between funds (for example the year's contribution into the reserve). Staff on the building. */
create or replace function public.ledger_transfer(b uuid, f_from text, f_to text, amt numeric, d date, memo text) returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; o uuid;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can move money between funds.'; end if;
  if f_from not in ('SC','RF','GR') or f_to not in ('SC','RF','GR') or f_from = f_to then raise exception 'Choose two different funds.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter an amount above £0.'; end if;
  if d > current_date then raise exception 'A transfer cannot be dated in the future.'; end if;
  if coalesce(trim(memo), '') = '' then raise exception 'Say what the transfer is for.'; end if;
  e := public.ledger_post(b, d, format('Transfer from %s to %s: %s', public.fund_name(f_from), public.fund_name(f_to), trim(memo)), 'transfer', null, null,
    jsonb_build_array(jsonb_build_object('account', '1000', 'fund', f_to, 'amount', amt), jsonb_build_object('account', '3100', 'fund', f_to, 'amount', -amt),
                      jsonb_build_object('account', '1000', 'fund', f_from, 'amount', -amt), jsonb_build_object('account', '3100', 'fund', f_from, 'amount', amt)));
  select org_id into o from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_entries', e, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Moved £%s from the %s to the %s: %s', to_char(amt, 'FM999,999,990.00'), public.fund_name(f_from), public.fund_name(f_to), trim(memo))));
  return e;
end $$;
grant execute on function public.ledger_transfer(uuid, text, text, numeric, date, text) to authenticated;

/* A manual journal (accruals, prepayments, corrections). CEO, senior manager or master admin. The bank and the
   leaseholder debtors cannot be journalled: they follow the statement and the flats' accounts. */
create or replace function public.ledger_journal_post(b uuid, d date, memo text, lines jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; o uuid; x jsonb; tot numeric := 0;
begin
  if not (public.my_role() in ('ceo', 'senior', 'admin') and public.can_see_building(b)) then raise exception 'Only the CEO, a senior manager or a master admin can post a journal.'; end if;
  if coalesce(trim(memo), '') = '' then raise exception 'Say what the journal is for.'; end if;
  if d > current_date then raise exception 'A journal cannot be dated in the future.'; end if;
  if jsonb_array_length(coalesce(lines, '[]')) < 2 then raise exception 'A journal needs at least two lines.'; end if;
  for x in select * from jsonb_array_elements(lines) loop
    if x->>'account' in ('1000', '1100') then raise exception 'The bank and leaseholder debtors follow the statement and the flats'' accounts, so they cannot be journalled.'; end if;
    if x->>'account' not in ('1050','1060','2000','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5900') then raise exception 'Unknown account %.', x->>'account'; end if;
    if x->>'account' = '5000' and coalesce(trim(x->>'heading'), '') = '' then raise exception 'Give the budget heading for expenditure.'; end if;
    tot := tot + abs(coalesce((x->>'amount')::numeric, 0));
  end loop;
  e := public.ledger_post(b, d, 'Journal: ' || trim(memo), 'journal', null, null, (select jsonb_agg(j.v - 'unit_id') from jsonb_array_elements(lines) j(v)));
  select org_id into o from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_entries', e, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Journal posted, £%s: %s', to_char(tot / 2, 'FM999,999,990.00'), trim(memo))));
  return e;
end $$;
grant execute on function public.ledger_journal_post(uuid, date, text, jsonb) to authenticated;

/* Closes a service charge year: moves each fund's income and expenditure for the year into its fund brought forward,
   so the reserve and the other funds carry forward. Nothing can then be posted on or before that date. */
create or replace function public.ledger_close_year(b uuid, ye date) returns jsonb language plpgsql security definer set search_path = public as $$
declare last date; lines jsonb; e uuid; o uuid; res jsonb;
begin
  if not (public.my_role() in ('ceo', 'senior', 'admin') and public.can_see_building(b)) then raise exception 'Only the CEO, a senior manager or a master admin can close a year.'; end if;
  if ye > current_date then raise exception 'That year has not ended yet.'; end if;
  select max(year_end) into last from public.ledger_periods where building_id = b;
  if last is not null and ye <= last then raise exception 'The ledger is already closed to %.', to_char(last, 'FMDD FMMonth YYYY'); end if;
  perform public.ledger_bring_in(b, 'Adjustment to agree with the flat''s balance');
  with t as (select l.account, l.fund, l.heading, sum(l.amount) s from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
              where l.building_id = b and e.date <= ye and (last is null or e.date > last) and l.account in ('3100','4000','4100','4200','4210','4300','4900','5000','5900')
              group by 1, 2, 3 having sum(l.amount) <> 0)
  select (select coalesce(jsonb_agg(jsonb_build_object('account', account, 'fund', fund, 'heading', heading, 'amount', -s)), '[]') from t)
      || (select coalesce(jsonb_agg(jsonb_build_object('account', '3000', 'fund', fund, 'amount', s)), '[]') from (select fund, sum(s) s from t group by 1) f),
         (select coalesce(jsonb_object_agg(fund, -s), '{}') from (select fund, sum(s) s from t group by 1) f)
    into lines, res;
  e := public.ledger_post(b, ye, format('Year end %s: income and expenditure carried to each fund', to_char(ye, 'FMDD FMMonth YYYY')), 'close', b, null, lines);
  select org_id into o from public.buildings where id = b;
  insert into public.ledger_periods (building_id, org_id, year_end, entry_id) values (b, o, ye, e);
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_periods', b, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Ledger closed to %s', to_char(ye, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('surplus', res, 'carried', (select coalesce(jsonb_object_agg(fund, -s), '{}') from (select fund, sum(amount) s from public.ledger_lines where building_id = b and account in ('3000','3100','4000','4100','4200','4210','4300','4900','5000','5900') group by 1) x));
end $$;
grant execute on function public.ledger_close_year(uuid, date) to authenticated;

/* Brings the ledger in line after anything changed a flat's balance outside it. CEO, senior manager or master admin. */
create or replace function public.ledger_align(b uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int; o uuid;
begin
  if not (public.my_role() in ('ceo', 'senior', 'admin') and public.can_see_building(b)) then raise exception 'Only the CEO, a senior manager or a master admin can do this.'; end if;
  n := public.ledger_bring_in(b, 'Adjustment to agree with the flat''s balance');
  select org_id into o from public.buildings where id = b;
  if n > 0 then
    insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
    values (o, b, 'ledger_entries', b, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Ledger brought in line with %s flat balance%s', n, case when n = 1 then '' else 's' end)));
  end if;
  return n;
end $$;
grant execute on function public.ledger_align(uuid) to authenticated;

-- Ground rent ------------------------------------------------------------------------------------------------------
create or replace function public.gr_amount(rent numeric, pfrom date, pto date) returns numeric language sql immutable as $$
  select round(rent * case when pto = (pfrom + interval '1 year')::date - 1 then 1
                           when extract(day from age(pto + 1, pfrom)) = 0 then (extract(year from age(pto + 1, pfrom)) * 12 + extract(month from age(pto + 1, pfrom))) / 12
                           else (pto - pfrom + 1)::numeric / 365 end, 2) $$;

/* Ground rent for a period, per flat with a ground rent in its lease. Flats already demanded for the period are marked done. */
create or replace function public.ground_rent_preview(b uuid, pfrom date, pto date)
returns table (unit_id uuid, unit text, unit_code text, leaseholder text, ground_rent numeric, amount numeric, done boolean)
language sql stable security definer set search_path = public as $$
  select u.id, u.unit, u.unit_code, u.leaseholder, u.ground_rent, public.gr_amount(u.ground_rent, pfrom, pto),
         exists (select 1 from public.demands d where d.unit_id = u.id and d.kind = 'Ground rent' and d.period = to_char(pfrom, 'YYYY-MM-DD') || ' to ' || to_char(pto, 'YYYY-MM-DD') and d.status = 'Issued')
    from public.units u
   where u.building_id = b and coalesce(u.ground_rent, 0) > 0 and u.use = 'Residential' and public.is_staff() and public.can_see_building(b) and pto >= pfrom
   order by u.unit_code nulls last, u.unit $$;
grant execute on function public.ground_rent_preview(uuid, date, date) to authenticated;

/* Issues the ground rent notices for a period. The law: the notice is in the prescribed form, gives the landlord's name
   and address, and the date due is not less than 30 nor more than 60 days after the notice (s166). */
create or replace function public.issue_ground_rent(b uuid, pfrom date, pto date, issued date, due date) returns jsonb language plpgsql security definer set search_path = public as $$
declare bl record; p record; n int := 0; tot numeric := 0; code text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can issue ground rent notices.'; end if;
  select * into bl from public.buildings where id = b;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then raise exception 'Add the landlord''s name and address for this building first.'; end if;
  if coalesce(trim((select ground_rent_notes from public.organisations where id = bl.org_id)), '') = '' then
    raise exception 'Enter the notes for ground rent notices in Settings first. The notice must be in the prescribed form.'; end if;
  if pto < pfrom or pto > (pfrom + interval '1 year')::date - 1 then raise exception 'The period must end after it starts, and be a year or less.'; end if;
  if due < issued + 30 or due > issued + 60 then raise exception 'The date due must be between 30 and 60 days after the notice (section 166).'; end if;
  code := coalesce(bl.code, upper(left(regexp_replace(bl.name, '[^A-Za-z]', '', 'g'), 3)));
  for p in select * from public.ground_rent_preview(b, pfrom, pto) x where not x.done and x.amount > 0 loop
    insert into public.demands (org_id, building_id, unit_id, ref, kind, year_end, period, issue_date, due_date, lines, amount)
    values (bl.org_id, b, p.unit_id, format('%s/GR/%s/%s', code, to_char(pfrom, 'YYMMDD'), coalesce(p.unit_code, p.unit)), 'Ground rent', pto,
            to_char(pfrom, 'YYYY-MM-DD') || ' to ' || to_char(pto, 'YYYY-MM-DD'), issued, due,
            jsonb_build_array(jsonb_build_object('no', 1, 'name', format('Ground rent, %s to %s', to_char(pfrom, 'FMDD FMMonth YYYY'), to_char(pto, 'FMDD FMMonth YYYY')), 'amount', p.amount)), p.amount);
    n := n + 1; tot := tot + p.amount;
  end loop;
  if n = 0 then raise exception 'Nothing to issue: no flat with a ground rent is left to demand for that period.'; end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (bl.org_id, b, 'demands', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Issued %s ground rent notice%s, %s to %s, £%s in total, due %s', n, case when n = 1 then '' else 's' end,
            to_char(pfrom, 'FMDD FMMonth YYYY'), to_char(pto, 'FMDD FMMonth YYYY'), to_char(tot, 'FM999,999,990.00'), to_char(due, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('issued', n, 'total', tot);
end $$;
grant execute on function public.issue_ground_rent(uuid, date, date, date, date) to authenticated;

/* The company's notes for ground rent notices, pasted exactly as prescribed. CEO, senior manager or master admin. */
create or replace function public.set_ground_rent_notes(t text) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; old text;
begin
  if public.my_role() not in ('ceo', 'senior', 'admin') then raise exception 'Only the CEO, a senior manager or a master admin can change the ground rent notes.'; end if;
  select org_id into o from public.profiles where id = auth.uid();
  if length(coalesce(trim(t), '')) < 100 then raise exception 'Paste the full notes for the notice; that looks too short.'; end if;
  select ground_rent_notes into old from public.organisations where id = o;
  update public.organisations set ground_rent_notes = trim(t), ground_rent_notes_by = auth.uid(), ground_rent_notes_at = now() where id = o;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, null, 'organisations', o, 'update', auth.uid(), jsonb_build_object('ground_rent_notes', old),
          jsonb_build_object('ground_rent_notes', trim(t), 'summary', 'Notes for ground rent notices updated'));
end $$;
grant execute on function public.set_ground_rent_notes(text) to authenticated;

create or replace function public.demand_settings() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('summary', o.demand_summary, 'by', p.short_name, 'at', o.demand_summary_at, 'org', o.name,
                            'gr_notes', o.ground_rent_notes, 'gr_by', g.short_name, 'gr_at', o.ground_rent_notes_at)
    from public.organisations o left join public.profiles p on p.id = o.demand_summary_by left join public.profiles g on g.id = o.ground_rent_notes_by
   where o.id = (select org_id from public.profiles where id = auth.uid()) and (public.is_staff() or public.my_role() = 'leaseholder');
$$;
grant execute on function public.demand_settings() to authenticated;

-- Bring every building's existing figures into the ledger as opening balances.
do $$ declare x record; begin
  for x in select id from public.buildings loop perform public.ledger_bring_in(x.id, 'Opening balance brought into the ledger'); end loop;
end $$;


-- ===== 20261218000026_contractor_v17.sql =====
-- JFM Property Platform V17: the contractor account brought up to the standard of the rest of the platform.
-- Job flow: accept or decline with a reason, book the visit, update progress, finish with photos and a sign off, invoice,
-- then see the invoice approved and paid. JFM is told at every step; a declined job can be sent to another contractor.
-- Each open job shows the building's access, parking and site contacts. Contractors keep their own insurance and
-- certificates up to date, with warnings to them and to JFM before anything expires. A job not accepted within 24 hours
-- gets a reminder. Alerts reach the contractor in the app, on their phone when the app is closed, and by email.

alter table public.purchase_orders add column if not exists cx_visit timestamptz;
alter table public.purchase_orders add column if not exists cx_visit_note text;
alter table public.purchase_orders add column if not exists cx_declined text;
alter table public.purchase_orders add column if not exists cx_declined_at timestamptz;
alter table public.purchase_orders add column if not exists cx_photos jsonb not null default '[]'::jsonb;
alter table public.purchase_orders add column if not exists cx_signoff jsonb;
alter table public.purchase_orders add column if not exists cx_nudged_at timestamptz;
alter table public.notifications add column if not exists emailed_at timestamptz;

-- Telling JFM: the person who raised the order, the building lead, staff on the building, the CEO and senior managers.
create or replace function public.cx_tell(b uuid, po_by uuid, msg text, urg boolean, lnk text) returns void language sql security definer set search_path = public as $$
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select distinct p.org_id, p.id, msg, urg, lnk from public.profiles p
   where p.org_id = (select org_id from public.buildings where id = b) and p.role::text <> 'contractor'
     and p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
     and (p.role::text in ('ceo','senior') or p.id = po_by or p.id = (select lead_id from public.buildings where id = b)
          or p.id in (select profile_id from public.building_staff where building_id = b)) $$;
create or replace function public.cx_tell_con(cid uuid, msg text, urg boolean) returns void language sql security definer set search_path = public as $$
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select org_id, id, msg, urg, '/contractor' from public.profiles where contractor_id = cid and role::text = 'contractor' $$;
revoke execute on function public.cx_tell(uuid, uuid, text, boolean, text), public.cx_tell_con(uuid, text, boolean) from public, anon, authenticated;

/* An open order of mine, locked for the change. */
create or replace function public.cx_my_order(po uuid) returns public.purchase_orders language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders;
begin
  select * into o from public.purchase_orders where id = po and contractor_id = public.my_contractor() for update;
  if not found then raise exception 'Works order not found.'; end if;
  if o.status <> 'Issued' then raise exception 'This works order is closed.'; end if;
  if o.cx_status = 'Declined' then raise exception 'You declined this job. JFM will send it to someone else.'; end if;
  return o;
end $$;
revoke execute on function public.cx_my_order(uuid) from public, anon, authenticated;

create or replace function public.cx_who() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select short_name from public.profiles where id = auth.uid()), 'Contractor') || ', ' || coalesce((select name from public.contractors where id = public.my_contractor()), '') $$;

create or replace function public.cx_step(o public.purchase_orders, st text, note text, pct int) returns jsonb language sql stable as $$
  select o.cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', public.cx_who(), 'status', st, 'note', left(trim(coalesce(note, '')), 500), 'pct', pct)) $$;

-- Progress, as before, but never on a declined job and never back to New.
create or replace function public.cx_progress(po uuid, st text, note text, pct int) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text;
begin
  if st not in ('Accepted','Scheduled','On site','In progress','Waiting for parts') then raise exception 'Choose a status.'; end if;
  select name into cn from public.contractors where id = o.contractor_id;
  pct := greatest(0, least(99, coalesce(pct, 0)));
  update public.purchase_orders set cx_status = st, cx_pct = pct, cx_updates = public.cx_step(o, st, note, pct) where id = po returning * into o;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s %s works order %s%s', cn, case st when 'Accepted' then 'accepted' else 'updated' end, o.ref,
    case when st = 'Accepted' then '' else ': ' || st end || case when coalesce(trim(note), '') <> '' and note <> 'Job accepted' then ' · ' || left(trim(note), 80) else '' end), false, '/contractors');
  return to_jsonb(o);
end $$;

/* Declining a job: a reason is required, JFM is told straight away, and the job can go to another contractor. */
create or replace function public.cx_decline(po uuid, why text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text;
begin
  if length(coalesce(trim(why), '')) < 3 then raise exception 'Say why you cannot take this job.'; end if;
  if o.cx_status not in ('New', 'Accepted', 'Scheduled') then raise exception 'This job has started. Message JFM instead.'; end if;
  select name into cn from public.contractors where id = o.contractor_id;
  update public.purchase_orders set cx_status = 'Declined', cx_declined = left(trim(why), 300), cx_declined_at = now(), cx_visit = null,
    cx_updates = public.cx_step(o, 'Declined', trim(why), 0) where id = po returning * into o;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s declined works order %s: %s. Send it to another contractor.', cn, o.ref, left(trim(why), 120)), true, '/contractors');
  return to_jsonb(o);
end $$;

/* Booking the visit: a date and time from now on, shown on the building's calendar. */
create or replace function public.cx_book(po uuid, at timestamptz, note text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text;
begin
  if at is null or at < now() - interval '5 minutes' then raise exception 'Choose a date and time from now on.'; end if;
  if at > now() + interval '1 year' then raise exception 'Choose a date within the next year.'; end if;
  select name into cn from public.contractors where id = o.contractor_id;
  update public.purchase_orders set cx_visit = at, cx_visit_note = nullif(left(trim(coalesce(note, '')), 300), ''),
    cx_status = case when cx_status in ('New', 'Accepted', 'Scheduled') then 'Scheduled' else cx_status end,
    cx_updates = public.cx_step(o, 'Scheduled', 'Visit booked for ' || to_char(at at time zone 'Europe/London', 'FMDy FMDD FMMon, HH24:MI') || case when coalesce(trim(note), '') <> '' then '. ' || trim(note) else '' end, coalesce(o.cx_pct, 0))
   where id = po returning * into o;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s booked a visit for works order %s: %s', cn, o.ref, to_char(at at time zone 'Europe/London', 'FMDy FMDD FMMon, HH24:MI')), false, '/contractors');
  return to_jsonb(o);
end $$;

/* Photos and certificates for a job (before, after, certificate, other). The file is already in the contractor's own folder. */
create or replace function public.cx_add_file(po uuid, kind text, fname text, fpath text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po);
begin
  if kind not in ('before', 'after', 'certificate', 'other') then raise exception 'Choose what the file is.'; end if;
  if coalesce(trim(fname), '') = '' or coalesce(fpath, '') = '' or split_part(fpath, '/', 1) <> public.my_contractor()::text then raise exception 'Upload the file first.'; end if;
  if jsonb_array_length(o.cx_photos) >= 40 then raise exception 'A job can have up to 40 files.'; end if;
  update public.purchase_orders set cx_photos = cx_photos || jsonb_build_array(jsonb_build_object('kind', kind, 'name', left(trim(fname), 120), 'path', fpath, 'at', now(), 'by', public.cx_who()))
   where id = po returning * into o;
  return to_jsonb(o);
end $$;

/* Job done: at least one after photo, and who signed it off on site. The invoice follows. */
create or replace function public.cx_done(po uuid, signed text, note text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text;
begin
  if o.cx_status = 'New' then raise exception 'Accept the job first.'; end if;
  if not exists (select 1 from jsonb_array_elements(o.cx_photos) x where x->>'kind' = 'after') then raise exception 'Add at least one photo of the finished work.'; end if;
  if length(coalesce(trim(signed), '')) < 2 then raise exception 'Say who signed the job off on site (for example the concierge), or your own name.'; end if;
  select name into cn from public.contractors where id = o.contractor_id;
  update public.purchase_orders set cx_status = 'Completed', cx_pct = 100, cx_signoff = jsonb_build_object('name', left(trim(signed), 80), 'note', nullif(left(trim(coalesce(note, '')), 300), ''), 'at', now(), 'by', public.cx_who()),
    cx_updates = public.cx_step(o, 'Completed', 'Job done, signed off by ' || trim(signed) || case when coalesce(trim(note), '') <> '' then '. ' || trim(note) else '' end, 100)
   where id = po returning * into o;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s finished works order %s, signed off by %s. The invoice follows.', cn, o.ref, trim(signed)), false, '/contractors');
  return to_jsonb(o);
end $$;

/* The invoice, as before, but not on a declined job. */
create or replace function public.cx_invoice(po uuid, no text, d date, amt numeric, note text, fname text, fpath text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); c uuid := public.my_contractor(); cn text; v public.invoices; ceo uuid;
begin
  if coalesce(trim(no), '') = '' then raise exception 'Enter your invoice number.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter the invoice amount.'; end if;
  if d is null or d > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
  if coalesce(trim(fname), '') = '' then raise exception 'Attach the invoice as a PDF.'; end if;
  if exists (select 1 from public.invoices where contractor_id = c and lower(trim(inv_no)) = lower(trim(no))) then raise exception 'You have already sent an invoice numbered %.', trim(no); end if;
  select name into cn from public.contractors where id = c;
  select id into ceo from public.profiles where org_id = o.org_id and role = 'ceo' limit 1;
  insert into public.invoices (org_id, building_id, supplier, contractor_id, po_id, heading, splits, description, amount, date, inv_no, approver_id, file_name, file_path, from_contractor)
  values (o.org_id, o.building_id, cn, c, o.id, o.heading,
    case when o.schedule is not null then jsonb_build_array(jsonb_build_object('heading', o.heading, 'schedule', o.schedule, 'amount', round(amt, 2))) end,
    coalesce(nullif(left(trim(coalesce(note, '')), 200), ''), 'Uploaded by ' || cn || ' from their contractor account'), round(amt, 2), d, trim(no),
    case when amt > public.approval_limit() then ceo end, trim(fname), fpath, true)
  returning * into v;
  update public.purchase_orders set status = 'Invoiced', cx_status = 'Completed', cx_pct = 100, cx_closed = now(),
    cx_updates = public.cx_step(o, 'Invoiced', 'Invoice ' || trim(no) || ' sent, works order closed.', 100) where id = po;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s sent invoice %s for works order %s%s. It is waiting in Invoice approvals.', cn, trim(no), o.ref,
    case when amt > o.amount * 1.1 then format(', %s over the order', to_char(round((amt / o.amount - 1) * 100), 'FM990') || '%') else '' end), amt > o.amount * 1.1, '/approvals');
  return to_jsonb(v);
end $$;

/* The contractor keeps their own insurance and certificates; JFM is told what changed. Documents are in their folder. */
create or replace function public.cx_compliance(ins jsonb, certs jsonb, docs jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); r public.contractors; cn text; d jsonb; x jsonb;
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  for x in select * from jsonb_array_elements(coalesce(docs, '[]'::jsonb)) loop
    if split_part(coalesce(x->>'path', ''), '/', 1) <> c::text then raise exception 'Upload the document first.'; end if;
  end loop;
  select * into r from public.contractors where id = c; cn := r.name;
  d := coalesce(r.details, '{}'::jsonb);
  if ins is not null then
    d := d || jsonb_build_object('ins', coalesce(d->'ins', '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
      'insurer', left(trim(ins->>'insurer'), 80), 'policy', left(trim(ins->>'policy'), 60),
      'pl_cover', nullif(ins->>'pl_cover', '')::numeric, 'pl_expiry', nullif(ins->>'pl_expiry', ''),
      'el_cover', nullif(ins->>'el_cover', '')::numeric, 'el_expiry', nullif(ins->>'el_expiry', ''))));
  end if;
  if certs is not null then
    d := d || jsonb_build_object('certs', coalesce((select jsonb_agg(jsonb_build_object('name', left(trim(z->>'name'), 80), 'number', left(trim(coalesce(z->>'number', '')), 40), 'expiry', nullif(z->>'expiry', '')))
      from jsonb_array_elements(certs) z where coalesce(trim(z->>'name'), '') <> ''), '[]'::jsonb));
  end if;
  if jsonb_array_length(coalesce(docs, '[]'::jsonb)) > 0 then
    d := d || jsonb_build_object('docs', coalesce(d->'docs', '[]'::jsonb) || (select jsonb_agg(jsonb_build_object('kind', left(coalesce(z->>'kind', 'Other'), 40), 'name', left(z->>'name', 120), 'path', z->>'path', 'at', now(), 'by', public.cx_who())) from jsonb_array_elements(docs) z));
  end if;
  d := d || jsonb_build_object('self_updated_at', now());
  update public.contractors set details = d, insurance_expiry = coalesce(nullif(d->'ins'->>'pl_expiry', '')::date, insurance_expiry) where id = c returning * into r;
  insert into public.notifications (org_id, to_id, body, link)
  select p.org_id, p.id, format('%s updated their %s.', cn, concat_ws(' and ', case when ins is not null then 'insurance' end, case when certs is not null then 'certificates' end,
           case when jsonb_array_length(coalesce(docs, '[]'::jsonb)) > 0 then 'documents' end)), '/contractors'
    from public.profiles p where p.org_id = r.org_id and p.role::text in ('ceo', 'senior');
  return to_jsonb(r);
end $$;

/* Staff send a declined (or not yet accepted) job to another contractor. The new contractor is told at once. */
create or replace function public.cx_reassign(po uuid, cid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders; old text; nn text; ins date;
begin
  select * into o from public.purchase_orders where id = po for update;
  if not found or not public.can_edit_building(o.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if o.status <> 'Issued' then raise exception 'This works order is closed.'; end if;
  if coalesce(o.cx_status, 'New') not in ('New', 'Declined') then raise exception 'The contractor has accepted this job. Message them first.'; end if;
  if cid = o.contractor_id then raise exception 'Choose a different contractor.'; end if;
  select name, insurance_expiry into nn, ins from public.contractors where id = cid and org_id = o.org_id;
  if nn is null then raise exception 'Contractor not found.'; end if;
  if ins is not null and ins < current_date then raise exception '%''s insurance expired on %. Update it before sending them work.', nn, to_char(ins, 'FMDD FMMonth YYYY'); end if;
  select name into old from public.contractors where id = o.contractor_id;
  update public.purchase_orders set contractor_id = cid, cx_sent = null, cx_status = null, cx_pct = null, cx_declined = null, cx_declined_at = null, cx_visit = null, cx_visit_note = null,
    cx_photos = '[]'::jsonb, cx_signoff = null, cx_nudged_at = null,
    cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', (select short_name from public.profiles where id = auth.uid()) || ' (JFM)', 'status', 'Reassigned', 'note', format('Sent to %s instead of %s', nn, old)))
   where id = po returning * into o;   -- cx_on_issue sends it to the new contractor
  return to_jsonb(o);
end $$;

/* Daily, and when anyone opens the app: reminders for jobs not accepted within 24 hours, and warnings before insurance,
   certificates or site cards expire (30 days before, and when expired), each once. */
create or replace function public.cx_checks() returns int language plpgsql security definer set search_path = public as $$
declare o record; c record; n int := 0; it record; w jsonb; org uuid := (select org_id from public.profiles where id = auth.uid());
begin
  for o in select p.*, b.name bname, x.name cname from public.purchase_orders p join public.buildings b on b.id = p.building_id join public.contractors x on x.id = p.contractor_id
            where p.status = 'Issued' and p.cx_status = 'New' and p.cx_sent < now() - interval '24 hours' and p.cx_nudged_at is null and (org is null or p.org_id = org) loop
    perform public.cx_tell_con(o.contractor_id, format('Reminder: works order %s at %s is waiting for you to accept or decline.', o.ref, o.bname), true);
    perform public.cx_tell(o.building_id, o.raised_by, format('%s has not accepted works order %s after 24 hours. Chase them or send it to someone else.', o.cname, o.ref), false, '/contractors');
    update public.purchase_orders set cx_nudged_at = now() where id = o.id; n := n + 1;
  end loop;
  for c in select * from public.contractors where org is null or org_id = org loop
    w := coalesce(c.details->'warned', '{}'::jsonb);
    for it in
      select * from (
        select 'Public liability insurance' what, coalesce(nullif(c.details->'ins'->>'pl_expiry', '')::date, c.insurance_expiry) d
        union all select 'Employers liability insurance', nullif(c.details->'ins'->>'el_expiry', '')::date
        union all select z->>'name', nullif(z->>'expiry', '')::date from jsonb_array_elements(coalesce(c.details->'certs', '[]'::jsonb)) z
        union all select 'Site card for ' || (z->>'name'), nullif(z->>'card_expiry', '')::date from jsonb_array_elements(coalesce(c.workers, '[]'::jsonb)) z) t
      where t.d is not null and t.d <= current_date + 30 loop
      declare st text := case when it.d < current_date then 'expired' else 'soon' end; k text := it.what || '|' || it.d;
      begin
        if w->>k is distinct from st then
          perform public.cx_tell_con(c.id, case when st = 'expired' then format('%s expired on %s. Upload the new one in your account: JFM cannot send you work until it is in date.', it.what, to_char(it.d, 'FMDD FMMonth YYYY'))
                                                else format('%s expires on %s. Upload the renewal in your account before then.', it.what, to_char(it.d, 'FMDD FMMonth YYYY')) end, st = 'expired');
          insert into public.notifications (org_id, to_id, body, link)
          select p.org_id, p.id, format('%s: %s %s %s.', c.name, it.what, case when st = 'expired' then 'expired on' else 'expires on' end, to_char(it.d, 'FMDD FMMonth YYYY')), '/contractors'
            from public.profiles p where p.org_id = c.org_id and p.role::text in ('ceo', 'senior');
          w := w || jsonb_build_object(k, st); n := n + 1;
        end if;
      end;
    end loop;
    if w is distinct from coalesce(c.details->'warned', '{}'::jsonb) then update public.contractors set details = details || jsonb_build_object('warned', w) where id = c.id; end if;
  end loop;
  return n;
end $$;

/* Telling the contractor when JFM decides on their invoice, and when it is paid. */
create or replace function public.cx_invoice_news() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.from_contractor and new.contractor_id is not null and new.status is distinct from old.status then
    perform public.cx_tell_con(new.contractor_id, case new.status
      when 'Approved' then format('Invoice %s for %s + VAT was approved. Payment follows.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'))
      when 'Rejected' then format('Invoice %s was not approved: %s. Message JFM if you have questions.', new.inv_no, coalesce(new.reason, 'no reason given'))
      when 'Paid' then format('Invoice %s for %s + VAT was paid%s.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'), case when new.paid_on is not null then ' on ' || to_char(new.paid_on, 'FMDD FMMonth YYYY') else '' end)
      else format('Invoice %s is now: %s.', new.inv_no, new.status) end, new.status = 'Rejected');
  end if;
  return new;
end $$;
drop trigger if exists cx_invoice_news on public.invoices;
create trigger cx_invoice_news after update of status on public.invoices for each row execute function public.cx_invoice_news();

/* The contractor's own account in one read: now with each open job's access details and the invoices' progress. */
create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) - 'details' || jsonb_build_object('details', coalesce(x.details, '{}'::jsonb) - 'warned') from public.contractors x where x.id = c),
    'me', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'short_name', p.short_name, 'email', p.email, 'phone', p.phone) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''),
        'b_site', case when o.status = 'Issued' and coalesce(o.cx_status, 'New') <> 'Declined' then jsonb_strip_nulls(jsonb_build_object('access', b.site->>'access', 'parking', b.site->>'parking', 'contacts', b.site->>'contacts', 'notes', b.site->>'notes')) end,
        'issued_by', (select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'email', p.email) from public.profiles p where p.id = coalesce(o.decided_by, o.raised_by)))
        order by o.created_at desc)
       from public.purchase_orders o join public.buildings b on b.id = o.building_id where o.contractor_id = c and (o.cx_sent is not null or o.status in ('Issued','Invoiced'))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'po_id', v.po_id, 'inv_no', v.inv_no, 'amount', v.amount, 'date', v.date, 'status', v.status, 'reason', v.reason,
        'decided_at', v.decided_at, 'paid_on', v.paid_on, 'file_name', v.file_name, 'created_at', v.created_at) order by v.created_at desc)
       from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 40) n), '[]'::jsonb),
    'alerts', exists (select 1 from public.push_subscriptions where profile_id = auth.uid()));
end $$;

/* Alerts when the app is closed now go to contractors by email as well (send-push sends it when email is connected). */
create or replace function public.push_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare c public.push_config;
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.to_id)
     and not exists (select 1 from public.profiles where id = new.to_id and role::text = 'contractor' and coalesce(email, '') like '%@%') then return new; end if;
  select * into c from public.push_config where id = 1; if c.fn_url is null then return new; end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using c.fn_url, jsonb_build_object('notification_id', new.id), jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret);
  exception when others then null;
  end;
  return new;
end $$;

grant execute on function public.cx_progress(uuid, text, text, int), public.cx_decline(uuid, text), public.cx_book(uuid, timestamptz, text), public.cx_add_file(uuid, text, text, text),
  public.cx_done(uuid, text, text), public.cx_invoice(uuid, text, date, numeric, text, text, text), public.cx_compliance(jsonb, jsonb, jsonb), public.cx_reassign(uuid, uuid),
  public.cx_checks(), public.cx_portal() to authenticated;

-- Every morning where the database runs scheduled jobs; otherwise when staff or contractors open the app.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('jfm-contractor-checks') where exists (select 1 from cron.job where jobname = 'jfm-contractor-checks');
    perform cron.schedule('jfm-contractor-checks', '10 7 * * *', 'select public.cx_checks()');
  end if;
exception when others then null; end $$;


-- ===== 20261219000027_quotes.sql =====
-- JFM Property Platform V17.1: quote requests, as Re-Leased does them.
-- Staff ask several contractors to quote for a job, with a date the quotes are due. Each contractor sees the request in
-- their account (with an alert), and sends a price with its items, a note, how long it is valid and the quote as a PDF,
-- or declines. Staff compare the quotes side by side and accept one: it becomes a works order straight away (over
-- £5,000 it goes for approval as usual), the others are told they were not chosen. A request can also be cancelled.

create sequence if not exists public.quote_request_no start 1001;

create table if not exists public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  ref text not null,
  title text not null check (length(title) between 3 and 140),
  scope text not null check (length(scope) between 3 and 2000),
  heading text not null default 'Repairs and maintenance',
  schedule text,
  task_id uuid references public.tasks (id) on delete set null,
  needed_by date,
  due_by date not null,
  status text not null default 'Open' check (status in ('Open', 'Awarded', 'Cancelled')),
  reason text,
  po_id uuid references public.purchase_orders (id),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists quote_requests_b on public.quote_requests (building_id, created_at desc);

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  request_id uuid not null references public.quote_requests (id) on delete cascade,
  contractor_id uuid not null references public.contractors (id),
  status text not null default 'Invited' check (status in ('Invited', 'Submitted', 'Declined', 'Accepted', 'Not chosen')),
  amount numeric(12,2),
  lines jsonb not null default '[]'::jsonb,
  note text,
  valid_until date,
  start_by date,
  file_name text,
  file_path text,
  reason text,
  invited_at timestamptz not null default now(),
  submitted_at timestamptz,
  decided_at timestamptz,
  unique (request_id, contractor_id)
);
create index if not exists quotes_c on public.quotes (contractor_id);

-- Visibility through helpers, so the two tables' rules never look at each other directly.
create or replace function public.quote_req_staff(req uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.my_role()::text <> 'contractor' and public.is_staff() and exists (select 1 from public.quote_requests r where r.id = req and public.can_see_building(r.building_id)) $$;
create or replace function public.quote_req_mine(req uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.quotes q where q.request_id = req and q.contractor_id = public.my_contractor()) $$;

alter table public.quote_requests enable row level security;
alter table public.quotes enable row level security;
drop policy if exists quote_requests_read on public.quote_requests;
create policy quote_requests_read on public.quote_requests for select to authenticated
  using ((public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(building_id)) or public.quote_req_mine(id));
drop policy if exists quotes_read on public.quotes;
create policy quotes_read on public.quotes for select to authenticated
  using (contractor_id = public.my_contractor() or public.quote_req_staff(request_id));
grant select on public.quote_requests, public.quotes to authenticated;
-- Written only through the functions below.

create or replace function public.quote_lines_ok(lines jsonb) returns numeric language plpgsql immutable as $$
declare bad int; total numeric;
begin
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) = 0 then return null; end if;
  select count(*) into bad from jsonb_array_elements(lines) l where coalesce(trim(l->>'d'), '') = '' or coalesce((l->>'qty')::numeric, 0) <= 0 or coalesce((l->>'price')::numeric, -1) < 0;
  if bad > 0 then raise exception 'Every line needs a description, a quantity above 0 and a price.'; end if;
  select round(sum((l->>'qty')::numeric * (l->>'price')::numeric), 2) into total from jsonb_array_elements(lines) l;
  return total;
end $$;

/* Staff ask contractors to quote. */
create or replace function public.quote_request_create(b uuid, title text, scope text, heading text, sched text, needed date, due date, cons uuid[], task uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.quote_requests; o uuid; c uuid; n int := 0; bn text; nm text; ins date;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can ask for quotes.'; end if;
  if length(coalesce(trim(title), '')) < 3 then raise exception 'Give the job a short title.'; end if;
  if length(coalesce(trim(scope), '')) < 3 then raise exception 'Describe the work to be quoted.'; end if;
  if due is null or due < current_date then raise exception 'Choose the date quotes are due, today or later.'; end if;
  if needed is not null and needed < due then raise exception 'The job cannot be needed before the quotes are due.'; end if;
  if coalesce(array_length(cons, 1), 0) = 0 then raise exception 'Choose at least one contractor to ask.'; end if;
  select org_id, name into o, bn from public.buildings where id = b;
  insert into public.quote_requests (org_id, building_id, ref, title, scope, heading, schedule, task_id, needed_by, due_by)
  values (o, b, 'Q' || nextval('public.quote_request_no'), trim(title), trim(scope), coalesce(nullif(trim(heading), ''), 'Repairs and maintenance'), nullif(trim(coalesce(sched, '')), ''), task, needed, due)
  returning * into r;
  foreach c in array cons loop
    select name, insurance_expiry into nm, ins from public.contractors where id = c and org_id = o;
    if nm is null then raise exception 'Contractor not found.'; end if;
    if ins is not null and ins < current_date then raise exception '%''s insurance expired on %. Choose another contractor or update it first.', nm, to_char(ins, 'FMDD FMMonth YYYY'); end if;
    insert into public.quotes (org_id, request_id, contractor_id) values (o, r.id, c) on conflict do nothing;
    perform public.cx_tell_con(c, format('Quote request %s at %s: %s. Quotes due by %s.', r.ref, bn, r.title, to_char(due, 'FMDD FMMonth YYYY')), false);
    n := n + 1;
  end loop;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'quote_requests', r.id, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Asked %s contractor%s to quote for %s (%s), due %s', n, case when n = 1 then '' else 's' end, r.title, r.ref, to_char(due, 'FMDD FMMonth YYYY'))));
  return to_jsonb(r);
end $$;

create or replace function public.quote_invite_more(req uuid, cons uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare r public.quote_requests; c uuid; n int := 0; nm text; ins date; bn text;
begin
  select * into r from public.quote_requests where id = req;
  if r.id is null or not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  select name into bn from public.buildings where id = r.building_id;
  foreach c in array coalesce(cons, '{}') loop
    select name, insurance_expiry into nm, ins from public.contractors where id = c and org_id = r.org_id;
    if nm is null then raise exception 'Contractor not found.'; end if;
    if ins is not null and ins < current_date then raise exception '%''s insurance expired on %.', nm, to_char(ins, 'FMDD FMMonth YYYY'); end if;
    insert into public.quotes (org_id, request_id, contractor_id) values (r.org_id, req, c) on conflict do nothing;
    if found then perform public.cx_tell_con(c, format('Quote request %s at %s: %s. Quotes due by %s.', r.ref, bn, r.title, to_char(r.due_by, 'FMDD FMMonth YYYY')), false); n := n + 1; end if;
  end loop;
  return n;
end $$;

/* The contractor's quote: items (or one total), a note, how long it is valid, when they could start, and the PDF. They
   can send it again with a new price until JFM decides. */
create or replace function public.cx_quote_submit(q uuid, amt numeric, items jsonb, msg text, valid date, start_on date, fname text, fpath text)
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
  update public.quotes set status = 'Submitted', amount = tot, lines = coalesce(items, '[]'::jsonb), note = nullif(left(trim(coalesce(msg, '')), 1000), ''), valid_until = valid, start_by = start_on,
    file_name = coalesce(nullif(trim(fname), ''), file_name), file_path = coalesce(fpath, file_path), reason = null, submitted_at = now() where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s %s a quote for %s (%s): %s + VAT', cn, case when again then 'sent a new' else 'sent' end, r.title, r.ref, to_char(tot, 'FM£999,999,990.00')), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

create or replace function public.cx_quote_decline(q uuid, why text) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; cn text;
begin
  select * into x from public.quotes where id = q and contractor_id = public.my_contractor() for update;
  if x.id is null then raise exception 'Quote request not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id;
  if r.status <> 'Open' or x.status not in ('Invited', 'Submitted') then raise exception 'This quote request is closed.'; end if;
  if length(coalesce(trim(why), '')) < 3 then raise exception 'Say why you cannot quote.'; end if;
  update public.quotes set status = 'Declined', reason = left(trim(why), 300), decided_at = now() where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s will not quote for %s (%s): %s', cn, r.title, r.ref, left(trim(why), 100)), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

/* Accepting a quote: it becomes a works order with the quote's items, for that contractor; the others are told. */
create or replace function public.quote_accept(q uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; p public.purchase_orders; cn text; bn text; y record;
begin
  select * into x from public.quotes where id = q for update;
  if x.id is null then raise exception 'Quote not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id for update;
  if not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can accept a quote.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if x.status <> 'Submitted' then raise exception 'Only a quote that has been sent can be accepted.'; end if;
  if x.valid_until is not null and x.valid_until < current_date then raise exception 'This quote expired on %. Ask the contractor to send it again.', to_char(x.valid_until, 'FMDD FMMonth YYYY'); end if;
  select name into cn from public.contractors where id = x.contractor_id;
  select name into bn from public.buildings where id = r.building_id;
  insert into public.purchase_orders (org_id, building_id, task_id, contractor_id, scope, heading, schedule, amount, needed_by, lines, quote_ref)
  values (r.org_id, r.building_id, r.task_id, x.contractor_id, left(r.title || ': ' || r.scope, 500), r.heading, r.schedule, x.amount, r.needed_by,
          case when jsonb_array_length(x.lines) > 0 then x.lines else jsonb_build_array(jsonb_build_object('d', r.title, 'qty', 1, 'price', x.amount)) end, left(r.ref, 40))
  returning * into p;
  update public.quotes set status = 'Accepted', decided_at = now() where id = q;
  for y in select * from public.quotes where request_id = r.id and id <> q and status in ('Invited', 'Submitted') loop
    update public.quotes set status = 'Not chosen', decided_at = now() where id = y.id;
    perform public.cx_tell_con(y.contractor_id, format('Thank you for quoting for %s at %s (%s). JFM chose another quote this time.', r.title, bn, r.ref), false);
  end loop;
  update public.quote_requests set status = 'Awarded', po_id = p.id, closed_at = now() where id = r.id;
  if p.status = 'Awaiting approval' then
    perform public.cx_tell_con(x.contractor_id, format('Your quote for %s (%s) was chosen. The works order follows once it is approved.', r.title, r.ref), false);
  end if;  -- an issued order tells the contractor itself
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'quote_requests', r.id, 'update', auth.uid(), null, jsonb_build_object('summary', format('Accepted %s''s quote for %s (%s), %s + VAT: works order %s %s', cn, r.title, r.ref, to_char(x.amount, 'FM£999,999,990.00'), p.ref, lower(p.status))));
  return jsonb_build_object('po', to_jsonb(p), 'request', r.id);
end $$;

create or replace function public.quote_cancel(req uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare r public.quote_requests; y record; bn text;
begin
  select * into r from public.quote_requests where id = req for update;
  if r.id is null or not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if length(coalesce(trim(why), '')) < 3 then raise exception 'Say why the request is cancelled.'; end if;
  select name into bn from public.buildings where id = r.building_id;
  update public.quote_requests set status = 'Cancelled', reason = left(trim(why), 300), closed_at = now() where id = req;
  for y in select * from public.quotes where request_id = req and status in ('Invited', 'Submitted') loop
    update public.quotes set status = 'Not chosen', decided_at = now(), reason = 'Request cancelled' where id = y.id;
    perform public.cx_tell_con(y.contractor_id, format('Quote request %s at %s (%s) was cancelled: %s', r.ref, bn, r.title, left(trim(why), 100)), false);
  end loop;
end $$;

/* Quote requests for a building, each with its quotes, for staff. */
create or replace function public.quote_list(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('by', (select short_name from public.profiles where id = r.created_by),
           'po_ref', (select ref from public.purchase_orders where id = r.po_id),
           'quotes', (select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('contractor', c.name, 'trade', c.trade, 'insurance_expiry', c.insurance_expiry) order by q.amount nulls last, c.name), '[]'::jsonb)
                        from public.quotes q join public.contractors c on c.id = q.contractor_id where q.request_id = r.id)) order by r.created_at desc), '[]'::jsonb)
    from public.quote_requests r where r.building_id = b and public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(b) $$;

/* The contractor's account now includes their quote requests. */
create or replace function public.cx_quotes() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('ref', r.ref, 'title', r.title, 'scope', r.scope, 'due_by', r.due_by, 'needed_by', r.needed_by, 'req_status', r.status,
           'b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''), 'by', (select full_name from public.profiles where id = r.created_by)) order by r.created_at desc), '[]'::jsonb)
    from public.quotes q join public.quote_requests r on r.id = q.request_id join public.buildings b on b.id = r.building_id
   where q.contractor_id = public.my_contractor() $$;

/* A quote's PDF, for staff on the building or the contractor who sent it. */
create or replace function public.quote_file_ok(path text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.quotes q join public.quote_requests r on r.id = q.request_id
                  where q.file_path = path and (q.contractor_id = public.my_contractor() or (public.is_staff() and public.can_see_building(r.building_id)))) $$;

grant execute on function public.quote_request_create(uuid, text, text, text, text, date, date, uuid[], uuid), public.quote_invite_more(uuid, uuid[]),
  public.cx_quote_submit(uuid, numeric, jsonb, text, date, date, text, text), public.cx_quote_decline(uuid, text), public.quote_accept(uuid), public.quote_cancel(uuid, text),
  public.quote_list(uuid), public.cx_quotes(), public.quote_file_ok(text) to authenticated;

/* Live updates: a quote arriving shows on the staff screen without a refresh. */
do $$ begin
  alter publication supabase_realtime add table public.quotes;
exception when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.quote_requests;
exception when others then null; end $$;


-- ===== 20261220000028_resident_portal.sql =====
/* V18: the residents' portal.
   1. Maintenance reports (BR): residents report a maintenance issue for their building, with photos. Each gets a
      reference (BR1001 onwards), lands in the building's Reports (BR) tab and alerts the building team. Staff move it
      on, raise a work from it, and the resident follows every step.
   2. Polls: staff ask the residents of a building a question; residents vote (and can change their vote until it
      closes); staff see the results and turnout, residents see the results once they have voted. */

/* ---------- 1. Maintenance reports ---------- */
create sequence if not exists public.resident_report_no start 1001;

create table if not exists public.resident_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  raised_by uuid not null references public.profiles (id) default auth.uid(),
  ref text not null,
  category text not null default 'Other' check (category in ('Leak or water','Lights and electrics','Lift','Doors, entry and keys','Heating and hot water','Bins and rubbish','Cleaning','Damage','Pests','Other')),
  location text not null default '' check (length(location) <= 120),
  urgency text not null default 'Normal' check (urgency in ('Normal','Urgent')),
  subject text not null check (length(trim(subject)) between 3 and 120),
  details text not null check (length(trim(details)) between 3 and 2000),
  photos jsonb not null default '[]'::jsonb,      -- [{name, path}] in the v18-resident-reports store
  status text not null default 'Received' check (status in ('Received','Acknowledged','In progress','Resolved','Closed')),
  response text check (response is null or length(response) <= 1000),
  task_id uuid references public.tasks (id) on delete set null,
  history jsonb not null default '[]'::jsonb,     -- [{at, status, note, by}] shown to the resident
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists resident_reports_ref on public.resident_reports (org_id, ref);
create index if not exists resident_reports_building_idx on public.resident_reports (building_id, created_at desc);

alter table public.resident_reports enable row level security;
drop policy if exists rr_read on public.resident_reports;
create policy rr_read on public.resident_reports for select to authenticated using (
  org_id = public.my_org() and (raised_by = auth.uid() or (public.is_staff() and public.can_see_building(building_id))));
drop policy if exists rr_raise on public.resident_reports;
create policy rr_raise on public.resident_reports for insert to authenticated with check (
  raised_by = auth.uid() and not public.is_staff() and building_id = (select building_id from public.profiles where id = auth.uid()));
drop policy if exists rr_staff on public.resident_reports;
create policy rr_staff on public.resident_reports for update to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id));
grant select, insert, update on public.resident_reports to authenticated;

/* The building team: its lead and everyone working on it. */
create or replace function public.building_team_tell(b uuid, msg text, urg boolean, lnk text) returns void language sql security definer set search_path = public as $$
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select distinct p.org_id, p.id, msg, urg, lnk from public.profiles p
   where p.org_id = (select org_id from public.buildings where id = b) and p.role::text not in ('contractor','leaseholder','tenant')
     and p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
     and (p.id = (select lead_id from public.buildings where id = b) or p.id in (select profile_id from public.building_staff where building_id = b)
          or (urg and p.role::text in ('ceo','senior'))) $$;
revoke execute on function public.building_team_tell(uuid, text, boolean, text) from public, anon, authenticated;

create or replace function public.resident_report_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare me record; who text; bname text;
begin
  select * into me from public.profiles where id = auth.uid();
  who := coalesce(me.short_name || coalesce(' (' || me.title || ')', ''), 'JFM');
  select name into bname from public.buildings where id = new.building_id;
  if tg_op = 'INSERT' then
    new.org_id := coalesce(new.org_id, me.org_id); new.unit_id := coalesce(new.unit_id, me.unit_id);
    new.ref := 'BR' || nextval('public.resident_report_no');
    new.status := 'Received'; new.response := null; new.task_id := null;
    if jsonb_typeof(new.photos) <> 'array' or jsonb_array_length(new.photos) > 4 then raise exception 'Up to 4 photos.'; end if;
    if exists (select 1 from jsonb_array_elements(new.photos) x where coalesce(x->>'path', '') not like auth.uid()::text || '/%') then raise exception 'Photos must be your own uploads.'; end if;
    new.history := jsonb_build_array(jsonb_build_object('at', now(), 'status', 'Received', 'note', 'Report received', 'by', coalesce(me.short_name, 'Resident')));
    new.created_at := now(); new.updated_at := now();
    perform public.building_team_tell(new.building_id,
      case when new.urgency = 'Urgent' then 'URGENT maintenance reported at ' else 'Maintenance reported at ' end || bname || ' (' || new.ref || '): ' || new.subject
        || ', by ' || coalesce(me.full_name, 'a resident') || coalesce(', flat ' || (select unit from public.units where id = new.unit_id), ''),
      new.urgency = 'Urgent', '/buildings/' || new.building_id || '?tab=reports');
    return new;
  end if;
  if new.subject <> old.subject or new.details <> old.details or new.raised_by <> old.raised_by or new.building_id <> old.building_id
     or new.category <> old.category or new.location <> old.location or new.photos <> old.photos or new.ref <> old.ref then
    raise exception 'What the resident reported cannot be changed.';
  end if;
  if new.status in ('Resolved','Closed') and new.status <> old.status and coalesce(trim(new.response), '') = '' then
    raise exception 'Say what was done before marking it %.', lower(new.status);
  end if;
  if new.status is distinct from old.status or new.response is distinct from old.response or new.task_id is distinct from old.task_id or new.urgency is distinct from old.urgency then
    new.history := old.history || jsonb_build_array(jsonb_build_object('at', now(), 'status', new.status,
      'note', coalesce(nullif(trim(new.response), ''), case when new.task_id is distinct from old.task_id and new.task_id is not null then 'Linked to a work'
        when new.urgency is distinct from old.urgency then 'Marked ' || lower(new.urgency) else 'Status changed' end), 'by', who));
    new.updated_at := now();
    if new.raised_by <> auth.uid() and (new.status is distinct from old.status or new.response is distinct from old.response) then
      insert into public.notifications (org_id, to_id, body, urgent, link) values (new.org_id, new.raised_by,
        'Your report ' || new.ref || ' "' || new.subject || '" is now ' || lower(new.status) || coalesce(': ' || nullif(trim(new.response), ''), ''), false, '/buildings/' || new.building_id || '?tab=board');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists resident_report_rules on public.resident_reports;
create trigger resident_report_rules before insert or update on public.resident_reports for each row execute function public.resident_report_rules();
drop trigger if exists log_activity on public.resident_reports;
create trigger log_activity after insert or update or delete on public.resident_reports for each row execute function public.log_activity();

/* Photos: residents upload to their own folder; they and staff can read them. */
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('v18-resident-reports', 'v18-resident-reports', false) on conflict (id) do nothing;
    execute $p$drop policy if exists rr_photo_up on storage.objects$p$;
    execute $p$create policy rr_photo_up on storage.objects for insert to authenticated with check (bucket_id = 'v18-resident-reports' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$drop policy if exists rr_photo_read on storage.objects$p$;
    execute $p$create policy rr_photo_read on storage.objects for select to authenticated using (bucket_id = 'v18-resident-reports' and (public.is_staff() or (storage.foldername(name))[1] = auth.uid()::text))$p$;
  end if;
end $$;

/* ---------- 2. Polls ---------- */
create table if not exists public.polls (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  question text not null check (length(trim(question)) between 5 and 200),
  details text check (details is null or length(details) <= 1000),
  options jsonb not null,                          -- ["Yes","No", ...] 2 to 6
  audience text not null default 'All residents' check (audience in ('All residents','Leaseholders')),
  closes_on date not null,
  status text not null default 'Open' check (status in ('Open','Closed')),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists polls_building_idx on public.polls (building_id, created_at desc);
create table if not exists public.poll_votes (
  poll_id uuid not null references public.polls (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  choice int not null,
  voted_at timestamptz not null default now(),
  primary key (poll_id, profile_id)
);
alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;
/* Everything goes through the functions below; residents never read other people's votes. */
drop policy if exists polls_read on public.polls;
create policy polls_read on public.polls for select to authenticated using (
  org_id = public.my_org() and ((public.is_staff() and public.can_see_building(building_id))
    or (building_id = (select building_id from public.profiles where id = auth.uid()) and (audience = 'All residents' or (select role::text from public.profiles where id = auth.uid()) = 'leaseholder'))));
drop policy if exists poll_votes_mine on public.poll_votes;
create policy poll_votes_mine on public.poll_votes for select to authenticated using (profile_id = auth.uid());
grant select on public.polls, public.poll_votes to authenticated;

create or replace function public.poll_create(b uuid, q text, more text, opts text[], aud text, closes date) returns public.polls
language plpgsql security definer set search_path = public as $$
declare p public.polls; o text[]; bname text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can add a poll.'; end if;
  select array_agg(x) into o from (select trim(x) x from unnest(opts) x where trim(x) <> '') s;
  if coalesce(array_length(o, 1), 0) < 2 or array_length(o, 1) > 6 then raise exception 'Give between 2 and 6 answers.'; end if;
  if (select count(distinct lower(x)) from unnest(o) x) <> array_length(o, 1) then raise exception 'Each answer must be different.'; end if;
  if exists (select 1 from unnest(o) x where length(x) > 80) then raise exception 'Keep each answer under 80 characters.'; end if;
  if length(trim(coalesce(q, ''))) < 5 then raise exception 'Write the question.'; end if;
  if closes is null or closes < current_date then raise exception 'Choose a closing date, today or later.'; end if;
  if closes > current_date + 90 then raise exception 'A poll can run for up to 90 days.'; end if;
  if coalesce(aud, '') not in ('All residents','Leaseholders') then raise exception 'Choose who can vote.'; end if;
  if aud = 'All residents' and public.mentions_money(q || ' ' || coalesce(more, '') || ' ' || array_to_string(o, ' ')) then
    raise exception 'Polls for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  insert into public.polls (org_id, building_id, question, details, options, audience, closes_on)
  values ((select org_id from public.buildings where id = b), b, trim(q), nullif(trim(coalesce(more, '')), ''), to_jsonb(o), aud, closes) returning * into p;
  select name into bname from public.buildings where id = b;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select org_id, id, 'New poll at ' || bname || ': ' || p.question || ' Vote by ' || to_char(closes, 'DD Mon YYYY') || '.', false, '/buildings/' || b || '?tab=board'
    from public.profiles where building_id = b and (role::text = 'leaseholder' or (aud = 'All residents' and role::text = 'tenant'));
  return p;
end $$;

create or replace function public.poll_vote(p uuid, pick int) returns void language plpgsql security definer set search_path = public as $$
declare pl public.polls; me record;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into pl from public.polls where id = p;
  if pl.id is null or me.building_id is distinct from pl.building_id or me.role::text not in ('leaseholder','tenant')
     or (pl.audience = 'Leaseholders' and me.role::text <> 'leaseholder') then raise exception 'This poll is not open to you.'; end if;
  if pl.status <> 'Open' or pl.closes_on < current_date then raise exception 'This poll has closed.'; end if;
  if pick is null or pick < 0 or pick >= jsonb_array_length(pl.options) then raise exception 'Choose one of the answers.'; end if;
  insert into public.poll_votes (poll_id, profile_id, unit_id, choice) values (p, me.id, me.unit_id, pick)
  on conflict (poll_id, profile_id) do update set choice = excluded.choice, voted_at = now();
end $$;

create or replace function public.poll_close(p uuid) returns void language plpgsql security definer set search_path = public as $$
declare pl public.polls;
begin
  select * into pl from public.polls where id = p;
  if pl.id is null or not public.can_edit_building(pl.building_id) then raise exception 'Only staff on this building can close a poll.'; end if;
  if pl.status = 'Closed' then return; end if;
  update public.polls set status = 'Closed', closed_at = now() where id = p;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select distinct pl.org_id, v.profile_id, 'The poll "' || pl.question || '" has closed. See the results on the notice board.', false, '/buildings/' || pl.building_id || '?tab=board'
    from public.poll_votes v where v.poll_id = p;
end $$;

/* The building's polls with results: staff always see counts and turnout; residents see results once they have voted or the poll has closed. */
create or replace function public.poll_list(b uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare me record; st boolean;
begin
  select * into me from public.profiles where id = auth.uid();
  st := public.is_staff() and public.can_see_building(b);
  if not st and me.building_id is distinct from b then return '[]'::jsonb; end if;
  update public.polls set status = 'Closed', closed_at = coalesce(closed_at, now()) where building_id = b and status = 'Open' and closes_on < current_date;
  return coalesce((select jsonb_agg(x order by (x->>'open')::boolean desc, x->>'created_at' desc) from (
    select jsonb_build_object('id', p.id, 'question', p.question, 'details', p.details, 'options', p.options, 'audience', p.audience,
      'closes_on', p.closes_on, 'status', p.status, 'open', p.status = 'Open', 'created_at', p.created_at,
      'by', (select short_name from public.profiles where id = p.created_by),
      'mine', (select choice from public.poll_votes where poll_id = p.id and profile_id = auth.uid()),
      'votes', (select count(*) from public.poll_votes where poll_id = p.id),
      'eligible', (select count(*) from public.profiles where building_id = p.building_id and (role::text = 'leaseholder' or (p.audience = 'All residents' and role::text = 'tenant'))),
      'counts', case when st or p.status = 'Closed' or exists (select 1 from public.poll_votes where poll_id = p.id and profile_id = auth.uid())
        then (select jsonb_agg((select count(*) from public.poll_votes v where v.poll_id = p.id and v.choice = i) order by i) from generate_series(0, jsonb_array_length(p.options) - 1) i)
        else null end) x
    from public.polls p where p.building_id = b
      and (st or p.audience = 'All residents' or me.role::text = 'leaseholder')) s), '[]'::jsonb);
end $$;
grant execute on function public.poll_create(uuid, text, text, text[], text, date), public.poll_vote(uuid, int), public.poll_close(uuid), public.poll_list(uuid) to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.resident_reports; exception when others then null; end;
  begin alter publication supabase_realtime add table public.polls; exception when others then null; end;
end $$;


-- ===== 20261220000029_work_flats.sql =====
/* V18.1: flats involved in a work, and a private comment thread per flat.
   A manager can link a work to the flats it directly involves. Those residents follow the work (even when it is
   internal) and, if allowed, comment on it; staff reply in the same thread. Each flat sees only its own thread.

   Also closes a gap: residents no longer read the tasks table directly. They get works through resident_works(),
   which returns only what residents may see (title, stage, due date, public description), never internal notes,
   staff notes, checklists, files or assignment. */

create table if not exists public.work_flats (
  task_id uuid not null references public.tasks (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  can_comment boolean not null default true,
  added_by uuid references public.profiles (id) default auth.uid(),
  added_at timestamptz not null default now(),
  primary key (task_id, unit_id)
);
create table if not exists public.work_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  author_id uuid not null references public.profiles (id) default auth.uid(),
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists work_comments_idx on public.work_comments (task_id, unit_id, created_at);
alter table public.work_flats enable row level security;
alter table public.work_comments enable row level security;
/* Read and write only through the functions below. */
revoke all on public.work_flats, public.work_comments from anon, authenticated;

/* Residents stop reading tasks (and their notes, steps and files) directly. */
drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated using (
  (building_id is null and owner_id = auth.uid())
  or (building_id is not null and public.is_staff() and public.can_see_building(building_id))
  or (assign->>'to')::uuid = auth.uid());

/* What a resident may see of a building's works. */
create or replace function public.resident_works(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'org_id', t.org_id, 'building_id', t.building_id, 'ref', t.ref, 'title', t.title, 'category', t.category,
    'priority', t.priority, 'stage', t.stage, 'due', t.due, 'visibility', t.visibility, 'description', t.description, 'created_at', t.created_at, 'updated_at', t.updated_at,
    'owner_id', null, 'internal_note', null, 'assign', null, 'repeat', null,
    'my_flat', wf.unit_id is not null, 'can_comment', coalesce(wf.can_comment, false)) order by t.due nulls last), '[]'::jsonb)
  from public.tasks t
  join public.profiles me on me.id = auth.uid() and me.building_id = t.building_id and me.role::text in ('leaseholder','tenant')
  left join public.work_flats wf on wf.task_id = t.id and wf.unit_id = me.unit_id
  where t.building_id = b and (t.visibility = 'Residents' or wf.unit_id is not null) $$;

/* Staff link or unlink a flat, and choose whether it can comment. */
create or replace function public.work_flat_set(t uuid, u uuid, link boolean, comment boolean) returns void
language plpgsql security definer set search_path = public as $$
declare tk public.tasks; un public.units; was boolean;
begin
  select * into tk from public.tasks where id = t;
  if tk.id is null or tk.building_id is null or not public.can_edit_building(tk.building_id) then raise exception 'Only staff on this building can change who follows this work.'; end if;
  select * into un from public.units where id = u;
  if un.id is null or un.building_id <> tk.building_id then raise exception 'That flat is not in this building.'; end if;
  was := exists (select 1 from public.work_flats where task_id = t and unit_id = u);
  if not link then delete from public.work_flats where task_id = t and unit_id = u; return; end if;
  insert into public.work_flats (task_id, unit_id, can_comment) values (t, u, coalesce(comment, true))
  on conflict (task_id, unit_id) do update set can_comment = excluded.can_comment;
  if not was then
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'You can now follow the work "' || tk.title || '"' || case when coalesce(comment, true) then ' and comment on it' else '' end || ', as it involves your flat.', false, '/buildings/' || tk.building_id || '?tab=works'
      from public.profiles p where p.unit_id = u and p.role::text in ('leaseholder','tenant');
  end if;
end $$;

/* Staff: the flats on a work, with their threads' size. */
create or replace function public.work_flats_list(t uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tk public.tasks;
begin
  select * into tk from public.tasks where id = t;
  if tk.id is null or not (public.is_staff() and public.can_see_building(tk.building_id)) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('unit_id', wf.unit_id, 'unit', un.unit, 'can_comment', wf.can_comment, 'added_at', wf.added_at,
      'people', (select string_agg(full_name, ', ') from public.profiles where unit_id = wf.unit_id and role::text in ('leaseholder','tenant')),
      'comments', (select count(*) from public.work_comments c where c.task_id = t and c.unit_id = wf.unit_id),
      'last_resident', (select max(c.created_at) from public.work_comments c join public.profiles a on a.id = c.author_id where c.task_id = t and c.unit_id = wf.unit_id and a.role::text in ('leaseholder','tenant')))
    order by un.unit) from public.work_flats wf join public.units un on un.id = wf.unit_id where wf.task_id = t), '[]'::jsonb);
end $$;

/* One flat's thread on a work: staff on the building, or a resident of that flat. */
create or replace function public.work_thread(t uuid, u uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tk public.tasks;
begin
  select * into tk from public.tasks where id = t;
  if tk.id is null then return '[]'::jsonb; end if;
  if not ((public.is_staff() and public.can_see_building(tk.building_id))
          or exists (select 1 from public.profiles p join public.work_flats wf on wf.unit_id = p.unit_id and wf.task_id = t where p.id = auth.uid() and p.unit_id = u)) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'at', c.created_at, 'mine', c.author_id = auth.uid(),
      'staff', a.role::text not in ('leaseholder','tenant'),
      'who', case when a.role::text in ('leaseholder','tenant') then a.full_name else coalesce(a.short_name, 'JFM') || coalesce(' (' || a.title || ')', '') end) order by c.created_at)
    from public.work_comments c join public.profiles a on a.id = c.author_id where c.task_id = t and c.unit_id = u), '[]'::jsonb);
end $$;

create or replace function public.work_comment_add(t uuid, u uuid, msg text) returns void language plpgsql security definer set search_path = public as $$
declare tk public.tasks; me record; wf public.work_flats; flat text;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into tk from public.tasks where id = t;
  select * into wf from public.work_flats where task_id = t and unit_id = u;
  if tk.id is null or wf.task_id is null then raise exception 'This work is not shared with that flat.'; end if;
  if length(trim(coalesce(msg, ''))) = 0 then raise exception 'Write a comment.'; end if;
  if length(msg) > 1000 then raise exception 'Keep a comment under 1000 characters.'; end if;
  select unit into flat from public.units where id = u;
  if me.role::text in ('leaseholder','tenant') then
    if me.unit_id is distinct from u then raise exception 'You can only comment for your own flat.'; end if;
    if not wf.can_comment then raise exception 'Comments are not open on this work. Contact the team instead.'; end if;
    if tk.stage >= 4 then raise exception 'This work is complete, so comments are closed.'; end if;
    insert into public.work_comments (task_id, unit_id, body) values (t, u, trim(msg));
    insert into public.notifications (org_id, to_id, body, urgent, task_id)
    select distinct p.org_id, p.id, me.full_name || ' (flat ' || flat || ') commented on "' || tk.title || '": ' || left(trim(msg), 120), false, t
      from public.profiles p where p.id in (tk.owner_id, (select lead_id from public.buildings where id = tk.building_id)) or p.id in (select profile_id from public.building_staff where building_id = tk.building_id);
  elsif public.is_staff() and public.can_edit_building(tk.building_id) then
    insert into public.work_comments (task_id, unit_id, body) values (t, u, trim(msg));
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'The team replied on "' || tk.title || '": ' || left(trim(msg), 120), false, '/buildings/' || tk.building_id || '?tab=works'
      from public.profiles p where p.unit_id = u and p.role::text in ('leaseholder','tenant');
  else
    raise exception 'You cannot comment on this work.';
  end if;
end $$;
grant execute on function public.resident_works(uuid), public.work_flat_set(uuid, uuid, boolean, boolean), public.work_flats_list(uuid), public.work_thread(uuid, uuid), public.work_comment_add(uuid, uuid, text) to authenticated;


-- ===== 20261220000030_rmc.sql =====
/* V19: Resident Management Company (RMC) accounts.
   On request, the CEO (or a master admin) gives a building's RMC its own account(s): directors or the company
   secretary. They see more of their building than a leaseholder, within limits the CEO sets per building, and
   interact with jobs: comment on works and request new ones.

   What an RMC account can be given (per building, CEO only):
     works          works in progress and recently completed (title, stage, due, public description)
     works_comment  a conversation with the team on each work
     works_request  ask for a new job (lands in Reports (BR), marked as from the RMC)
     compliance     compliance register, insurance and site inspection results
     budget         this year's budget against spend, by heading
     reports        maintenance reported by residents, anonymised (no names or flats)
     invoices       supplier invoices on the building (supplier, heading, amount, status)
     arrears        the total owed by leaseholders (never who owes what)
   Never: residents' personal details, individual balances, staff notes, bank details, or other buildings.

   An RMC account is a resident-type profile (role leaseholder) with no flat, linked in rmc_members. It does not vote
   in residents' polls and is not counted as a resident. If a director is also a leaseholder, they keep a separate
   resident login for their flat. */

create table if not exists public.rmc_access (
  building_id uuid primary key references public.buildings (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  company text not null default '' check (length(company) <= 120),
  perms jsonb not null default '{"works":true,"works_comment":true,"works_request":true,"compliance":true,"budget":true,"reports":true,"invoices":false,"arrears":false}'::jsonb,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
create table if not exists public.rmc_members (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  position text not null default 'Director' check (length(position) between 2 and 60),
  active boolean not null default true,
  added_by uuid references public.profiles (id),
  added_at timestamptz not null default now()
);
create table if not exists public.rmc_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  author_id uuid not null references public.profiles (id) default auth.uid(),
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
alter table public.rmc_access enable row level security;
alter table public.rmc_members enable row level security;
alter table public.rmc_comments enable row level security;
revoke all on public.rmc_access, public.rmc_members, public.rmc_comments from anon, authenticated;

create or replace function public.is_ceo_level() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role::text in ('ceo','admin') from public.profiles where id = auth.uid()), false) $$;
/* The building of the signed in RMC account, if any. */
create or replace function public.my_rmc() returns uuid language sql stable security definer set search_path = public as $$
  select m.building_id from public.rmc_members m where m.profile_id = auth.uid() and m.active $$;
create or replace function public.rmc_can(p text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (a.perms->>p)::boolean from public.rmc_access a where a.building_id = public.my_rmc()), false) $$;

/* An RMC account is not a resident: no polls. */
create or replace function public.poll_vote(p uuid, pick int) returns void language plpgsql security definer set search_path = public as $$
declare pl public.polls; me record;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into pl from public.polls where id = p;
  if pl.id is null or me.building_id is distinct from pl.building_id or me.role::text not in ('leaseholder','tenant') or me.unit_id is null
     or (pl.audience = 'Leaseholders' and me.role::text <> 'leaseholder') then raise exception 'This poll is not open to you.'; end if;
  if pl.status <> 'Open' or pl.closes_on < current_date then raise exception 'This poll has closed.'; end if;
  if pick is null or pick < 0 or pick >= jsonb_array_length(pl.options) then raise exception 'Choose one of the answers.'; end if;
  insert into public.poll_votes (poll_id, profile_id, unit_id, choice) values (p, me.id, me.unit_id, pick)
  on conflict (poll_id, profile_id) do update set choice = excluded.choice, voted_at = now();
end $$;

/* ---------- CEO: settings and accounts ---------- */
create or replace function public.rmc_settings(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  return jsonb_build_object(
    'company', (select company from public.rmc_access where building_id = b),
    'perms', coalesce((select perms from public.rmc_access where building_id = b), '{"works":true,"works_comment":true,"works_request":true,"compliance":true,"budget":true,"reports":true,"invoices":false,"arrears":false}'::jsonb),
    'set_up', exists (select 1 from public.rmc_access where building_id = b),
    'can_edit', public.is_ceo_level() and public.can_see_building(b),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email, 'position', m.position, 'active', m.active, 'added_at', m.added_at) order by p.full_name)
       from public.rmc_members m join public.profiles p on p.id = m.profile_id where m.building_id = b), '[]'::jsonb));
end $$;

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

/* Staff see who is in the building's RMC on the reports and works screens. */
create or replace function public.rmc_names(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_staff() and public.can_see_building(b) then coalesce((select jsonb_object_agg(m.profile_id, m.position) from public.rmc_members m where m.building_id = b), '{}'::jsonb) else '{}'::jsonb end $$;

grant execute on function public.rmc_settings(uuid), public.rmc_set_access(uuid, text, jsonb), public.rmc_member_add(uuid, uuid, text), public.rmc_member_active(uuid, boolean),
  public.rmc_portal(), public.rmc_thread(uuid), public.rmc_comment_add(uuid, text), public.rmc_names(uuid), public.my_rmc() to authenticated;
revoke execute on function public.rmc_can(text), public.is_ceo_level() from public, anon;
grant execute on function public.rmc_can(text), public.is_ceo_level() to authenticated;


-- ===== 20261220000031_calendar_share.sql =====
/* V19: share calendar events with residents.
   A building's calendar event (key date or planned maintenance) can now run over a period (for example a section 20
   consultation, 30 days), carry a note for residents, and be shared with: all residents, or leaseholders only, of the
   whole building or chosen blocks (the building's service charge schedules). Staff only stays the default.
   Residents get a Calendar tab with the events shared with them, plus the due dates of works they can see. */

alter table public.key_dates add column if not exists ends date;
alter table public.key_dates add column if not exists details text check (details is null or length(details) <= 500);
alter table public.key_dates add column if not exists audience text not null default 'Staff';
alter table public.key_dates add column if not exists blocks uuid[];          -- schedules; null = the whole building
/* A contractor job's booked date, put on the calendar by the manager once the job is accepted. */
alter table public.key_dates add column if not exists po_id uuid references public.purchase_orders (id) on delete set null;
create unique index if not exists key_dates_po on public.key_dates (po_id) where po_id is not null;
alter table public.key_dates drop constraint if exists key_dates_kind_check;
alter table public.key_dates add constraint key_dates_kind_check check (kind in ('Key date','Planned maintenance','Section 20 consultation','Works','Access needed','Meeting','Other'));
alter table public.key_dates drop constraint if exists key_dates_audience_check;
alter table public.key_dates add constraint key_dates_audience_check check (audience in ('Staff','All residents','Leaseholders'));
alter table public.key_dates drop constraint if exists key_dates_ends_check;
alter table public.key_dates add constraint key_dates_ends_check check (ends is null or ends >= date);
alter table public.key_dates alter column what type text;
alter table public.key_dates drop constraint if exists key_dates_what_check;
alter table public.key_dates add constraint key_dates_what_check check (length(what) between 1 and 120);

/* The rules for a shared event: tenants see it only if it says nothing about money, blocks must be this building's. */
create or replace function public.key_date_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.audience = 'All residents' and public.mentions_money(new.what || ' ' || coalesce(new.details, '')) then
    raise exception 'Events for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  if new.blocks is not null then
    if cardinality(new.blocks) = 0 then new.blocks := null;
    elsif exists (select 1 from unnest(new.blocks) x where not exists (select 1 from public.schedules s where s.id = x and s.building_id = new.building_id)) then
      raise exception 'Choose blocks from this building.';
    end if;
  end if;
  if new.audience = 'Staff' then new.blocks := null; end if;
  if new.po_id is not null and not exists (select 1 from public.purchase_orders o where o.id = new.po_id and o.building_id = new.building_id
       and o.status in ('Issued','Invoiced') and coalesce(o.cx_status, 'New') not in ('New','Declined')) then
    raise exception 'Only a job the contractor has accepted can be put on the calendar.';
  end if;
  return new;
end $$;
drop trigger if exists key_date_rules on public.key_dates;
create trigger key_date_rules before insert or update on public.key_dates for each row execute function public.key_date_rules();

/* Tell the residents an event is shared with, once, when it is first shared. */
create or replace function public.key_date_tell() returns trigger language plpgsql security definer set search_path = public as $$
declare bname text;
begin
  if new.audience <> 'Staff' and (tg_op = 'INSERT' or old.audience = 'Staff') then
    select name into bname from public.buildings where id = new.building_id;
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'New on the ' || bname || ' calendar: ' || new.what || ', ' || to_char(new.date, 'DD Mon YYYY') || coalesce(' to ' || to_char(new.ends, 'DD Mon YYYY'), '') || '.', false,
           '/buildings/' || new.building_id || '?tab=calendar'
      from public.profiles p
     where p.building_id = new.building_id and p.unit_id is not null
       and (p.role::text = 'leaseholder' or (new.audience = 'All residents' and p.role::text = 'tenant'))
       and (new.blocks is null or exists (select 1 from public.apportionments a where a.unit_id = p.unit_id and a.schedule_id = any (new.blocks)));
  end if;
  return new;
end $$;
drop trigger if exists key_date_tell on public.key_dates;
create trigger key_date_tell after insert or update on public.key_dates for each row execute function public.key_date_tell();

/* A resident's calendar: shared events for them, and the due dates of works they can see. */
create or replace function public.resident_calendar(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me record;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.building_id is distinct from b or me.role::text not in ('leaseholder','tenant') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'date') from (
    select jsonb_build_object('id', k.id, 'kind', k.kind, 'title', k.what, 'details', k.details, 'date', k.date, 'ends', k.ends, 'every', k.every,
      'blocks', (select string_agg(s.name, ', ' order by s.no) from public.schedules s where s.id = any (k.blocks))) x
      from public.key_dates k
     where k.building_id = b and k.audience <> 'Staff'
       and (k.audience = 'All residents' or me.role::text = 'leaseholder')
       and (k.blocks is null or (me.unit_id is not null and exists (select 1 from public.apportionments a where a.unit_id = me.unit_id and a.schedule_id = any (k.blocks)))
            or exists (select 1 from public.rmc_members m where m.profile_id = me.id and m.building_id = b and m.active))
       and coalesce(k.ends, k.date) >= current_date - 60
    union all
    select jsonb_build_object('id', w->>'id', 'kind', 'Works', 'title', w->>'title', 'details', w->>'description', 'date', w->>'due', 'ends', null, 'every', null, 'blocks', null, 'work', true)
      from jsonb_array_elements(public.resident_works(b)) w where w->>'due' is not null and (w->>'stage')::int < 4
  ) s), '[]'::jsonb);
end $$;
grant execute on function public.resident_calendar(uuid) to authenticated;


-- ===== 20261220000032_blocks.sql =====
/* V19.1: blocks, set up per building, separate from service charge schedules.
   A lease may allow only one schedule while the development has five blocks. Each building now has its own list of
   blocks and every flat can be put in one. Calendar events, notice board posts and works shared with residents can be
   limited to chosen blocks, so only the residents of those blocks see them and are told, whoever pays for it. */

create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists blocks_name on public.blocks (building_id, lower(name));
alter table public.units add column if not exists block_id uuid references public.blocks (id) on delete set null;
create index if not exists units_block_idx on public.units (block_id);

alter table public.blocks enable row level security;
drop trigger if exists fill_org on public.blocks;
create trigger fill_org before insert on public.blocks for each row execute function public.fill_org();
drop trigger if exists log_activity on public.blocks;
create trigger log_activity after insert or update or delete on public.blocks for each row execute function public.log_activity();
drop policy if exists blocks_read on public.blocks;
create policy blocks_read on public.blocks for select to authenticated using (public.can_see_building(building_id));
drop policy if exists blocks_write on public.blocks;
create policy blocks_write on public.blocks for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());
grant select, insert, update, delete on public.blocks to authenticated;

/* Staff put flats in a block (or take them out with blk null). */
create or replace function public.assign_block(b uuid, flats uuid[], blk uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int; bn text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can set blocks.'; end if;
  if blk is not null and not exists (select 1 from public.blocks where id = blk and building_id = b) then raise exception 'That block is not in this building.'; end if;
  update public.units set block_id = blk where building_id = b and id = any (flats);
  get diagnostics n = row_count;
  select name into bn from public.blocks where id = blk;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, after)
  values ((select org_id from public.buildings where id = b), b, 'blocks', coalesce(blk, b), 'update', auth.uid(), jsonb_build_object('summary', n || ' flat' || case when n = 1 then '' else 's' end || case when blk is null then ' taken out of their block' else ' put in ' || bn end));
  return n;
end $$;
grant execute on function public.assign_block(uuid, uuid[], uuid) to authenticated;

create or replace function public.my_block() returns uuid language sql stable security definer set search_path = public as $$
  select u.block_id from public.profiles p join public.units u on u.id = p.unit_id where p.id = auth.uid() $$;
grant execute on function public.my_block() to authenticated;

create or replace function public.blocks_ok(b uuid, ids uuid[]) returns boolean language sql stable security definer set search_path = public as $$
  select ids is null or not exists (select 1 from unnest(ids) x where not exists (select 1 from public.blocks k where k.id = x and k.building_id = b)) $$;

/* ---------- Calendar events now use blocks ---------- */
/* Events shared by schedule in V19 are taken back to staff only, so nobody sees what they should not. */
update public.key_dates set audience = 'Staff', blocks = null where blocks is not null and not public.blocks_ok(building_id, blocks);

create or replace function public.key_date_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.audience = 'All residents' and public.mentions_money(new.what || ' ' || coalesce(new.details, '')) then
    raise exception 'Events for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  if new.blocks is not null and cardinality(new.blocks) = 0 then new.blocks := null; end if;
  if not public.blocks_ok(new.building_id, new.blocks) then raise exception 'Choose blocks from this building.'; end if;
  if new.audience = 'Staff' then new.blocks := null; end if;
  if new.po_id is not null and not exists (select 1 from public.purchase_orders o where o.id = new.po_id and o.building_id = new.building_id
       and o.status in ('Issued','Invoiced') and coalesce(o.cx_status, 'New') not in ('New','Declined')) then
    raise exception 'Only a job the contractor has accepted can be put on the calendar.';
  end if;
  return new;
end $$;

create or replace function public.key_date_tell() returns trigger language plpgsql security definer set search_path = public as $$
declare bname text;
begin
  if new.audience <> 'Staff' and (tg_op = 'INSERT' or old.audience = 'Staff') then
    select name into bname from public.buildings where id = new.building_id;
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'New on the ' || bname || ' calendar: ' || new.what || ', ' || to_char(new.date, 'DD Mon YYYY') || coalesce(' to ' || to_char(new.ends, 'DD Mon YYYY'), '') || '.', false,
           '/buildings/' || new.building_id || '?tab=calendar'
      from public.profiles p join public.units u on u.id = p.unit_id
     where p.building_id = new.building_id
       and (p.role::text = 'leaseholder' or (new.audience = 'All residents' and p.role::text = 'tenant'))
       and (new.blocks is null or u.block_id = any (new.blocks));
  end if;
  return new;
end $$;

create or replace function public.resident_calendar(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me record; blk uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.building_id is distinct from b or me.role::text not in ('leaseholder','tenant') then return '[]'::jsonb; end if;
  select block_id into blk from public.units where id = me.unit_id;
  return coalesce((select jsonb_agg(x order by x->>'date') from (
    select jsonb_build_object('id', k.id, 'kind', k.kind, 'title', k.what, 'details', k.details, 'date', k.date, 'ends', k.ends, 'every', k.every,
      'blocks', (select string_agg(bl.name, ', ' order by bl.sort, bl.name) from public.blocks bl where bl.id = any (k.blocks))) x
      from public.key_dates k
     where k.building_id = b and k.audience <> 'Staff'
       and (k.audience = 'All residents' or me.role::text = 'leaseholder')
       and (k.blocks is null or blk = any (k.blocks) or exists (select 1 from public.rmc_members m where m.profile_id = me.id and m.building_id = b and m.active))
       and coalesce(k.ends, k.date) >= current_date - 60
    union all
    select jsonb_build_object('id', w->>'id', 'kind', 'Works', 'title', w->>'title', 'details', w->>'description', 'date', w->>'due', 'ends', null, 'every', null, 'blocks', null, 'work', true)
      from jsonb_array_elements(public.resident_works(b)) w where w->>'due' is not null and (w->>'stage')::int < 4
  ) s), '[]'::jsonb);
end $$;

/* ---------- Notices for chosen blocks ---------- */
alter table public.notices add column if not exists blocks uuid[];
drop policy if exists notices_read on public.notices;
create policy notices_read on public.notices for select to authenticated using (
  public.can_see_building(building_id) and (public.is_staff()
    or ((ends is null or ends >= current_date) and (audience = 'All residents' or public.my_role() = 'leaseholder')
        and (blocks is null or public.my_block() = any (blocks) or public.my_rmc() = building_id))));
create or replace function public.notice_blocks_check() returns trigger language plpgsql as $$
begin
  if new.blocks is not null and cardinality(new.blocks) = 0 then new.blocks := null; end if;
  if not public.blocks_ok(new.building_id, new.blocks) then raise exception 'Choose blocks from this building.'; end if;
  return new;
end $$;
drop trigger if exists notice_blocks_check on public.notices;
create trigger notice_blocks_check before insert or update on public.notices for each row execute function public.notice_blocks_check();

/* ---------- Works shared with residents of chosen blocks ---------- */
alter table public.tasks add column if not exists blocks uuid[];
create or replace function public.task_blocks_check() returns trigger language plpgsql as $$
begin
  if new.blocks is not null and cardinality(new.blocks) = 0 then new.blocks := null; end if;
  if new.building_id is null then new.blocks := null; end if;
  if not public.blocks_ok(new.building_id, new.blocks) then raise exception 'Choose blocks from this building.'; end if;
  return new;
end $$;
drop trigger if exists task_blocks_check on public.tasks;
create trigger task_blocks_check before insert or update on public.tasks for each row execute function public.task_blocks_check();

create or replace function public.resident_works(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'org_id', t.org_id, 'building_id', t.building_id, 'ref', t.ref, 'title', t.title, 'category', t.category,
    'priority', t.priority, 'stage', t.stage, 'due', t.due, 'visibility', t.visibility, 'description', t.description, 'created_at', t.created_at, 'updated_at', t.updated_at,
    'owner_id', null, 'internal_note', null, 'assign', null, 'repeat', null,
    'my_flat', wf.unit_id is not null, 'can_comment', coalesce(wf.can_comment, false)) order by t.due nulls last), '[]'::jsonb)
  from public.tasks t
  join public.profiles me on me.id = auth.uid() and me.building_id = t.building_id and me.role::text in ('leaseholder','tenant')
  left join public.units mu on mu.id = me.unit_id
  left join public.work_flats wf on wf.task_id = t.id and wf.unit_id = me.unit_id
  where t.building_id = b and ((t.visibility = 'Residents' and (t.blocks is null or mu.block_id = any (t.blocks) or me.unit_id is null)) or wf.unit_id is not null) $$;

do $$ begin
  begin alter publication supabase_realtime add table public.blocks; exception when others then null; end;
end $$;


-- ===== 20261221000033_quote_visits.sql =====
/* V19.4: contractors can visit before quoting, and say how long the job takes.
   On a quote request a contractor can either send a price (with when they can start and how long it takes), or say
   they need to see it first and propose a date and time to visit. JFM is told and can confirm the visit (which can
   go on the building calendar). Once they have been, they send the price as usual. */

alter table public.quotes add column if not exists duration text check (duration is null or length(duration) <= 60);
alter table public.quotes add column if not exists visit_at timestamptz;
alter table public.quotes add column if not exists visit_note text check (visit_note is null or length(visit_note) <= 500);
alter table public.quotes add column if not exists visit_ok boolean not null default false;

drop function if exists public.cx_quote_submit(uuid, numeric, jsonb, text, date, date, text, text);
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
  perform public.cx_tell(r.building_id, r.created_by, format('%s %s a quote for %s (%s): %s + VAT%s%s', cn, case when again then 'sent a new' else 'sent' end, r.title, r.ref, to_char(tot, 'FM£999,999,990.00'), coalesce(', can start ' || to_char(start_on, 'DD Mon'), ''), coalesce(', takes ' || nullif(trim(takes), ''), '')), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

/* The contractor needs to see it first: propose a date and time to visit. */
create or replace function public.cx_quote_visit(q uuid, at_ timestamptz, msg text) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; cn text;
begin
  select * into x from public.quotes where id = q and contractor_id = public.my_contractor() for update;
  if x.id is null then raise exception 'Quote request not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id;
  if r.status <> 'Open' or x.status not in ('Invited','Submitted') then raise exception 'This quote request is closed.'; end if;
  if at_ is null or at_ < now() then raise exception 'Choose a date and time in the future.'; end if;
  if at_ > now() + interval '120 days' then raise exception 'Choose a visit within the next 4 months.'; end if;
  update public.quotes set visit_at = at_, visit_note = nullif(left(trim(coalesce(msg, '')), 500), ''), visit_ok = false where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s needs to see %s (%s) before quoting. Proposed visit: %s%s', cn, r.title, r.ref,
    to_char(at_ at time zone 'Europe/London', 'Dy DD Mon, HH24:MI'), coalesce('. ' || nullif(trim(msg), ''), '')), false, '/buildings/' || r.building_id || '?tab=quotes');
  return to_jsonb(x);
end $$;

/* JFM confirms the visit (or asks for another time). */
create or replace function public.quote_visit_reply(q uuid, ok boolean, msg text) returns void language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; bn text;
begin
  select * into x from public.quotes where id = q;
  select * into r from public.quote_requests where id = x.request_id;
  if x.id is null or not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if x.visit_at is null then raise exception 'No visit has been proposed.'; end if;
  select name into bn from public.buildings where id = r.building_id;
  if ok then
    update public.quotes set visit_ok = true where id = q;
    perform public.cx_tell_con(x.contractor_id, format('Visit confirmed: %s, %s, for %s (%s)%s', bn, to_char(x.visit_at at time zone 'Europe/London', 'Dy DD Mon, HH24:MI'), r.title, r.ref, coalesce('. ' || nullif(trim(msg), ''), '')), false);
  else
    if length(trim(coalesce(msg, ''))) < 3 then raise exception 'Say what time would suit instead.'; end if;
    update public.quotes set visit_at = null, visit_ok = false where id = q;
    perform public.cx_tell_con(x.contractor_id, format('Please propose another visit time for %s at %s (%s): %s', r.title, bn, r.ref, left(trim(msg), 200)), false);
  end if;
end $$;
grant execute on function public.cx_quote_submit(uuid, numeric, jsonb, text, date, date, text, text, text), public.cx_quote_visit(uuid, timestamptz, text), public.quote_visit_reply(uuid, boolean, text) to authenticated;


-- ===== 20261221000034_notification_spots.sql =====
/* V19.5: accepting a quote moves its work on (or creates the work), and
   tapping a notification takes you to the exact item and highlights it.
   Notifications about a quote request (Q1001) or a resident report (BR1001) now link to the right tab with the item's
   id (?tab=quotes&spot=... or ?tab=reports&spot=...). Done in one place, as the notification is saved, and applied to
   the notifications already there. */

create or replace function public.notification_spot(o uuid, lnk text, msg text) returns text language plpgsql stable security definer set search_path = public as $$
declare b text; rf text; xid uuid;
begin
  if lnk is null or lnk not like '/buildings/%' or lnk like '%spot=%' then return lnk; end if;
  b := split_part(split_part(substr(lnk, 12), '?', 1), '/', 1);
  rf := substring(msg from '\((Q[0-9]+)\)');
  if rf is not null then
    select r.id into xid from public.quote_requests r where r.ref = rf and r.building_id::text = b limit 1;
    if xid is not null then return '/buildings/' || b || '?tab=quotes&spot=' || xid; end if;
  end if;
  rf := coalesce(substring(msg from '\((BR[0-9]+)\)'), substring(msg from 'report (BR[0-9]+)'));
  if rf is not null then
    select x.id into xid from public.resident_reports x where x.ref = rf and x.org_id = o and x.building_id::text = b limit 1;
    if xid is not null then return '/buildings/' || b || '?tab=reports&spot=' || xid; end if;
  end if;
  return lnk;
end $$;

create or replace function public.notification_spot_set() returns trigger language plpgsql as $$
begin
  new.link := public.notification_spot(new.org_id, new.link, new.body);
  return new;
end $$;
drop trigger if exists notification_spot on public.notifications;
create trigger notification_spot before insert on public.notifications for each row execute function public.notification_spot_set();

/* Quote notifications that linked to the building's front page, and those already sent. */
update public.notifications set link = '/buildings/' || split_part(substr(link, 12), '?', 1) || '?tab=quotes'
 where link like '/buildings/%' and link not like '%?%' and body ~ '\(Q[0-9]+\)';
update public.notifications set link = public.notification_spot(org_id, link, body)
 where link like '/buildings/%' and link not like '%spot=%' and (body ~ '\(Q[0-9]+\)' or body ~ 'BR[0-9]+');

/* A new report alerts the team before the report row exists, so point those alerts at it once it does. */
create or replace function public.resident_report_spot() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.notifications set link = '/buildings/' || new.building_id || '?tab=reports&spot=' || new.id
   where link = '/buildings/' || new.building_id || '?tab=reports' and body like '%(' || new.ref || ')%' and created_at > now() - interval '1 minute';
  return null;
end $$;
drop trigger if exists resident_report_spot on public.resident_reports;
create trigger resident_report_spot after insert on public.resident_reports for each row execute function public.resident_report_spot();

/* Accepting a quote moves the work on and notes it on the work. */
create or replace function public.quote_accept(q uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; p public.purchase_orders; cn text; bn text; y record; tid uuid; made boolean := false;
begin
  select * into x from public.quotes where id = q for update;
  if x.id is null then raise exception 'Quote not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id for update;
  if not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can accept a quote.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if x.status <> 'Submitted' then raise exception 'Only a quote that has been sent can be accepted.'; end if;
  if x.valid_until is not null and x.valid_until < current_date then raise exception 'This quote expired on %. Ask the contractor to send it again.', to_char(x.valid_until, 'FMDD FMMonth YYYY'); end if;
  select name into cn from public.contractors where id = x.contractor_id;
  select name into bn from public.buildings where id = r.building_id;
  /* V19.5: every accepted quote has a work. Use the one the request was for, or create one. */
  tid := r.task_id;
  if tid is null or not exists (select 1 from public.tasks where id = tid) then
    insert into public.tasks (org_id, building_id, title, category, priority, due, visibility, owner_id, internal_note)
    values (r.org_id, r.building_id, left(r.title, 200), 'Maintenance', 'Medium', r.needed_by, 'Internal', auth.uid(), left('From quote request ' || r.ref || ': ' || r.scope, 500))
    returning id into tid;
    update public.quote_requests set task_id = tid where id = r.id; r.task_id := tid; made := true;
  end if;
  insert into public.purchase_orders (org_id, building_id, task_id, contractor_id, scope, heading, schedule, amount, needed_by, lines, quote_ref)
  values (r.org_id, r.building_id, r.task_id, x.contractor_id, left(r.title || ': ' || r.scope, 500), r.heading, r.schedule, x.amount, r.needed_by,
          case when jsonb_array_length(x.lines) > 0 then x.lines else jsonb_build_array(jsonb_build_object('d', r.title, 'qty', 1, 'price', x.amount)) end, left(r.ref, 40))
  returning * into p;
  update public.quotes set status = 'Accepted', decided_at = now() where id = q;
  for y in select * from public.quotes where request_id = r.id and id <> q and status in ('Invited', 'Submitted') loop
    update public.quotes set status = 'Not chosen', decided_at = now() where id = y.id;
    perform public.cx_tell_con(y.contractor_id, format('Thank you for quoting for %s at %s (%s). JFM chose another quote this time.', r.title, bn, r.ref), false);
  end loop;
  update public.quote_requests set status = 'Awarded', po_id = p.id, closed_at = now() where id = r.id;
  /* The work moves on, as when a works order is raised by hand: issued means Underway, waiting for approval means Arranging. */
  update public.tasks set stage = greatest(stage, case when p.status = 'Issued' then 3 else 2 end), updated_at = now() where id = tid and stage < 4;
  insert into public.task_notes (task_id, body) values (tid, left(format('Quote %s accepted: %s, %s + VAT. Works order %s %s.', r.ref, cn, to_char(x.amount, 'FM£999,999,990.00'), p.ref, case when p.status = 'Issued' then 'issued' else 'waiting for approval' end), 140));
  if p.status = 'Awaiting approval' then
    perform public.cx_tell_con(x.contractor_id, format('Your quote for %s (%s) was chosen. The works order follows once it is approved.', r.title, r.ref), false);
  end if;  -- an issued order tells the contractor itself
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'quote_requests', r.id, 'update', auth.uid(), null, jsonb_build_object('summary', format('Accepted %s''s quote for %s (%s), %s + VAT: works order %s %s', cn, r.title, r.ref, to_char(x.amount, 'FM£999,999,990.00'), p.ref, lower(p.status))));
  return jsonb_build_object('po', to_jsonb(p), 'request', r.id, 'task', tid, 'made_work', made);
end $$;


-- ===== 20261221000035_portfolio_notice_files.sql =====
/* V19.7: everyone working at the company can open every building, and notices can carry attachments.

   1. Whole portfolio for staff. Until now a key client manager or account manager saw only the buildings they lead or
      are put on. Now every member of staff can open, and work on, every building in their company, in case they are
      asked to cover it. Who leads a building, and who is told about it, are unchanged. Approving over the limit is
      unchanged (CEO and senior managers). Residents still see only their own building; contractors see none.
   2. Notice attachments. Staff can attach up to 5 files to a notice (a PDF, a photo, a letter). Residents who can see
      the notice can open them. Leaseholders and tenants cannot attach anything to the notice board. */

/* ---------- 1. Every building, for everyone working ---------- */
create or replace function public.can_see_building(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.buildings bl on bl.id = b and bl.org_id = p.org_id
    where p.id = auth.uid() and (
      p.role::text not in ('leaseholder', 'tenant', 'contractor')
      or (p.role::text in ('leaseholder', 'tenant') and p.building_id = b)))
$$;

/* ---------- 2. Notice attachments ---------- */
alter table public.notices add column if not exists files jsonb not null default '[]'::jsonb;   -- [{name, path, size, type}]

create or replace function public.notice_files_check() returns trigger language plpgsql as $$
begin
  if jsonb_typeof(new.files) <> 'array' then raise exception 'Attachments must be a list.'; end if;
  if jsonb_array_length(new.files) > 5 then raise exception 'Up to 5 attachments on a notice.'; end if;
  if jsonb_array_length(new.files) > 0 and not public.is_staff() then raise exception 'Only the building team can attach files to the notice board.'; end if;
  if exists (select 1 from jsonb_array_elements(new.files) x where coalesce(x->>'path', '') not like new.building_id::text || '/%' or coalesce(x->>'name', '') = '') then
    raise exception 'Attachments must be uploaded to this building.'; end if;
  return new;
end $$;
drop trigger if exists notice_files_check on public.notices;
create trigger notice_files_check before insert or update of files on public.notices for each row execute function public.notice_files_check();

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('v19-notice-files', 'v19-notice-files', false) on conflict (id) do nothing;
    execute $p$drop policy if exists nf_up on storage.objects$p$;
    execute $p$create policy nf_up on storage.objects for insert to authenticated with check (bucket_id = 'v19-notice-files' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$drop policy if exists nf_read on storage.objects$p$;
    execute $p$create policy nf_read on storage.objects for select to authenticated using (bucket_id = 'v19-notice-files' and (
      (public.is_staff() and public.can_see_building(((storage.foldername(name))[1])::uuid))
      or exists (select 1 from public.notices n where n.files @> jsonb_build_array(jsonb_build_object('path', name)))))$p$;
  end if;
end $$;


-- ===== 20261221000036_maintenance_wording.sql =====
/* V19.8: residents raise a maintenance issue, not a complaint. Only the wording changes: the alert to the building
   lead says "New maintenance issue at", the resident is told "Your maintenance issue ... is now", and a new one starts
   with "Maintenance issue raised". Earlier issues keep the words they were sent with. */
create or replace function public.complaint_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare me record; lead uuid; who text;
begin
  select * into me from public.profiles where id = auth.uid();
  who := coalesce(me.short_name || coalesce(' (' || me.title || ')', ''), 'JFM');
  if tg_op = 'INSERT' then
    new.org_id := coalesce(new.org_id, me.org_id); new.unit_id := coalesce(new.unit_id, me.unit_id);
    new.status := 'Received'; new.response := null; new.task_id := null;
    new.history := jsonb_build_array(jsonb_build_object('at', now(), 'status', 'Received', 'note', 'Maintenance issue raised', 'by', coalesce(me.short_name, 'Resident')));
    new.created_at := now(); new.updated_at := now();
    select lead_id into lead from public.buildings where id = new.building_id;
    if lead is not null then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, lead, 'New maintenance issue at ' || (select name from public.buildings where id = new.building_id) || ': ' || new.subject, false);
    end if;
    return new;
  end if;
  -- Residents cannot change an issue after raising it; staff cannot change what the resident wrote.
  if new.subject <> old.subject or new.details <> old.details or new.raised_by <> old.raised_by or new.building_id <> old.building_id then
    raise exception 'What the resident wrote cannot be changed.';
  end if;
  if new.status in ('Resolved','Closed') and new.status <> old.status and coalesce(trim(new.response), '') = '' then
    raise exception 'Say what was done before marking it %.', lower(new.status);
  end if;
  if new.status is distinct from old.status or new.response is distinct from old.response or new.task_id is distinct from old.task_id then
    new.history := old.history || jsonb_build_array(jsonb_build_object('at', now(), 'status', new.status,
      'note', coalesce(nullif(trim(new.response), ''), case when new.task_id is distinct from old.task_id and new.task_id is not null then 'Linked to a work' else 'Status changed' end), 'by', who));
    new.updated_at := now();
    if new.raised_by <> auth.uid() then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, new.raised_by, 'Your maintenance issue "' || new.subject || '" is now ' || lower(new.status) || coalesce(': ' || nullif(trim(new.response), ''), ''), false);
    end if;
  end if;
  return new;
end $$;


-- ===== 20261222000037_resident_portal_v20.sql =====
/* V20: the residents' portal, and staff only site details kept from residents.

   1. Staff only site details. A building's door codes and key safe (Access and entry), fire alarm panel, meter and
      stopcock locations, and staff notes are now kept in their own table, which only staff can read. Until now a
      resident could read them through the database, even though the app never showed them. The app still shows staff
      everything on the Site tab; contractors still get the access details on a job they are doing.
   2. Building information for residents. Staff write what residents should know (bins and recycling, parking, the fire
      assembly point, what to do in an emergency, out of hours numbers, the concierge, moving in and out, useful
      numbers). Residents read it on their Building information tab.
   3. Residents' own details. A leaseholder or tenant sees the details JFM holds for them and asks for changes (phone,
      email, address, who lives there, PEEP, emergency contact). The building team checks and approves or rejects each
      request, with a reason; the resident is told. Residents can also confirm their details are still right. */

/* ---------- 1. Staff only site details ---------- */
create table if not exists public.building_private (
  building_id uuid primary key references public.buildings (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  site jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now());
alter table public.building_private enable row level security;
drop policy if exists bp_staff on public.building_private;
create policy bp_staff on public.building_private for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
grant select on public.building_private to authenticated;

insert into public.building_private (building_id, org_id, site)
select id, org_id, jsonb_strip_nulls(jsonb_build_object('access', site->>'access', 'alarm', site->>'alarm', 'meters', site->>'meters', 'stopcock', site->>'stopcock', 'notes', site->>'notes'))
  from public.buildings
on conflict (building_id) do update set site = public.building_private.site || excluded.site;
update public.buildings set site = site - 'access' - 'alarm' - 'meters' - 'stopcock' - 'notes'
 where site ?| array['access', 'alarm', 'meters', 'stopcock', 'notes'];

create or replace function public.set_building_info(b uuid, new_site jsonb default null, new_facts jsonb default null)
returns public.buildings language plpgsql security definer set search_path = public as $$
declare r public.buildings; f text; priv constant text[] := array['access', 'alarm', 'meters', 'stopcock', 'notes'];
begin
  if not public.can_edit_building(b) then raise exception 'You are not on this building.'; end if;
  if new_facts is not null then
    foreach f in array array['acc_issued','hs','fra'] loop
      if (new_facts->>f) is not null and (new_facts->>f)::date > current_date then raise exception 'Dates cannot be in the future.'; end if;
    end loop;
  end if;
  if new_site is not null then
    insert into public.building_private (building_id, org_id, site)
    select b, org_id, (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(new_site) x(k, v) where k = any (priv)) from public.buildings where id = b
    on conflict (building_id) do update set site = excluded.site, updated_at = now();
    new_site := (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(new_site) x(k, v) where not (k = any (priv)));
  end if;
  update public.buildings set site = coalesce(new_site, site), facts = coalesce(new_facts, facts) where id = b returning * into r;
  r.site := r.site || coalesce((select site from public.building_private where building_id = b), '{}'::jsonb);
  return r;
end $$;
grant execute on function public.set_building_info(uuid, jsonb, jsonb) to authenticated;

/* However site details arrive (the Site tab, an import, a direct update), the staff only ones are moved across. */
create or replace function public.building_site_private() returns trigger language plpgsql security definer set search_path = public as $$
declare priv constant text[] := array['access', 'alarm', 'meters', 'stopcock', 'notes'];
begin
  if new.site ?| priv then
    insert into public.building_private (building_id, org_id, site)
    values (new.id, new.org_id, (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(new.site) x(k, v) where k = any (priv)))
    on conflict (building_id) do update set site = public.building_private.site || excluded.site, updated_at = now();
    update public.buildings set site = site - priv where id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists building_site_private on public.buildings;
create trigger building_site_private after insert or update of site on public.buildings for each row execute function public.building_site_private();

/* ---------- 2. Building information for residents ---------- */
alter table public.buildings add column if not exists resident_info jsonb not null default '{}'::jsonb;
create or replace function public.set_resident_info(b uuid, info jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not (public.is_staff() and public.can_edit_building(b)) then raise exception 'Only the building team can change building information.'; end if;
  if jsonb_typeof(info) <> 'object' then raise exception 'Building information must be a set of sections.'; end if;
  for k in select jsonb_object_keys(info) loop
    if k not in ('bins', 'parking', 'assembly', 'emergency', 'out_of_hours', 'concierge', 'moving', 'useful', 'other') then raise exception 'Unknown section %.', k; end if;
    if length(coalesce(info->>k, '')) > 2000 then raise exception 'Each section can be up to 2,000 characters.'; end if;
  end loop;
  if exists (select 1 from jsonb_each_text(info) x where x.value ~* '(key ?safe|door ?code|alarm ?code|code is|pin is)') then
    raise exception 'Do not put door codes, key safe or alarm codes in information residents can see.'; end if;
  update public.buildings set resident_info = jsonb_strip_nulls(info) where id = b;
  return info;
end $$;
grant execute on function public.set_resident_info(uuid, jsonb) to authenticated;

/* ---------- 3. Residents' own details ---------- */
create table if not exists public.detail_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  profile_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('leaseholder', 'tenant')),
  changes jsonb not null,
  before jsonb not null default '{}'::jsonb,
  note text check (note is null or length(note) <= 300),
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected', 'Withdrawn')),
  reason text, decided_by uuid references public.profiles (id), decided_at timestamptz,
  created_at timestamptz not null default now());
alter table public.detail_requests enable row level security;
drop policy if exists dr_read on public.detail_requests;
create policy dr_read on public.detail_requests for select to authenticated using (profile_id = auth.uid() or (public.is_staff() and public.can_see_building(building_id)));
grant select on public.detail_requests to authenticated;

create or replace function public.detail_fields(kind text) returns text[] language sql immutable as $$
  select case when kind = 'leaseholder' then array['lh_phone', 'lh_email', 'lh_addr', 'occ', 'help', 'help_note', 'ec_name', 'ec_rel', 'ec_phone']
              else array['t_phone', 't_email', 'occ', 'help', 'help_note', 'ec_name', 'ec_rel', 'ec_phone'] end $$;

/* What JFM holds for the signed in resident, only the fields that are theirs, and any request waiting. */
create or replace function public.my_details() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.profiles; u public.units; k text;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.role::text not in ('leaseholder', 'tenant') or me.unit_id is null then raise exception 'Only residents have details here.'; end if;
  select * into u from public.units where id = me.unit_id;
  k := me.role::text;
  return jsonb_build_object('kind', k, 'unit', u.unit, 'unit_code', u.unit_code, 'building', (select name from public.buildings where id = u.building_id),
    'name', case when k = 'leaseholder' then u.leaseholder else u.tenant end,
    'details', (select coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb) from jsonb_each(u.details) x where x.key = any (public.detail_fields(k))),
    'checked', u.details->>'checked', 'confirmed', u.details->>(k || '_confirmed'),
    'pending', (select to_jsonb(r) from public.detail_requests r where r.unit_id = u.id and r.profile_id = me.id and r.status = 'Pending' order by created_at desc limit 1),
    'history', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (select * from public.detail_requests where unit_id = u.id and profile_id = me.id order by created_at desc limit 10) r), '[]'::jsonb));
end $$;
grant execute on function public.my_details() to authenticated;

create or replace function public.detail_request(changes jsonb, msg text default null) returns public.detail_requests
language plpgsql security definer set search_path = public as $$
declare me public.profiles; u public.units; r public.detail_requests; k text; f text; ch jsonb := '{}'::jsonb; bf jsonb := '{}'::jsonb; bname text;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.role::text not in ('leaseholder', 'tenant') or me.unit_id is null then raise exception 'Only residents can ask to change their details.'; end if;
  select * into u from public.units where id = me.unit_id; k := me.role::text;
  if jsonb_typeof(changes) <> 'object' then raise exception 'Nothing to change.'; end if;
  for f in select jsonb_object_keys(changes) loop
    if not (f = any (public.detail_fields(k))) then raise exception 'You cannot change %.', f; end if;
    if length(coalesce(changes->>f, '')) > 300 then raise exception 'Each detail can be up to 300 characters.'; end if;
    if coalesce(changes->>f, '') is distinct from coalesce(u.details->>f, '') then ch := ch || jsonb_build_object(f, changes->f); bf := bf || jsonb_build_object(f, coalesce(u.details->f, 'null'::jsonb)); end if;
  end loop;
  if ch = '{}'::jsonb then raise exception 'Nothing has changed.'; end if;
  if ch ? 'help' and (ch->>'help') not in ('yes', 'no') then raise exception 'Say yes or no for PEEP required.'; end if;
  if ch ? 'occ' and (ch->>'occ') !~ '^[0-9]{1,2}$' then raise exception 'People living in the flat must be a number.'; end if;
  update public.detail_requests set status = 'Withdrawn', decided_at = now(), reason = 'Replaced by a newer request' where unit_id = u.id and profile_id = me.id and status = 'Pending';
  insert into public.detail_requests (org_id, building_id, unit_id, profile_id, kind, changes, before, note)
  values (u.org_id, u.building_id, u.id, me.id, k, ch, bf, nullif(trim(coalesce(msg, '')), '')) returning * into r;
  select name into bname from public.buildings where id = u.building_id;
  perform public.building_team_tell(u.building_id, format('%s (flat %s, %s) asked to update their details at %s. Check and approve them on People.', me.full_name, u.unit, k, bname),
    (ch ? 'help'), '/buildings/' || u.building_id || '?tab=people');
  return r;
end $$;
grant execute on function public.detail_request(jsonb, text) to authenticated;

create or replace function public.detail_decide(req uuid, ok boolean, why text default null) returns public.detail_requests
language plpgsql security definer set search_path = public as $$
declare r public.detail_requests; me public.profiles;
begin
  select * into r from public.detail_requests where id = req for update;
  if r.id is null then raise exception 'Request not found.'; end if;
  if not (public.is_staff() and public.can_edit_building(r.building_id)) then raise exception 'Only the building team can decide this.'; end if;
  if r.status <> 'Pending' then raise exception 'This request has already been %.', lower(r.status); end if;
  if not ok and length(trim(coalesce(why, ''))) < 3 then raise exception 'Say why, so the resident knows.'; end if;
  select * into me from public.profiles where id = auth.uid();
  if ok then
    update public.units set details = details || r.changes || jsonb_build_object('checked', current_date::text) where id = r.unit_id;
  end if;
  update public.detail_requests set status = case when ok then 'Approved' else 'Rejected' end, reason = nullif(trim(coalesce(why, '')), ''), decided_by = me.id, decided_at = now()
   where id = req returning * into r;
  insert into public.notifications (org_id, to_id, body, link)
  values (r.org_id, r.profile_id, case when ok then 'Your details have been updated. Thank you.' else 'Your request to update your details was not approved: ' || trim(why) end, '/buildings/' || r.building_id || '?tab=mydetails');
  return r;
end $$;
grant execute on function public.detail_decide(uuid, boolean, text) to authenticated;

create or replace function public.detail_confirm() returns void language plpgsql security definer set search_path = public as $$
declare me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.role::text not in ('leaseholder', 'tenant') or me.unit_id is null then raise exception 'Only residents can confirm their details.'; end if;
  update public.units set details = details || jsonb_build_object(me.role::text || '_confirmed', current_date::text) where id = me.unit_id;
end $$;
grant execute on function public.detail_confirm() to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'detail_requests') then
    alter publication supabase_realtime add table public.detail_requests; end if;
end $$;

/* The contractor portal reads the access details from the staff only table. */
create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) - 'details' || jsonb_build_object('details', coalesce(x.details, '{}'::jsonb) - 'warned') from public.contractors x where x.id = c),
    'me', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'short_name', p.short_name, 'email', p.email, 'phone', p.phone) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''),
        'b_site', case when o.status = 'Issued' and coalesce(o.cx_status, 'New') <> 'Declined' then jsonb_strip_nulls(jsonb_build_object('access', (select bp.site->>'access' from public.building_private bp where bp.building_id = b.id), 'parking', b.site->>'parking', 'contacts', b.site->>'contacts', 'notes', b.site->>'notes')) end,
        'issued_by', (select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'email', p.email) from public.profiles p where p.id = coalesce(o.decided_by, o.raised_by)))
        order by o.created_at desc)
       from public.purchase_orders o join public.buildings b on b.id = o.building_id where o.contractor_id = c and (o.cx_sent is not null or o.status in ('Issued','Invoiced'))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'po_id', v.po_id, 'inv_no', v.inv_no, 'amount', v.amount, 'date', v.date, 'status', v.status, 'reason', v.reason,
        'decided_at', v.decided_at, 'paid_on', v.paid_on, 'file_name', v.file_name, 'created_at', v.created_at) order by v.created_at desc)
       from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 40) n), '[]'::jsonb),
    'alerts', exists (select 1 from public.push_subscriptions where profile_id = auth.uid()));
end $$;


-- ===== 20261222000038_privacy.sql =====
/* V20: data protection. A privacy notice that every resident, contractor and RMC account reads and accepts on first
   sign in (and again when it changes), and a short set of rules every member of staff accepts, now that everyone
   working can open every building. The CEO or a master admin edits the notice in Settings. The text put in here is a
   draft for JFM to check with its data protection lead; the platform does not decide the wording. */

create table if not exists public.privacy_notice (
  org_id uuid primary key references public.organisations (id),
  body text not null check (length(body) between 50 and 40000),
  version integer not null default 1,
  draft boolean not null default true,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now());
alter table public.privacy_notice enable row level security;
drop policy if exists pn_read on public.privacy_notice;
create policy pn_read on public.privacy_notice for select to authenticated using (org_id = public.my_org());
grant select on public.privacy_notice to authenticated;

alter table public.profiles add column if not exists privacy_version integer;
alter table public.profiles add column if not exists privacy_at timestamptz;

create or replace function public.privacy_default() returns text language sql immutable as $notice_fn$ select $notice$DRAFT: JFM must check this notice with its data protection lead before real residents use the platform.

How JFM Management uses your information

Who we are
JFM Management manages your building on behalf of the landlord or the resident management company. We use this platform to run the building: repairs, notices, service charges and safety.

What we hold about you
Your name, flat, phone, email and correspondence address; who lives in the flat; your emergency contact; whether you need a Personal Emergency Evacuation Plan (PEEP) and what help you need; for leaseholders, your service charge and ground rent account, demands, payments and letters; repairs and maintenance issues you raise, with any photos; your votes in polls; and a record of what you do on the platform.

Why we use it
To manage the building under your lease or tenancy; to meet our legal duties (for example service charge law and fire safety); to keep you and others safe in an emergency; and to run the building well. We hold PEEP information so the fire service and the building team can help you leave safely; we only use it for that.

Who sees it
The JFM team. The landlord or resident management company, only what they need (never your personal details or your own balance unless the law requires it). Contractors see your flat and contact details only when they need access for a repair. Our accountants and auditors, and lawyers if there is a dispute. We never sell your information.

How long we keep it
While you live in or own the flat, and then for as long as the law requires for accounts and records (usually 6 years after the end of the service charge year, 15 years for building safety records).

Your rights
You can ask for a copy of what we hold, ask us to correct it (you can change your own details under My details), and in some cases ask us to delete it or stop using it. You can complain to the Information Commissioner's Office (ico.org.uk).

Contractors
If you work for a contractor, we hold your name, company, phone, email, insurance, certificates and site cards, the jobs you do and the photos and invoices you send, to manage the work and keep the buildings safe.

Contact
Email your building team, or JFM Management's data protection lead.$notice$::text $notice_fn$;
insert into public.privacy_notice (org_id, body) select id, public.privacy_default() from public.organisations on conflict (org_id) do nothing;
/* Every new company starts with the draft. */
create or replace function public.privacy_for_new_org() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.privacy_notice (org_id, body) values (new.id, public.privacy_default()) on conflict (org_id) do nothing; return null; end $$;
drop trigger if exists privacy_for_new_org on public.organisations;
create trigger privacy_for_new_org after insert on public.organisations for each row execute function public.privacy_for_new_org();

/* The notice, its version, and whether the signed in person has accepted this version. */
create or replace function public.privacy_get() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('body', n.body, 'version', n.version, 'draft', n.draft, 'at', n.updated_at,
    'by', (select full_name from public.profiles where id = n.updated_by),
    'accepted', coalesce(p.privacy_version, 0) >= n.version, 'accepted_at', p.privacy_at, 'staff', public.is_staff(),
    'count', case when public.is_ceo_level() then (select jsonb_build_object('accepted', count(*) filter (where q.privacy_version >= n.version), 'all', count(*)) from public.profiles q where q.org_id = n.org_id) end)
  from public.profiles p join public.privacy_notice n on n.org_id = p.org_id where p.id = auth.uid() $$;
grant execute on function public.privacy_get() to authenticated;

create or replace function public.privacy_accept(v integer) returns void language plpgsql security definer set search_path = public as $$
begin
  if v <> (select version from public.privacy_notice where org_id = public.my_org()) then raise exception 'The notice has changed. Read the new version.'; end if;
  update public.profiles set privacy_version = v, privacy_at = now() where id = auth.uid();
end $$;
grant execute on function public.privacy_accept(integer) to authenticated;

/* The CEO or a master admin changes the notice. A real change asks everyone to read and accept it again. */
create or replace function public.privacy_set(txt text, ask_again boolean, final boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can change the privacy notice.'; end if;
  if length(coalesce(trim(txt), '')) < 50 then raise exception 'The notice is too short.'; end if;
  update public.privacy_notice set body = trim(txt), version = version + case when ask_again then 1 else 0 end, draft = not final, updated_by = auth.uid(), updated_at = now()
   where org_id = public.my_org();
end $$;
grant execute on function public.privacy_set(text, boolean, boolean) to authenticated;

/* Anyone, signed in or not, can read the notice from the sign in page. One company for now. */
create or replace function public.privacy_public() returns text language sql stable security definer set search_path = public as $$
  select body from public.privacy_notice order by updated_at limit 1 $$;
grant execute on function public.privacy_public() to anon, authenticated;


-- ===== 20261222000039_cx_paid.sql =====
-- JFM V20.1: contractors tell JFM, in one tap, that an invoice has been paid.
-- An approved invoice is marked paid on the date they give and JFM's accounts are told.
-- An invoice still waiting for approval is noted as paid by the contractor, and JFM is told to approve it.

alter table public.invoices add column if not exists cx_received_on date;
alter table public.invoices add column if not exists cx_received_at timestamptz;

create or replace function public.cx_paid(inv uuid, d date) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); v public.invoices; cn text; o public.purchase_orders;
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  select * into v from public.invoices where id = inv and contractor_id = c and from_contractor for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v.status = 'Paid' then raise exception 'This invoice is already marked as paid.'; end if;
  if v.status = 'Rejected' then raise exception 'This invoice was not approved. Message JFM if you were paid for it.'; end if;
  if v.cx_received_on is not null then raise exception 'You have already told JFM this invoice is paid.'; end if;
  d := coalesce(d, current_date);
  if d > current_date then raise exception 'The paid date cannot be in the future.'; end if;
  if d < v.date then raise exception 'The paid date cannot be before the invoice date.'; end if;
  select name into cn from public.contractors where id = c;
  select * into o from public.purchase_orders where id = v.po_id;
  if v.status = 'Approved' then
    update public.invoices set cx_received_on = d, cx_received_at = now(), status = 'Paid', paid_on = d where id = inv returning * into v;
    perform public.cx_tell(v.building_id, o.raised_by, format('%s confirmed invoice %s (%s + VAT) was paid on %s. It is now marked as paid.',
      cn, v.inv_no, to_char(v.amount, 'FM£999,999,990.00'), to_char(d, 'FMDD FMMonth YYYY')), false, '/approvals');
  else
    update public.invoices set cx_received_on = d, cx_received_at = now() where id = inv returning * into v;
    perform public.cx_tell(v.building_id, o.raised_by, format('%s says invoice %s (%s + VAT) was paid on %s, but it is still waiting for approval. Approve it, then mark it as paid.',
      cn, v.inv_no, to_char(v.amount, 'FM£999,999,990.00'), to_char(d, 'FMDD FMMonth YYYY')), true, '/approvals');
  end if;
  return jsonb_build_object('id', v.id, 'status', v.status, 'paid_on', v.paid_on, 'cx_received_on', v.cx_received_on);
end $$;
revoke execute on function public.cx_paid(uuid, date) from public, anon;
grant execute on function public.cx_paid(uuid, date) to authenticated;

/* The contractor is not told about a payment they reported themselves. */
create or replace function public.cx_invoice_news() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.from_contractor and new.contractor_id is not null and new.status is distinct from old.status
     and not (new.status = 'Paid' and new.cx_received_at is not null and old.cx_received_at is null) then
    perform public.cx_tell_con(new.contractor_id, case new.status
      when 'Approved' then format('Invoice %s for %s + VAT was approved. Payment follows.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'))
      when 'Rejected' then format('Invoice %s was not approved: %s. Message JFM if you have questions.', new.inv_no, coalesce(new.reason, 'no reason given'))
      when 'Paid' then format('Invoice %s for %s + VAT was paid%s.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'), case when new.paid_on is not null then ' on ' || to_char(new.paid_on, 'FMDD FMMonth YYYY') else '' end)
      else format('Invoice %s is now: %s.', new.inv_no, new.status) end, new.status = 'Rejected');
  end if;
  return new;
end $$;

create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) - 'details' || jsonb_build_object('details', coalesce(x.details, '{}'::jsonb) - 'warned') from public.contractors x where x.id = c),
    'me', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'short_name', p.short_name, 'email', p.email, 'phone', p.phone) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''),
        'b_site', case when o.status = 'Issued' and coalesce(o.cx_status, 'New') <> 'Declined' then jsonb_strip_nulls(jsonb_build_object('access', (select bp.site->>'access' from public.building_private bp where bp.building_id = b.id), 'parking', b.site->>'parking', 'contacts', b.site->>'contacts', 'notes', b.site->>'notes')) end,
        'issued_by', (select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'email', p.email) from public.profiles p where p.id = coalesce(o.decided_by, o.raised_by)))
        order by o.created_at desc)
       from public.purchase_orders o join public.buildings b on b.id = o.building_id where o.contractor_id = c and (o.cx_sent is not null or o.status in ('Issued','Invoiced'))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'po_id', v.po_id, 'inv_no', v.inv_no, 'amount', v.amount, 'date', v.date, 'status', v.status, 'reason', v.reason,
        'decided_at', v.decided_at, 'paid_on', v.paid_on, 'cx_received_on', v.cx_received_on, 'file_name', v.file_name, 'created_at', v.created_at) order by v.created_at desc)
       from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 40) n), '[]'::jsonb),
    'alerts', exists (select 1 from public.push_subscriptions where profile_id = auth.uid()));
end $$;


-- ===== 20261222000040_budget_alerts.sql =====
-- JFM V20.2: approving an invoice tells the building team what it did to the budget.
-- One line per approval: the amount added to each heading and how much of its budget is now used.
-- Passing 80% of a heading's budget is flagged in that line. Going over 100% sends an urgent alert,
-- which also reaches the CEO and senior managers. Safe to run again.

create or replace function public.add_invoice_to_budget(v public.invoices) returns void language plpgsql security definer set search_path = public as $$
declare p record; lid uuid; l public.budget_lines; before_ numeric; pct int; bname text; parts text[] := '{}'; overs text[] := '{}'; ye date;
  m text := 'FM£999,999,990.00';
begin
  ye := public.year_end_for(v.building_id, v.date);
  for p in select x.heading, x.schedule, sum(x.amount) amount from public.invoice_parts(v) x group by x.heading, x.schedule loop
    lid := public.budget_line_for(v.building_id, ye, p.heading, p.schedule);
    if lid is null then
      parts := parts || format('%s on %s (no budget line for it this year)', to_char(p.amount, m), p.heading);
      continue;
    end if;
    update public.budget_lines set actual = actual + p.amount where id = lid returning * into l;
    before_ := l.actual - p.amount;
    if l.budget > 0 then
      pct := round(l.actual / l.budget * 100);
      parts := parts || format('%s added to %s: %s of %s used (%s%%)%s', to_char(p.amount, m), p.heading,
        to_char(l.actual, m), to_char(l.budget, m), pct,
        case when before_ < l.budget * 0.8 and l.actual >= l.budget * 0.8 and l.actual <= l.budget then '. Now over 80% of its budget' else '' end);
      if before_ <= l.budget and l.actual > l.budget then
        overs := overs || format('%s is %s over budget (%s%% of %s)', p.heading, to_char(l.actual - l.budget, m), pct, to_char(l.budget, m));
      end if;
    else
      parts := parts || format('%s added to %s: %s spent, no budget set for this heading', to_char(p.amount, m), p.heading, to_char(l.actual, m));
    end if;
  end loop;
  select name into bname from public.buildings where id = v.building_id;
  if array_length(parts, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Invoice %s (%s) approved at %s. %s.', coalesce(v.inv_no, 'without a number'),
      coalesce(v.supplier, 'supplier'), bname, array_to_string(parts, '; ')), false, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
  if array_length(overs, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Over budget at %s: %s, after invoice %s.', bname, array_to_string(overs, '; '),
      coalesce(v.inv_no, 'without a number')), true, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
end $$;


-- ===== 20261222000041_polls_leaseholders.sql =====
-- JFM V20.3: only leaseholders take part in polls. Tenants do not see polls, are not told about them and cannot vote.
-- Every poll, old and new, is for leaseholders only. Safe to run again.

update public.polls set audience = 'Leaseholders' where audience is distinct from 'Leaseholders';
alter table public.polls alter column audience set default 'Leaseholders';

create or replace function public.polls_leaseholders() returns trigger language plpgsql as $$
begin new.audience := 'Leaseholders'; return new; end $$;
drop trigger if exists polls_leaseholders on public.polls;
create trigger polls_leaseholders before insert or update on public.polls for each row execute function public.polls_leaseholders();

/* Same as before, except the audience is always leaseholders, so tenants are never told about a poll. */
create or replace function public.poll_create(b uuid, q text, more text, opts text[], aud text, closes date) returns public.polls
language plpgsql security definer set search_path = public as $$
declare p public.polls; o text[]; bname text;
begin
  aud := 'Leaseholders';
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can add a poll.'; end if;
  select array_agg(x) into o from (select trim(x) x from unnest(opts) x where trim(x) <> '') s;
  if coalesce(array_length(o, 1), 0) < 2 or array_length(o, 1) > 6 then raise exception 'Give between 2 and 6 answers.'; end if;
  if (select count(distinct lower(x)) from unnest(o) x) <> array_length(o, 1) then raise exception 'Each answer must be different.'; end if;
  if exists (select 1 from unnest(o) x where length(x) > 80) then raise exception 'Keep each answer under 80 characters.'; end if;
  if length(trim(coalesce(q, ''))) < 5 then raise exception 'Write the question.'; end if;
  if closes is null or closes < current_date then raise exception 'Choose a closing date, today or later.'; end if;
  if closes > current_date + 90 then raise exception 'A poll can run for up to 90 days.'; end if;
  insert into public.polls (org_id, building_id, question, details, options, audience, closes_on)
  values ((select org_id from public.buildings where id = b), b, trim(q), nullif(trim(coalesce(more, '')), ''), to_jsonb(o), aud, closes) returning * into p;
  select name into bname from public.buildings where id = b;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select org_id, id, 'New poll at ' || bname || ': ' || p.question || ' Vote by ' || to_char(closes, 'DD Mon YYYY') || '.', false, '/buildings/' || b || '?tab=board'
    from public.profiles where building_id = b and role::text = 'leaseholder' and unit_id is not null;
  return p;
end $$;


-- ===== 20261223000042_live_everywhere.sql =====
-- JFM V20.4: every table a screen shows sends live changes, so nobody needs to refresh.
-- Row level security still decides who receives each change. Safe to run again.
do $$
declare t text;
begin
  foreach t in array array['budget_lines','profiles','clients','complaints','contracts','legal_matters','detail_requests','demands','cx_msgs',
    'task_files','schedules','apportionments','building_private','commercial_leases','rmc_comments','rmc_access','rmc_members',
    'work_flats','work_comments','poll_votes','year_end_accounts','privacy_notice','accounts_versions','letters','quotes','quote_requests','resident_reports','polls','blocks'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;


-- ===== 20261227000043_push_health.sql =====
-- JFM V20.10: alerts that arrive with the screen off, and proof that they do.
-- Each device records its last delivery and last failure, anyone can send themselves a test alert that takes the same
-- route as a real one, and master admins see whether alerts are set up and which are failing. Safe to run again.
alter table public.push_subscriptions add column if not exists last_ok_at timestamptz;
alter table public.push_subscriptions add column if not exists last_error text;
alter table public.push_subscriptions add column if not exists last_error_at timestamptz;
alter table public.push_subscriptions add column if not exists tested_at timestamptz;

/* The one route from the database to the send-push function. Allows 15 seconds, so a function that is waking up still answers. */
create or replace function public.push_call(payload jsonb) returns bigint language plpgsql security definer set search_path = public as $$
declare c public.push_config; r bigint;
begin
  select * into c from public.push_config where id = 1;
  if c.fn_url is null then return null; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 15000)' into r
    using c.fn_url, payload, jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret);
  return r;
end $$;
revoke all on function public.push_call(jsonb) from public, anon, authenticated;

/* After a notification is written. Never blocks the notification itself. */
create or replace function public.push_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.to_id)
     and not exists (select 1 from public.profiles where id = new.to_id and role::text = 'contractor' and coalesce(email, '') like '%@%') then return new; end if;
  begin perform public.push_call(jsonb_build_object('notification_id', new.id)); exception when others then null; end;
  return new;
end $$;

/* A test alert to this device, sent after a short wait so the person can lock the screen or close JFM first. */
create or replace function public.push_test(ep text, wait int default 10) returns void language plpgsql security definer set search_path = public as $$
declare s public.push_subscriptions;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into s from public.push_subscriptions where endpoint = ep and profile_id = auth.uid();
  if s.id is null then raise exception 'Turn on alerts on this device first.'; end if;
  if s.tested_at > now() - interval '15 seconds' then raise exception 'A test is already on its way. Wait a few seconds.'; end if;
  if not exists (select 1 from public.push_config where id = 1) then raise exception 'Alerts are not set up yet. A master admin switches them on in User settings.'; end if;
  update public.push_subscriptions set tested_at = now() where id = s.id;
  begin
    perform public.push_call(jsonb_build_object('test_id', s.id, 'wait', least(greatest(coalesce(wait, 0), 0), 20)));
  exception when others then raise exception 'The database could not reach the alert service (%).', sqlerrm; end;
end $$;
revoke all on function public.push_test(text, int) from public, anon;
grant execute on function public.push_test(text, int) to authenticated;

/* Whether alerts are set up, and this person's own devices. Master admins also get the totals. */
create or replace function public.push_status() returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'ready', exists (select 1 from public.push_config where id = 1),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'device', device, 'since', created_at, 'ok_at', last_ok_at,
        'error', case when last_error_at > coalesce(last_ok_at, '-infinity') then last_error end) order by created_at desc)
      from public.push_subscriptions where profile_id = auth.uid()), '[]'::jsonb),
    'all', case when (select role::text from public.profiles where id = auth.uid()) = 'admin' then (
      select jsonb_build_object('people', count(distinct s.profile_id), 'devices', count(*),
        'failing', count(*) filter (where s.last_error_at > coalesce(s.last_ok_at, '-infinity')), 'last_ok', max(s.last_ok_at))
      from public.push_subscriptions s join public.profiles p on p.id = s.profile_id
      where p.org_id = (select org_id from public.profiles where id = auth.uid())) end) end;
$$;
revoke all on function public.push_status() from public, anon;
grant execute on function public.push_status() to authenticated;


-- ===== 20261229000044_year_end_ledger.sql =====
-- JFM V21: year end accounts worked out from the ledger, accruals and prepayments, and an accountant's access.
-- Until now the year end figures came from the budget lines, so an accrual posted by the accountant was missing from the
-- accounts and from each flat's balancing charge. Now one rule holds everywhere:
--   spend on a line = spend brought over from before the platform + what the ledger holds for it (invoices and journals).
-- Also: an invoice paid from the reserve fund no longer counts as service charge spend; an invoice falls in the year of
-- its date in the ledger as it does in the budget; and nothing can be certified or charged while the two disagree.
-- Safe to run again.

-- Accountant -------------------------------------------------------------------------------------------------------
alter table public.profiles add column if not exists finance text;
do $$ begin alter table public.profiles add constraint profiles_finance_check check (finance is null or finance = 'accountant');
exception when duplicate_object then null; end $$;

/* Who may post journals, record accruals and close a year. */
create or replace function public.is_finance_lead() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role::text in ('ceo', 'senior', 'admin') or (role::text in ('kcm', 'staff') and finance = 'accountant')
                     from public.profiles where id = auth.uid()), false) $$;
grant execute on function public.is_finance_lead() to authenticated;

/* Only the CEO or a master admin gives or takes this access, however the change is made. */
create or replace function public.profile_finance_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.finance is distinct from (case when tg_op = 'UPDATE' then old.finance end) and not public.is_ceo_level() then
    raise exception 'Only the CEO or a master admin can give accountant access.'; end if;
  return new;
end $$;
drop trigger if exists profile_finance_guard on public.profiles;
create trigger profile_finance_guard before insert or update on public.profiles for each row execute function public.profile_finance_guard();

create or replace function public.set_accountant(p uuid, yes boolean) returns void language plpgsql security definer set search_path = public as $$
declare r public.profiles;
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can give accountant access.'; end if;
  select * into r from public.profiles where id = p and org_id = public.my_org();
  if r.id is null or r.role::text not in ('kcm', 'staff') then raise exception 'Choose a member of staff. The CEO and senior managers already have this access.'; end if;
  if (r.finance is not null) = yes then return; end if;
  update public.profiles set finance = case when yes then 'accountant' end where id = p;
  insert into public.activity (org_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, 'profiles', p, 'update', auth.uid(), null, jsonb_build_object('summary', format(case when yes then 'Accountant access given to %s' else 'Accountant access taken from %s' end, r.full_name)));
  insert into public.notifications (org_id, to_id, body) values (r.org_id, p,
    case when yes then 'You now have accountant access: journals, accruals and closing a year, on every building.' else 'Your accountant access has ended.' end);
end $$;
revoke all on function public.set_accountant(uuid, boolean) from public, anon;
grant execute on function public.set_accountant(uuid, boolean) to authenticated;

-- The ledger: accruals, prepayments, and the schedule each cost belongs to ------------------------------------------
create or replace function public.ledger_accounts() returns jsonb language sql immutable as $$ select '[
  {"code":"1000","name":"Client bank account","type":"Asset"},
  {"code":"1050","name":"Payments received, not yet banked","type":"Asset"},
  {"code":"1060","name":"Supplier payments, not yet on the statement","type":"Asset"},
  {"code":"1100","name":"Leaseholder debtors","type":"Asset"},
  {"code":"1150","name":"Prepayments","type":"Asset"},
  {"code":"2000","name":"Supplier creditors","type":"Liability"},
  {"code":"2050","name":"Accruals","type":"Liability"},
  {"code":"2200","name":"VAT on rent","type":"Liability"},
  {"code":"2900","name":"Bank lines to identify","type":"Liability"},
  {"code":"3000","name":"Fund brought forward","type":"Fund"},
  {"code":"3100","name":"Transfers between funds","type":"Fund"},
  {"code":"4000","name":"Service charge demanded","type":"Income"},
  {"code":"4100","name":"Reserve fund contributions","type":"Income"},
  {"code":"4200","name":"Ground rent","type":"Income"},
  {"code":"4210","name":"Commercial rent","type":"Income"},
  {"code":"4300","name":"Balancing charges and credits","type":"Income"},
  {"code":"4900","name":"Other income","type":"Income"},
  {"code":"5000","name":"Expenditure","type":"Expense"},
  {"code":"5900","name":"Bank charges","type":"Expense"}]'::jsonb $$;
alter table public.ledger_lines drop constraint if exists ledger_lines_account_check;
alter table public.ledger_lines add constraint ledger_lines_account_check
  check (account in ('1000','1050','1060','1100','1150','2000','2050','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5900'));

-- The schedule is a new detail on each line. Lines already posted from invoices get theirs from the invoice, once; no
-- amount, account or date is touched.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ledger_lines' and column_name = 'schedule') then
    alter table public.ledger_lines add column schedule text;
    alter table public.ledger_lines disable trigger ledger_lines_locked;
    update public.ledger_lines l set schedule = p.schedule
      from public.ledger_entries e, public.invoices i, lateral public.invoice_parts(i) p
     where e.id = l.entry_id and e.src_type = 'invoice' and i.id = e.src_id and l.account = '5000'
       and p.heading is not distinct from l.heading and p.amount = abs(l.amount) and p.schedule is not null;
    alter table public.ledger_lines enable trigger ledger_lines_locked;
  end if;
end $$;

/* The last date a building's spending is settled to: the last closed year, or the last year whose balancing was issued. */
create or replace function public.spend_locked_to(b uuid) returns date language sql stable security definer set search_path = public as $$
  select greatest((select max(year_end) from public.ledger_periods where building_id = b),
                  (select max(year_end) from public.year_end_accounts where building_id = b and status = 'Balancing issued')) $$;
revoke execute on function public.spend_locked_to(uuid) from public, authenticated;

/* As before, and: each line keeps its schedule, and service charge spending dated in a year whose balancing has been
   issued goes into the next year, so what flats were charged always matches the ledger. */
create or replace function public.ledger_post(b uuid, d date, memo text, st text, sid uuid, k text, lines jsonb, rev boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare o uuid; e uuid; n bigint; last date; bad text;
begin
  if not exists (select 1 from jsonb_array_elements(coalesce(lines, '[]')) x where round(coalesce((x->>'amount')::numeric, 0), 2) <> 0) then return null; end if;
  select t.f into bad from (select x->>'fund' f, sum(round((x->>'amount')::numeric, 2)) s from jsonb_array_elements(lines) x group by 1) t where t.s <> 0 or t.f not in ('SC','RF','GR') limit 1;
  if bad is not null then raise exception 'Ledger entry does not balance in the % fund.', bad; end if;
  select org_id into o from public.buildings where id = b;
  perform pg_advisory_xact_lock(hashtext('ledger-gl:' || b::text));
  select max(year_end) into last from public.ledger_periods where building_id = b;
  if st <> 'close' and exists (select 1 from jsonb_array_elements(lines) x where x->>'account' = '5000' and x->>'fund' = 'SC') then last := public.spend_locked_to(b); end if;
  if last is not null and d <= last then d := last + 1; end if;
  select coalesce(max(no), 0) + 1 into n from public.ledger_entries where building_id = b;
  insert into public.ledger_entries (org_id, building_id, no, date, memo, src_type, src_id, src_key, reversal)
  values (o, b, n, coalesce(d, current_date), left(memo, 300), st, sid, k, rev) returning id into e;
  insert into public.ledger_lines (entry_id, org_id, building_id, account, fund, unit_id, heading, schedule, amount)
  select e, o, b, x->>'account', x->>'fund', nullif(x->>'unit_id', '')::uuid, nullif(x->>'heading', ''), nullif(x->>'schedule', ''), round((x->>'amount')::numeric, 2)
    from jsonb_array_elements(lines) x where round((x->>'amount')::numeric, 2) <> 0;
  return e;
end $$;
revoke execute on function public.ledger_post(uuid, date, text, text, uuid, text, jsonb, boolean) from public, authenticated;

drop function if exists public.ledger_net(text, uuid);
create function public.ledger_net(st text, sid uuid)
returns table (account text, fund text, unit_id uuid, heading text, schedule text, amount numeric) language sql stable security definer set search_path = public as $$
  select l.account, l.fund, l.unit_id, l.heading, l.schedule, sum(l.amount) from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where e.src_type = st and e.src_id = sid group by 1, 2, 3, 4, 5 having sum(l.amount) <> 0 $$;
revoke execute on function public.ledger_net(text, uuid) from public, authenticated;

create or replace function public.ledger_set(b uuid, d date, memo text, st text, sid uuid, k text, lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare cur text; found_ boolean; rv jsonb;
begin
  select e.src_key, true into cur, found_ from public.ledger_entries e where e.src_type = st and e.src_id = sid order by e.no desc limit 1;
  if coalesce(found_, false) and cur is not distinct from k then return; end if;
  if not coalesce(found_, false) and k is null then return; end if;
  select jsonb_agg(jsonb_build_object('account', n.account, 'fund', n.fund, 'unit_id', n.unit_id, 'heading', n.heading, 'schedule', n.schedule, 'amount', -n.amount)) into rv from public.ledger_net(st, sid) n;
  if rv is not null then perform public.ledger_post(b, greatest(d, current_date), 'Reversed: ' || memo, st, sid, null, rv, true); end if;
  if k is not null then perform public.ledger_post(b, d, memo, st, sid, k, lines); end if;
end $$;
revoke execute on function public.ledger_set(uuid, date, text, text, uuid, text, jsonb) from public, authenticated;

/* An invoice is a cost on its own date (it was the day it was approved), so the ledger and the budget use the same year. */
create or replace function public.ledger_sync_invoice(i uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.invoices; lines jsonb; t uuid; memo text;
begin
  select * into r from public.invoices where id = i; if r.id is null then return; end if;
  memo := format('Invoice %s, %s', coalesce(nullif(trim(r.inv_no), ''), 'no number'), r.supplier);
  if r.status in ('Approved', 'Paid') then
    select jsonb_agg(jsonb_build_object('account', '5000', 'fund', r.fund, 'heading', p.heading, 'schedule', p.schedule, 'amount', p.amount)) || jsonb_build_array(jsonb_build_object('account', '2000', 'fund', r.fund, 'amount', -r.amount))
      into lines from public.invoice_parts(r) p;
  end if;
  perform public.ledger_set(r.building_id, r.date, memo, 'invoice', i,
    case when r.status in ('Approved', 'Paid') then 'approved:' || r.fund || ':' || r.amount || ':' || md5(coalesce(r.splits::text, r.heading)) end, lines);
  perform public.ledger_set(r.building_id, coalesce(r.paid_on, current_date), memo || ', paid', 'invoice_paid', i,
    case when r.status = 'Paid' then 'paid:' || r.fund || ':' || r.amount end,
    public.ledger_pair('2000', '1060', jsonb_build_object(r.fund, r.amount), null, null));
  for t in select id from public.bank_tx where invoice_id = i loop perform public.ledger_sync_bank(t); end loop;
end $$;
revoke execute on function public.ledger_sync_invoice(uuid) from public, authenticated;

-- Spend on each budget line -----------------------------------------------------------------------------------------
-- brought: spend from before the platform, or typed in with an accounts upload, that has no invoice or journal here.
alter table public.budget_lines add column if not exists brought numeric(12,2);

do $$ begin
  if exists (select 1 from public.budget_lines where brought is null) then
    alter table public.budget_lines disable trigger user;
    with x as (
      select public.budget_line_for(i.building_id, public.year_end_for(i.building_id, i.date), p.heading, p.schedule) id,
             coalesce(sum(p.amount) filter (where i.fund = 'SC'), 0) sc, coalesce(sum(p.amount) filter (where i.fund = 'RF'), 0) rf
        from public.invoices i, lateral public.invoice_parts(i) p where i.status in ('Approved', 'Paid') group by 1)
    update public.budget_lines l set brought = l.actual - x.sc - x.rf, actual = l.actual - x.rf from x where x.id = l.id and l.brought is null;
    update public.budget_lines set brought = actual where brought is null;
    -- journals already posted to spending now show on their line
    with j as (
      select public.budget_line_for(l.building_id, public.year_end_for(l.building_id, e.date), l.heading, l.schedule) id, sum(l.amount) s
        from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id where e.src_type = 'journal' and l.account = '5000' and l.fund = 'SC' group by 1)
    update public.budget_lines l set actual = l.actual + j.s from j where j.id = l.id and not coalesce(l.reserve, false);
    alter table public.budget_lines enable trigger user;
  end if;
end $$;

/* Spend added by an invoice or a journal is marked as such; any other change to a line's spend counts as brought over. */
create or replace function public.budget_brought() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.brought := coalesce(new.brought, new.actual, 0); return new; end if;
  if new.actual is distinct from old.actual and coalesce(current_setting('jfm.spend', true), '') <> 'on' and new.brought is not distinct from old.brought then
    new.brought := coalesce(old.brought, 0) + new.actual - old.actual; end if;
  return new;
end $$;
drop trigger if exists budget_brought on public.budget_lines;
create trigger budget_brought before insert or update on public.budget_lines for each row execute function public.budget_brought();

/* A new budget upload keeps each line's spend, and which part of it was brought over. */
do $$ declare f text := pg_get_functiondef('public.import_budget(uuid,date,jsonb,jsonb,jsonb,jsonb)'::regprocedure); g text;
begin
  if f like '%old_brought%' then return; end if;
  g := replace(f, 'old_actual numeric;', 'old_actual numeric; old_brought numeric;');
  g := replace(g, 'l2.heading, l2.actual)', 'l2.heading, jsonb_build_array(l2.actual, l2.brought))');
  g := replace(g, 'old_actual := coalesce((keep->>((l->>''no'') || ''|'' || (l->>''heading'')))::numeric, 0);',
                  'old_actual := coalesce((keep->((l->>''no'') || ''|'' || (l->>''heading''))->>0)::numeric, 0); old_brought := coalesce((keep->((l->>''no'') || ''|'' || (l->>''heading''))->>1)::numeric, 0);');
  g := replace(g, 'grp, budget, actual, reserve)', 'grp, budget, actual, brought, reserve)');
  g := replace(g, 'old_actual, coalesce((l->>''reserve'')', 'old_actual, old_brought, coalesce((l->>''reserve'')');
  if (length(g) - length(replace(g, 'old_brought', ''))) / 11 <> 3 or g not like '%actual, brought, reserve)%' or g not like '%jsonb_build_array(l2.actual, l2.brought)%' then
    raise exception 'import_budget is not the version expected. Nothing was changed.'; end if;
  execute g;
end $$;

/* Adds spend from the ledger to its budget line. False when no line for that heading exists that year. */
create or replace function public.spend_to_budget(b uuid, ye date, h text, sched text, amt numeric) returns boolean language plpgsql security definer set search_path = public as $$
declare lid uuid := public.budget_line_for(b, ye, h, sched);
begin
  if lid is null or exists (select 1 from public.budget_lines where id = lid and coalesce(reserve, false)) then return false; end if;
  perform set_config('jfm.spend', 'on', true);
  update public.budget_lines set actual = actual + amt where id = lid;
  perform set_config('jfm.spend', '', true);
  return true;
end $$;
revoke execute on function public.spend_to_budget(uuid, date, text, text, numeric) from public, authenticated;

/* Approving an invoice adds each part to its line, as before, and: an invoice paid from the reserve fund is not service
   charge spend, so it does not count against the budget; one dated in a settled year counts in the next. */
create or replace function public.add_invoice_to_budget(v public.invoices) returns void language plpgsql security definer set search_path = public as $$
declare p record; lid uuid; l public.budget_lines; before_ numeric; pct int; bname text; parts text[] := '{}'; overs text[] := '{}'; ye date; d date := v.date; settled date;
  m text := 'FM£999,999,990.00';
begin
  settled := public.spend_locked_to(v.building_id); if d <= settled then d := settled + 1; end if;
  ye := public.year_end_for(v.building_id, d);
  for p in select x.heading, x.schedule, sum(x.amount) amount from public.invoice_parts(v) x group by x.heading, x.schedule loop
    if v.fund = 'RF' then parts := parts || format('%s on %s, paid from the reserve fund, so not counted against the budget', to_char(p.amount, m), p.heading); continue; end if;
    lid := public.budget_line_for(v.building_id, ye, p.heading, p.schedule);
    if lid is null then
      parts := parts || format('%s on %s (no budget line for it this year)', to_char(p.amount, m), p.heading);
      continue;
    end if;
    perform set_config('jfm.spend', 'on', true);
    update public.budget_lines set actual = actual + p.amount where id = lid returning * into l;
    perform set_config('jfm.spend', '', true);
    before_ := l.actual - p.amount;
    if l.budget > 0 then
      pct := round(l.actual / l.budget * 100);
      parts := parts || format('%s added to %s: %s of %s used (%s%%)%s', to_char(p.amount, m), p.heading,
        to_char(l.actual, m), to_char(l.budget, m), pct,
        case when before_ < l.budget * 0.8 and l.actual >= l.budget * 0.8 and l.actual <= l.budget then '. Now over 80% of its budget' else '' end);
      if before_ <= l.budget and l.actual > l.budget then
        overs := overs || format('%s is %s over budget (%s%% of %s)', p.heading, to_char(l.actual - l.budget, m), pct, to_char(l.budget, m));
      end if;
    else
      parts := parts || format('%s added to %s: %s spent, no budget set for this heading', to_char(p.amount, m), p.heading, to_char(l.actual, m));
    end if;
  end loop;
  select name into bname from public.buildings where id = v.building_id;
  if array_length(parts, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Invoice %s (%s) approved at %s. %s.', coalesce(v.inv_no, 'without a number'),
      coalesce(v.supplier, 'supplier'), bname, array_to_string(parts, '; ')), false, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
  if array_length(overs, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Over budget at %s: %s, after invoice %s.', bname, array_to_string(overs, '; '),
      coalesce(v.inv_no, 'without a number')), true, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
end $$;

-- Year end ---------------------------------------------------------------------------------------------------------
/* What the ledger holds as service charge spending in a year, by budget line. line_id is null where the year has no
   ordinary budget line for the heading, so its cost cannot be shared out. */
create or replace function public.ledger_spend(b uuid, ye date) returns table (line_id uuid, heading text, schedule text, amount numeric, journals numeric)
language sql stable security definer set search_path = public as $$
  select (select bl.id from public.budget_lines bl where bl.id = public.budget_line_for(b, ye, t.h, t.s) and not coalesce(bl.reserve, false)), t.h, t.s, t.a, t.j
    from (select coalesce(l.heading, 'Other') h, l.schedule s, sum(l.amount) a, coalesce(sum(l.amount) filter (where e.src_type = 'journal'), 0) j
            from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
           where l.building_id = b and l.account = '5000' and l.fund = 'SC' and e.src_type <> 'close'
             and e.date <= ye and e.date > ye - 370 and public.year_end_for(b, e.date) = ye
           group by 1, 2) t where t.a <> 0 or t.j <> 0 $$;
revoke execute on function public.ledger_spend(uuid, date) from public, authenticated;

/* The year's figures from the ledger: each schedule, and each flat's balancing charge (positive) or credit (negative). */
create or replace function public.year_end_figures(b uuid, ye date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sch jsonb; fl jsonb;
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  with led as (select line_id, sum(amount) a from public.ledger_spend(b, ye) where line_id is not null group by 1),
  bl as (select l.schedule_id, l.budget, coalesce(l.reserve, false) reserve,
                case when coalesce(l.reserve, false) then l.budget else coalesce(l.brought, 0) + coalesce(led.a, 0) end spent
           from public.budget_lines l left join led on led.line_id = l.id where l.building_id = b and l.year_end = ye),
  s as (
    select sc.id, sc.no, sc.name, coalesce(sum(l.budget), 0) budget, coalesce(sum(l.budget) filter (where l.reserve), 0) reserve, coalesce(sum(l.spent), 0) actual
      from public.schedules sc left join bl l on (l.schedule_id = sc.id or (l.schedule_id is null and sc.no = (select min(z.no) from public.schedules z where z.building_id = b)))  -- lines with no schedule count in the first
     where sc.building_id = b group by sc.id, sc.no, sc.name),
  f as (
    select a.unit_id, s.no, s.name,
           case when not a.charged or a.method = 'Fixed' then 0
                when a.method = 'Equal' then round((s.actual - s.budget) / greatest((select count(*) from public.apportionments x where x.schedule_id = a.schedule_id and x.charged and x.method = 'Equal'), 1), 2)
                else round((s.actual - s.budget) * a.pct / 100, 2) end amount
      from public.apportionments a join s on s.id = a.schedule_id),
  q as (
    select jsonb_build_object('unit_id', u.id, 'unit', u.unit, 'code', u.unit_code, 'leaseholder', u.leaseholder, 'use', u.use,
             'lines', coalesce(jsonb_agg(jsonb_build_object('no', f.no, 'name', f.name, 'amount', f.amount) order by f.no) filter (where f.amount <> 0), '[]'),
             'amount', coalesce(sum(f.amount), 0)) x
      from public.units u join f on f.unit_id = u.id where u.building_id = b
     group by u.id, u.unit, u.unit_code, u.leaseholder, u.use having coalesce(sum(f.amount), 0) <> 0)
  select (select coalesce(jsonb_agg(jsonb_build_object('no', s.no, 'name', s.name, 'budget', s.budget, 'reserve', s.reserve, 'actual', s.actual, 'variance', s.actual - s.budget) order by s.no), '[]') from s),
         (select coalesce(jsonb_agg(q.x order by q.x->>'code', q.x->>'unit'), '[]') from q)
    into sch, fl;
  return jsonb_build_object('year_end', ye, 'schedules', sch, 'flats', fl);
end $$;
grant execute on function public.year_end_figures(uuid, date) to authenticated;

/* Whether the year's accounts can be relied on. problems stop certifying and balancing; notes are for the accountant to weigh. */
create or replace function public.year_end_check(b uuid, ye date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p text[] := '{}'; n text[] := '{}'; c jsonb; x record; led numeric; jr numeric; br numeric; tab numeric; v numeric; k int; m text := 'FM£999,999,990.00';
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  c := public.ledger_check(b);
  if exists (select 1 from jsonb_array_elements(c->'funds') f where (f->>'debits')::numeric <> (f->>'credits')::numeric) then p := p || 'A fund in the ledger does not balance.'::text; end if;
  if (c->>'bank_ledger')::numeric <> (c->>'bank_platform')::numeric then
    p := p || format('The ledger''s bank balance (%s) differs from the client account (%s).', to_char((c->>'bank_ledger')::numeric, m), to_char((c->>'bank_platform')::numeric, m)); end if;
  if (c->>'units_out')::int > 0 then p := p || format('%s flat balance%s differ from the ledger. Use Bring the ledger into line first.', c->>'units_out', case when (c->>'units_out')::int = 1 then '' else 's' end); end if;
  for x in select heading, sum(amount) a from public.ledger_spend(b, ye) where line_id is null group by 1 having sum(amount) <> 0 loop
    p := p || format('%s was spent on "%s", which has no budget line this year, so it cannot be shared between the flats. Move it to a heading in the budget with a journal.', to_char(x.a, m), x.heading);
  end loop;
  select coalesce(sum(amount) filter (where line_id is not null), 0), coalesce(sum(journals), 0) into led, jr from public.ledger_spend(b, ye);
  select coalesce(sum(brought), 0), coalesce(sum(actual), 0) into br, tab from public.budget_lines where building_id = b and year_end = ye and not coalesce(reserve, false);
  if br <> 0 then n := n || format('%s of the spend was brought over or typed in with an accounts upload, so it has no invoice on the platform. Check it against the earlier records.', to_char(br, m)); end if;
  if tab <> br + led then n := n || format('The Accounts tab shows %s and the ledger %s. The ledger is used, and the Accounts tab is brought into line when the accounts are certified.', to_char(tab, m), to_char(br + led, m)); end if;
  select count(*), coalesce(sum(amount), 0) into k, v from public.invoices where building_id = b and status = 'Awaiting approval' and public.year_end_for(b, date) = ye;
  if k > 0 then n := n || format('%s invoice%s dated in the year (%s) still wait for approval and are not counted.', k, case when k = 1 then '' else 's' end, to_char(v, m)); end if;
  select count(*), coalesce(sum(amount), 0) into k, v from public.bank_tx where building_id = b and status in ('Needs review', 'Suggested') and date <= ye;
  if k > 0 then n := n || format('%s bank line%s up to the year end still need review.', k, case when k = 1 then '' else 's' end); end if;
  select coalesce(sum(l.amount), 0) into v from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where l.building_id = b and l.account = '5900' and l.fund = 'SC' and e.src_type <> 'close' and e.date <= ye and e.date > ye - 370 and public.year_end_for(b, e.date) = ye;
  if v <> 0 then n := n || format('Bank charges of %s are not in the flats'' share. To include them, journal them to a budget heading.', to_char(v, m)); end if;
  return jsonb_build_object('problems', to_jsonb(p), 'notes', to_jsonb(n), 'brought', br, 'invoices', led - jr, 'journals', jr, 'total', br + led);
end $$;
revoke all on function public.year_end_check(uuid, date) from public, anon;
grant execute on function public.year_end_check(uuid, date) to authenticated;

create or replace function public.year_end_ok(b uuid, ye date) returns void language plpgsql stable security definer set search_path = public as $$
declare c jsonb := public.year_end_check(b, ye);
begin
  if jsonb_array_length(c->'problems') > 0 then raise exception 'The accounts do not agree with the ledger yet. %', c->'problems'->>0; end if;
end $$;
revoke execute on function public.year_end_ok(uuid, date) from public, authenticated;

create or replace function public.certify_year_end(b uuid, ye date, accountant text, certified date) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid; f jsonb;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can record certified accounts.'; end if;
  if ye >= current_date then raise exception 'That service charge year has not ended yet.'; end if;
  if coalesce(trim(accountant), '') = '' then raise exception 'Enter who certified the accounts.'; end if;
  if certified is null or certified > current_date then raise exception 'Enter the date the accounts were certified.'; end if;
  if exists (select 1 from public.year_end_accounts where building_id = b and year_end = ye and status = 'Balancing issued') then
    raise exception 'Balancing charges for that year are already issued.'; end if;
  perform public.year_end_ok(b, ye);
  -- the Accounts tab shows the same spend as the certified figures
  perform set_config('jfm.spend', 'on', true);
  with led as (select line_id, sum(amount) a from public.ledger_spend(b, ye) where line_id is not null group by 1),
       w as (select l.id, coalesce(l.brought, 0) + coalesce(led.a, 0) v from public.budget_lines l left join led on led.line_id = l.id
              where l.building_id = b and l.year_end = ye and not coalesce(l.reserve, false))
  update public.budget_lines l set actual = w.v from w where w.id = l.id and l.actual <> w.v;
  perform set_config('jfm.spend', '', true);
  select org_id into o from public.buildings where id = b;
  f := public.year_end_figures(b, ye);
  insert into public.year_end_accounts (org_id, building_id, year_end, accountant, certified_on, figures)
  values (o, b, ye, left(trim(accountant), 160), certified, f)
  on conflict (building_id, year_end) do update set accountant = excluded.accountant, certified_on = excluded.certified_on, figures = excluded.figures,
    certified_by = auth.uid(), certified_at = now();
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'year_end_accounts', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Accounts for the year to %s certified by %s on %s', to_char(ye, 'FMDD FMMonth YYYY'), trim(accountant), to_char(certified, 'FMDD FMMonth YYYY'))));
end $$;
grant execute on function public.certify_year_end(uuid, date, text, date) to authenticated;

/* Balancing is refused if the ledger has a problem, or if any schedule or flat has moved since the accounts were certified. */
do $$ declare f text := pg_get_functiondef('public.issue_balancing(uuid,date,date,date)'::regprocedure); g text;
begin
  if f like '%year_end_ok%' then return; end if;
  g := replace(f, 'if due < issued then', 'perform public.year_end_ok(b, ye);
  if exists (with c as (select public.year_end_figures(b, ye) now_),
       a as (select ''f'' || (z->>''unit_id'') k, (z->>''amount'')::numeric v from jsonb_array_elements(y.figures->''flats'') z union all select ''s'' || (z->>''no''), (z->>''actual'')::numeric from jsonb_array_elements(y.figures->''schedules'') z),
       n as (select ''f'' || (z->>''unit_id'') k, (z->>''amount'')::numeric v from c, jsonb_array_elements(c.now_->''flats'') z union all select ''s'' || (z->>''no''), (z->>''actual'')::numeric from c, jsonb_array_elements(c.now_->''schedules'') z)
       select 1 from a full join n using (k) where a.v is distinct from n.v) then
    raise exception ''The figures have changed since the accounts were certified. Have the accountant check them, then record the certified accounts again.''; end if;
  if due < issued then');
  if g = f then raise exception 'issue_balancing is not the version expected. Nothing was changed.'; end if;
  execute g;
end $$;

-- Journals, accruals and prepayments --------------------------------------------------------------------------------
do $$ declare f text; g text; s text;
begin
  foreach s in array array['public.ledger_close_year(uuid,date)', 'public.ledger_align(uuid)'] loop
    f := pg_get_functiondef(s::regprocedure); if f like '%is_finance_lead%' then continue; end if;
    g := replace(replace(f, 'public.my_role() in (''ceo'', ''senior'', ''admin'')', 'public.is_finance_lead()'), 'Only the CEO, a senior manager or a master admin', 'Only the accountant, the CEO, a senior manager or a master admin');
    if g not like '%is_finance_lead%' then raise exception '% is not the version expected. Nothing was changed.', s; end if;
    execute g;
  end loop;
end $$;

/* As before, and: the accountant may post; service charge spending names a heading in that year's budget (and its
   schedule), so it reaches the budget, the year end accounts and the flats' balancing. */
create or replace function public.ledger_journal_post(b uuid, d date, memo text, lines jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; o uuid; x jsonb; tot numeric := 0; ye date; dd date;
begin
  if not (public.is_finance_lead() and public.can_see_building(b)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can post a journal.'; end if;
  if coalesce(trim(memo), '') = '' then raise exception 'Say what the journal is for.'; end if;
  if d > current_date then raise exception 'A journal cannot be dated in the future.'; end if;
  if jsonb_array_length(coalesce(lines, '[]')) < 2 then raise exception 'A journal needs at least two lines.'; end if;
  for x in select * from jsonb_array_elements(lines) loop
    if x->>'account' in ('1000', '1100') then raise exception 'The bank and leaseholder debtors follow the statement and the flats'' accounts, so they cannot be journalled.'; end if;
    if x->>'account' not in ('1050','1060','1150','2000','2050','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5900') then raise exception 'Unknown account %.', x->>'account'; end if;
    if x->>'account' = '5000' and coalesce(trim(x->>'heading'), '') = '' then raise exception 'Give the budget heading for expenditure.'; end if;
    tot := tot + abs(coalesce((x->>'amount')::numeric, 0));
  end loop;
  dd := d; if exists (select 1 from jsonb_array_elements(lines) z where z->>'account' = '5000' and z->>'fund' = 'SC') and d <= public.spend_locked_to(b) then dd := public.spend_locked_to(b) + 1; end if;
  ye := public.year_end_for(b, dd);
  e := public.ledger_post(b, dd, 'Journal: ' || trim(memo), 'journal', null, null, (select jsonb_agg(j.v - 'unit_id') from jsonb_array_elements(lines) j(v)));
  for x in select * from jsonb_array_elements(lines) loop
    if x->>'account' = '5000' and x->>'fund' = 'SC' and round((x->>'amount')::numeric, 2) <> 0
       and not public.spend_to_budget(b, ye, x->>'heading', nullif(x->>'schedule', ''), round((x->>'amount')::numeric, 2)) then
      raise exception '"%" is not a spending heading in the budget for the year to %.', x->>'heading', to_char(ye, 'FMDD FMMonth YYYY'); end if;
  end loop;
  select org_id into o from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_entries', e, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Journal posted, £%s: %s', to_char(tot / 2, 'FM999,999,990.00'), trim(memo))));
  return e;
end $$;
grant execute on function public.ledger_journal_post(uuid, date, text, jsonb) to authenticated;

/* A cost that belongs to a finished year but is billed after it (Accrual), or paid in it for the next (Prepayment).
   Posts it on the last day of the year and takes it back out on the first day of the next, so it counts once. */
create or replace function public.ledger_accrual(b uuid, ye date, kind text, h text, sched text, amt numeric, memo text) returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; o uuid; other text; s int; ln jsonb; nxt date := ye + 1; label text;
begin
  if not (public.is_finance_lead() and public.can_see_building(b)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can record an accrual.'; end if;
  if kind not in ('Accrual', 'Prepayment') then raise exception 'Choose accrual or prepayment.'; end if;
  if public.year_end_for(b, ye) <> ye then raise exception 'That is not a service charge year end for this building.'; end if;
  if ye >= current_date then raise exception 'That service charge year has not ended yet.'; end if;
  if ye <= public.spend_locked_to(b) then raise exception 'The year to % is settled: it was closed or its balancing was issued. Record it in the next year.', to_char(ye, 'FMDD FMMonth YYYY'); end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter an amount above £0.'; end if;
  if coalesce(trim(memo), '') = '' then raise exception 'Say what it is for.'; end if;
  amt := round(amt, 2); other := case when kind = 'Accrual' then '2050' else '1150' end; s := case when kind = 'Accrual' then 1 else -1 end;
  ln := jsonb_build_array(jsonb_build_object('account', '5000', 'fund', 'SC', 'heading', h, 'schedule', sched, 'amount', s * amt), jsonb_build_object('account', other, 'fund', 'SC', 'amount', -s * amt));
  e := public.ledger_post(b, ye, format('%s: %s', kind, trim(memo)), 'journal', null, null, ln);
  if not public.spend_to_budget(b, ye, h, nullif(sched, ''), s * amt) then raise exception '"%" is not a spending heading in the budget for the year to %.', h, to_char(ye, 'FMDD FMMonth YYYY'); end if;
  perform public.ledger_post(b, nxt, format('%s taken back out: %s', kind, trim(memo)), 'journal', null, null,
    (select jsonb_agg(z || jsonb_build_object('amount', -(z->>'amount')::numeric)) from jsonb_array_elements(ln) z));
  perform public.spend_to_budget(b, public.year_end_for(b, nxt), h, nullif(sched, ''), -s * amt);  -- no line next year: the year end check says so
  select org_id into o from public.buildings where id = b; label := to_char(ye, 'FMDD FMMonth YYYY');
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_entries', e, 'insert', auth.uid(), null, jsonb_build_object('summary', format('%s of £%s on %s for the year to %s: %s', kind, to_char(amt, 'FM999,999,990.00'), h, label, trim(memo))));
  return e;
end $$;
revoke all on function public.ledger_accrual(uuid, date, text, text, text, numeric, text) from public, anon;
grant execute on function public.ledger_accrual(uuid, date, text, text, text, numeric, text) to authenticated;


-- ===== 20261229000045_lock_functions.sql =====
-- JFM V21: who may run each database function, set in one place: signed in people and the server keep what they use,
-- visitors get the privacy notice only, now and for functions added later. Safe to run again.
do $$ declare f record; auth_ boolean; srv boolean; has_srv boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  for f in select p.oid, p.oid::regprocedure sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and pg_has_role(current_user, p.proowner, 'usage')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop  -- not an extension's own
    auth_ := has_function_privilege('authenticated', f.oid, 'execute');
    srv := has_srv and has_function_privilege('service_role', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.sig);
    if auth_ then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if srv then execute format('grant execute on function %s to service_role', f.sig); end if;
    if f.proname = 'privacy_public' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from anon;

-- Used only inside the database.
revoke execute on function public.add_invoice_to_budget(public.invoices) from authenticated;
revoke execute on function public.platform_balance(uuid, date) from authenticated;


-- ===== 20261230000046_accounts_controls.sql =====
-- JFM V21.1: what JFM pays includes VAT, credit notes, refunds and write offs, supplier payment runs, and a view only
-- auditor login. Safe to run again.

-- VAT ----------------------------------------------------------------------------------------------------------------
-- invoices.amount is the total to pay, VAT included; vat is the part of it that is VAT. Null: entered before V21.1.
alter table public.invoices add column if not exists vat numeric(12,2);
do $$ begin alter table public.invoices add constraint invoices_vat_check check (vat is null or (vat >= 0 and vat < amount));
exception when duplicate_object then null; end $$;
create or replace function public.invoice_vat_rule() returns trigger language plpgsql as $$
begin
  if new.vat is distinct from old.vat and old.status <> 'Awaiting approval' then raise exception 'The VAT on an invoice can only be changed while it waits for approval.'; end if;
  return new;
end $$;
drop trigger if exists invoice_vat_rule on public.invoices;
create trigger invoice_vat_rule before update of vat on public.invoices for each row execute function public.invoice_vat_rule();
create or replace function public.inv_text(v public.invoices) returns text language sql immutable as $$
  select to_char(v.amount, 'FM£999,999,990.00') || case when v.vat is null then ' + VAT' when v.vat = 0 then '' else ' including VAT' end $$;

/* The contractor gives the amount before VAT and the VAT; JFM records and pays the total. */
drop function if exists public.cx_invoice(uuid, text, date, numeric, text, text, text);
create or replace function public.cx_invoice(po uuid, no text, d date, amt numeric, note text, fname text, fpath text, vat numeric default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); c uuid := public.my_contractor(); cn text; v public.invoices; ceo uuid; tot numeric := round(coalesce(amt, 0) + coalesce(cx_invoice.vat, 0), 2);
begin
  if coalesce(trim(no), '') = '' then raise exception 'Enter your invoice number.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter the invoice amount.'; end if;
  if coalesce(cx_invoice.vat, 0) < 0 then raise exception 'The VAT cannot be below £0.'; end if;
  if d is null or d > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
  if coalesce(trim(fname), '') = '' then raise exception 'Attach the invoice as a PDF.'; end if;
  if exists (select 1 from public.invoices i where i.contractor_id = c and lower(trim(i.inv_no)) = lower(trim(no))) then raise exception 'You have already sent an invoice numbered %.', trim(no); end if;
  select name into cn from public.contractors where id = c;
  select id into ceo from public.profiles where org_id = o.org_id and role = 'ceo' limit 1;
  insert into public.invoices (org_id, building_id, supplier, contractor_id, po_id, heading, splits, description, amount, vat, date, inv_no, approver_id, file_name, file_path, from_contractor)
  values (o.org_id, o.building_id, cn, c, o.id, o.heading,
    case when o.schedule is not null then jsonb_build_array(jsonb_build_object('heading', o.heading, 'schedule', o.schedule, 'amount', tot)) end,
    coalesce(nullif(left(trim(coalesce(note, '')), 200), ''), 'Uploaded by ' || cn || ' from their contractor account'), tot, round(cx_invoice.vat, 2), d, trim(no),
    case when tot > public.approval_limit() then ceo end, trim(fname), fpath, true)
  returning * into v;
  update public.purchase_orders set status = 'Invoiced', cx_status = 'Completed', cx_pct = 100, cx_closed = now(),
    cx_updates = public.cx_step(o, 'Invoiced', 'Invoice ' || trim(no) || ' sent, works order closed.', 100) where id = po;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s sent invoice %s for works order %s%s. It is waiting in Invoice approvals.', cn, trim(no), o.ref,
    case when amt > o.amount * 1.1 then format(', %s over the order', to_char(round((amt / o.amount - 1) * 100), 'FM990') || '%') else '' end), amt > o.amount * 1.1, '/approvals');
  return to_jsonb(v);
end $$;
grant execute on function public.cx_invoice(uuid, text, date, numeric, text, text, text, numeric) to authenticated;

/* An amendment to the VAT is kept like any other. */
do $$ declare f text := pg_get_functiondef('public.invoice_rules()'::regprocedure); g text;
begin
  if f like '%new.vat%' then return; end if;
  g := replace(f, 'if new.heading is distinct from old.heading then', 'if new.vat is distinct from old.vat then changed := array_append(changed, ''VAT''); end if;
  if new.heading is distinct from old.heading then');
  g := replace(g, '''amount'', old.amount,', '''amount'', old.amount, ''vat'', old.vat,');
  if g = f or g not like '%''vat'', old.vat%' then raise exception 'invoice_rules is not the version expected.'; end if;
  execute g;
end $$;

do $$ declare f text; g text;
begin
  f := pg_get_functiondef('public.cx_paid(uuid,date)'::regprocedure);
  if f not like '%inv_text%' then g := replace(replace(f, '%s + VAT', '%s'), 'to_char(v.amount, ''FM£999,999,990.00'')', 'public.inv_text(v)'); if g not like '%inv_text%' then raise exception 'cx_paid is not the version expected.'; end if; execute g; end if;
  f := pg_get_functiondef('public.cx_invoice_news()'::regprocedure);
  if f not like '%inv_text%' then g := replace(replace(f, '%s + VAT', '%s'), 'to_char(new.amount, ''FM£999,999,990.00'')', 'public.inv_text(new)'); if g not like '%inv_text%' then raise exception 'cx_invoice_news is not the version expected.'; end if; execute g; end if;
  f := pg_get_functiondef((select p.oid from pg_proc p where p.proname = 'cx_portal' and p.pronamespace = 'public'::regnamespace));
  if f not like '%''vat'', v.vat%' then g := replace(f, '''amount'', v.amount,', '''amount'', v.amount, ''vat'', v.vat,'); if g = f then raise exception 'cx_portal is not the version expected.'; end if; execute g; end if;
end $$;

-- Auditor ------------------------------------------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_finance_check;
alter table public.profiles add constraint profiles_finance_check check (finance is null or finance in ('accountant', 'auditor'));
create or replace function public.is_auditor() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select finance = 'auditor' from public.profiles where id = auth.uid()), false) $$;

/* The CEO gives or takes this access. Someone added with the position Auditor is view only from the first moment. */
create or replace function public.profile_finance_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role::text = 'staff' and trim(coalesce(new.title, '')) = 'Auditor' and new.finance is null and (tg_op = 'INSERT' or old.title is distinct from new.title) then
    new.finance := 'auditor'; new.sees_all := false; return new; end if;
  if auth.uid() is null then return new; end if;
  if new.finance is distinct from (case when tg_op = 'UPDATE' then old.finance end) and not public.is_ceo_level() then
    raise exception 'Only the CEO or a master admin can give accountant or auditor access.'; end if;
  return new;
end $$;

create or replace function public.set_finance(p uuid, kind text) returns void language plpgsql security definer set search_path = public as $$
declare r public.profiles;
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can give accountant or auditor access.'; end if;
  if kind is not null and kind not in ('accountant', 'auditor') then raise exception 'Choose accountant or auditor.'; end if;
  select * into r from public.profiles where id = p and org_id = public.my_org();
  if r.id is null or r.role::text not in ('kcm', 'staff') then raise exception 'Choose a member of staff. The CEO and senior managers already have this access.'; end if;
  if kind = 'auditor' and exists (select 1 from public.buildings where lead_id = p) then raise exception '% leads a building. Give it to someone else first: an auditor can only view.', r.short_name; end if;
  if r.finance is not distinct from kind then return; end if;
  update public.profiles set finance = kind, sees_all = case when kind = 'auditor' then false else sees_all end where id = p;
  insert into public.activity (org_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, 'profiles', p, 'update', auth.uid(), null, jsonb_build_object('summary', case when kind is null then format('%s access ended for %s', initcap(r.finance), r.full_name) else format('%s access given to %s', initcap(kind), r.full_name) end));
  insert into public.notifications (org_id, to_id, body) values (r.org_id, p, case kind when 'accountant' then 'You now have accountant access: journals, accruals, payment runs and closing a year, on every building.'
    when 'auditor' then 'You now have view only auditor access to the accounts of the buildings you are put on.' else 'Your ' || r.finance || ' access has ended.' end);
end $$;
grant execute on function public.set_finance(uuid, text) to authenticated;
create or replace function public.set_accountant(p uuid, yes boolean) returns void language sql security definer set search_path = public as $$ select public.set_finance(p, case when yes then 'accountant' end) $$;

/* An auditor sees only the buildings they are put on, and changes nothing. */
create or replace function public.can_see_building(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.buildings bl on bl.id = b and bl.org_id = p.org_id
    where p.id = auth.uid() and (
      (p.role::text not in ('leaseholder', 'tenant', 'contractor') and (p.finance is distinct from 'auditor'
         or exists (select 1 from public.building_staff s where s.building_id = b and s.profile_id = p.id)))
      or (p.role::text in ('leaseholder', 'tenant') and p.building_id = b))) $$;
create or replace function public.can_edit_building(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.is_staff() and not public.is_auditor() and public.can_see_building(b) $$;

create or replace function public.auditor_no_write() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_auditor() then raise exception 'This is a view only account. Nothing was changed.'; end if;
  return null;
end $$;

-- Tables an auditor may read (still limited by each table's own rules). Every other table is closed to them.
do $$ declare t text; open_ text[] := array['organisations','profiles','buildings','building_staff','budget_lines','schedules','apportionments','invoices','purchase_orders','contractors',
    'contracts','compliance','bank_accounts','bank_tx','manual_payments','reconciliations','demands','ledger_entries','ledger_lines','ledger_periods','year_end_accounts','accounts_versions',
    'commercial_leases','notifications','push_subscriptions','privacy_notice','activity','adjustments','payment_runs','contractor_bank'];
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop policy if exists auditor_closed on public.%I', t);
    if not t = any(open_) and (select relrowsecurity from pg_class where oid = format('public.%I', t)::regclass) then
      execute format('create policy auditor_closed on public.%I as restrictive for select to authenticated using (not public.is_auditor())', t); end if;
    execute format('drop trigger if exists auditor_no_write on public.%I', t);
    if t not in ('profiles', 'notifications', 'push_subscriptions') then
      execute format('create trigger auditor_no_write before insert or update or delete on public.%I for each statement execute function public.auditor_no_write()', t); end if;
  end loop;
end $$;
-- The history shows an auditor the money records only, and their own account's rows are the only profile they can change.
drop policy if exists auditor_activity on public.activity;
create policy auditor_activity on public.activity as restrictive for select to authenticated using (not public.is_auditor() or table_name in
  ('invoices','purchase_orders','budget_lines','bank_accounts','bank_tx','manual_payments','reconciliations','demands','ledger_entries','ledger_periods','year_end_accounts','accounts_versions','adjustments','payment_runs'));
drop policy if exists auditor_profiles on public.profiles;
create policy auditor_profiles on public.profiles as restrictive for select to authenticated using (not public.is_auditor() or id = auth.uid() or role::text not in ('leaseholder', 'tenant', 'contractor'));
do $do$ begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    execute 'drop policy if exists auditor_no_upload on storage.objects';
    execute 'create policy auditor_no_upload on storage.objects as restrictive for insert to authenticated with check (not public.is_auditor())';
    execute 'drop policy if exists auditor_files on storage.objects';
    execute 'create policy auditor_files on storage.objects as restrictive for select to authenticated using (not public.is_auditor() or (bucket_id = ''v14-contractor-invoices'' and exists (select 1 from public.invoices i where i.file_path = name)))';
    execute 'drop policy if exists auditor_no_delete on storage.objects';
    execute 'create policy auditor_no_delete on storage.objects as restrictive for delete to authenticated using (not public.is_auditor())';
  end if;
end $do$;

/* The flats an auditor needs for the accounts, without contact, household or evacuation details. */
create or replace function public.units_for_audit(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(u) || '{"details": {}, "tenant": null}'::jsonb), '[]') from public.units u where u.building_id = b and public.is_auditor() and public.can_see_building(b) $$;
-- Lists of works, quotes, residents' and RMC messages are not for auditors, whichever way they are asked for.
do $$ declare r record; f text;
begin
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('cx_all', 'quote_list', 'quote_req_staff', 'quote_file_ok', 'work_flats_list', 'work_thread', 'rmc_settings', 'rmc_thread', 'rmc_names') loop
    f := pg_get_functiondef(r.oid);
    if f like '%is_auditor%' or f not like '%public.is_staff()%' then continue; end if;
    execute replace(f, 'public.is_staff()', '(public.is_staff() and not public.is_auditor())');
  end loop;
end $$;
grant execute on function public.units_for_audit(uuid) to authenticated;
grant execute on function public.is_auditor() to authenticated;

-- Ledger additions ---------------------------------------------------------------------------------------------------
do $$ declare f text := pg_get_functiondef('public.ledger_accounts()'::regprocedure);
begin
  if f not like '%"5800"%' then
    execute replace(replace(f, 'Supplier payments, not yet on the statement', 'Payments out, not yet on the statement'), '{"code":"5900"', '{"code":"5800","name":"Debts written off","type":"Expense"},
  {"code":"5900"'); end if;
  if public.ledger_accounts()::text not like '%5800%' then raise exception 'The chart of accounts is not the version expected.'; end if;
end $$;
alter table public.ledger_lines drop constraint if exists ledger_lines_account_check;
alter table public.ledger_lines add constraint ledger_lines_account_check
  check (account in ('1000','1050','1060','1100','1150','2000','2050','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5800','5900'));
alter table public.ledger_entries drop constraint if exists ledger_entries_src_type_check;
alter table public.ledger_entries add constraint ledger_entries_src_type_check
  check (src_type in ('opening','balance','demand','invoice','invoice_paid','bank','manual','transfer','journal','close','adjust'));
do $$ declare f text := pg_get_functiondef('public.ledger_close_year(uuid,date)'::regprocedure);
begin
  if f not like '%''5800''%' then execute replace(f, '''5000'',''5900''', '''5000'',''5800'',''5900'''); end if;
  if pg_get_functiondef('public.ledger_close_year(uuid,date)'::regprocedure) not like '%''5800''%' then raise exception 'ledger_close_year is not the version expected.'; end if;
end $$;

-- Credit notes, refunds and write offs -------------------------------------------------------------------------------
create table if not exists public.adjustments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id),
  ref text not null,
  kind text not null check (kind in ('Credit note', 'Refund', 'Write off')),
  demand_id uuid references public.demands (id),            -- credit notes: the demand being reduced
  amount numeric(12,2) not null check (amount > 0),
  reason text not null check (trim(reason) <> ''),
  status text not null default 'Awaiting approval' check (status in ('Awaiting approval', 'Approved', 'Rejected', 'Reversed')),
  raised_by uuid references public.profiles (id) default auth.uid(),
  raised_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  decided_reason text,
  posted_on date,
  reversed_by uuid references public.profiles (id),
  reversed_at timestamptz,
  reversed_reason text,
  unique (org_id, ref)
);
create index if not exists adjustments_building on public.adjustments (building_id, raised_at desc);
alter table public.adjustments enable row level security;
drop policy if exists adjustments_read on public.adjustments;
create policy adjustments_read on public.adjustments for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id))
  or (public.my_role()::text = 'leaseholder' and status = 'Approved' and unit_id = (select unit_id from public.profiles where id = auth.uid())));
grant select on public.adjustments to authenticated;   -- written only by the functions below

create or replace function public.next_ref(prefix text, o uuid, tbl text) returns text language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext('ref:' || prefix || o::text));
  execute format('select coalesce(max(substring(ref from ''[0-9]+$'')::int), 1000) + 1 from public.%I where org_id = $1 and ref like $2', tbl) into n using o, prefix || '%';
  return prefix || n;
end $$;
revoke execute on function public.next_ref(text, uuid, text) from public, anon, authenticated;

/* What an adjustment may be for: a credit note no more than its demand, a refund no more than the flat's credit, a
   write off no more than its debt. Checked when raised and again when approved. */
create or replace function public.adjust_ok(k text, u uuid, dem uuid, amt numeric, me uuid) returns void language plpgsql stable security definer set search_path = public as $$
declare bal numeric; d public.demands; used numeric; m text := 'FM£999,999,990.00';
begin
  select balance into bal from public.units where id = u;
  if k = 'Credit note' then
    select * into d from public.demands where id = dem and unit_id = u;
    if d.id is null or d.status <> 'Issued' or d.amount <= 0 then raise exception 'Choose the demand the credit note is for.'; end if;
    select coalesce(sum(amount), 0) into used from public.adjustments where demand_id = dem and status = 'Approved' and id is distinct from me;
    if amt >= d.amount and used = 0 then raise exception 'That is the whole demand. Cancel the demand instead.'; end if;
    if amt > d.amount - used then raise exception 'Demand % is %, with % already credited. The credit note is too much.', d.ref, to_char(d.amount, m), to_char(used, m); end if;
  elsif k = 'Refund' then
    if bal >= 0 or amt > -bal then raise exception 'This flat is % in credit. A refund cannot be more than that.', to_char(greatest(-bal, 0), m); end if;
  elsif bal <= 0 or amt > bal then raise exception 'This flat owes %. A write off cannot be more than that.', to_char(greatest(bal, 0), m); end if;
end $$;
revoke execute on function public.adjust_ok(text, uuid, uuid, numeric, uuid) from public, anon, authenticated;

create or replace function public.adjust_raise(u uuid, kind text, amt numeric, why text, dem uuid default null) returns text language plpgsql security definer set search_path = public as $$
declare un public.units; r text; p text; x record;
begin
  select * into un from public.units where id = u;
  if un.id is null or not public.can_edit_building(un.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if kind not in ('Credit note', 'Refund', 'Write off') then raise exception 'Choose a credit note, a refund or a write off.'; end if;
  amt := round(coalesce(amt, 0), 2); if amt <= 0 then raise exception 'Enter an amount above £0.'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'Say why. The approver and the auditor read this.'; end if;
  perform public.adjust_ok(kind, u, dem, amt, null);
  p := case kind when 'Credit note' then 'CN' when 'Refund' then 'RF' else 'WO' end;
  r := public.next_ref(p, un.org_id, 'adjustments');
  insert into public.adjustments (org_id, building_id, unit_id, ref, kind, demand_id, amount, reason) values (un.org_id, un.building_id, u, r, kind, case when kind = 'Credit note' then dem end, amt, left(trim(why), 500));
  for x in select id from public.profiles where org_id = un.org_id and id <> auth.uid() and (role::text in ('ceo') or finance = 'accountant') loop
    insert into public.notifications (org_id, to_id, body, link) values (un.org_id, x.id, format('%s %s of %s for flat %s needs your approval.', kind, r, to_char(amt, 'FM£999,999,990.00'), un.unit), '/buildings/' || un.building_id || '?tab=accounts');
  end loop;
  return r;
end $$;
grant execute on function public.adjust_raise(uuid, text, numeric, text, uuid) to authenticated;

/* The double entry for an approved adjustment, kept to the funds the flat's debt or credit is in. */
create or replace function public.ledger_sync_adjust(a uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.adjustments; un text; ln jsonb; d public.demands; rest numeric; f record; part numeric;
begin
  select * into r from public.adjustments where id = a; if r.id is null then return; end if;
  if r.status not in ('Approved', 'Reversed') then return; end if;
  select coalesce(unit_code, unit) into un from public.units where id = r.unit_id;
  if r.status = 'Approved' and not exists (select 1 from public.ledger_entries where src_type = 'adjust' and src_id = a) then
    if r.kind = 'Credit note' then
      select * into d from public.demands where id = r.demand_id; ln := '[]'; rest := r.amount;
      -- the same income accounts and funds the demand used, in the same proportions; pennies go to the largest
      for f in select n.account, n.fund, -n.amount amt, row_number() over (order by -n.amount) k, count(*) over () c from public.ledger_net('demand', r.demand_id) n where n.account <> '1100' order by -n.amount loop
        part := case when f.k = f.c then rest else round(r.amount * f.amt / d.amount, 2) end; rest := rest - part;
        ln := ln || jsonb_build_array(jsonb_build_object('account', f.account, 'fund', f.fund, 'amount', part), jsonb_build_object('account', '1100', 'fund', f.fund, 'unit_id', r.unit_id, 'amount', -part));
      end loop;
      if ln = '[]' then raise exception 'Demand % is not in the ledger. Bring the ledger into line first.', d.ref; end if;
    elsif r.kind = 'Write off' then ln := public.ledger_pair('5800', '1100', public.ledger_alloc(r.unit_id, r.amount), null, r.unit_id);
    else
      ln := '[]'; rest := r.amount;   -- a refund comes out of the funds the credit is in
      for f in select l.fund, -sum(l.amount) cr from public.ledger_lines l where l.account = '1100' and l.unit_id = r.unit_id group by 1 having sum(l.amount) < 0 order by array_position(array['SC','RF','GR'], l.fund) loop
        part := least(rest, f.cr); rest := rest - part; if part > 0 then ln := ln || public.ledger_pair('1100', '1060', jsonb_build_object(f.fund, part), r.unit_id, null); end if;
      end loop;
      if rest > 0 then ln := ln || public.ledger_pair('1100', '1060', jsonb_build_object('SC', rest), r.unit_id, null); end if;
    end if;
  end if;
  perform public.ledger_set(r.building_id, r.posted_on, format('%s %s, %s: %s', r.kind, r.ref, un, r.reason), 'adjust', a, case when r.status = 'Approved' then 'approved' end, ln);
end $$;
revoke execute on function public.ledger_sync_adjust(uuid) from public, anon, authenticated;

create or replace function public.adjust_decide(a uuid, yes boolean, why text default null) returns void language plpgsql security definer set search_path = public as $$
declare r public.adjustments; un public.units;
begin
  select * into r from public.adjustments where id = a for update;
  if r.id is null or not public.can_edit_building(r.building_id) or not public.is_finance_lead() then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can decide this.'; end if;
  if r.status <> 'Awaiting approval' then raise exception 'This was already decided.'; end if;
  if r.raised_by = auth.uid() then raise exception 'A different person must decide this: you raised it.'; end if;
  if r.amount > public.approval_limit() and not public.is_top() then raise exception 'Over £5,000 goes to the CEO or a senior manager.'; end if;
  if not yes then
    if coalesce(trim(why), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    update public.adjustments set status = 'Rejected', decided_by = auth.uid(), decided_at = now(), decided_reason = left(trim(why), 300) where id = a;
  else
    select * into un from public.units where id = r.unit_id for update;
    perform public.adjust_ok(r.kind, r.unit_id, r.demand_id, r.amount, a);
    update public.adjustments set status = 'Approved', decided_by = auth.uid(), decided_at = now(), decided_reason = nullif(left(trim(coalesce(why, '')), 300), ''), posted_on = current_date where id = a;
    perform public.ledger_sync_adjust(a);
    update public.units set balance = balance + case when r.kind = 'Refund' then r.amount else -r.amount end where id = r.unit_id;
    if r.kind = 'Credit note' then
      insert into public.notifications (org_id, to_id, body) select r.org_id, p.id, format('A credit of %s was added to your account: %s', to_char(r.amount, 'FM£999,999,990.00'), r.reason) from public.profiles p where p.unit_id = r.unit_id and p.role::text = 'leaseholder'; end if;
  end if;
  insert into public.notifications (org_id, to_id, body, link) values (r.org_id, r.raised_by, format('%s %s was %s%s', r.kind, r.ref, case when yes then 'approved.' else 'rejected: ' end, case when yes then '' else trim(why) end), '/buildings/' || r.building_id || '?tab=accounts');
end $$;
grant execute on function public.adjust_decide(uuid, boolean, text) to authenticated;

create or replace function public.adjust_reverse(a uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare r public.adjustments;
begin
  select * into r from public.adjustments where id = a for update;
  if r.id is null or not public.can_edit_building(r.building_id) or not public.is_finance_lead() then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can reverse this.'; end if;
  if r.status <> 'Approved' then raise exception 'Only an approved one can be reversed.'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'Give a reason for reversing.'; end if;
  if exists (select 1 from public.bank_tx where adj_id = a) then raise exception 'This refund has left the bank. Unmatch the bank line first.'; end if;
  update public.adjustments set status = 'Reversed', reversed_by = auth.uid(), reversed_at = now(), reversed_reason = left(trim(why), 300) where id = a;
  perform public.ledger_sync_adjust(a);
  update public.units set balance = balance - case when r.kind = 'Refund' then r.amount else -r.amount end where id = r.unit_id;
end $$;
grant execute on function public.adjust_reverse(uuid, text) to authenticated;

/* A demand with a credit note against it is not cancelled as well, or the flat would be credited twice. */
create or replace function public.demand_credit_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if new.status = 'Cancelled' and old.status <> 'Cancelled' then
    select ref into r from public.adjustments where demand_id = new.id and status in ('Awaiting approval', 'Approved') limit 1;
    if r is not null then raise exception 'Credit note % is against this demand. Reverse or reject it first.', r; end if;
  end if;
  return new;
end $$;
drop trigger if exists demand_credit_guard on public.demands;
create trigger demand_credit_guard before update of status on public.demands for each row execute function public.demand_credit_guard();

-- Supplier bank details and payment runs -----------------------------------------------------------------------------
/* Entered by one person and checked by another, by phone on a number JFM already had: changed bank details are how
   payment fraud is done. Seen only by those who run the accounts, and the auditor. */
create table if not exists public.contractor_bank (
  contractor_id uuid primary key references public.contractors (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  account_name text not null, sort_code text not null, account_no text not null,
  set_by uuid references public.profiles (id), set_at timestamptz not null default now(),
  checked_by uuid references public.profiles (id), checked_at timestamptz, checked_how text
);
alter table public.contractor_bank enable row level security;
drop policy if exists contractor_bank_read on public.contractor_bank;
create policy contractor_bank_read on public.contractor_bank for select to authenticated using (org_id = public.my_org() and (public.is_finance_lead() or public.is_auditor()));
grant select on public.contractor_bank to authenticated;

create or replace function public.set_contractor_bank(c uuid, name_ text, sort_ text, no_ text) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; cn text; s text := regexp_replace(coalesce(sort_, ''), '[^0-9]', '', 'g'); n text := regexp_replace(coalesce(no_, ''), '[^0-9]', '', 'g');
begin
  if not public.is_finance_lead() then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can enter bank details.'; end if;
  select org_id, name into o, cn from public.contractors where id = c and org_id = public.my_org(); if o is null then raise exception 'Contractor not found.'; end if;
  if coalesce(trim(name_), '') = '' then raise exception 'Enter the name on the account.'; end if;
  if length(s) <> 6 then raise exception 'A sort code is 6 digits.'; end if;
  if length(n) <> 8 then raise exception 'An account number is 8 digits.'; end if;
  insert into public.contractor_bank (contractor_id, org_id, account_name, sort_code, account_no, set_by) values (c, o, left(trim(name_), 60), s, n, auth.uid())
  on conflict (contractor_id) do update set account_name = excluded.account_name, sort_code = excluded.sort_code, account_no = excluded.account_no, set_by = auth.uid(), set_at = now(), checked_by = null, checked_at = null, checked_how = null;
  insert into public.activity (org_id, table_name, row_id, action, actor_id, before, after) values (o, 'contractors', c, 'update', auth.uid(), null, jsonb_build_object('summary', format('Bank details entered for %s, account ending %s. Not checked yet.', cn, right(n, 4))));
end $$;
grant execute on function public.set_contractor_bank(uuid, text, text, text) to authenticated;
create or replace function public.check_contractor_bank(c uuid, how text) returns void language plpgsql security definer set search_path = public as $$
declare r public.contractor_bank;
begin
  if not public.is_finance_lead() then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can check bank details.'; end if;
  select * into r from public.contractor_bank where contractor_id = c and org_id = public.my_org(); if r.contractor_id is null then raise exception 'No bank details entered yet.'; end if;
  if r.set_by = auth.uid() then raise exception 'A different person must check them: you entered them.'; end if;
  if coalesce(trim(how), '') = '' then raise exception 'Say how you checked, for example who you spoke to.'; end if;
  update public.contractor_bank set checked_by = auth.uid(), checked_at = now(), checked_how = left(trim(how), 200) where contractor_id = c;
  insert into public.activity (org_id, table_name, row_id, action, actor_id, before, after) values (r.org_id, 'contractors', c, 'update', auth.uid(), null, jsonb_build_object('summary', format('Bank details checked, account ending %s: %s', right(r.account_no, 4), trim(how))));
end $$;
grant execute on function public.check_contractor_bank(uuid, text) to authenticated;

create table if not exists public.payment_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  ref text not null,
  pay_on date not null,
  status text not null default 'Awaiting approval' check (status in ('Awaiting approval', 'Approved', 'Paid', 'Rejected', 'Cancelled')),
  total numeric(12,2) not null check (total > 0),
  items jsonb not null,      -- [{invoice_id, contractor_id, supplier, inv_no, amount, account_name, sort_code, account_no}]
  created_by uuid references public.profiles (id) default auth.uid(), created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id), decided_at timestamptz, reason text,
  paid_on date, paid_by uuid references public.profiles (id),
  unique (org_id, ref)
);
create index if not exists payment_runs_building on public.payment_runs (building_id, created_at desc);
alter table public.payment_runs enable row level security;
drop policy if exists payment_runs_read on public.payment_runs;
create policy payment_runs_read on public.payment_runs for select to authenticated using (public.can_see_building(building_id) and (public.is_finance_lead() or public.is_auditor()));
grant select on public.payment_runs to authenticated;

/* The lines of a run as things stand now. Refuses anything that must not be paid. */
create or replace function public.run_items(b uuid, invs uuid[], me uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.invoices; k public.contractor_bank; out_ jsonb := '[]'; i uuid; r text;
begin
  foreach i in array invs loop
    select * into v from public.invoices where id = i and building_id = b;
    if v.id is null then raise exception 'An invoice in this run is not for this building.'; end if;
    if v.status <> 'Approved' then raise exception 'Invoice % from % is %, so it cannot be paid.', coalesce(v.inv_no, 'without a number'), v.supplier, lower(v.status); end if;
    if v.from_contractor and v.vat is null then raise exception 'Invoice % from % was sent before VAT was recorded, so its total may be short. Pay it by hand and mark it paid.', coalesce(v.inv_no, 'without a number'), v.supplier; end if;
    select ref into r from public.payment_runs p where p.id is distinct from me and p.status in ('Awaiting approval', 'Approved') and p.items @> jsonb_build_array(jsonb_build_object('invoice_id', i)) limit 1;
    if r is not null then raise exception 'Invoice % from % is already in payment run %.', coalesce(v.inv_no, 'without a number'), v.supplier, r; end if;
    select * into k from public.contractor_bank where contractor_id = v.contractor_id;
    if k.contractor_id is null then raise exception 'There are no bank details for %. Enter them first.', v.supplier; end if;
    if k.checked_by is null then raise exception 'The bank details for % have not been checked by a second person yet.', v.supplier; end if;
    out_ := out_ || jsonb_build_array(jsonb_build_object('invoice_id', v.id, 'contractor_id', v.contractor_id, 'supplier', v.supplier, 'inv_no', coalesce(v.inv_no, ''), 'amount', v.amount, 'account_name', k.account_name, 'sort_code', k.sort_code, 'account_no', k.account_no));
  end loop;
  return out_;
end $$;
revoke execute on function public.run_items(uuid, uuid[], uuid) from public, anon, authenticated;

create or replace function public.run_create(b uuid, invs uuid[], pay date) returns text language plpgsql security definer set search_path = public as $$
declare it jsonb; o uuid; r text; t numeric; x record; bn text;
begin
  if not (public.is_finance_lead() and public.can_edit_building(b)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can make a payment run.'; end if;
  invs := array(select distinct unnest(invs)); if coalesce(array_length(invs, 1), 0) = 0 then raise exception 'Choose at least one invoice.'; end if;
  if pay is null or pay < current_date then raise exception 'The payment date cannot be in the past.'; end if;
  perform pg_advisory_xact_lock(hashtext('runs:' || b::text));
  it := public.run_items(b, invs, null); select sum((z->>'amount')::numeric) into t from jsonb_array_elements(it) z;
  select org_id, name into o, bn from public.buildings where id = b; r := public.next_ref('PR', o, 'payment_runs');
  insert into public.payment_runs (org_id, building_id, ref, pay_on, total, items) values (o, b, r, pay, t, it);
  for x in select id from public.profiles where org_id = o and id <> auth.uid() and (role::text in ('ceo', 'senior') or (finance = 'accountant' and t <= public.approval_limit())) loop
    insert into public.notifications (org_id, to_id, body, urgent, link) values (o, x.id, format('Payment run %s at %s, %s to %s supplier invoice%s, needs your approval.', r, bn, to_char(t, 'FM£999,999,990.00'), array_length(invs, 1), case when array_length(invs, 1) = 1 then '' else 's' end), false, '/buildings/' || b || '?tab=client');
  end loop;
  return r;
end $$;
grant execute on function public.run_create(uuid, uuid[], date) to authenticated;

create or replace function public.run_decide(r uuid, yes boolean, why text default null) returns void language plpgsql security definer set search_path = public as $$
declare p public.payment_runs; now_ jsonb;
begin
  select * into p from public.payment_runs where id = r for update;
  if p.id is null or not (public.is_finance_lead() and public.can_edit_building(p.building_id)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can decide a payment run.'; end if;
  if p.status <> 'Awaiting approval' then raise exception 'This run was already decided.'; end if;
  if p.created_by = auth.uid() then raise exception 'A different person must approve it: you made this run.'; end if;
  if p.total > public.approval_limit() and not public.is_top() then raise exception 'A run over £5,000 goes to the CEO or a senior manager.'; end if;
  if yes then
    now_ := public.run_items(p.building_id, array(select (z->>'invoice_id')::uuid from jsonb_array_elements(p.items) z), r);
    if exists (select 1 from (select z from jsonb_array_elements(now_) z except select z from jsonb_array_elements(p.items) z) q) then raise exception 'An invoice or bank details changed since this run was made. Cancel it and make a new one.'; end if;
  elsif coalesce(trim(why), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
  update public.payment_runs set status = case when yes then 'Approved' else 'Rejected' end, decided_by = auth.uid(), decided_at = now(), reason = nullif(left(trim(coalesce(why, '')), 300), '') where id = r;
  insert into public.notifications (org_id, to_id, body, link) values (p.org_id, p.created_by, format('Payment run %s was %s', p.ref, case when yes then 'approved. Download the bank file and pay it.' else 'rejected: ' || trim(why) end), '/buildings/' || p.building_id || '?tab=client');
end $$;
grant execute on function public.run_decide(uuid, boolean, text) to authenticated;

/* After the bank file has been paid: every invoice in the run is marked paid, and each contractor is told. */
create or replace function public.run_paid(r uuid, d date) returns void language plpgsql security definer set search_path = public as $$
declare p public.payment_runs;
begin
  select * into p from public.payment_runs where id = r for update;
  if p.id is null or not (public.is_finance_lead() and public.can_edit_building(p.building_id)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can do this.'; end if;
  if p.status <> 'Approved' then raise exception 'Only an approved run can be marked paid.'; end if;
  if d is null or d > current_date or d < p.decided_at::date then raise exception 'Enter the day the bank paid it: after it was approved, and not in the future.'; end if;
  update public.invoices set status = 'Paid', paid_on = d where status = 'Approved' and id in (select (z->>'invoice_id')::uuid from jsonb_array_elements(p.items) z);
  update public.payment_runs set status = 'Paid', paid_on = d, paid_by = auth.uid() where id = r;
end $$;
grant execute on function public.run_paid(uuid, date) to authenticated;
create or replace function public.run_cancel(r uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare p public.payment_runs;
begin
  select * into p from public.payment_runs where id = r for update;
  if p.id is null or not (public.is_finance_lead() and public.can_edit_building(p.building_id)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can do this.'; end if;
  if p.status not in ('Awaiting approval', 'Approved') then raise exception 'This run is already %.', lower(p.status); end if;
  if coalesce(trim(why), '') = '' then raise exception 'Give a reason for cancelling.'; end if;
  update public.payment_runs set status = 'Cancelled', reason = left(trim(why), 300) where id = r;
end $$;
grant execute on function public.run_cancel(uuid, text) to authenticated;

-- Matching them on the bank statement --------------------------------------------------------------------------------
alter table public.bank_tx add column if not exists adj_id uuid references public.adjustments (id);
alter table public.bank_tx add column if not exists run_id uuid references public.payment_runs (id);
create unique index if not exists bank_tx_adj on public.bank_tx (adj_id) where adj_id is not null;
create unique index if not exists bank_tx_run on public.bank_tx (run_id) where run_id is not null;
create or replace function public.bank_tx_out() returns trigger language plpgsql security definer set search_path = public as $$
declare a public.adjustments; p public.payment_runs;
begin
  if new.status <> 'Matched' then new.adj_id := null; new.run_id := null; return new; end if;
  if new.adj_id is not null and (tg_op = 'INSERT' or new.adj_id is distinct from old.adj_id) then
    select * into a from public.adjustments where id = new.adj_id;
    if a.id is null or a.kind <> 'Refund' or a.status <> 'Approved' or a.building_id <> new.building_id or a.amount <> -new.amount then raise exception 'That refund does not match this line.'; end if;
  end if;
  if new.run_id is not null and (tg_op = 'INSERT' or new.run_id is distinct from old.run_id) then
    select * into p from public.payment_runs where id = new.run_id;
    if p.id is null or p.status <> 'Paid' or p.building_id <> new.building_id or p.total <> -new.amount then raise exception 'That payment run does not match this line. Mark the run paid first.'; end if;
    if exists (select 1 from public.bank_tx t where t.id <> new.id and t.invoice_id in (select (z->>'invoice_id')::uuid from jsonb_array_elements(p.items) z)) then raise exception 'An invoice in that run is already matched to another bank line.'; end if;
  end if;
  if new.invoice_id is not null and (tg_op = 'INSERT' or new.invoice_id is distinct from old.invoice_id) then
    if exists (select 1 from public.bank_tx t where t.id <> new.id and t.status = 'Matched' and t.invoice_id = new.invoice_id)
       or exists (select 1 from public.bank_tx t join public.payment_runs p2 on p2.id = t.run_id where t.id <> new.id and p2.items @> jsonb_build_array(jsonb_build_object('invoice_id', new.invoice_id))) then
      raise exception 'That invoice is already matched to another bank line.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists bank_tx_out on public.bank_tx;
create trigger bank_tx_out before insert or update on public.bank_tx for each row execute function public.bank_tx_out();

do $$ declare f text := pg_get_functiondef('public.ledger_sync_bank(uuid)'::regprocedure); g text;
begin
  if f like '%r.run_id%' then return; end if;
  g := replace(f, 'elsif r.status = ''Matched'' and r.unit_id is not null and r.amount > 0 then', 'elsif r.adj_id is not null and r.status = ''Matched'' then
    k := ''refund:'' || r.adj_id;   -- out of the funds the refund came from
    select coalesce(jsonb_object_agg(n.fund, n.amount), jsonb_build_object(''SC'', r.amount)) into sp from (select z.fund, sum(z.amount) amount from public.ledger_net(''adjust'', r.adj_id) z where z.account = ''1060'' group by 1) n;
    lines := public.ledger_pair(''1000'', ''1060'', sp, null, null);
  elsif r.run_id is not null and r.status = ''Matched'' then
    k := ''run:'' || r.run_id;
    select jsonb_object_agg(q.fund, -q.s) into sp from (select i.fund, sum((z->>''amount'')::numeric) s from public.payment_runs p, jsonb_array_elements(p.items) z join public.invoices i on i.id = (z->>''invoice_id'')::uuid where p.id = r.run_id group by 1) q;
    lines := public.ledger_pair(''1000'', ''1060'', sp, null, null);
  elsif r.status = ''Matched'' and r.unit_id is not null and r.amount > 0 then');
  if g = f then raise exception 'ledger_sync_bank is not the version expected.'; end if;
  execute g;
end $$;

-- Year end: write offs are pointed out, not charged to the other flats.
do $$ declare f text := pg_get_functiondef('public.year_end_check(uuid,date)'::regprocedure); g text;
begin
  if f like '%5800%' then return; end if;
  g := replace(f, 'return jsonb_build_object(''problems''', 'select coalesce(sum(l.amount), 0) into v from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where l.building_id = b and l.account = ''5800'' and e.src_type <> ''close'' and e.date <= ye and e.date > ye - 370 and public.year_end_for(b, e.date) = ye;
  if v <> 0 then n := n || format(''Debts written off (%s) are not in the flats'''' share. Check the lease before recharging them.'', to_char(v, m)); end if;
  select count(*) into k from public.invoices where building_id = b and status in (''Approved'', ''Paid'') and from_contractor and vat is null and public.year_end_for(b, date) = ye;
  if k > 0 then n := n || format(''%s contractor invoice%s may be recorded without VAT, because they were sent before it was asked for. Compare them with the invoices.'', k, case when k = 1 then '''' else ''s'' end); end if;
  return jsonb_build_object(''problems''');
  if g = f then raise exception 'year_end_check is not the version expected.'; end if;
  execute g;
end $$;

/* What happened, without the bank details a run holds. */
create or replace function public.log_money_step() returns trigger language plpgsql security definer set search_path = public as $$
declare w text; un text; r jsonb := to_jsonb(new);
begin
  if tg_op = 'UPDATE' and old.status = new.status then return null; end if;
  if tg_table_name = 'adjustments' then
    select unit into un from public.units where id = (r->>'unit_id')::uuid;
    w := format('%s %s, %s for flat %s', r->>'kind', new.ref, to_char((r->>'amount')::numeric, 'FM£999,999,990.00'), un);
  else w := format('Payment run %s, %s', new.ref, to_char((r->>'total')::numeric, 'FM£999,999,990.00')); end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (new.org_id, new.building_id, tg_table_name, new.id, lower(tg_op), auth.uid(), null, jsonb_build_object('summary', w || case when tg_op = 'INSERT' then case when tg_table_name = 'adjustments' then ': raised' else ': made' end else ': ' || lower(new.status) end));
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['adjustments', 'payment_runs'] loop
    execute format('drop trigger if exists log_step on public.%I', t);
    execute format('create trigger log_step after insert or update on public.%I for each row execute function public.log_money_step()', t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t); end if;
  end loop;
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


-- ===== 20261230000047_official_forms.sql =====
-- JFM V22.1: the forms in the Service and Administration Charges (England) Regulations 2026 (SI 2026/1190).
-- What staff type into them, and the future demand notices given. The wording of the forms is in the app. Safe to run again.

/* One row per form and period: setup, budget categories, budget notes, annual report, statement of account, administration charges. */
create table if not exists public.building_forms (
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  kind text not null check (kind in ('setup', 'categories', 'budget', 'annual', 'statement', 'admin')),
  key text not null default '',
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (building_id, kind, key)
);
alter table public.building_forms enable row level security;
drop policy if exists building_forms_read on public.building_forms;
create policy building_forms_read on public.building_forms for select to authenticated using (public.can_see_building(building_id)
  and (public.is_staff() or (public.my_role()::text = 'leaseholder' and kind in ('setup', 'categories', 'budget', 'admin'))));
grant select on public.building_forms to authenticated;

create or replace function public.save_building_form(b uuid, k text, ky text, d jsonb) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; nm text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change its forms.'; end if;
  if jsonb_typeof(coalesce(d, 'null')) <> 'object' then raise exception 'Nothing to save.'; end if;
  if length(d::text) > 200000 then raise exception 'That is too much text for one form.'; end if;
  nm := case k when 'setup' then 'Landlord type' when 'categories' then 'Budget categories' when 'budget' then 'Budget notes' when 'annual' then 'Annual report' when 'statement' then 'Statement of account' when 'admin' then 'Administration charge schedule' end;
  if nm is null then raise exception 'Unknown form.'; end if;
  select org_id into o from public.buildings where id = b;
  insert into public.building_forms (org_id, building_id, kind, key, data, updated_by) values (o, b, k, coalesce(ky, ''), d, auth.uid())
  on conflict (building_id, kind, key) do update set data = excluded.data, updated_by = auth.uid(), updated_at = now();
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'building_forms', b, 'update', auth.uid(), null, jsonb_build_object('summary', nm || ' saved' || case when coalesce(ky, '') ~ '^\d{4}-\d{2}-\d{2}$' then ', year to ' || to_char(ky::date, 'FMDD FMMonth YYYY') else '' end));
end $$;
grant execute on function public.save_building_form(uuid, text, text, jsonb) to authenticated;

/* Future demand notices (section 20B). Kept for good: each flat's estimated share is fixed when the notice is given. */
create table if not exists public.future_notices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  ref text not null,
  original_id uuid references public.future_notices (id),   -- set on a revised notice
  issued_on date not null,
  items jsonb not null,     -- original: [{item, cost, incurred, schedule_id, expected}]; revised: [{n, item, was, expected}]
  shares jsonb not null default '{}'::jsonb,   -- {unit_id: [amount for each item]}
  reason text not null,
  extra text,
  status text not null default 'Given' check (status in ('Given', 'Void')),
  void_reason text,
  given_by uuid references public.profiles (id) default auth.uid(),
  given_at timestamptz not null default now(),
  unique (org_id, ref)
);
create index if not exists future_notices_building on public.future_notices (building_id, issued_on desc);
alter table public.future_notices enable row level security;
drop policy if exists future_notices_read on public.future_notices;
create policy future_notices_read on public.future_notices for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
grant select on public.future_notices to authenticated;

/* Each home's estimated contribution to a cost: its percentage of the schedule, or an equal share where that is how the
   schedule is charged or there are no schedules. Homes on a fixed charge, and commercial units, are left out. */
create or replace function public.future_shares(b uuid, sch uuid, cost numeric) returns table (unit_id uuid, amount numeric) language plpgsql stable security definer set search_path = public as $$
declare n int;
begin
  if sch is null then
    select count(*) into n from public.units where building_id = b and coalesce(use, 'Residential') = 'Residential';
    return query select u.id, round(cost / greatest(n, 1), 2) from public.units u where u.building_id = b and coalesce(u.use, 'Residential') = 'Residential';
  else
    select count(*) into n from public.apportionments a where a.schedule_id = sch and coalesce(a.charged, true) and a.method = 'Equal';
    return query select a.unit_id, case when a.method = 'Equal' then round(cost / greatest(n, 1), 2) else round(cost * a.pct / 100, 2) end
      from public.apportionments a join public.units u on u.id = a.unit_id
      where a.schedule_id = sch and a.building_id = b and coalesce(a.charged, true) and coalesce(a.method, 'Percentage') <> 'Fixed' and coalesce(u.use, 'Residential') = 'Residential';
  end if;
end $$;
revoke execute on function public.future_shares(uuid, uuid, numeric) from public, anon, authenticated;

create or replace function public.future_shares_preview(b uuid, items jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_staff() and public.can_see_building(b)) then return '{}'; end if;
  return coalesce((select jsonb_object_agg(q.unit_id, q.a) from (
    select u.id unit_id, jsonb_agg(coalesce(s.amount, 0) order by x.n) a
      from public.units u cross join jsonb_array_elements(items) with ordinality x(i, n)
      left join lateral (select f.amount from public.future_shares(b, nullif(x.i->>'schedule_id', '')::uuid, coalesce(nullif(x.i->>'cost', '')::numeric, 0)) f where f.unit_id = u.id) s on true
     where u.building_id = b and coalesce(u.use, 'Residential') = 'Residential' group by u.id having sum(coalesce(s.amount, 0)) > 0) q), '{}');
end $$;
grant execute on function public.future_shares_preview(uuid, jsonb) to authenticated;

/* The rules, with the day passed in so they can be tested. */
create or replace function public.future_notice_put(b uuid, items jsonb, why text, extra text, issued date, orig uuid, tod date) returns text language plpgsql security definer set search_path = public as $$
declare bl public.buildings; r text; x jsonb; o public.future_notices; cur date; out_ jsonb := '[]'; sh jsonb := '{}'; n int; k int := 0;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can give notices.'; end if;
  select * into bl from public.buildings where id = b;
  if issued < date '2027-04-01' then raise exception 'This form starts on 1 April 2027. Until then, download the preview only.'; end if;
  if issued > tod then raise exception 'The date of issue cannot be in the future.'; end if;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then raise exception 'Add the landlord''s name and address for this building first.'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'Give the reason. The form requires it.'; end if;
  if jsonb_array_length(coalesce(items, '[]')) = 0 then raise exception 'Add at least one cost.'; end if;
  if orig is null then
    for x in select * from jsonb_array_elements(items) loop
      if coalesce(trim(x->>'item'), '') = '' then raise exception 'Say what each cost is for.'; end if;
      if coalesce(nullif(x->>'cost', '')::numeric, 0) <= 0 then raise exception 'Enter the estimated cost of "%".', x->>'item'; end if;
      if nullif(x->>'incurred', '') is null or (x->>'incurred')::date > issued then raise exception 'Enter when "%" was incurred: on or before the notice.', x->>'item'; end if;
      if nullif(x->>'expected', '') is null or (x->>'expected')::date <= issued then raise exception 'The expected demand date for "%" must be after the notice.', x->>'item'; end if;
      if nullif(x->>'schedule_id', '') is not null and not exists (select 1 from public.schedules where id = (x->>'schedule_id')::uuid and building_id = b) then raise exception 'That schedule is not in this building.'; end if;
      out_ := out_ || jsonb_build_array(jsonb_build_object('item', left(trim(x->>'item'), 200), 'cost', round((x->>'cost')::numeric, 2), 'incurred', x->>'incurred', 'schedule_id', nullif(x->>'schedule_id', ''), 'expected', x->>'expected'));
    end loop;
    sh := public.future_shares_preview(b, out_);
    if sh = '{}' then raise exception 'No home pays towards these costs, so there is nobody to notify.'; end if;
  else
    select * into o from public.future_notices where id = orig and building_id = b and original_id is null for update;
    if o.id is null or o.status <> 'Given' then raise exception 'Choose the original notice.'; end if;
    for x in select * from jsonb_array_elements(items) loop
      n := (x->>'n')::int;
      if n is null or o.items->n is null then raise exception 'That cost is not on the original notice.'; end if;
      select coalesce((select (z->>'expected')::date from public.future_notices v, jsonb_array_elements(v.items) z where v.original_id = orig and v.status = 'Given' and (z->>'n')::int = n order by v.given_at desc limit 1), (o.items->n->>'expected')::date) into cur;
      if issued > cur then raise exception 'The expected date for "%" was %. A revised notice had to be given on or before it.', o.items->n->>'item', to_char(cur, 'FMDD FMMonth YYYY'); end if;
      if nullif(x->>'expected', '') is null or (x->>'expected')::date <= cur then raise exception 'The new date for "%" must be later than %.', o.items->n->>'item', to_char(cur, 'FMDD FMMonth YYYY'); end if;
      out_ := out_ || jsonb_build_array(jsonb_build_object('n', n, 'item', o.items->n->>'item', 'was', cur, 'expected', x->>'expected')); k := k + 1;
    end loop;
    sh := o.shares;
  end if;
  r := public.next_ref('FD', bl.org_id, 'future_notices');
  insert into public.future_notices (org_id, building_id, ref, original_id, issued_on, items, shares, reason, extra) values (bl.org_id, b, r, orig, issued, out_, sh, left(trim(why), 2000), nullif(left(trim(coalesce(extra, '')), 2000), ''));
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (bl.org_id, b, 'future_notices', b, 'insert', auth.uid(), null, jsonb_build_object('summary', format('%s %s given, %s cost%s', case when orig is null then 'Future demand notice' else 'Revised future demand notice' end, r, jsonb_array_length(out_), case when jsonb_array_length(out_) = 1 then '' else 's' end)));
  return r;
end $$;
revoke execute on function public.future_notice_put(uuid, jsonb, text, text, date, uuid, date) from public, anon, authenticated;
create or replace function public.future_notice_give(b uuid, items jsonb, why text, extra text, issued date, orig uuid default null) returns text language sql security definer set search_path = public as $$
  select public.future_notice_put(b, items, why, extra, issued, orig, current_date) $$;
grant execute on function public.future_notice_give(uuid, jsonb, text, text, date, uuid) to authenticated;

/* A notice recorded by mistake and never sent. It stays on record. */
create or replace function public.future_notice_void(id_ uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare r public.future_notices;
begin
  select * into r from public.future_notices where id = id_ for update;
  if r.id is null or not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if r.status <> 'Given' then raise exception 'That notice is already void.'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'Say why it was never sent.'; end if;
  if exists (select 1 from public.future_notices where original_id = id_ and status = 'Given') then raise exception 'A revised notice was given for this one.'; end if;
  update public.future_notices set status = 'Void', void_reason = left(trim(why), 300) where id = id_;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'future_notices', r.building_id, 'update', auth.uid(), null, jsonb_build_object('summary', format('Future demand notice %s marked void: %s', r.ref, trim(why))));
end $$;
grant execute on function public.future_notice_void(uuid, text) to authenticated;

-- An auditor may read both tables and write to neither.
do $$ declare t text; begin
  foreach t in array array['building_forms', 'future_notices'] loop
    execute format('drop policy if exists auditor_closed on public.%I', t);
    execute format('drop trigger if exists auditor_no_write on public.%I', t);
    execute format('create trigger auditor_no_write before insert or update or delete on public.%I for each statement execute function public.auditor_no_write()', t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t); end if;
  end loop;
end $$;

/* Urgent alerts. A future demand notice whose date is close goes to the CEO and the building's manager at 60 days and at
   14 days. From 1 September 2027 the CEO is told, once a week, how many buildings are not set up for November. */
create or replace function public.forms_remind(o uuid, day date) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r record; p record; m text; cnt int; b1 uuid;
begin
  for r in
    select f.building_id, f.ref, bl.name, bl.lead_id, i.x->>'item' item,
      coalesce((select (z.y->>'expected')::date from public.future_notices v, jsonb_array_elements(v.items) z(y)
                where v.original_id = f.id and v.status = 'Given' and (z.y->>'n')::int = i.k - 1 order by v.given_at desc limit 1), (i.x->>'expected')::date) due
    from public.future_notices f join public.buildings bl on bl.id = f.building_id, jsonb_array_elements(f.items) with ordinality i(x, k)
    where f.org_id = o and f.original_id is null and f.status = 'Given'
  loop
    continue when r.due < day or r.due > day + 60;
    m := format('%s, %s: demand "%s" by %s, or give a revised notice by then. After that date it cannot be recovered. Ignore this if it has been demanded.%s',
      r.ref, r.name, left(r.item, 80), to_char(r.due, 'FMDD FMMonth YYYY'), case when r.due <= day + 14 then ' Under 15 days left.' else '' end);
    for p in select id from public.profiles where org_id = o and coalesce(active, true) and (role = 'ceo' or id = r.lead_id) loop
      if not exists (select 1 from public.notifications x where x.to_id = p.id and x.body = m) then
        insert into public.notifications (org_id, to_id, body, urgent, link) values (o, p.id, m, true, '/buildings/' || r.building_id || '?tab=accounts&spot=forms'); n := n + 1;
      end if;
    end loop;
  end loop;
  if day >= date '2027-09-01' then
    select count(*), (array_agg(bl.id order by bl.name))[1] into cnt, b1 from public.buildings bl
    where bl.org_id = o and exists (select 1 from public.units u where u.building_id = bl.id and coalesce(u.use, 'Residential') = 'Residential')
      and (select count(distinct f.kind) from public.building_forms f where f.building_id = bl.id and f.kind in ('setup', 'categories', 'admin')) < 3
      and not exists (select 1 from public.building_forms f where f.building_id = bl.id and f.kind = 'setup' and f.data->>'type' = 'Social landlord');
    if cnt > 0 then
      m := format('%s building%s still need%s setting up for the service charge forms the law requires from 1 November 2027: landlord, budget categories and administration charges.', cnt, case when cnt = 1 then '' else 's' end, case when cnt = 1 then 's' else '' end);
      for p in select id from public.profiles where org_id = o and coalesce(active, true) and role = 'ceo' loop
        if not exists (select 1 from public.notifications x where x.to_id = p.id and x.body like '%setting up for the service charge forms%' and (x.read_at is null or x.created_at > now() - interval '7 days')) then
          insert into public.notifications (org_id, to_id, body, urgent, link) values (o, p.id, m, true, '/buildings/' || b1 || '?tab=accounts&spot=forms'); n := n + 1;
        end if;
      end loop;
    end if;
  end if;
  return n;
end $$;
revoke execute on function public.forms_remind(uuid, date) from public, anon, authenticated;

create or replace function public.setup_check() returns int language plpgsql security definer set search_path = public as $$
declare o uuid; n int := 0; p record; msg constant text := 'Action needed before any demand can be issued: enter the Summary of tenants'' rights and obligations. Tap to do it now.';
begin
  if not public.is_staff() then return 0; end if;
  select org_id into o from public.profiles where id = auth.uid();
  n := public.forms_remind(o, current_date);
  if coalesce(trim((select demand_summary from public.organisations where id = o)), '') <> '' then return n; end if;
  for p in select id from public.profiles where org_id = o and role = 'ceo' and coalesce(active, true) loop
    if not exists (select 1 from public.notifications x where x.to_id = p.id and x.link = '/settings?sec=demands' and x.read_at is null) then
      insert into public.notifications (org_id, to_id, body, urgent, link) values (o, p.id, msg, true, '/settings?sec=demands'); n := n + 1;
    end if;
  end loop;
  return n;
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


-- ===== 20261231000048_company_setup.sql =====
-- V23: one set up for every company. Company details, the approval limit and the letterhead are settings, not code; buildings,
-- flats and their figures come in from one workbook; the platform works out from the data what is still missing. Safe to run again.
alter table public.organisations add column if not exists settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object');

-- The first company keeps what was in the code until now.
update public.organisations set settings = jsonb_build_object('short', 'JFM', 'trading', 'JFM Block Management', 'legal', 'JFM Block Management Ltd', 'number', '16012074',
  'address', E'Middlesex House\n130 College Road\nHarrow\nHA1 1BQ', 'tel', '0203 865 7789', 'email', 'info@jfm-management.co.uk', 'web', 'www.jfm-management.co.uk',
  'invoices', 'invoices@jfm-management.co.uk', 'ref', 'JFM', 'limit', 5000, 'logo', 'jfm-logo.jpg')
where name = 'JFM Management' and settings = '{}'::jsonb;

/* What everyone signed in may know about the company: it is printed on their letters. */
create or replace function public.company_info() returns jsonb language sql stable security definer set search_path = public as $$
  select settings || jsonb_build_object('name', name) from public.organisations where id = public.my_org() $$;
grant execute on function public.company_info() to authenticated;

create or replace function public.company_save(d jsonb) returns void language plpgsql security definer set search_path = public as $$
declare o uuid := public.my_org(); k text; s jsonb; lim numeric; was jsonb; ch text;
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can change the company details.'; end if;
  for k in select jsonb_object_keys(d) loop
    if k not in ('short', 'trading', 'legal', 'number', 'address', 'tel', 'email', 'web', 'invoices', 'ref', 'limit', 'logo') then raise exception 'Unknown detail: %', k; end if;
  end loop;
  select settings into was from public.organisations where id = o for update; s := was || d;
  foreach k in array array['short', 'trading', 'legal', 'address', 'email'] loop
    if coalesce(trim(s->>k), '') = '' then raise exception 'Fill in the %.', case k when 'short' then 'short name' when 'trading' then 'trading name' when 'legal' then 'legal name' else k end; end if;
  end loop;
  if length(s->>'short') > 20 then raise exception 'The short name can be up to 20 letters.'; end if;
  if coalesce(s->>'ref', '') !~ '^[A-Z0-9]{2,6}$' then raise exception 'The payment reference must start with 2 to 6 capital letters or numbers.'; end if;
  begin lim := (s->>'limit')::numeric; exception when others then lim := null; end;
  if lim is null or lim < 0 or lim > 1000000 then raise exception 'Enter the approval limit in pounds.'; end if;
  if length(coalesce(s->>'logo', '')) > 400000 then raise exception 'The logo is too large. Use one under 300 KB.'; end if;
  if coalesce(s->>'logo', '') !~ '^(|data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+|jfm-logo\.jpg)$' then raise exception 'The logo must be a PNG or JPG picture.'; end if;
  if s->>'ref' is distinct from was->>'ref' and was ? 'ref' and exists (select 1 from public.bank_tx where org_id = o and unit_id is not null) then
    raise exception 'Leaseholders already pay with the reference %, so it cannot change.', was->>'ref'; end if;
  update public.organisations set settings = s, name = s->>'trading' where id = o;
  select string_agg(x, ', ' order by x) into ch from jsonb_object_keys(d) x where d->x is distinct from was->x;
  if ch is not null then
    insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
    values (o, null, 'organisations', o, 'update', auth.uid(), null, jsonb_build_object('summary', 'Company details changed: ' || ch || case when d ? 'limit' and d->'limit' is distinct from was->'limit' then format('. Approval limit now £%s', to_char(lim, 'FM999,999,990')) else '' end));
  end if;
end $$;
grant execute on function public.company_save(jsonb) to authenticated;

/* The amount above which the CEO or a senior manager decides. Each company sets its own. */
create or replace function public.approval_limit() returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(settings->>'limit', '')::numeric from public.organisations where id = public.my_org()), 5000) $$;

/* Messages written with the first company's name go out with this company's own. */
create or replace function public.company_words() returns trigger language plpgsql security definer set search_path = public as $$
declare s text;
begin
  if new.body ~ '\mJFM\M' then
    select nullif(settings->>'short', '') into s from public.organisations where id = new.org_id;
    if s is null then select name into s from public.organisations where id = new.org_id; end if;
    if s <> 'JFM' then new.body := regexp_replace(new.body, '\mJFM\M', replace(s, '\', '\\'), 'g'); end if;
  end if;
  return new;
end $$;
drop trigger if exists aa_company_words on public.notifications;
create trigger aa_company_words before insert on public.notifications for each row execute function public.company_words();

/* Every building starts with the same compliance register. Dates are left empty, so each one shows until it is filled in. */
create or replace function public.standard_compliance() returns text[] language sql immutable as $$
  select array['Fire risk assessment','Fire door inspection','Fire alarm service','Emergency lighting test','Lift inspection (LOLER)','Electrical inspection (EICR)','Legionella risk assessment','Asbestos survey','Buildings insurance','Health and safety risk assessment'] $$;

/* Buildings and flats from the company's workbook. New ones are added. On ones already here only the blanks are filled in:
   nothing recorded is ever overwritten. Opening balances are taken for new flats and new bank accounts only, and go into the ledger. */
create or replace function public.setup_import(data jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid := public.my_org(); r jsonb; bid uuid; cid uuid; nb int := 0; nu int := 0; fb int := 0; fu int := 0; bl public.buildings; un public.units; mo int; det jsonb; touched uuid[] := '{}'; x uuid; bal numeric; isnew boolean; nr int := 0; lead uuid;
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can add buildings.'; end if;
  if jsonb_typeof(data->'buildings') is distinct from 'array' or jsonb_typeof(data->'flats') is distinct from 'array' then raise exception 'The workbook could not be read.'; end if;
  if jsonb_array_length(data->'buildings') > 500 or jsonb_array_length(data->'flats') > 20000 then raise exception 'Too many rows for one upload.'; end if;
  for r in select * from jsonb_array_elements(data->'buildings') loop
    if coalesce(trim(r->>'name'), '') = '' then raise exception 'Every building needs a name.'; end if;
    mo := nullif(r->>'ye_month', '')::int; if mo is not null and mo not between 1 and 12 then raise exception '%: the year end month must be 1 to 12.', r->>'name'; end if;
    cid := null;
    if coalesce(trim(r->>'client'), '') <> '' then
      select id into cid from public.clients where org_id = o and lower(name) = lower(trim(r->>'client')) limit 1;
      if cid is null then insert into public.clients (org_id, name, kind) values (o, trim(r->>'client'), nullif(trim(r->>'client_kind'), '')) returning id into cid; end if;
    end if;
    lead := null; if coalesce(trim(r->>'lead'), '') <> '' then
      select id into lead from public.profiles where org_id = o and coalesce(active, true) and role::text not in ('leaseholder', 'tenant', 'contractor') and coalesce(finance, '') <> 'auditor'
        and lower(trim(r->>'lead')) in (lower(full_name), lower(short_name), lower(coalesce(email, ''))) order by created_at limit 1;
      if lead is null then raise exception '%: no colleague called "%". Add them on the Team page first, or leave the manager empty.', r->>'name', r->>'lead'; end if; end if;
    select * into bl from public.buildings where org_id = o and lower(name) = lower(trim(r->>'name'));
    if bl.id is null then
      insert into public.buildings (org_id, client_id, name, address, units_count, lead_id, inbox_email, landlord_name, landlord_address, notices_address, site)
      values (o, cid, trim(r->>'name'), nullif(trim(r->>'address'), ''), 0, lead, nullif(trim(r->>'inbox'), ''), nullif(trim(r->>'landlord_name'), ''), nullif(trim(r->>'landlord_address'), ''), nullif(trim(r->>'notices_address'), ''),
              case when coalesce(trim(r->>'address'), '') = '' then '{}'::jsonb else jsonb_build_object('address', trim(r->>'address')) end) returning id into bid;
      if mo is not null then update public.buildings set ye_month = mo, year_end = to_char(make_date(2001, mo, 1) + interval '1 month - 1 day', 'FMDD FMMonth') where id = bid; end if;
      insert into public.compliance (org_id, building_id, item) select o, bid, i from unnest(public.standard_compliance()) i on conflict do nothing;
      nb := nb + 1;
    else
      bid := bl.id;
      update public.buildings set client_id = coalesce(client_id, cid), address = coalesce(nullif(trim(address), ''), nullif(trim(r->>'address'), '')), lead_id = coalesce(lead_id, lead), inbox_email = coalesce(nullif(trim(inbox_email), ''), nullif(trim(r->>'inbox'), '')),
        landlord_name = coalesce(nullif(trim(landlord_name), ''), nullif(trim(r->>'landlord_name'), '')), landlord_address = coalesce(nullif(trim(landlord_address), ''), nullif(trim(r->>'landlord_address'), '')), notices_address = coalesce(nullif(trim(notices_address), ''), nullif(trim(r->>'notices_address'), '')),
        site = case when coalesce(trim(site->>'address'), '') = '' and coalesce(trim(r->>'address'), '') <> '' then site || jsonb_build_object('address', trim(r->>'address')) else site end
      where id = bid; fb := fb + 1;
    end if;
    if coalesce(trim(r->>'account_no'), '') <> '' and not exists (select 1 from public.bank_accounts where building_id = bid) then
      insert into public.bank_accounts (building_id, org_id, bank, account_name, sort_code, account_no, opening_balance, opening_date)
      values (bid, o, nullif(trim(r->>'bank'), ''), nullif(trim(r->>'account_name'), ''), trim(r->>'sort_code'), trim(r->>'account_no'), round(coalesce(nullif(r->>'bank_balance', '')::numeric, 0), 2), current_date);
    end if;
    if r->>'social' in ('Social landlord', 'Not a social landlord') or r->>'hrb' in ('Yes', 'No') then
      insert into public.building_forms (org_id, building_id, kind, key, data, updated_by) values (o, bid, 'setup', '', jsonb_strip_nulls(jsonb_build_object('type', nullif(r->>'social', ''), 'hrb', nullif(r->>'hrb', ''))), auth.uid())
      on conflict (building_id, kind, key) do update set data = excluded.data || public.building_forms.data;
    end if;
    touched := touched || bid;
  end loop;
  for r in select * from jsonb_array_elements(data->'flats') loop
    if coalesce(trim(r->>'unit'), '') = '' then raise exception 'Every flat needs a number or name.'; end if;
    select id into bid from public.buildings where org_id = o and lower(name) = lower(trim(r->>'building'));
    if bid is null then raise exception 'Flat %: there is no building called "%".', r->>'unit', r->>'building'; end if;
    det := jsonb_strip_nulls(jsonb_build_object('lh_email', nullif(trim(r->>'lh_email'), ''), 'lh_phone', nullif(trim(r->>'lh_phone'), ''), 'lh_addr', nullif(trim(r->>'lh_addr'), ''), 't_email', nullif(trim(r->>'t_email'), ''), 't_phone', nullif(trim(r->>'t_phone'), '')));
    select * into un from public.units where building_id = bid and lower(unit) = lower(trim(r->>'unit')); isnew := un.id is null;
    if isnew then
      bal := round(coalesce(nullif(r->>'balance', '')::numeric, 0), 2);
      insert into public.units (org_id, building_id, unit, unit_code, use, leaseholder, tenant, balance, lease_start, lease_term, ground_rent, details)
      values (o, bid, trim(r->>'unit'), nullif(trim(r->>'unit_code'), ''), case when lower(coalesce(r->>'use', '')) like 'comm%' then 'Commercial' else 'Residential' end, nullif(trim(r->>'leaseholder'), ''), nullif(trim(r->>'tenant'), ''), bal,
              nullif(r->>'lease_start', '')::date, nullif(r->>'lease_term', '')::int, nullif(r->>'ground_rent', '')::numeric, det);
      nu := nu + 1; if bal <> 0 then nr := nr + 1; end if;
    else
      update public.units set leaseholder = coalesce(nullif(trim(leaseholder), ''), nullif(trim(r->>'leaseholder'), '')), tenant = coalesce(nullif(trim(tenant), ''), nullif(trim(r->>'tenant'), '')),
        lease_start = coalesce(lease_start, nullif(r->>'lease_start', '')::date), lease_term = coalesce(lease_term, nullif(r->>'lease_term', '')::int), ground_rent = coalesce(ground_rent, nullif(r->>'ground_rent', '')::numeric), details = det || details where id = un.id; fu := fu + 1;
    end if;
    if not bid = any(touched) then touched := touched || bid; end if;
  end loop;
  foreach x in array touched loop
    update public.buildings set units_count = (select count(*) from public.units where building_id = x) where id = x and units_count is distinct from (select count(*) from public.units where building_id = x);
    perform public.ledger_bring_in(x, 'Opening balance brought in');
  end loop;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, null, 'organisations', o, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Set up workbook: %s buildings and %s flats added, %s opening balances', nb, nu, nr)));
  return jsonb_build_object('buildings', nb, 'flats', nu, 'buildings_updated', fb, 'flats_updated', fu, 'balances', nr);
end $$;
grant execute on function public.setup_import(jsonb) to authenticated;

/* Copy the answers that are the same everywhere from one building to others: landlord type, budget categories and administration
   charges. Never the higher-risk answer, which is about the building itself. Buildings with their own answer keep it. */
create or replace function public.setup_copy(src uuid, dst uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare x uuid; o uuid := public.my_org(); n int := 0; c jsonb; a jsonb; t text; bl record; did boolean; k int;
begin
  if not public.can_edit_building(src) then raise exception 'Only staff on this building can do this.'; end if;
  select data into c from public.building_forms where building_id = src and kind = 'categories' and key = '';
  select data into a from public.building_forms where building_id = src and kind = 'admin' and key = '';
  select data->>'type' into t from public.building_forms where building_id = src and kind = 'setup' and key = '';
  if c is null and a is null and t is null then raise exception 'Save this building''s set up first.'; end if;
  foreach x in array dst loop
    continue when x = src; if not public.can_edit_building(x) then raise exception 'You cannot change one of those buildings.'; end if;
    select * into bl from public.buildings where id = x; did := false;
    if t is not null then insert into public.building_forms (org_id, building_id, kind, key, data, updated_by) values (o, x, 'setup', '', jsonb_build_object('type', t), auth.uid())
      on conflict (building_id, kind, key) do update set data = excluded.data || public.building_forms.data where not public.building_forms.data ? 'type'; get diagnostics k = row_count; did := did or k > 0; end if;
    if c is not null then insert into public.building_forms (org_id, building_id, kind, key, data, updated_by) values (o, x, 'categories', '', c, auth.uid()) on conflict (building_id, kind, key) do nothing; get diagnostics k = row_count; did := did or k > 0; end if;
    if a is not null then insert into public.building_forms (org_id, building_id, kind, key, data, updated_by)
      values (o, x, 'admin', '', a || jsonb_build_object('landlord', coalesce(bl.landlord_name, ''), 'building', concat_ws(', ', bl.name, nullif(bl.address, ''))), auth.uid()) on conflict (building_id, kind, key) do nothing; get diagnostics k = row_count; did := did or k > 0; end if;
    if did then n := n + 1;
      insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
      values (o, x, 'building_forms', x, 'update', auth.uid(), null, jsonb_build_object('summary', 'Official forms set up copied from ' || (select name from public.buildings where id = src))); end if;
  end loop;
  return n;
end $$;
grant execute on function public.setup_copy(uuid, uuid[]) to authenticated;

/* What is done and what is missing, worked out from the data. true = done. */
create or replace function public.setup_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o uuid := public.my_org(); s jsonb; org public.organisations; B jsonb;
begin
  if not public.is_staff() or public.is_auditor() then return null; end if;
  select * into org from public.organisations where id = o; s := org.settings;
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'steps', jsonb_build_object(
      'address', coalesce(trim(b.address), trim(b.site->>'address'), '') <> '',
      'lead', b.lead_id is not null,
      'flats', coalesce(u.n, 0) > 0 and u.nameless = 0,
      'landlord', coalesce(trim(b.landlord_name), '') <> '' and coalesce(trim(b.landlord_address), '') <> '',
      'bank', exists (select 1 from public.bank_accounts a where a.building_id = b.id and coalesce(trim(a.account_no), '') <> '' and coalesce(trim(a.sort_code), '') <> ''),
      'budget', exists (select 1 from public.budget_lines l where l.building_id = b.id and l.year_end = public.year_end_m(current_date, b.ye_month) and l.budget > 0),
      'shares', not exists (select 1 from public.schedules sc where sc.building_id = b.id and exists (select 1 from public.budget_lines l where l.schedule_id = sc.id and l.budget > 0)
                  and not exists (select 1 from public.apportionments a where a.schedule_id = sc.id and a.method in ('Fixed', 'Equal'))
                  and abs(coalesce((select sum(a.pct) from public.apportionments a where a.schedule_id = sc.id), 0) - 100) > 0.01),
      'compliance', exists (select 1 from public.compliance c where c.building_id = b.id) and not exists (select 1 from public.compliance c where c.building_id = b.id and c.due is null),
      'residents', b.resident_info <> '{}'::jsonb,
      'forms', coalesce(f.social, false) or (coalesce(f.n, 0) = 3 and coalesce(f.hrb, false))
    ), 'flats', coalesce(u.n, 0), 'emails', coalesce(u.em, 0)) order by b.name), '[]') into B
  from public.buildings b
  left join lateral (select count(*) n, count(*) filter (where coalesce(trim(x.leaseholder), '') = '') nameless, count(*) filter (where coalesce(trim(x.details->>'lh_email'), '') <> '') em from public.units x where x.building_id = b.id) u on true
  left join lateral (select count(distinct kind) filter (where kind in ('setup', 'categories', 'admin')) n, bool_or(kind = 'setup' and data->>'type' = 'Social landlord') social, bool_or(kind = 'setup' and data ? 'hrb') hrb from public.building_forms x where x.building_id = b.id) f on true
  where b.org_id = o;
  return jsonb_build_object('company', jsonb_build_object(
      'details', coalesce(s->>'legal', '') <> '' and coalesce(s->>'address', '') <> '' and coalesce(s->>'email', '') <> '' and coalesce(s->>'tel', '') <> '',
      'logo', coalesce(s->>'logo', '') <> '',
      'summary', coalesce(trim(org.demand_summary), '') <> '',
      'ground_rent', coalesce(trim(org.ground_rent_notes), '') <> '' or not exists (select 1 from public.units where org_id = o and coalesce(ground_rent, 0) > 0),
      'privacy', exists (select 1 from public.privacy_notice p where p.org_id = o and not p.draft),
      'ceo', exists (select 1 from public.profiles p where p.org_id = o and p.role = 'ceo' and coalesce(p.active, true)),
      'alerts', exists (select 1 from public.push_config where coalesce(fn_url, '') <> ''),
      'buildings', jsonb_array_length(B) > 0), 'buildings', B);
end $$;
grant execute on function public.setup_status() to authenticated;

/* A new company's first people. Run once from its set up file, never from the app: their sign ins are made in Supabase first. */
create or replace function public.company_first(org_name text, short text, people jsonb) returns text language plpgsql security definer set search_path = public as $$
declare o uuid; p jsonb; u uuid; made int := 0;
begin
  select id into o from public.organisations limit 1;
  if o is null then insert into public.organisations (name, settings) values (org_name, jsonb_build_object('short', short, 'trading', org_name, 'ref', left(upper(regexp_replace(short, '[^A-Za-z0-9]', '', 'g')), 6), 'limit', 5000)) returning id into o; end if;
  for p in select * from jsonb_array_elements(people) loop
    select id into u from auth.users where lower(email) = lower(p->>'email');
    if u is null then raise exception 'No sign in yet for %. In Supabase: Authentication, Users, Add user, then run this again.', p->>'email'; end if;
    insert into public.profiles (id, org_id, full_name, short_name, role, title, email) values (u, o, p->>'name', split_part(p->>'name', ' ', 1), (p->>'role')::public.app_role, p->>'title', lower(p->>'email')) on conflict (id) do nothing; made := made + 1;
  end loop;
  return format('%s is ready with %s people.', org_name, made);
end $$;
revoke execute on function public.company_first(text, text, jsonb) from public, anon, authenticated;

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


-- ===== 20270101000049_invoice_to_client.sql =====
-- V23.2: a works order is always invoiced to the building's client. Nobody types it, and it is the same however the order is
-- raised (by hand, from a quote, or after the invoice came in). A building with no client linked yet uses its own name.
create or replace function public.po_invoice_to() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.invoice_to is not null and new.building_id = old.building_id then new.invoice_to := old.invoice_to; return new; end if;   -- what an order said when it was raised stays
  select left(coalesce(nullif(trim(c.name), ''), b.name), 120) into new.invoice_to from public.buildings b left join public.clients c on c.id = b.client_id where b.id = new.building_id;
  return new;
end $$;
drop trigger if exists ab_po_invoice_to on public.purchase_orders;
create trigger ab_po_invoice_to before insert or update of invoice_to, building_id on public.purchase_orders for each row execute function public.po_invoice_to();
-- Orders raised from a quote or after the invoice left it empty.
update public.purchase_orders set invoice_to = null where invoice_to is null;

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


-- ===== 20270101000050_notifications_open.sql =====
-- V23.3: tapping a notification always opens the exact thing it is about.
-- Worked out in one place as each notification is saved, from the references in its words, and applied to the ones already sent.
create index if not exists po_org_ref_idx on public.purchase_orders (org_id, ref);
create index if not exists invoices_org_no_idx on public.invoices (org_id, lower(trim(inv_no)));

create or replace function public.notification_go(o uuid, who uuid, lnk text, msg text) returns text language plpgsql stable security definer set search_path = public as $$
declare l text; r text; home uuid; b uuid; bn text; rf text; x uuid; y uuid; st text; con uuid; amt text;
begin
  l := public.notification_spot(o, lnk, msg);
  select role::text, building_id into r, home from public.profiles where id = who;
  if r is null then return l; end if;
  if r = 'contractor' then return coalesce(l, '/contractor'); end if;
  if l like '%spot=%' or l like '/settings%' or l like '/setup%' or l like '/rmc%' then return l; end if;

  if r in ('leaseholder', 'tenant') then
    if msg like 'Your maintenance issue "%' then
      select c.id, c.building_id into x, b from public.complaints c where c.raised_by = who and starts_with(msg, 'Your maintenance issue "' || c.subject || '"') order by c.created_at desc limit 1;
      if x is not null then return '/buildings/' || b || '?tab=board&spot=' || x; end if;
    end if;
    if l like '/buildings/%tab=board' and home is not null then
      select p.id into x from public.polls p where p.building_id = home and position(p.question in msg) > 0 order by p.created_at desc limit 1;
      if x is not null then return '/buildings/' || home || '?tab=board&spot=' || x; end if;
    end if;
    if l is null and home is not null then return '/buildings/' || home || case when msg like 'A credit of %' then '?tab=accounts' else '' end; end if;
    return l;
  end if;

  -- A message or a change from a contractor opens that contractor (checked first: their message may mention an order or invoice).
  if l is null or l = '/contractors' then
    select c.id into con from public.contractors c where c.org_id = o
       and (starts_with(msg, 'Message from ' || c.name || ': ') or starts_with(msg, c.name || ' updated their ') or starts_with(msg, c.name || ': ')) limit 1;
    if con is not null then return '/contractors?con=' || con || '&tab=' || case when msg like 'Message from %' then 'messages' when msg ~* 'insurance' then 'insurance' else 'certs' end; end if;
  end if;

  -- An order by its number, then an invoice by its number (with its supplier or its order, as two suppliers can use the same number).
  rf := substring(msg from 'order ([A-Za-z0-9/-]*[0-9])');
  if rf is not null then
    select p.id, p.building_id, p.status::text, p.contractor_id into y, b, st, con from public.purchase_orders p where p.org_id = o and p.ref = rf order by p.created_at desc limit 1;
  end if;
  rf := lower(trim(substring(msg || ' ' from '[Ii]nvoice (.+?)(?: for works order | from | \(|\. )')));
  if rf is not null then
    declare vb uuid; vs text; begin
      select v.id, v.building_id, v.status::text into x, vb, vs from public.invoices v
       where v.org_id = o and lower(trim(v.inv_no)) = rf and (v.po_id = y or position(lower(v.supplier) in lower(msg)) > 0) order by v.created_at desc limit 1;
      if x is not null then return case when vs = 'Awaiting approval' and msg not like 'Invoice % approved at %' then '/approvals?spot=' || x else '/buildings/' || vb || '?tab=accounts&spot=' || x end; end if;
    end;
  end if;
  if y is not null then
    if l = '/contractors' then return '/contractors?con=' || con || '&tab=orders&spot=' || y; end if;
    return case when st = 'Awaiting approval' then '/approvals?spot=' || y else '/buildings/' || b || '?tab=accounts&spot=' || y end;
  end if;

  rf := substring(msg from '\m((?:CN|RF|WO|PR)[0-9]+)\M');
  if rf is not null and l like '/buildings/%?tab=accounts' then
    select a.id into x from public.adjustments a where a.org_id = o and a.ref = rf; if x is not null then return l || '&spot=' || x; end if;
  elsif rf is not null and l like '/buildings/%?tab=client' then
    select a.id into x from public.payment_runs a where a.org_id = o and a.ref = rf; if x is not null then return l || '&spot=' || x; end if;
  end if;
  if l like '/buildings/%?tab=people' then return l || '&spot=dreq'; end if;
  if l is not null then return l; end if;

  -- Nothing but a building's name to go on.
  select q.id, q.name into b, bn from public.buildings q where q.org_id = o and position(q.name in msg) > 0 order by length(q.name) desc limit 1;
  if b is not null then
    select c.id into x from public.complaints c where c.building_id = b and msg = 'New maintenance issue at ' || bn || ': ' || c.subject order by c.created_at desc limit 1;
    if x is not null then return '/buildings/' || b || '?tab=board&spot=' || x; end if;
    amt := replace(substring(msg from '£([0-9,]+\.[0-9]{2}) from '), ',', '');
    if amt is not null then
      select v.id, v.status::text into x, st from public.invoices v where v.building_id = b and v.amount = amt::numeric and position(v.supplier in msg) > 0 order by v.created_at desc limit 1;
      if x is not null then return case when st = 'Awaiting approval' then '/approvals?spot=' || x else '/buildings/' || b || '?tab=accounts&spot=' || x end; end if;
    end if;
    if msg like '% took you off %' then return '/'; end if;
    return '/buildings/' || b || case when msg like 'Over budget%' or msg like 'Invoice %' then '?tab=accounts' when msg like 'New maintenance issue at %' then '?tab=board' else '' end;
  end if;
  return case when msg ~ 'took you off|handed you|handed your|added you to|You now have|access has ended' then '/' end;
exception when others then return lnk;   -- a notification is never lost because its link could not be worked out
end $$;

create or replace function public.notification_spot_set() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.task_id is null then new.link := public.notification_go(new.org_id, new.to_id, new.link, new.body); end if;   -- one about a work opens the work itself
  return new;
end $$;

revoke execute on function public.notification_go(uuid, uuid, text, text), public.notification_spot(uuid, text, text) from public, anon, authenticated;   -- only used as a notification is saved

-- The lead is told about a new maintenance issue just before it is saved, so point that alert at it once it is.
create or replace function public.complaint_spot() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.notifications n set link = '/buildings/' || new.building_id || '?tab=board&spot=' || new.id
   where n.org_id = new.org_id and n.created_at > now() - interval '1 minute' and n.body = 'New maintenance issue at ' || (select name from public.buildings where id = new.building_id) || ': ' || new.subject;
  return null;
end $$;
drop trigger if exists complaint_spot on public.complaints;
create trigger complaint_spot after insert on public.complaints for each row execute function public.complaint_spot();

-- Notifications already sent.
update public.notifications n set link = g.l from (select id, public.notification_go(org_id, to_id, link, body) l from public.notifications where task_id is null) g
 where g.id = n.id and g.l is distinct from n.link;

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


-- ===== 20270101000051_contract_quotes.sql =====
-- V23.4: quotes for contracts (cleaning, lifts, fire, gardening and so on), from both sides.
-- Staff ask contractors to price a contract by the year, for a new one or to replace one that is ending. Accepting a quote makes the
-- contract. Contractors see their own contracts, ask to quote for a service, and offer a renewal price.

alter table public.quote_requests add column if not exists kind text not null default 'Job' check (kind in ('Job', 'Contract'));
alter table public.quote_requests add column if not exists terms jsonb;                                            -- {start, months, visits, renewal, notice_days}
alter table public.quote_requests add column if not exists contract_id uuid references public.contracts (id);      -- the contract it replaces, if any
alter table public.quote_requests add column if not exists new_contract_id uuid references public.contracts (id);  -- the contract made from it
alter table public.quote_requests add column if not exists chosen_quote uuid references public.quotes (id) on delete set null;   -- picked by the manager, over the approval limit, waiting for the CEO or a senior manager
alter table public.quote_requests add column if not exists chosen_by uuid references public.profiles (id);
alter table public.contracts add column if not exists replaced_by uuid references public.contracts (id);

create table if not exists public.quote_asks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  contractor_id uuid not null references public.contractors (id),
  service text not null check (length(service) between 3 and 120),
  note text check (note is null or length(note) <= 1000),
  contract_id uuid references public.contracts (id),                       -- their own contract, when it is a renewal offer
  price numeric(12,2) check (price is null or price > 0),                  -- a year, before VAT
  status text not null default 'Waiting' check (status in ('Waiting', 'Asked', 'Declined')),
  reason text, request_id uuid references public.quote_requests (id) on delete set null,
  created_by uuid references public.profiles (id) default auth.uid(), created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id), decided_at timestamptz
);
create index if not exists quote_asks_b on public.quote_asks (building_id, created_at desc);
create index if not exists quote_asks_c on public.quote_asks (contractor_id);
alter table public.quote_asks enable row level security;
drop policy if exists quote_asks_read on public.quote_asks;
create policy quote_asks_read on public.quote_asks for select to authenticated using ((public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(building_id)) or contractor_id = public.my_contractor());
revoke all on public.quote_asks from anon; revoke insert, update, delete on public.quote_asks from authenticated; grant select on public.quote_asks to authenticated;
drop policy if exists auditor_closed on public.quote_asks;
create policy auditor_closed on public.quote_asks as restrictive for select to authenticated using (not public.is_auditor());
drop trigger if exists auditor_no_write on public.quote_asks;
create trigger auditor_no_write before insert or update or delete on public.quote_asks for each statement execute function public.auditor_no_write();
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'quote_asks') then
    alter publication supabase_realtime add table public.quote_asks; end if;
end $$;

-- Staff ask for prices for a contract.
create or replace function public.contract_quote_create(b uuid, f jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.quote_requests; k public.contracts; a public.quote_asks; j jsonb; cons uuid[]; st date := nullif(f->>'start', '')::date; due date := nullif(f->>'due_by', '')::date;
  mo int := coalesce(nullif(f->>'months', '')::int, 12); nd int := coalesce(nullif(f->>'notice_days', '')::int, 90); ren text := coalesce(nullif(f->>'renewal', ''), 'Fixed term'); sv text := trim(coalesce(f->>'service', ''));
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can ask for quotes.'; end if;
  if length(sv) < 3 or length(sv) > 120 then raise exception 'Say which service the contract is for.'; end if;
  if st is null then raise exception 'Give the date the contract starts.'; end if;
  if due is null or due < current_date then raise exception 'Choose the date quotes are due, today or later.'; end if;
  if st < due then raise exception 'The contract cannot start before the quotes are due.'; end if;
  if mo not between 1 and 120 then raise exception 'The length must be between 1 month and 10 years.'; end if;
  if nd not between 0 and 365 then raise exception 'The notice must be between 0 and 365 days.'; end if;
  if ren not in ('Fixed term', 'Rolls yearly', 'Rolls monthly') then raise exception 'Choose what happens at the end.'; end if;
  if nullif(f->>'contract_id', '') is not null then
    select * into k from public.contracts where id = (f->>'contract_id')::uuid and building_id = b;
    if k.id is null then raise exception 'Contract not found.'; end if;
    if k.ended_on is not null or k.replaced_by is not null then raise exception 'That contract has already ended or been replaced.'; end if;
    if exists (select 1 from public.quote_requests q where q.contract_id = k.id and q.status = 'Open') then raise exception 'Quotes are already being collected for that contract.'; end if;
  end if;
  if nullif(f->>'ask_id', '') is not null then
    select * into a from public.quote_asks where id = (f->>'ask_id')::uuid and building_id = b for update;
    if a.id is null or a.status <> 'Waiting' then raise exception 'That request has already been answered.'; end if;
  end if;
  select array_agg(distinct x::uuid) into cons from jsonb_array_elements_text(coalesce(f->'contractors', '[]'::jsonb)) x;
  if a.id is not null and not (a.contractor_id = any (coalesce(cons, '{}'))) then cons := cons || a.contractor_id; end if;
  j := public.quote_request_create(b, sv, f->>'scope', f->>'heading', null, st, due, cons);
  update public.quote_requests set kind = 'Contract', contract_id = k.id, terms = jsonb_build_object('start', st, 'months', mo, 'visits', nullif(left(trim(coalesce(f->>'visits', '')), 80), ''), 'renewal', ren, 'notice_days', nd)
   where id = (j->>'id')::uuid returning * into r;
  if a.id is not null then
    update public.quote_asks set status = 'Asked', request_id = r.id, decided_by = auth.uid(), decided_at = now() where id = a.id;
    -- A price they have already offered counts as their quote; they can still change it.
    if a.price is not null then update public.quotes set status = 'Submitted', amount = a.price, note = a.note, start_by = st, submitted_at = now() where request_id = r.id and contractor_id = a.contractor_id; end if;
  end if;
  return to_jsonb(r);
end $$;

-- Accepting a contract quote makes the contract. Over the approval limit, a manager picks and the CEO or a senior manager approves.
create or replace function public.contract_quote_accept(q uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; k public.contracts; old public.contracts; c public.contractors; bn text; y record; st date; en date; money text; top boolean := public.my_role()::text in ('ceo', 'senior', 'admin'); nb date; tid uuid;
begin
  select * into x from public.quotes where id = q for update;
  select * into r from public.quote_requests where id = x.request_id for update;
  if r.id is null or r.kind <> 'Contract' then raise exception 'Quote not found.'; end if;
  if not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can accept a quote.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if x.status <> 'Submitted' then raise exception 'Only a quote that has been sent can be accepted.'; end if;
  if x.valid_until is not null and x.valid_until < current_date then raise exception 'This quote expired on %. Ask the contractor to send it again.', to_char(x.valid_until, 'FMDD FMMonth YYYY'); end if;
  select * into c from public.contractors where id = x.contractor_id;
  select name into bn from public.buildings where id = r.building_id;
  money := to_char(x.amount, 'FM£999,999,990.00');
  if x.amount > public.approval_limit() and not top then
    update public.quote_requests set chosen_quote = q, chosen_by = auth.uid() where id = r.id;
    insert into public.notifications (org_id, to_id, body, link)
    select r.org_id, p.id, format('%s recommends %s for the %s contract at %s (%s): %s + VAT a year. It needs your approval.', (select short_name from public.profiles where id = auth.uid()), c.name, r.title, bn, r.ref, money), '/buildings/' || r.building_id || '?tab=quotes&spot=' || r.id
      from public.profiles p where p.org_id = r.org_id and p.role::text in ('ceo', 'senior') and p.id <> auth.uid();
    return jsonb_build_object('waiting', true, 'request', r.id);
  end if;
  if c.insurance_expiry is not null and c.insurance_expiry < current_date then raise exception '%''s insurance expired on %. Update it before accepting.', c.name, to_char(c.insurance_expiry, 'FMDD FMMonth YYYY'); end if;
  st := greatest((r.terms->>'start')::date, current_date); en := (st + ((r.terms->>'months')::int || ' months')::interval)::date - 1;
  insert into public.contracts (org_id, building_id, contractor_id, service, heading, start_date, end_date, renewal, notice_days, annual_value, contact_name, contact_phone, contact_email, notes)
  values (r.org_id, r.building_id, c.id, r.title, r.heading, st, en, r.terms->>'renewal', (r.terms->>'notice_days')::int, x.amount, nullif(c.details->>'contact', ''), c.phone, c.email, left('From quote ' || r.ref || coalesce('. ' || (r.terms->>'visits'), '') || '. ' || r.scope, 500)) returning * into k;
  if r.contract_id is not null then
    select * into old from public.contracts where id = r.contract_id for update;
    if old.ended_on is null then
      if st <= current_date then update public.contracts set ended_on = current_date, ended_reason = case when old.contractor_id = c.id then 'Renewed from quote ' else 'Replaced from quote ' end || r.ref, replaced_by = k.id where id = old.id;
      else update public.contracts set replaced_by = k.id, end_date = case when end_date is null or end_date >= st then greatest(start_date, st - 1) else end_date end where id = old.id; end if;
      update public.compliance set contract_id = k.id where contract_id = old.id;
      if old.contractor_id <> c.id then   -- the firm losing the contract must be given notice by a person
        nb := greatest(current_date + 2, least(coalesce(old.end_date, st - 1), st - 1) - old.notice_days);
        insert into public.tasks (org_id, building_id, title, category, priority, due, visibility, owner_id, internal_note)
        values (r.org_id, r.building_id, left(format('Give notice to %s: %s', (select name from public.contractors where id = old.contractor_id), old.service), 200), 'Finance', 'High', nb, 'Internal', coalesce(r.created_by, auth.uid()),
          left(format('%s takes over on %s (quote %s). The old contract asks for %s days notice.', c.name, to_char(st, 'FMDD FMMonth YYYY'), r.ref, old.notice_days), 500)) returning id into tid;
      end if;
    end if;
  end if;
  update public.quotes set status = 'Accepted', decided_at = now() where id = q;
  for y in select * from public.quotes where request_id = r.id and id <> q and status in ('Invited', 'Submitted') loop
    update public.quotes set status = 'Not chosen', decided_at = now() where id = y.id;
    perform public.cx_tell_con(y.contractor_id, format('Thank you for quoting for %s at %s (%s). JFM chose another quote this time.', r.title, bn, r.ref), false);
  end loop;
  update public.quote_requests set status = 'Awarded', new_contract_id = k.id, closed_at = now() where id = r.id;
  perform public.cx_tell_con(c.id, format('You have the %s contract at %s (%s): %s + VAT a year, from %s to %s.', r.title, bn, r.ref, money, to_char(st, 'FMDD FMMonth YYYY'), to_char(en, 'FMDD FMMonth YYYY')), false);
  if r.chosen_by is not null and r.chosen_by <> auth.uid() then
    insert into public.notifications (org_id, to_id, body, link) values (r.org_id, r.chosen_by, format('%s approved %s for the %s contract at %s (%s).', (select short_name from public.profiles where id = auth.uid()), c.name, r.title, bn, r.ref), '/buildings/' || r.building_id || '?tab=contracts&spot=' || k.id);
  end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'quote_requests', r.id, 'update', auth.uid(), null, jsonb_build_object('summary', format('Accepted %s''s quote for the %s contract (%s), %s + VAT a year, from %s', c.name, r.title, r.ref, money, to_char(st, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('contract', to_jsonb(k), 'request', r.id, 'notice_task', tid);
end $$;

-- What a contractor sees: their own contracts, the buildings they work at, and what they have asked for.
create or replace function public.cx_contracts() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'contracts', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'building_id', k.building_id, 'b_name', b.name, 'service', k.service, 'ref', k.ref, 'start_date', k.start_date, 'end_date', k.end_date, 'renewal', k.renewal, 'notice_days', k.notice_days,
        'annual_value', k.annual_value, 'ended_on', k.ended_on) order by k.ended_on nulls first, k.end_date nulls last) from public.contracts k join public.buildings b on b.id = k.building_id where k.contractor_id = c), '[]'::jsonb),
    'buildings', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name) from public.buildings b where b.id in (
        select building_id from public.contracts where contractor_id = c union select building_id from public.purchase_orders where contractor_id = c and status::text in ('Issued', 'Invoiced')
        union select r.building_id from public.quotes q join public.quote_requests r on r.id = q.request_id where q.contractor_id = c)), '[]'::jsonb),
    'asks', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'building_id', a.building_id, 'b_name', b.name, 'service', a.service, 'note', a.note, 'contract_id', a.contract_id, 'price', a.price, 'status', a.status, 'reason', a.reason, 'created_at', a.created_at,
        'ref', (select ref from public.quote_requests where id = a.request_id)) order by a.created_at desc) from public.quote_asks a join public.buildings b on b.id = a.building_id where a.contractor_id = c), '[]'::jsonb));
end $$;

-- A contractor asks to quote for a service, or offers a price to renew their own contract.
create or replace function public.cx_quote_ask(b uuid, service text, msg text, contract uuid default null, price numeric default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); cn text; bn text; o uuid; k public.contracts; a public.quote_asks; sv text := left(trim(coalesce(service, '')), 120);
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  if contract is not null then
    select * into k from public.contracts where id = contract and contractor_id = c;
    if k.id is null or k.ended_on is not null or k.replaced_by is not null then raise exception 'That contract has ended or has already been renewed.'; end if;
    if coalesce(price, 0) <= 0 then raise exception 'Enter your price a year.'; end if;
    if exists (select 1 from public.quote_requests r where r.contract_id = k.id and r.status = 'Open') then raise exception 'JFM is already asking for prices for this contract. If you were asked, it is on your Quotes tab.'; end if;
    b := k.building_id; sv := k.service;
  elsif not exists (select 1 from jsonb_array_elements(public.cx_contracts()->'buildings') z where (z->>'id')::uuid = b) then raise exception 'Choose one of the buildings you work at.'; end if;
  if length(sv) < 3 then raise exception 'Say which service you would like to quote for.'; end if;
  if exists (select 1 from public.quote_asks q where q.contractor_id = c and q.building_id = b and lower(q.service) = lower(sv) and q.status = 'Waiting') then raise exception 'You have already asked about this. JFM will answer you here.'; end if;
  if (select count(*) from public.quote_asks q where q.contractor_id = c and q.created_at > now() - interval '1 day') >= 20 then raise exception 'You have asked about a lot today. Please wait for an answer first.'; end if;
  select org_id, name into o, bn from public.buildings where id = b; select name into cn from public.contractors where id = c;
  insert into public.quote_asks (org_id, building_id, contractor_id, service, note, contract_id, price) values (o, b, c, sv, nullif(left(trim(coalesce(msg, '')), 1000), ''), k.id, round(price, 2)) returning * into a;
  perform public.cx_tell(b, null, case when k.id is not null then format('%s offers to renew the %s contract at %s for %s + VAT a year.', cn, sv, bn, to_char(a.price, 'FM£999,999,990.00')) else format('%s would like to quote for %s at %s.', cn, sv, bn) end, false, '/buildings/' || b || '?tab=quotes&spot=' || a.id);
  return to_jsonb(a);
end $$;

create or replace function public.quote_ask_list(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object('contractor', c.name, 'trade', c.trade, 'insurance_expiry', c.insurance_expiry, 'now_value', k.annual_value, 'end_date', k.end_date) order by a.created_at desc), '[]'::jsonb)
    from public.quote_asks a join public.contractors c on c.id = a.contractor_id left join public.contracts k on k.id = a.contract_id
   where a.building_id = b and a.status = 'Waiting' and public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(b) and not public.is_auditor() $$;

create or replace function public.quote_ask_decline(ask uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare a public.quote_asks;
begin
  select * into a from public.quote_asks where id = ask for update;
  if a.id is null or not public.can_edit_building(a.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if a.status <> 'Waiting' then raise exception 'That request has already been answered.'; end if;
  if length(trim(coalesce(why, ''))) < 3 then raise exception 'Say why, so the contractor knows.'; end if;
  update public.quote_asks set status = 'Declined', reason = left(trim(why), 300), decided_by = auth.uid(), decided_at = now() where id = ask;
  perform public.cx_tell_con(a.contractor_id, format('JFM is not asking for quotes for %s at %s just now: %s', a.service, (select name from public.buildings where id = a.building_id), left(trim(why), 200)), false);
end $$;

-- The quote functions, now knowing about contracts.
create or replace function public.quote_accept(q uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; p public.purchase_orders; cn text; bn text; y record; tid uuid; made boolean := false;
begin
  select * into x from public.quotes where id = q for update;
  if x.id is null then raise exception 'Quote not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id for update;
  if not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can accept a quote.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if r.kind = 'Contract' then return public.contract_quote_accept(q); end if;
  if x.status <> 'Submitted' then raise exception 'Only a quote that has been sent can be accepted.'; end if;
  if x.valid_until is not null and x.valid_until < current_date then raise exception 'This quote expired on %. Ask the contractor to send it again.', to_char(x.valid_until, 'FMDD FMMonth YYYY'); end if;
  select name into cn from public.contractors where id = x.contractor_id;
  select name into bn from public.buildings where id = r.building_id;
  /* V19.5: every accepted quote has a work. Use the one the request was for, or create one. */
  tid := r.task_id;
  if tid is null or not exists (select 1 from public.tasks where id = tid) then
    insert into public.tasks (org_id, building_id, title, category, priority, due, visibility, owner_id, internal_note)
    values (r.org_id, r.building_id, left(r.title, 200), 'Maintenance', 'Medium', r.needed_by, 'Internal', auth.uid(), left('From quote request ' || r.ref || ': ' || r.scope, 500))
    returning id into tid;
    update public.quote_requests set task_id = tid where id = r.id; r.task_id := tid; made := true;
  end if;
  insert into public.purchase_orders (org_id, building_id, task_id, contractor_id, scope, heading, schedule, amount, needed_by, lines, quote_ref)
  values (r.org_id, r.building_id, r.task_id, x.contractor_id, left(r.title || ': ' || r.scope, 500), r.heading, r.schedule, x.amount, r.needed_by,
          case when jsonb_array_length(x.lines) > 0 then x.lines else jsonb_build_array(jsonb_build_object('d', r.title, 'qty', 1, 'price', x.amount)) end, left(r.ref, 40))
  returning * into p;
  update public.quotes set status = 'Accepted', decided_at = now() where id = q;
  for y in select * from public.quotes where request_id = r.id and id <> q and status in ('Invited', 'Submitted') loop
    update public.quotes set status = 'Not chosen', decided_at = now() where id = y.id;
    perform public.cx_tell_con(y.contractor_id, format('Thank you for quoting for %s at %s (%s). JFM chose another quote this time.', r.title, bn, r.ref), false);
  end loop;
  update public.quote_requests set status = 'Awarded', po_id = p.id, closed_at = now() where id = r.id;
  /* The work moves on, as when a works order is raised by hand: issued means Underway, waiting for approval means Arranging. */
  update public.tasks set stage = greatest(stage, case when p.status = 'Issued' then 3 else 2 end), updated_at = now() where id = tid and stage < 4;
  insert into public.task_notes (task_id, body) values (tid, left(format('Quote %s accepted: %s, %s + VAT. Works order %s %s.', r.ref, cn, to_char(x.amount, 'FM£999,999,990.00'), p.ref, case when p.status = 'Issued' then 'issued' else 'waiting for approval' end), 140));
  if p.status = 'Awaiting approval' then
    perform public.cx_tell_con(x.contractor_id, format('Your quote for %s (%s) was chosen. The works order follows once it is approved.', r.title, r.ref), false);
  end if;  -- an issued order tells the contractor itself
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'quote_requests', r.id, 'update', auth.uid(), null, jsonb_build_object('summary', format('Accepted %s''s quote for %s (%s), %s + VAT: works order %s %s', cn, r.title, r.ref, to_char(x.amount, 'FM£999,999,990.00'), p.ref, lower(p.status))));
  return jsonb_build_object('po', to_jsonb(p), 'request', r.id, 'task', tid, 'made_work', made);
end $$;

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
  perform public.cx_tell(r.building_id, r.created_by, format('%s %s a quote for %s (%s): %s + VAT%s%s%s', cn, case when again then 'sent a new' else 'sent' end, r.title, r.ref, to_char(tot, 'FM£999,999,990.00'), case when r.kind = 'Contract' then ' a year' else '' end, coalesce(', can start ' || to_char(start_on, 'DD Mon'), ''), coalesce(', takes ' || nullif(trim(takes), ''), '')), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

create or replace function public.quote_list(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('by', (select short_name from public.profiles where id = r.created_by),
           'po_ref', (select ref from public.purchase_orders where id = r.po_id),
           'old', (select jsonb_build_object('service', k.service, 'who', kc.name, 'contractor_id', k.contractor_id, 'end_date', k.end_date, 'annual_value', k.annual_value, 'notice_days', k.notice_days) from public.contracts k join public.contractors kc on kc.id = k.contractor_id where k.id = r.contract_id),
           'chosen_by_name', (select short_name from public.profiles where id = r.chosen_by),
           'quotes', (select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('contractor', c.name, 'trade', c.trade, 'insurance_expiry', c.insurance_expiry) order by q.amount nulls last, c.name), '[]'::jsonb)
                        from public.quotes q join public.contractors c on c.id = q.contractor_id where q.request_id = r.id)) order by r.created_at desc), '[]'::jsonb)
    from public.quote_requests r where r.building_id = b and public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(b) and not public.is_auditor() $$;

create or replace function public.cx_quotes() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('ref', r.ref, 'title', r.title, 'scope', r.scope, 'due_by', r.due_by, 'needed_by', r.needed_by, 'req_status', r.status, 'kind', r.kind, 'terms', r.terms,
           'b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''), 'by', (select full_name from public.profiles where id = r.created_by)) order by r.created_at desc), '[]'::jsonb)
    from public.quotes q join public.quote_requests r on r.id = q.request_id join public.buildings b on b.id = r.building_id
   where q.contractor_id = public.my_contractor() $$;

revoke execute on function public.contract_quote_accept(uuid) from public, anon, authenticated;   -- only through quote_accept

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


-- ===== 20270101000052_letter_files.sql =====
-- V23.7: attachments sent with a letter, and with its email.
alter table public.letters add column if not exists files jsonb not null default '[]'::jsonb;   -- [{name, path, size, type}]
alter table public.emails add column if not exists files jsonb not null default '[]'::jsonb;

create or replace function public.letter_files_check() returns trigger language plpgsql set search_path = public as $$
begin
  if jsonb_typeof(new.files) <> 'array' then raise exception 'Attachments must be a list.'; end if;
  if jsonb_array_length(new.files) = 0 then return new; end if;
  if jsonb_array_length(new.files) > 5 then raise exception 'Up to 5 attachments.'; end if;
  if not public.is_staff() then raise exception 'Only the building team can attach files.'; end if;
  if new.building_id is null or exists (select 1 from jsonb_array_elements(new.files) x where coalesce(x->>'path', '') not like new.building_id::text || '/%' or coalesce(x->>'name', '') = '') then
    raise exception 'Attachments must be uploaded to this building.'; end if;
  return new;
end $$;
drop trigger if exists letter_files_check on public.letters;
create trigger letter_files_check before insert or update of files on public.letters for each row execute function public.letter_files_check();
drop trigger if exists letter_files_check on public.emails;
create trigger letter_files_check before insert or update of files on public.emails for each row execute function public.letter_files_check();

-- A private store. Staff who can edit the building add files; the person a letter is addressed to can open what came with it.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit) values ('v23-letter-files', 'v23-letter-files', false, 10485760) on conflict (id) do nothing;
    execute $p$drop policy if exists lf_up on storage.objects$p$;
    execute $p$create policy lf_up on storage.objects for insert to authenticated with check (bucket_id = 'v23-letter-files' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$drop policy if exists lf_read on storage.objects$p$;
    execute $p$create policy lf_read on storage.objects for select to authenticated using (bucket_id = 'v23-letter-files' and (
      (public.is_staff() and public.can_see_building(((storage.foldername(name))[1])::uuid))
      or exists (select 1 from public.letters l where l.files @> jsonb_build_array(jsonb_build_object('path', name)))))$p$;
  end if;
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


-- ===== 20270101000053_price_back.sql =====
-- V23.10: a contractor can send a works order back with the price they think is fair, and a comment. JFM agrees it or says why not.
alter table public.purchase_orders add column if not exists cx_offer jsonb;   -- {amount, lines, note, at, by, was, status: Waiting | Agreed | Declined | Withdrawn, reply, replied_at, replied_by}

create or replace function public.cx_offer(po uuid, amt numeric, items jsonb, msg text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text; tot numeric; again boolean;
begin
  if coalesce(o.cx_status, 'New') not in ('New', 'Accepted', 'Scheduled') then raise exception 'This job has started. Message JFM about the price instead.'; end if;
  tot := coalesce(public.quote_lines_ok(coalesce(items, '[]'::jsonb)), round(amt, 2));
  if coalesce(tot, 0) <= 0 then raise exception 'Enter your price.'; end if;
  if tot = o.amount then raise exception 'That is the same as the order. Accept the job instead.'; end if;
  if length(trim(coalesce(msg, ''))) < 3 then raise exception 'Add a comment saying why, so JFM can decide.'; end if;
  again := o.cx_offer->>'status' = 'Waiting'; select name into cn from public.contractors where id = o.contractor_id;
  perform set_config('jfm.offer', o.id::text, true);
  update public.purchase_orders set cx_offer = jsonb_build_object('amount', tot, 'lines', coalesce(items, '[]'::jsonb), 'note', left(trim(msg), 500), 'at', now(), 'by', public.cx_who(), 'was', o.amount, 'status', 'Waiting'),
    cx_updates = public.cx_step(o, 'New price sent', format('%s + VAT instead of %s: %s', to_char(tot, 'FM£999,999,990.00'), to_char(o.amount, 'FM£999,999,990.00'), trim(msg)), coalesce(o.cx_pct, 0)) where id = o.id returning * into o;
  perform set_config('jfm.offer', '', true);
  perform public.cx_tell(o.building_id, o.raised_by, format('%s %s works order %s: %s + VAT instead of %s. "%s"', cn, case when again then 'changed their price for' else 'sent back a price for' end, o.ref, to_char(tot, 'FM£999,999,990.00'), to_char(o.amount, 'FM£999,999,990.00'), left(trim(msg), 120)),
    false, '/buildings/' || o.building_id || '?tab=accounts&spot=' || o.id);
  return to_jsonb(o);
end $$;

create or replace function public.po_offer_reply(po uuid, ok boolean, msg text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders; f jsonb; amt numeric; bn text; cn text; me text; L jsonb;
begin
  select * into o from public.purchase_orders where id = po for update;
  if o.id is null or not public.can_edit_building(o.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  f := o.cx_offer; if o.status <> 'Issued' or f is null or f->>'status' <> 'Waiting' then raise exception 'There is no price waiting for an answer on this order.'; end if;
  amt := (f->>'amount')::numeric; select name into bn from public.buildings where id = o.building_id; select name into cn from public.contractors where id = o.contractor_id; select short_name into me from public.profiles where id = auth.uid();
  perform set_config('jfm.offer', o.id::text, true);
  if not ok then
    if length(trim(coalesce(msg, ''))) < 3 then raise exception 'Say why, so the contractor knows.'; end if;
    update public.purchase_orders set cx_offer = f || jsonb_build_object('status', 'Declined', 'reply', left(trim(msg), 500), 'replied_at', now(), 'replied_by', me), cx_nudged_at = null,
      cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', me || ' (JFM)', 'status', 'Price not agreed', 'note', left(trim(msg), 500))) where id = o.id returning * into o;
    perform set_config('jfm.offer', '', true);
    perform public.cx_tell_con(o.contractor_id, format('JFM cannot agree %s for works order %s at %s: %s. Accept it at %s, send another price, or decline.', to_char(amt, 'FM£999,999,990.00'), o.ref, bn, left(trim(msg), 160), to_char(o.amount, 'FM£999,999,990.00')), true);
    return to_jsonb(o);
  end if;
  if amt > o.amount and amt > public.approval_limit() and not public.is_top() then
    update public.purchase_orders set cx_offer = f || jsonb_build_object('asked_by', me) where id = o.id returning * into o;
    perform set_config('jfm.offer', '', true);
    insert into public.notifications (org_id, to_id, body, link)
    select o.org_id, p.id, format('%s needs approval for a new price on works order %s: %s at %s, %s + VAT instead of %s.', me, o.ref, cn, bn, to_char(amt, 'FM£999,999,990.00'), to_char(o.amount, 'FM£999,999,990.00')), '/buildings/' || o.building_id || '?tab=accounts&spot=' || o.id
      from public.profiles p where p.org_id = o.org_id and p.role::text in ('ceo', 'senior') and p.id <> auth.uid();
    return jsonb_build_object('waiting', true);
  end if;
  L := case when jsonb_array_length(coalesce(f->'lines', '[]'::jsonb)) > 0 then f->'lines'
            else jsonb_build_array(jsonb_build_object('d', case when jsonb_array_length(coalesce(o.lines, '[]'::jsonb)) = 1 then o.lines->0->>'d' else left(o.scope, 200) end, 'qty', 1, 'price', amt)) end;
  update public.purchase_orders set lines = L, amount = amt, cx_status = case when coalesce(cx_status, 'New') = 'New' then 'Accepted' else cx_status end, decided_by = auth.uid(), decided_at = now(),
    cx_offer = f || jsonb_build_object('status', 'Agreed', 'reply', nullif(left(trim(coalesce(msg, '')), 500), ''), 'replied_at', now(), 'replied_by', me),
    cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', me || ' (JFM)', 'status', 'Price agreed', 'note', format('%s + VAT%s', to_char(amt, 'FM£999,999,990.00'), coalesce('. ' || nullif(left(trim(coalesce(msg, '')), 400), ''), '')))) where id = o.id returning * into o;
  perform set_config('jfm.offer', '', true);
  perform public.cx_tell_con(o.contractor_id, format('Price agreed: works order %s at %s is now %s + VAT. Book the visit next.', o.ref, bn, to_char(amt, 'FM£999,999,990.00')), false);
  return to_jsonb(o);
end $$;

create or replace function public.po_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare ins date; total numeric; bad int;
begin
  if jsonb_typeof(new.lines) = 'array' and jsonb_array_length(new.lines) > 0 then
    select count(*) into bad from jsonb_array_elements(new.lines) l
      where coalesce(trim(l->>'d'), '') = '' or (l->>'qty')::numeric <= 0 or (l->>'price')::numeric < 0;
    if bad > 0 then raise exception 'Every line needs a description, a quantity above 0 and a price.'; end if;
    select round(sum((l->>'qty')::numeric * (l->>'price')::numeric), 2) into total from jsonb_array_elements(new.lines) l;
    if total <= 0 then raise exception 'The order total must be above £0.'; end if;
    if tg_op = 'INSERT' or new.lines is distinct from old.lines then new.amount := total; end if;
  end if;
  if tg_op = 'INSERT' then
    new.cx_offer := null;
    select insurance_expiry into ins from public.contractors where id = new.contractor_id;
    if ins is not null and ins < current_date and not new.retro then raise exception 'This contractor''s insurance expired on %. Update it before raising an order.', ins; end if;
    if new.retro and coalesce(trim(new.retro_inv), '') = '' then raise exception 'A retrospective order must name the invoice it covers.'; end if;
    new.status := case when new.amount <= public.approval_limit() then 'Issued' else 'Awaiting approval' end;
    new.raised_by := coalesce(auth.uid(), new.raised_by);
    if new.status = 'Issued' then new.decided_by := new.raised_by; new.decided_at := now(); end if;
    if new.ref is null then new.ref := nextval('public.works_order_no')::text; end if;
    return new;
  end if;
  if new.retro is distinct from old.retro or new.retro_inv is distinct from old.retro_inv then raise exception 'Whether an order was raised retrospectively cannot be changed.'; end if;
  /* V23.10: a price the contractor sent back is written only by cx_offer and po_offer_reply. Sending the job to someone else clears it;
     accepting, booking or declining the job at the order's own price withdraws it. */
  if new.contractor_id is distinct from old.contractor_id then new.cx_offer := null;
  elsif coalesce(current_setting('jfm.offer', true), '') <> new.id::text then
    new.cx_offer := old.cx_offer;
    if old.cx_offer->>'status' = 'Waiting' and new.cx_status is distinct from old.cx_status then new.cx_offer := old.cx_offer || '{"status":"Withdrawn"}'::jsonb; end if;
  end if;
  if new.amount <> old.amount and old.status <> 'Awaiting approval' and coalesce(current_setting('jfm.offer', true), '') <> new.id::text then raise exception 'An issued order cannot change its amount. Cancel it and raise a new one.'; end if;
  if old.status = 'Awaiting approval' and new.status in ('Issued','Rejected') then
    if not public.is_top() then raise exception 'Only the CEO or a senior manager can decide orders over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;

-- No reminder to accept while JFM is the one who has to answer.
create or replace function public.cx_checks() returns int language plpgsql security definer set search_path = public as $$
declare o record; c record; n int := 0; it record; w jsonb; org uuid := (select org_id from public.profiles where id = auth.uid());
begin
  for o in select p.*, b.name bname, x.name cname from public.purchase_orders p join public.buildings b on b.id = p.building_id join public.contractors x on x.id = p.contractor_id
            where p.status = 'Issued' and p.cx_status = 'New' and p.cx_sent < now() - interval '24 hours' and p.cx_nudged_at is null and coalesce(p.cx_offer->>'status', '') <> 'Waiting' and (org is null or p.org_id = org) loop
    perform public.cx_tell_con(o.contractor_id, format('Reminder: works order %s at %s is waiting for you to accept or decline.', o.ref, o.bname), true);
    perform public.cx_tell(o.building_id, o.raised_by, format('%s has not accepted works order %s after 24 hours. Chase them or send it to someone else.', o.cname, o.ref), false, '/contractors');
    update public.purchase_orders set cx_nudged_at = now() where id = o.id; n := n + 1;
  end loop;
  for c in select * from public.contractors where org is null or org_id = org loop
    w := coalesce(c.details->'warned', '{}'::jsonb);
    for it in
      select * from (
        select 'Public liability insurance' what, coalesce(nullif(c.details->'ins'->>'pl_expiry', '')::date, c.insurance_expiry) d
        union all select 'Employers liability insurance', nullif(c.details->'ins'->>'el_expiry', '')::date
        union all select z->>'name', nullif(z->>'expiry', '')::date from jsonb_array_elements(coalesce(c.details->'certs', '[]'::jsonb)) z
        union all select 'Site card for ' || (z->>'name'), nullif(z->>'card_expiry', '')::date from jsonb_array_elements(coalesce(c.workers, '[]'::jsonb)) z) t
      where t.d is not null and t.d <= current_date + 30 loop
      declare st text := case when it.d < current_date then 'expired' else 'soon' end; k text := it.what || '|' || it.d;
      begin
        if w->>k is distinct from st then
          perform public.cx_tell_con(c.id, case when st = 'expired' then format('%s expired on %s. Upload the new one in your account: JFM cannot send you work until it is in date.', it.what, to_char(it.d, 'FMDD FMMonth YYYY'))
                                                else format('%s expires on %s. Upload the renewal in your account before then.', it.what, to_char(it.d, 'FMDD FMMonth YYYY')) end, st = 'expired');
          insert into public.notifications (org_id, to_id, body, link)
          select p.org_id, p.id, format('%s: %s %s %s.', c.name, it.what, case when st = 'expired' then 'expired on' else 'expires on' end, to_char(it.d, 'FMDD FMMonth YYYY')), '/contractors'
            from public.profiles p where p.org_id = c.org_id and p.role::text in ('ceo', 'senior');
          w := w || jsonb_build_object(k, st); n := n + 1;
        end if;
      end;
    end loop;
    if w is distinct from coalesce(c.details->'warned', '{}'::jsonb) then update public.contractors set details = details || jsonb_build_object('warned', w) where id = c.id; end if;
  end loop;
  return n;
end $$;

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


-- ===== 20270102000055_documents_and_spend.sql =====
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


-- ===== seed.sql =====
-- Demo data, the same fictional buildings and figures as V13. People are created by scripts/demo-users.mjs.
insert into public.organisations (id, name) values ('00000000-0000-0000-0000-00000000a001', 'JFM Management') on conflict do nothing;
update public.organisations set settings = jsonb_build_object('short', 'JFM', 'trading', 'JFM Block Management', 'legal', 'JFM Block Management Ltd', 'number', '16012074',
  'address', E'Middlesex House\n130 College Road\nHarrow\nHA1 1BQ', 'tel', '0203 865 7789', 'email', 'info@jfm-management.co.uk', 'web', 'www.jfm-management.co.uk',
  'invoices', 'invoices@jfm-management.co.uk', 'ref', 'JFM', 'limit', 5000, 'logo', 'jfm-logo.jpg') where id = '00000000-0000-0000-0000-00000000a001' and settings = '{}'::jsonb;

insert into public.clients (id, org_id, name, kind) values
 ('00000000-0000-0000-0000-0000000c0001','00000000-0000-0000-0000-00000000a001','Saffron Square RMC Ltd','Residents management company'),
 ('00000000-0000-0000-0000-0000000c0002','00000000-0000-0000-0000-00000000a001','Northfield Estates','Freeholder'),
 ('00000000-0000-0000-0000-0000000c0003','00000000-0000-0000-0000-00000000a001','Garrick Housing Association','Housing association')
on conflict do nothing;

with names(i, name, client) as (values
 (0,'Saffron Square','00000000-0000-0000-0000-0000000c0001'),(1,'Spline Place','00000000-0000-0000-0000-0000000c0002'),
 (2,'Beta Road','00000000-0000-0000-0000-0000000c0002'),(3,'Blue Lion Place','00000000-0000-0000-0000-0000000c0002'),
 (4,'Horton Kirby','00000000-0000-0000-0000-0000000c0002'),(5,'Garrick Hendon','00000000-0000-0000-0000-0000000c0003'),
 (6,'Glen Eagle Heights','00000000-0000-0000-0000-0000000c0003'),(7,'Hamilton Court','00000000-0000-0000-0000-0000000c0003'),
 (8,'Park View Estate','00000000-0000-0000-0000-0000000c0003'))
insert into public.buildings (id, org_id, client_id, name, units_count, reserve, inbox_email)
select ('00000000-0000-0000-0000-0000000b000' || i)::uuid, '00000000-0000-0000-0000-00000000a001', client::uuid, name,
       24 + ((i*13+3) % 5) * 8, (24 + ((i*13+3) % 5) * 8) * (900 + i*60),
       lower(replace(name,' ','')) || '@jfm.example'
from names on conflict do nothing;

-- flats
with sur(k, s) as (select ordinality - 1, s from unnest(array['Hughes','Okafor','Lindqvist','Barros','Nowak','Adeyemi','Castell','Whitlock','Rahman','Fenwick','Marlow','Osei','Draper','Kovacs','Ibarra','Thorne','Mensah','Radley','Suzuki','Pell']) with ordinality s),
     b as (select id, units_count, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001')
insert into public.units (org_id, building_id, unit, leaseholder, tenant, balance, lease_start, lease_term, ground_rent)
select '00000000-0000-0000-0000-00000000a001', b.id, n::text,
       (select s from sur where k = (n*7 + b.i*3) % 20),
       case when (n + b.i) % 4 = 0 then (select s from sur where k = (n*3 + b.i + 5) % 20) end,
       case when (n*5 + b.i) % 11 = 0 then 300 + ((n*97 + b.i*41) % 14) * 85 else 0 end,
       make_date(1985 + ((n*7 + b.i) % 35), 1 + ((n + b.i) % 12), 1),
       (array[99,125,999,99])[1 + ((n + b.i) % 4)],
       (array[250,100,0,350])[1 + ((n + b.i) % 4)]
from b, generate_series(1, b.units_count) n
on conflict do nothing;

update public.units set leaseholder = 'Patel', tenant = null, balance = 612
 where building_id = '00000000-0000-0000-0000-0000000b0000' and unit = '42';
update public.units set leaseholder = 'Okafor', tenant = 'Reed', balance = 0
 where building_id = '00000000-0000-0000-0000-0000000b0000' and unit = '18';

-- service charge budget for the year ending 31 March 2027
with heads(k, head, p) as (values (0,'Cleaning and grounds',.16),(1,'Repairs and maintenance',.22),(2,'Lifts',.09),(3,'Utilities',.14),(4,'Insurance',.18),(5,'Fire and safety',.08),(6,'Management fee',.13)),
     b as (select id, units_count, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001')
insert into public.budget_lines (org_id, building_id, year_end, heading, budget, actual)
select '00000000-0000-0000-0000-00000000a001', b.id, date '2027-03-31', heads.head,
       round(b.units_count*(2100+b.i*90)*heads.p/100)*100,
       round(round(b.units_count*(2100+b.i*90)*heads.p/100)*100 * (.6 + ((b.i + heads.k*3) % 6)*.1) / 10) * 10
from b, heads on conflict do nothing;

-- works
insert into public.tasks (org_id, building_id, ref, title, category, priority, stage, due, visibility, description, internal_note) values
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0000','T101','Communal water ingress investigation','Maintenance','Critical',3,current_date-17,'Residents','Contractor instructed; attendance date not confirmed.','Recurring water ingress. Check electrical safety before attendance.'),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0000','T102','Fire door inspection evidence','Compliance','High',1,current_date-15,'Internal','Awaiting evidence review.','Certificate missing from register; compliance not verified.'),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0000','T103','Lift repair quotation','Maintenance','Medium',2,current_date+9,'Residents','Quotation review underway; no works date confirmed.','Compare contractor quotes before approval.'),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0001','T104','Communal lighting replacement','Maintenance','Medium',2,current_date+8,'Residents','Replacement parts under review.','Await contractor specification.'),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0000','T105','Service charge variance review','Finance','Low',1,current_date+12,'Internal','Budget query being reviewed.','Finance records restricted.'),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0002','T106','Gutter clearance','Maintenance','High',0,current_date-8,'Residents','Being arranged with the contractor.',null),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0003','T107','Entry phone fault','Maintenance','Medium',1,current_date-2,'Residents','Being arranged with the contractor.',null),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0004','T108','Bin store door repair','Maintenance','Medium',2,current_date+4,'Residents','Being arranged with the contractor.',null),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0005','T109','Roof inspection after storm','Maintenance','High',3,current_date+10,'Residents','Being arranged with the contractor.',null),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0006','T110','Car park gate service','Maintenance','Medium',0,current_date+16,'Residents','Being arranged with the contractor.',null),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0007','T111','Stairwell redecoration','Maintenance','Medium',1,current_date+22,'Residents','Being arranged with the contractor.',null),
 ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-0000000b0008','T112','Garden boundary fence','Maintenance','High',2,current_date+28,'Residents','Being arranged with the contractor.',null)
on conflict do nothing;

-- V14 alpha 2: compliance register, assets, key dates, site information
with items(k, item) as (values (0,'Fire risk assessment'),(1,'Lift thorough examination'),(2,'Communal electrical inspection'),(3,'Water hygiene risk assessment'),(4,'Asbestos survey review'),(5,'Buildings insurance renewal'),(6,'Fire door inspection')),
     b as (select id, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001')
insert into public.compliance (org_id, building_id, item, due)
select '00000000-0000-0000-0000-00000000a001', b.id, items.item, current_date + (((b.i*37 + items.k*53) % 300) - 35)
from b, items on conflict do nothing;
update public.compliance set due = null where item = 'Fire door inspection' and building_id = '00000000-0000-0000-0000-0000000b0000';

with a(k, name, cat, loc, make, months, con) as (values
 (0,'Passenger lift','Lift','Core A, all floors','Otis Gen2',12,'Northway Lifts'),(1,'Fire alarm system','Fire safety','Panel in main lobby','Gent Vigilon',6,'Sentinel Fire'),
 (2,'Emergency lighting','Fire safety','All stairwells and corridors','Mixed',12,'Sentinel Fire'),(3,'Smoke ventilation (AOV)','Fire safety','Top of each stairwell','SE Controls',12,'Sentinel Fire'),
 (4,'Door entry system','Security and access','Main entrance','Comelit',12,'Secure Access Ltd'),(5,'Booster pump set','Heating and water','Basement plant room','Grundfos',12,'Aqua Services'),
 (6,'CCTV','Security and access','Entrance, car park, bin store','Hikvision',12,'Secure Access Ltd'),(7,'Car park gate','Security and access','Car park entrance','FAAC',6,'Gatekeepers UK')),
     b as (select id, units_count, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001')
insert into public.assets (org_id, building_id, name, category, location, make, installed, last_service, interval_months, contractor, condition)
select '00000000-0000-0000-0000-00000000a001', b.id, a.name, a.cat, a.loc, a.make, make_date(2008 + ((b.i + a.k) % 12), 1 + a.k % 9, 1),
       current_date - (((b.i*41) % 200) + 40) - (a.k % 4) * (a.months/4) * 30, a.months, a.con,
       (array['Good','Good','Fair','Good','Poor'])[1 + ((b.i + a.k) % 5)]
from b, a where a.k <> 0 or b.units_count > 30;

with d(k, what, plus) as (values (0,'Buildings insurance renewal',12),(1,'Budget to leaseholders',60),(2,'Service charge year end',113),(3,'AGM',40)),
     b as (select id, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001')
insert into public.key_dates (org_id, building_id, what, date, every)
select '00000000-0000-0000-0000-00000000a001', b.id, d.what, current_date + d.plus + b.i * 9, 'year' from b, d;

update public.buildings b set site = jsonb_build_object(
  'address', (10 + (right(b.id::text,1))::int * 7) || ' ' || split_part(b.name,' ',1) || ' Road, London',
  'bins', (array['Monday','Tuesday','Wednesday','Thursday','Friday'])[1 + (right(b.id::text,1))::int % 5] || ' morning',
  'meters', 'Ground floor plant room', 'stopcock', 'Basement plant room, left of the door', 'alarm', 'Main entrance lobby',
  'assembly', 'Front car park', 'parking', 'Residents only, permits required')
where org_id = '00000000-0000-0000-0000-00000000a001' and site = '{}'::jsonb;

-- V14 alpha 3: demo contact details for every flat (fictional)
update public.units u set details = jsonb_build_object(
  'lh_phone', '07700 9' || lpad(((u.unit::int * 37 + length(u.leaseholder)) % 100000)::text, 5, '0'),
  'lh_email', lower(coalesce(u.leaseholder,'owner')) || '.flat' || u.unit || '@example.com',
  'lh_addr', case when u.tenant is not null then (12 + u.unit::int) || ' Elm Grove, London' else '' end,
  't_phone', case when u.tenant is not null then '07700 8' || lpad(((u.unit::int * 53) % 100000)::text, 5, '0') else '' end,
  't_email', case when u.tenant is not null then lower(u.tenant) || '.flat' || u.unit || '@example.com' else '' end,
  'occ', 1 + (u.unit::int % 4),
  'help', case when u.unit::int % 13 = 0 then 'yes' else 'no' end,
  'help_note', case when u.unit::int % 13 = 0 then 'Uses a wheelchair. Needs help on the stairs.' else '' end,
  'ec_name', 'Contact for flat ' || u.unit, 'ec_rel', (array['Daughter','Son','Partner','Friend'])[1 + u.unit::int % 4],
  'ec_phone', '07700 7' || lpad(((u.unit::int * 71) % 100000)::text, 5, '0'))
where u.org_id = '00000000-0000-0000-0000-00000000a001' and u.details = '{}'::jsonb;

-- V14 alpha 4: contractors, previous years' accounts, invoices and orders (all fictional)
insert into public.contractors (org_id, name, trade, email, phone, insurance_expiry) values
 ('00000000-0000-0000-0000-00000000a001','Northway Lifts','Lifts','jobs@northwaylifts.example','020 7946 0101', current_date + 200),
 ('00000000-0000-0000-0000-00000000a001','Sentinel Fire','Fire safety','service@sentinelfire.example','020 7946 0102', current_date + 20),
 ('00000000-0000-0000-0000-00000000a001','ClearFlow Drainage','Drainage','office@clearflow.example','020 7946 0103', current_date + 300),
 ('00000000-0000-0000-0000-00000000a001','Brightside Cleaning','Cleaning','team@brightside.example','020 7946 0104', current_date + 150),
 ('00000000-0000-0000-0000-00000000a001','Secure Access Ltd','Security and access','help@secureaccess.example','020 7946 0105', current_date - 10)
on conflict do nothing;

with b as (select id, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     cur as (select * from public.budget_lines where year_end = date '2027-03-31'),
     yrs(k) as (values (1),(2),(3))
insert into public.budget_lines (org_id, building_id, year_end, heading, budget, actual)
select cur.org_id, cur.building_id, make_date(2027 - yrs.k, 3, 31), cur.heading,
       round(cur.budget / power(1.05, yrs.k) / 10) * 10,
       round(cur.budget / power(1.05, yrs.k) * (1 + ((b.i*7 + length(cur.heading)*13 + yrs.k*5) % 17 - 8) / 100.0) / 10) * 10
from cur join b on b.id = cur.building_id, yrs
on conflict do nothing;

-- V14 alpha 5: each building's client money account (fictional details)
insert into public.bank_accounts (building_id, org_id, bank, account_name, sort_code, account_no, opening_balance, opening_date)
select b.id, b.org_id, 'Barclays', 'JFM Client Account re ' || b.name, '20-45-' || lpad((10 + (right(b.id::text,1))::int)::text, 2, '0'),
       lpad((40112200 + (right(b.id::text,1))::int * 1313)::text, 8, '0'), 15000 + (right(b.id::text,1))::int * 2500, current_date - 60
from public.buildings b where b.org_id = '00000000-0000-0000-0000-00000000a001' on conflict do nothing;

-- V14 alpha 7: a few emails in each building inbox (fictional)
with b as (select id, name, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     m(k, who, email, subject, body, mins) as (values
 (0,'Priya Patel','patel.flat42@example.com','Leak in the bin store','Hi, water is coming through the bin store ceiling again after the rain. Also the light by the stairs on the 3rd floor is out. Thanks for fixing the gate last week.', 50),
 (1,'Northway Lifts','jobs@northwaylifts.example','Lift service visit','Our engineer will attend on Thursday for the routine service. Please arrange access to the motor room.', 300),
 (2,'Jane Hollis','jane@saffron.example','Budget for next year','Could you send a copy of next year''s draft budget before the board meeting?', 1500))
insert into public.emails (org_id, building_id, dir, from_name, from_email, subject, body, status, created_at)
select '00000000-0000-0000-0000-00000000a001', b.id, 'in', m.who, m.email, m.subject, m.body, 'Received', now() - make_interval(mins => m.mins + b.i * 37)
from b, m;

-- Legal matters (alpha 13)
insert into public.legal_matters (org_id, building_id, type, title, stage, next_action, note, created_by)
select '00000000-0000-0000-0000-00000000a001', b.id, x.type, x.title, x.stage, current_date + x.plus, x.note, null
from public.buildings b join (values
  ('Saffron Square','Section 20','Lift replacement major works',1,21,'Two estimates received. Observation period running.'),
  ('Saffron Square','Arrears recovery','Flat 12 service charge arrears',1,10,'Letter before action sent. Solicitor instructed.'),
  ('Spline Place','Insurance claim','Escape of water, flat 7 leaking to flat 3',2,7,'Loss adjuster visited. Waiting for the report.')
) as x(bname, type, title, stage, plus, note) on b.name = x.bname;

-- V14.1: live contracts for every building, linked to compliance, and this year's invoices with numbers (all fictional)
with b as (select id, org_id, name, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     c(k, con, service, heading, value, renewal, starts, ends, notice) as (values
  (0, 'Northway Lifts', 'Lift maintenance and breakdown cover', 'Lifts', 4200, 'Fixed term', -300, 65, 90),
  (1, 'Sentinel Fire', 'Fire alarm and emergency lighting servicing', 'Fire and safety', 3100, 'Fixed term', -200, 165, 60),
  (2, 'Brightside Cleaning', 'Communal cleaning and grounds', 'Cleaning and grounds', 14400, 'Rolls monthly', -500, null, 30),
  (3, 'ClearFlow Drainage', 'Drainage and water hygiene', 'Repairs and maintenance', 2600, 'Rolls yearly', -400, 330, 90),
  (4, 'Secure Access Ltd', 'Door entry and CCTV maintenance', 'Repairs and maintenance', 1800, 'Fixed term', -700, 30, 60))
insert into public.contracts (org_id, building_id, contractor_id, service, ref, heading, start_date, end_date, renewal, notice_days, annual_value, contact_name, contact_phone, contact_email)
select b.org_id, b.id, k.id, c.service, 'CT-' || upper(left(replace(b.name, ' ', ''), 3)) || '-' || lpad((c.k + 1)::text, 2, '0'), c.heading,
       current_date + c.starts - b.i * 11, case when c.ends is null then null else current_date + c.ends + ((b.i * 37 + c.k * 23) % 5) * 40 - case when b.i = 2 and c.k = 3 then 400 else 0 end end,
       c.renewal, c.notice, round(c.value * (1 + b.i * 0.04)), k.name || ' office', k.phone, k.email
from b cross join c join public.contractors k on k.name = c.con and k.org_id = b.org_id
where not exists (select 1 from public.contracts x where x.building_id = b.id and x.service = c.service);

update public.compliance cp set contract_id = ct.id
from public.contracts ct
where ct.building_id = cp.building_id and cp.contract_id is null and (
  (cp.item = 'Lift thorough examination' and ct.service like 'Lift%') or
  (cp.item in ('Fire risk assessment', 'Fire door inspection') and ct.service like 'Fire alarm%') or
  (cp.item = 'Water hygiene risk assessment' and ct.service like 'Drainage%'));

-- Invoices entered before the platform's rules existed for them: added straight as approved and paid, without changing spent to date.
alter table public.purchase_orders disable trigger user;
alter table public.invoices disable trigger user;
with b as (select id, org_id, name, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     w(k, con, heading, scope, amount, days) as (values
  (0, 'Northway Lifts', 'Lifts', 'Replace lift landing door operator, 3rd floor', 1450, 95),
  (1, 'ClearFlow Drainage', 'Repairs and maintenance', 'Clear and CCTV survey of the main drain run', 980, 60),
  (2, 'Sentinel Fire', 'Fire and safety', 'Replace 6 emergency lighting units in stairwell B', 1260, 40))
insert into public.purchase_orders (org_id, building_id, ref, contractor_id, scope, heading, amount, needed_by, status, created_at, lines, quote_ref, invoice_to)
select b.org_id, b.id, (23400 + b.i * 3 + w.k)::text, k.id, w.scope, w.heading, w.amount + b.i * 40, current_date - w.days + 14, 'Invoiced', now() - make_interval(days => w.days),
       jsonb_build_array(jsonb_build_object('d', w.scope, 'qty', 1, 'price', w.amount + b.i * 40)), 'Q' || (200 + b.i * 9 + w.k)::text, (select c.name from public.clients c join public.buildings bb on bb.client_id = c.id where bb.id = b.id)
from b cross join w join public.contractors k on k.name = w.con and k.org_id = b.org_id
where not exists (select 1 from public.purchase_orders x where x.building_id = b.id and x.scope = w.scope);

with b as (select id, org_id, name, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     v(k, supplier, heading, descr, amount, days, po_scope) as (values
  (0, 'Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, October', 1200, 62, null),
  (1, 'Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, November', 1200, 32, null),
  (2, 'Brightside Cleaning', 'Cleaning and grounds', 'Window cleaning, common parts', 380, 18, null),
  (3, 'Northway Lifts', 'Lifts', 'Quarterly lift service', 1050, 70, null),
  (4, 'Northway Lifts', 'Lifts', 'Works order: landing door operator', 1450, 80, 'Replace lift landing door operator, 3rd floor'),
  (5, 'ClearFlow Drainage', 'Repairs and maintenance', 'Works order: drain clear and CCTV survey', 980, 45, 'Clear and CCTV survey of the main drain run'),
  (6, 'Secure Access Ltd', 'Repairs and maintenance', 'Door entry fault, fob reader replaced', 420, 25, null),
  (7, 'Sentinel Fire', 'Fire and safety', 'Six monthly fire alarm service', 640, 50, null),
  (8, 'Sentinel Fire', 'Fire and safety', 'Works order: emergency lighting units', 1260, 26, 'Replace 6 emergency lighting units in stairwell B'),
  (9, 'British Gas Business', 'Utilities', 'Landlord supply electricity, quarter', 2310, 40, null),
  (10, 'Thames Water', 'Utilities', 'Communal water supply', 690, 55, null),
  (11, 'Aviva Insurance', 'Insurance', 'Buildings insurance, first instalment', 4800, 120, null),
  (12, 'JFM Management', 'Management fee', 'Management fee, quarter 2', 2025, 70, null),
  (13, 'JFM Management', 'Management fee', 'Management fee, quarter 3', 2025, 8, null))
insert into public.invoices (org_id, building_id, supplier, contractor_id, po_id, heading, description, amount, date, status, decided_at, paid_on, inv_no, created_at)
select b.org_id, b.id, v.supplier, k.id, po.id, v.heading, v.descr, coalesce(po.amount, v.amount + b.i * 15), current_date - v.days, 'Paid', now() - make_interval(days => v.days - 2), current_date - v.days + 10,
       upper(left(regexp_replace(v.supplier, '[^A-Za-z]', '', 'g'), 3)) || '-' || (2600 + b.i * 97 + v.k * 13)::text, now() - make_interval(days => v.days)
from b cross join v
left join public.contractors k on k.name = v.supplier and k.org_id = b.org_id
left join public.purchase_orders po on po.building_id = b.id and po.scope = v.po_scope
where not exists (select 1 from public.invoices x where x.building_id = b.id and x.description = v.descr);
alter table public.invoices enable trigger user;
alter table public.purchase_orders enable trigger user;

-- V14.1: buildings insurance policies, held as contracts with the insurer and linked to the renewal in compliance (fictional)
insert into public.contractors (org_id, name, trade, email, phone, insurance_expiry) values
 ('00000000-0000-0000-0000-00000000a001','Aviva Insurance','Insurance','commercial@aviva.example','0800 015 1498', null)
on conflict do nothing;
insert into public.contracts (org_id, building_id, contractor_id, service, ref, heading, start_date, end_date, renewal, notice_days, annual_value, contact_name, contact_phone, contact_email, notes)
select b.org_id, b.id, k.id, 'Buildings insurance policy', 'AV-' || (480100 + (right(b.id::text,1))::int * 731)::text, 'Insurance',
       coalesce(cp.due, current_date + 120) - 365, coalesce(cp.due, current_date + 120), 'Fixed term', 60, round(b.units_count * 310 * (1 + (right(b.id::text,1))::int * 0.03)),
       'Hollis Broking, Sam Carter', '020 7946 0190', 'renewals@hollisbroking.example', 'Placed through Hollis Broking. Reinstatement value checked at last renewal.'
from public.buildings b join public.contractors k on k.org_id = b.org_id and k.name = 'Aviva Insurance'
left join public.compliance cp on cp.building_id = b.id and cp.item = 'Buildings insurance renewal'
where b.org_id = '00000000-0000-0000-0000-00000000a001' and not exists (select 1 from public.contracts x where x.building_id = b.id and x.service = 'Buildings insurance policy');
update public.compliance cp set contract_id = ct.id from public.contracts ct
where ct.building_id = cp.building_id and cp.item = 'Buildings insurance renewal' and ct.service = 'Buildings insurance policy' and cp.contract_id is null;

-- V14.1: a few invoices waiting for a decision, so Approvals has work in it (fictional)
alter table public.invoices disable trigger user;
with b as (select id, org_id, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     a(k, supplier, heading, descr, amount, days, big) as (values
  (0, 'Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, December', 1200, 3, false),
  (1, 'ClearFlow Drainage', 'Repairs and maintenance', 'Gully clearance after the storm', 465, 2, false),
  (2, 'Northway Lifts', 'Lifts', 'Lift car door replacement, both doors', 7850, 4, true))
insert into public.invoices (org_id, building_id, supplier, contractor_id, heading, description, amount, date, status, approver_id, inv_no, created_at)
select b.org_id, b.id, a.supplier, k.id, a.heading, a.descr, a.amount + b.i * 20, current_date - a.days, 'Awaiting approval',
       case when a.big then (select id from public.profiles where role = 'ceo' and org_id = b.org_id limit 1) end,
       upper(left(regexp_replace(a.supplier, '[^A-Za-z]', '', 'g'), 3)) || '-' || (3100 + b.i * 41 + a.k * 7)::text, now() - make_interval(days => a.days)
from b cross join a left join public.contractors k on k.name = a.supplier and k.org_id = b.org_id
where (not a.big or b.i = 0) and not exists (select 1 from public.invoices x where x.building_id = b.id and x.description = a.descr);
alter table public.invoices enable trigger user;

-- V14.3: contractor records: contact, cover, health and safety, certificates and workers (all fictional)
update public.contractors c set
  details = jsonb_build_object('contact', d.contact, 'address', d.addr, 'areas', d.areas,
    'ins', jsonb_build_object('insurer', d.insurer, 'policy', d.policy, 'pl_cover', d.pl, 'pl_expiry', c.insurance_expiry, 'el_cover', 10000000, 'el_expiry', current_date + d.el),
    'hs', jsonb_build_object('policy_date', current_date - 150, 'rams', true, 'method', true, 'training', 'CSCS cards for all site staff', 'audit', current_date - 80, 'accidents', 'None in the last 12 months'),
    'certs', d.certs),
  workers = d.workers
from (values
  ('Northway Lifts', 'Ravi Shah', 'Unit 4, Brent Trade Park, London NW10 7QA', 'North and West London, Hertfordshire', 'Aviva', 'PL 40210', 10000000, 90,
    '[{"name":"LEIA member","number":"LEIA 2231"},{"name":"CHAS accreditation","number":"CHAS 88123"}]'::jsonb,
    '[{"name":"Ravi Shah","role":"Lead engineer","phone":"07700 900101","card":"CSCS 4410221"},{"name":"Jon Pike","role":"Lift engineer","phone":"07700 900102","card":"CSCS 4410998"}]'::jsonb),
  ('Sentinel Fire', 'Mia Clarke', '22 Station Approach, Harrow HA1 2RT', 'All London boroughs', 'Hiscox', 'PL 40247', 5000000, 150,
    '[{"name":"BAFE SP203-1","number":"BAFE 55120"},{"name":"SafeContractor","number":"SC 77812"}]'::jsonb,
    '[{"name":"Mia Clarke","role":"Fire engineer","phone":"07700 900201","card":"CSCS 5520110"}]'::jsonb),
  ('ClearFlow Drainage', 'Tom Price', '9 Riverside Works, Enfield EN3 7PP', 'London and the Home Counties', 'AXA', 'PL 40284', 10000000, 210,
    '[{"name":"Constructionline Gold","number":"CL 66091"}]'::jsonb,
    '[{"name":"Tom Price","role":"Drainage engineer","phone":"07700 900301","card":"CSCS 6631002"}]'::jsonb),
  ('Brightside Cleaning', 'Grace Owusu', '41 High Street, Wembley HA9 8DQ', 'Harrow, Brent, Barnet, Ealing', 'Zurich', 'PL 40321', 5000000, 270,
    '[{"name":"CHAS accreditation","number":"CHAS 90217"}]'::jsonb,
    '[{"name":"Grace Owusu","role":"Supervisor","phone":"07700 900401","card":""},{"name":"Ana Silva","role":"Cleaner","phone":"07700 900402","card":""}]'::jsonb),
  ('Secure Access Ltd', 'Dan Hughes', '3 Mercury Park, Watford WD18 8PH', 'North London and Hertfordshire', 'QBE', 'PL 40358', 10000000, 330,
    '[{"name":"NSI Gold","number":"NSI 4471"}]'::jsonb,
    '[{"name":"Dan Hughes","role":"Security engineer","phone":"07700 900501","card":"CSCS 7712003"}]'::jsonb)
) d(name, contact, addr, areas, insurer, policy, pl, el, certs, workers)
where c.name = d.name and c.details = '{}'::jsonb;

-- V14.4: one schedule per building to start with, every current line on it, and an equal share for every flat (fictional)
insert into public.schedules (org_id, building_id, no, name)
select b.org_id, b.id, 1, 'Building' from public.buildings b
where not exists (select 1 from public.schedules s where s.building_id = b.id);
update public.budget_lines l set schedule_id = s.id
  from public.schedules s where s.building_id = l.building_id and s.no = 1 and l.schedule_id is null and l.year_end = public.year_end_of(current_date);
insert into public.apportionments (org_id, building_id, unit_id, schedule_id, pct)
select u.org_id, u.building_id, u.id, s.id, round(100.0 / count(*) over (partition by u.building_id), 6)
  from public.units u join public.schedules s on s.building_id = u.building_id and s.no = 1
on conflict do nothing;

-- V21: the invoices above are part of each heading's spend, so only the rest of it is spend brought over.
with x as (
  select public.budget_line_for(i.building_id, public.year_end_for(i.building_id, i.date), p.heading, p.schedule) id, sum(p.amount) s
    from public.invoices i, lateral public.invoice_parts(i) p where i.status in ('Approved', 'Paid') and i.fund = 'SC' group by 1)
update public.budget_lines l set brought = l.actual - x.s from x where x.id = l.id;

-- ===== Demo sign ins (no service role key needed) =====
-- kadri, dana, alex, jordan, naim, marc sign in with just their name; residents with their email; contractors as northway, sentinel or brightside. Password: jfm2026
do $$
declare p record; uid uuid; u_id uuid; b_id uuid;
  ORG constant uuid := '00000000-0000-0000-0000-00000000a001';
  SAFFRON constant uuid := '00000000-0000-0000-0000-0000000b0000';
begin
  for p in select * from (values
    ('dana@jfm.example', 'Dana Whitfield', 'Dana', 'ceo', 'CEO', null::text, false),
    ('alex@jfm.example', 'Alex Morgan', 'Alex', 'senior', 'Senior Manager', null, false),
    ('kadri@jfm.example', 'Kadri Tamm', 'Kadri', 'kcm', 'Key Client Manager', null, true),
    ('jordan@jfm.example', 'Jordan Hale', 'Jordan', 'staff', 'Account Manager', null, false),
    ('naim@jfm.example', 'Naim', 'Naim', 'admin', 'Master Admin', null, false),
    ('marc@jfm.example', 'Marc', 'Marc', 'admin', 'Master Admin', null, false),
    ('flat42.patel@jfm.example', 'Priya Patel', 'Priya', 'leaseholder', 'Leaseholder', '42', false),
    ('flat18.reed@jfm.example', 'Sam Reed', 'Sam', 'tenant', 'Tenant', '18', false),
    ('northway@jfm.example', 'Ravi Shah', 'Ravi', 'contractor', 'Contractor, Northway Lifts', 'Northway Lifts', false),
    ('sentinel@jfm.example', 'Mia Clarke', 'Mia', 'contractor', 'Contractor, Sentinel Fire', 'Sentinel Fire', false),
    ('brightside@jfm.example', 'Grace Owusu', 'Grace', 'contractor', 'Contractor, Brightside Cleaning', 'Brightside Cleaning', false)
  ) v(email, full_name, short_name, role, title, flat, lead) loop
    select id into uid from auth.users where email = p.email;
    if uid is null then
      uid := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
      values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', p.email, extensions.crypt('jfm2026', extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', p.email, 'email_verified', true), 'email', now(), now(), now());
    end if;
    u_id := null; b_id := null;
    if p.role = 'contractor' then
      insert into public.profiles (id, org_id, full_name, short_name, role, title, email, contractor_id)
      values (uid, ORG, p.full_name, p.short_name, 'contractor', p.title, p.email, (select id from public.contractors where org_id = ORG and name = p.flat))
      on conflict (id) do update set role = excluded.role, title = excluded.title, contractor_id = excluded.contractor_id, email = excluded.email;
      continue;
    end if;
    if p.flat is not null then select id into u_id from public.units where building_id = SAFFRON and unit = p.flat; b_id := SAFFRON; end if;
    insert into public.profiles (id, org_id, full_name, short_name, role, title, unit_id, building_id)
    values (uid, ORG, p.full_name, p.short_name, p.role::public.app_role, p.title, u_id, b_id)
    on conflict (id) do update set full_name = excluded.full_name, short_name = excluded.short_name, role = excluded.role, title = excluded.title, unit_id = excluded.unit_id, building_id = excluded.building_id;
    if p.email = 'jordan@jfm.example' then
      insert into public.building_staff (building_id, profile_id)
      select id, uid from public.buildings where org_id = ORG and name in ('Saffron Square', 'Spline Place') on conflict do nothing;
    end if;
    if p.lead then update public.buildings set lead_id = uid where org_id = ORG and name in ('Saffron Square', 'Spline Place', 'Beta Road'); end if;
  end loop;
end $$;

commit;
select 'V20.4 setup done' as result;
