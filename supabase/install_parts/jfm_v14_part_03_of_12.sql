-- JFM V14 setup, part 3 of 12. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 3 of 12 done
begin;

drop policy if exists task_files_delete on storage.objects;

create policy task_files_delete on storage.objects for delete to authenticated using (
  bucket_id = 'task-files' and public.is_staff()
  and exists (select 1 from public.tasks t where t.id::text = (storage.foldername(name))[2]));

-- ===== 20261209000001_operations.sql =====
-- JFM Property Platform V14 alpha 2: site, assets, key dates, compliance, inspections, documents.
-- Every table belongs to a company and a building. Staff on the building read and write;
-- residents only see what is meant for them.

alter table public.buildings add column if not exists site jsonb not null default '{}'::jsonb;

-- access, bins, meters, contacts
alter table public.buildings add column if not exists facts jsonb not null default '{}'::jsonb;

-- last accounts issued, last H&S, last FRA

alter table public.tasks add column if not exists source text;

-- where it came from, e.g. "Raised from Fire risk assessment: FRA 2026.pdf"
alter table public.tasks add column if not exists insp_key text;

-- which inspection check raised it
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

commit;
select 'Part 3 of 12 done' as result;
-- END OF PART 3 OF 12
