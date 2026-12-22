-- JFM V14 setup, part 37 of 39. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 37 of 39 done
begin;

create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) - 'details' || jsonb_build_object('details', coalesce(x.details, '{}'::jsonb) - 'warned') from public.contractors x where x.id = c),
    'me', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'short_name', p.short_name, 'email', p.email, 'phone', p.phone) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''),
        'b_site', case when o.status = 'Issued' and coalesce(o.cx_status, 'New') <> 'Declined' then jsonb_strip_nulls(jsonb_build_object('access', (select bp.site->>'access' from public.building_private bp where bp.building_id = b.id), 'parking', b.site->>'parking', 'contacts', b.site->>'contacts', 'notes', b.site->>'notes')) end,
        'issued_by', (select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'email', p.email) from public.profiles p where p.id = coalesce(o.decided_by, o.raised_by)))
        order by o.created_at desc)
       from public.purchase_orders o join public.buildings b on b.id = o.building_id where o.contractor_id = c and (o.cx_sent is not null or o.status in ('Issued','Invoiced'))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'po_id', v.po_id, 'inv_no', v.inv_no, 'amount', v.amount, 'date', v.date, 'status', v.status, 'reason', v.reason,
        'decided_at', v.decided_at, 'paid_on', v.paid_on, 'cx_received_on', v.cx_received_on, 'file_name', v.file_name, 'created_at', v.created_at) order by v.created_at desc)
       from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 40) n), '[]'::jsonb),
    'alerts', exists (select 1 from public.push_subscriptions where profile_id = auth.uid()));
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

commit;
select 'Part 37 of 39 done' as result;
-- END OF PART 37 OF 39
