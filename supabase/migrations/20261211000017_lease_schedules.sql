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
