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
