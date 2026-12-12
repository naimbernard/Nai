-- JFM V14 setup, part 14 of 18. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 14 of 18 done
begin;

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

commit;
select 'Part 14 of 18 done' as result;
-- END OF PART 14 OF 18
