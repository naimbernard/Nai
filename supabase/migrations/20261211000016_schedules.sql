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
