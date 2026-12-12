-- JFM V14 setup, part 15 of 18. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 15 of 18 done
begin;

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
select 'Part 15 of 18 done' as result;
-- END OF PART 15 OF 18
