-- JFM V14: install into the existing Supabase project (the one V13 uses).
-- Paste all of this into Supabase: SQL Editor, New query, Run. It runs as one step: if anything fails, nothing is changed.
-- V14 uses its own tables. It does not touch V13's records table or V13's storage (inspection-media, accounts-files).
-- Demo sign ins afterwards: kadri, dana, alex, naim, marc (password jfm2026). Change the password before any real data.
begin;
do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available: reminders run when the app is open'; end $$;

-- ===== 20261208000001_core.sql =====
-- JFM Property Platform: core schema
-- Built to scale from one company (JFM) to the whole group (PHM, 297 companies):
-- every row belongs to an organisation, and row level security decides who sees what.

-- gen_random_uuid() is built into Postgres 13 and later, no extension needed

-- ---------- types ----------
do $$ begin
  create type public.app_role as enum ('admin','ceo','senior','kcm','staff','leaseholder','tenant');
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
declare ye date := public.year_end_of(current_date); n_ integer; cur jsonb; h jsonb; o uuid := (select org_id from public.buildings where id = b);
begin
  if not public.can_edit_building(b) then raise exception 'You are not on this building.'; end if;
  select jsonb_build_object('reserve', (select reserve from public.buildings where id = b),
    'budget', coalesce(jsonb_agg(jsonb_build_object('heading', heading, 'budget', budget, 'actual', actual) order by heading), '[]'::jsonb))
    into cur from public.budget_lines where building_id = b and year_end = ye;
  if not exists (select 1 from public.accounts_versions where building_id = b) then
    insert into public.accounts_versions (org_id, building_id, n, year_end, figs, changes, by_id) values (o, b, 1, ye, cur, '{}', null);
  end if;
  for h in select * from jsonb_array_elements(new_figs->'budget') loop
    if (h->>'budget')::numeric < 0 or (h->>'actual')::numeric < 0 then raise exception 'Budget and actual must be 0 or more.'; end if;
    update public.budget_lines set budget = (h->>'budget')::numeric, actual = (h->>'actual')::numeric
     where building_id = b and year_end = ye and heading = h->>'heading';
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


-- ===== seed.sql =====
-- Demo data, the same fictional buildings and figures as V13. People are created by scripts/demo-users.mjs.
insert into public.organisations (id, name) values ('00000000-0000-0000-0000-00000000a001', 'JFM Management') on conflict do nothing;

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
  ('Spline Place','Insurance claim','Escape of water, flat 7 into flat 3',2,7,'Loss adjuster visited. Waiting for the report.')
) as x(bname, type, title, stage, plus, note) on b.name = x.bname;

-- ===== Demo sign ins (no service role key needed) =====
-- kadri, dana, alex, naim, marc sign in with just their name; residents with their email. Password: jfm2026
do $$
declare p record; uid uuid; u_id uuid; b_id uuid;
  ORG constant uuid := '00000000-0000-0000-0000-00000000a001';
  SAFFRON constant uuid := '00000000-0000-0000-0000-0000000b0000';
begin
  for p in select * from (values
    ('dana@jfm.example', 'Dana Whitfield', 'Dana', 'ceo', 'CEO', null::text, false),
    ('alex@jfm.example', 'Alex Morgan', 'Alex', 'senior', 'Senior Manager', null, false),
    ('kadri@jfm.example', 'Kadri Tamm', 'Kadri', 'kcm', 'Key Client Manager', null, true),
    ('naim@jfm.example', 'Naim', 'Naim', 'admin', 'Master Admin', null, false),
    ('marc@jfm.example', 'Marc', 'Marc', 'admin', 'Master Admin', null, false),
    ('flat42.patel@jfm.example', 'Priya Patel', 'Priya', 'leaseholder', 'Leaseholder', '42', false),
    ('flat18.reed@jfm.example', 'Sam Reed', 'Sam', 'tenant', 'Tenant', '18', false)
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
    if p.flat is not null then select id into u_id from public.units where building_id = SAFFRON and unit = p.flat; b_id := SAFFRON; end if;
    insert into public.profiles (id, org_id, full_name, short_name, role, title, unit_id, building_id)
    values (uid, ORG, p.full_name, p.short_name, p.role::public.app_role, p.title, u_id, b_id)
    on conflict (id) do update set full_name = excluded.full_name, short_name = excluded.short_name, role = excluded.role, title = excluded.title, unit_id = excluded.unit_id, building_id = excluded.building_id;
    if p.lead then update public.buildings set lead_id = uid where org_id = ORG and name in ('Saffron Square', 'Spline Place', 'Beta Road'); end if;
  end loop;
end $$;

commit;
