-- JFM V14.6 update: run once in the Supabase SQL editor on a database already set up to V14.3.
-- Adds unit codes, service charge schedules and apportionments, lease schedules, and each building's own year end.
-- Runs as one step: if anything fails, nothing is changed. When it works, the result shows: V14.6 update done
begin;
-- lets the update run again safely: unit_charge changes shape in V14.5
drop function if exists public.unit_charge(uuid, date);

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

-- ===== starting point for existing buildings =====
-- Each building gets schedule 1 "Building" holding this year's current lines, and every flat an equal share of it.
-- Uploading a building's real budget replaces this. Safe to run again.
insert into public.schedules (org_id, building_id, no, name)
select b.org_id, b.id, 1, 'Building' from public.buildings b
where not exists (select 1 from public.schedules s where s.building_id = b.id);
update public.budget_lines l set schedule_id = s.id
  from public.schedules s where s.building_id = l.building_id and s.no = 1 and l.schedule_id is null
  and l.year_end = public.year_end_for(l.building_id, current_date);
insert into public.apportionments (org_id, building_id, unit_id, schedule_id, pct)
select u.org_id, u.building_id, u.id, s.id, round(100.0 / count(*) over (partition by u.building_id), 6)
  from public.units u join public.schedules s on s.building_id = u.building_id and s.no = 1
on conflict do nothing;

commit;
select 'V14.6 update done' as result;
