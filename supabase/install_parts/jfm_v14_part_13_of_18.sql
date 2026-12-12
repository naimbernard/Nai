-- JFM V14 setup, part 13 of 18. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 13 of 18 done
begin;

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

commit;
select 'Part 13 of 18 done' as result;
-- END OF PART 13 OF 18
