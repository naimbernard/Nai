-- JFM V14 setup, part 18 of 21. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 18 of 21 done
begin;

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

commit;
select 'Part 18 of 21 done' as result;
-- END OF PART 18 OF 21
