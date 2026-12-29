-- Demo data, the same fictional buildings and figures as V13. People are created by scripts/demo-users.mjs.
insert into public.organisations (id, name) values ('00000000-0000-0000-0000-00000000a001', 'JFM Management') on conflict do nothing;
update public.organisations set settings = jsonb_build_object('short', 'JFM', 'trading', 'JFM Block Management', 'legal', 'JFM Block Management Ltd', 'number', '16012074',
  'address', E'Middlesex House\n130 College Road\nHarrow\nHA1 1BQ', 'tel', '0203 865 7789', 'email', 'info@jfm-management.co.uk', 'web', 'www.jfm-management.co.uk',
  'invoices', 'invoices@jfm-management.co.uk', 'ref', 'JFM', 'limit', 5000, 'logo', 'jfm-logo.jpg') where id = '00000000-0000-0000-0000-00000000a001' and settings = '{}'::jsonb;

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

update public.buildings b set site = jsonb_build_object(
  'address', (10 + (right(b.id::text,1))::int * 7) || ' ' || split_part(b.name,' ',1) || ' Road, London',
  'bins', (array['Monday','Tuesday','Wednesday','Thursday','Friday'])[1 + (right(b.id::text,1))::int % 5] || ' morning',
  'meters', 'Ground floor plant room', 'stopcock', 'Basement plant room, left of the door', 'alarm', 'Main entrance lobby',
  'assembly', 'Front car park', 'parking', 'Residents only, permits required')
where org_id = '00000000-0000-0000-0000-00000000a001' and site = '{}'::jsonb;

-- V14 alpha 3: demo contact details for every flat (fictional)
update public.units u set details = jsonb_build_object(
  'lh_phone', '07700 9' || lpad(((u.unit::int * 37 + length(u.leaseholder)) % 100000)::text, 5, '0'),
  'lh_email', lower(coalesce(u.leaseholder,'owner')) || '.flat' || u.unit || '@example.com',
  'lh_addr', case when u.tenant is not null then (12 + u.unit::int) || ' Elm Grove, London' else '' end,
  't_phone', case when u.tenant is not null then '07700 8' || lpad(((u.unit::int * 53) % 100000)::text, 5, '0') else '' end,
  't_email', case when u.tenant is not null then lower(u.tenant) || '.flat' || u.unit || '@example.com' else '' end,
  'occ', 1 + (u.unit::int % 4),
  'help', case when u.unit::int % 13 = 0 then 'yes' else 'no' end,
  'help_note', case when u.unit::int % 13 = 0 then 'Uses a wheelchair. Needs help on the stairs.' else '' end,
  'ec_name', 'Contact for flat ' || u.unit, 'ec_rel', (array['Daughter','Son','Partner','Friend'])[1 + u.unit::int % 4],
  'ec_phone', '07700 7' || lpad(((u.unit::int * 71) % 100000)::text, 5, '0'))
where u.org_id = '00000000-0000-0000-0000-00000000a001' and u.details = '{}'::jsonb;

-- V14 alpha 4: contractors, previous years' accounts, invoices and orders (all fictional)
insert into public.contractors (org_id, name, trade, email, phone, insurance_expiry) values
 ('00000000-0000-0000-0000-00000000a001','Northway Lifts','Lifts','jobs@northwaylifts.example','020 7946 0101', current_date + 200),
 ('00000000-0000-0000-0000-00000000a001','Sentinel Fire','Fire safety','service@sentinelfire.example','020 7946 0102', current_date + 20),
 ('00000000-0000-0000-0000-00000000a001','ClearFlow Drainage','Drainage','office@clearflow.example','020 7946 0103', current_date + 300),
 ('00000000-0000-0000-0000-00000000a001','Brightside Cleaning','Cleaning','team@brightside.example','020 7946 0104', current_date + 150),
 ('00000000-0000-0000-0000-00000000a001','Secure Access Ltd','Security and access','help@secureaccess.example','020 7946 0105', current_date - 10)
on conflict do nothing;

with b as (select id, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     cur as (select * from public.budget_lines where year_end = date '2027-03-31'),
     yrs(k) as (values (1),(2),(3))
insert into public.budget_lines (org_id, building_id, year_end, heading, budget, actual)
select cur.org_id, cur.building_id, make_date(2027 - yrs.k, 3, 31), cur.heading,
       round(cur.budget / power(1.05, yrs.k) / 10) * 10,
       round(cur.budget / power(1.05, yrs.k) * (1 + ((b.i*7 + length(cur.heading)*13 + yrs.k*5) % 17 - 8) / 100.0) / 10) * 10
from cur join b on b.id = cur.building_id, yrs
on conflict do nothing;

-- V14 alpha 5: each building's client money account (fictional details)
insert into public.bank_accounts (building_id, org_id, bank, account_name, sort_code, account_no, opening_balance, opening_date)
select b.id, b.org_id, 'Barclays', 'JFM Client Account re ' || b.name, '20-45-' || lpad((10 + (right(b.id::text,1))::int)::text, 2, '0'),
       lpad((40112200 + (right(b.id::text,1))::int * 1313)::text, 8, '0'), 15000 + (right(b.id::text,1))::int * 2500, current_date - 60
from public.buildings b where b.org_id = '00000000-0000-0000-0000-00000000a001' on conflict do nothing;

-- V14 alpha 7: a few emails in each building inbox (fictional)
with b as (select id, name, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     m(k, who, email, subject, body, mins) as (values
 (0,'Priya Patel','patel.flat42@example.com','Leak in the bin store','Hi, water is coming through the bin store ceiling again after the rain. Also the light by the stairs on the 3rd floor is out. Thanks for fixing the gate last week.', 50),
 (1,'Northway Lifts','jobs@northwaylifts.example','Lift service visit','Our engineer will attend on Thursday for the routine service. Please arrange access to the motor room.', 300),
 (2,'Jane Hollis','jane@saffron.example','Budget for next year','Could you send a copy of next year''s draft budget before the board meeting?', 1500))
insert into public.emails (org_id, building_id, dir, from_name, from_email, subject, body, status, created_at)
select '00000000-0000-0000-0000-00000000a001', b.id, 'in', m.who, m.email, m.subject, m.body, 'Received', now() - make_interval(mins => m.mins + b.i * 37)
from b, m;

-- Legal matters (alpha 13)
insert into public.legal_matters (org_id, building_id, type, title, stage, next_action, note, created_by)
select '00000000-0000-0000-0000-00000000a001', b.id, x.type, x.title, x.stage, current_date + x.plus, x.note, null
from public.buildings b join (values
  ('Saffron Square','Section 20','Lift replacement major works',1,21,'Two estimates received. Observation period running.'),
  ('Saffron Square','Arrears recovery','Flat 12 service charge arrears',1,10,'Letter before action sent. Solicitor instructed.'),
  ('Spline Place','Insurance claim','Escape of water, flat 7 leaking to flat 3',2,7,'Loss adjuster visited. Waiting for the report.')
) as x(bname, type, title, stage, plus, note) on b.name = x.bname;

-- V14.1: live contracts for every building, linked to compliance, and this year's invoices with numbers (all fictional)
with b as (select id, org_id, name, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     c(k, con, service, heading, value, renewal, starts, ends, notice) as (values
  (0, 'Northway Lifts', 'Lift maintenance and breakdown cover', 'Lifts', 4200, 'Fixed term', -300, 65, 90),
  (1, 'Sentinel Fire', 'Fire alarm and emergency lighting servicing', 'Fire and safety', 3100, 'Fixed term', -200, 165, 60),
  (2, 'Brightside Cleaning', 'Communal cleaning and grounds', 'Cleaning and grounds', 14400, 'Rolls monthly', -500, null, 30),
  (3, 'ClearFlow Drainage', 'Drainage and water hygiene', 'Repairs and maintenance', 2600, 'Rolls yearly', -400, 330, 90),
  (4, 'Secure Access Ltd', 'Door entry and CCTV maintenance', 'Repairs and maintenance', 1800, 'Fixed term', -700, 30, 60))
insert into public.contracts (org_id, building_id, contractor_id, service, ref, heading, start_date, end_date, renewal, notice_days, annual_value, contact_name, contact_phone, contact_email)
select b.org_id, b.id, k.id, c.service, 'CT-' || upper(left(replace(b.name, ' ', ''), 3)) || '-' || lpad((c.k + 1)::text, 2, '0'), c.heading,
       current_date + c.starts - b.i * 11, case when c.ends is null then null else current_date + c.ends + ((b.i * 37 + c.k * 23) % 5) * 40 - case when b.i = 2 and c.k = 3 then 400 else 0 end end,
       c.renewal, c.notice, round(c.value * (1 + b.i * 0.04)), k.name || ' office', k.phone, k.email
from b cross join c join public.contractors k on k.name = c.con and k.org_id = b.org_id
where not exists (select 1 from public.contracts x where x.building_id = b.id and x.service = c.service);

update public.compliance cp set contract_id = ct.id
from public.contracts ct
where ct.building_id = cp.building_id and cp.contract_id is null and (
  (cp.item = 'Lift thorough examination' and ct.service like 'Lift%') or
  (cp.item in ('Fire risk assessment', 'Fire door inspection') and ct.service like 'Fire alarm%') or
  (cp.item = 'Water hygiene risk assessment' and ct.service like 'Drainage%'));

-- Invoices entered before the platform's rules existed for them: added straight as approved and paid, without changing spent to date.
alter table public.purchase_orders disable trigger user;
alter table public.invoices disable trigger user;
with b as (select id, org_id, name, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     w(k, con, heading, scope, amount, days) as (values
  (0, 'Northway Lifts', 'Lifts', 'Replace lift landing door operator, 3rd floor', 1450, 95),
  (1, 'ClearFlow Drainage', 'Repairs and maintenance', 'Clear and CCTV survey of the main drain run', 980, 60),
  (2, 'Sentinel Fire', 'Fire and safety', 'Replace 6 emergency lighting units in stairwell B', 1260, 40))
insert into public.purchase_orders (org_id, building_id, ref, contractor_id, scope, heading, amount, needed_by, status, created_at, lines, quote_ref, invoice_to)
select b.org_id, b.id, (23400 + b.i * 3 + w.k)::text, k.id, w.scope, w.heading, w.amount + b.i * 40, current_date - w.days + 14, 'Invoiced', now() - make_interval(days => w.days),
       jsonb_build_array(jsonb_build_object('d', w.scope, 'qty', 1, 'price', w.amount + b.i * 40)), 'Q' || (200 + b.i * 9 + w.k)::text, (select c.name from public.clients c join public.buildings bb on bb.client_id = c.id where bb.id = b.id)
from b cross join w join public.contractors k on k.name = w.con and k.org_id = b.org_id
where not exists (select 1 from public.purchase_orders x where x.building_id = b.id and x.scope = w.scope);

with b as (select id, org_id, name, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     v(k, supplier, heading, descr, amount, days, po_scope) as (values
  (0, 'Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, October', 1200, 62, null),
  (1, 'Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, November', 1200, 32, null),
  (2, 'Brightside Cleaning', 'Cleaning and grounds', 'Window cleaning, common parts', 380, 18, null),
  (3, 'Northway Lifts', 'Lifts', 'Quarterly lift service', 1050, 70, null),
  (4, 'Northway Lifts', 'Lifts', 'Works order: landing door operator', 1450, 80, 'Replace lift landing door operator, 3rd floor'),
  (5, 'ClearFlow Drainage', 'Repairs and maintenance', 'Works order: drain clear and CCTV survey', 980, 45, 'Clear and CCTV survey of the main drain run'),
  (6, 'Secure Access Ltd', 'Repairs and maintenance', 'Door entry fault, fob reader replaced', 420, 25, null),
  (7, 'Sentinel Fire', 'Fire and safety', 'Six monthly fire alarm service', 640, 50, null),
  (8, 'Sentinel Fire', 'Fire and safety', 'Works order: emergency lighting units', 1260, 26, 'Replace 6 emergency lighting units in stairwell B'),
  (9, 'British Gas Business', 'Utilities', 'Landlord supply electricity, quarter', 2310, 40, null),
  (10, 'Thames Water', 'Utilities', 'Communal water supply', 690, 55, null),
  (11, 'Aviva Insurance', 'Insurance', 'Buildings insurance, first instalment', 4800, 120, null),
  (12, 'JFM Management', 'Management fee', 'Management fee, quarter 2', 2025, 70, null),
  (13, 'JFM Management', 'Management fee', 'Management fee, quarter 3', 2025, 8, null))
insert into public.invoices (org_id, building_id, supplier, contractor_id, po_id, heading, description, amount, date, status, decided_at, paid_on, inv_no, created_at)
select b.org_id, b.id, v.supplier, k.id, po.id, v.heading, v.descr, coalesce(po.amount, v.amount + b.i * 15), current_date - v.days, 'Paid', now() - make_interval(days => v.days - 2), current_date - v.days + 10,
       upper(left(regexp_replace(v.supplier, '[^A-Za-z]', '', 'g'), 3)) || '-' || (2600 + b.i * 97 + v.k * 13)::text, now() - make_interval(days => v.days)
from b cross join v
left join public.contractors k on k.name = v.supplier and k.org_id = b.org_id
left join public.purchase_orders po on po.building_id = b.id and po.scope = v.po_scope
where not exists (select 1 from public.invoices x where x.building_id = b.id and x.description = v.descr);
alter table public.invoices enable trigger user;
alter table public.purchase_orders enable trigger user;

-- V14.1: buildings insurance policies, held as contracts with the insurer and linked to the renewal in compliance (fictional)
insert into public.contractors (org_id, name, trade, email, phone, insurance_expiry) values
 ('00000000-0000-0000-0000-00000000a001','Aviva Insurance','Insurance','commercial@aviva.example','0800 015 1498', null)
on conflict do nothing;
insert into public.contracts (org_id, building_id, contractor_id, service, ref, heading, start_date, end_date, renewal, notice_days, annual_value, contact_name, contact_phone, contact_email, notes)
select b.org_id, b.id, k.id, 'Buildings insurance policy', 'AV-' || (480100 + (right(b.id::text,1))::int * 731)::text, 'Insurance',
       coalesce(cp.due, current_date + 120) - 365, coalesce(cp.due, current_date + 120), 'Fixed term', 60, round(b.units_count * 310 * (1 + (right(b.id::text,1))::int * 0.03)),
       'Hollis Broking, Sam Carter', '020 7946 0190', 'renewals@hollisbroking.example', 'Placed through Hollis Broking. Reinstatement value checked at last renewal.'
from public.buildings b join public.contractors k on k.org_id = b.org_id and k.name = 'Aviva Insurance'
left join public.compliance cp on cp.building_id = b.id and cp.item = 'Buildings insurance renewal'
where b.org_id = '00000000-0000-0000-0000-00000000a001' and not exists (select 1 from public.contracts x where x.building_id = b.id and x.service = 'Buildings insurance policy');
update public.compliance cp set contract_id = ct.id from public.contracts ct
where ct.building_id = cp.building_id and cp.item = 'Buildings insurance renewal' and ct.service = 'Buildings insurance policy' and cp.contract_id is null;

-- V14.1: a few invoices waiting for a decision, so Approvals has work in it (fictional)
alter table public.invoices disable trigger user;
with b as (select id, org_id, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     a(k, supplier, heading, descr, amount, days, big) as (values
  (0, 'Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, December', 1200, 3, false),
  (1, 'ClearFlow Drainage', 'Repairs and maintenance', 'Gully clearance after the storm', 465, 2, false),
  (2, 'Northway Lifts', 'Lifts', 'Lift car door replacement, both doors', 7850, 4, true))
insert into public.invoices (org_id, building_id, supplier, contractor_id, heading, description, amount, date, status, approver_id, inv_no, created_at)
select b.org_id, b.id, a.supplier, k.id, a.heading, a.descr, a.amount + b.i * 20, current_date - a.days, 'Awaiting approval',
       case when a.big then (select id from public.profiles where role = 'ceo' and org_id = b.org_id limit 1) end,
       upper(left(regexp_replace(a.supplier, '[^A-Za-z]', '', 'g'), 3)) || '-' || (3100 + b.i * 41 + a.k * 7)::text, now() - make_interval(days => a.days)
from b cross join a left join public.contractors k on k.name = a.supplier and k.org_id = b.org_id
where (not a.big or b.i = 0) and not exists (select 1 from public.invoices x where x.building_id = b.id and x.description = a.descr);
alter table public.invoices enable trigger user;

-- V14.3: contractor records: contact, cover, health and safety, certificates and workers (all fictional)
update public.contractors c set
  details = jsonb_build_object('contact', d.contact, 'address', d.addr, 'areas', d.areas,
    'ins', jsonb_build_object('insurer', d.insurer, 'policy', d.policy, 'pl_cover', d.pl, 'pl_expiry', c.insurance_expiry, 'el_cover', 10000000, 'el_expiry', current_date + d.el),
    'hs', jsonb_build_object('policy_date', current_date - 150, 'rams', true, 'method', true, 'training', 'CSCS cards for all site staff', 'audit', current_date - 80, 'accidents', 'None in the last 12 months'),
    'certs', d.certs),
  workers = d.workers
from (values
  ('Northway Lifts', 'Ravi Shah', 'Unit 4, Brent Trade Park, London NW10 7QA', 'North and West London, Hertfordshire', 'Aviva', 'PL 40210', 10000000, 90,
    '[{"name":"LEIA member","number":"LEIA 2231"},{"name":"CHAS accreditation","number":"CHAS 88123"}]'::jsonb,
    '[{"name":"Ravi Shah","role":"Lead engineer","phone":"07700 900101","card":"CSCS 4410221"},{"name":"Jon Pike","role":"Lift engineer","phone":"07700 900102","card":"CSCS 4410998"}]'::jsonb),
  ('Sentinel Fire', 'Mia Clarke', '22 Station Approach, Harrow HA1 2RT', 'All London boroughs', 'Hiscox', 'PL 40247', 5000000, 150,
    '[{"name":"BAFE SP203-1","number":"BAFE 55120"},{"name":"SafeContractor","number":"SC 77812"}]'::jsonb,
    '[{"name":"Mia Clarke","role":"Fire engineer","phone":"07700 900201","card":"CSCS 5520110"}]'::jsonb),
  ('ClearFlow Drainage', 'Tom Price', '9 Riverside Works, Enfield EN3 7PP', 'London and the Home Counties', 'AXA', 'PL 40284', 10000000, 210,
    '[{"name":"Constructionline Gold","number":"CL 66091"}]'::jsonb,
    '[{"name":"Tom Price","role":"Drainage engineer","phone":"07700 900301","card":"CSCS 6631002"}]'::jsonb),
  ('Brightside Cleaning', 'Grace Owusu', '41 High Street, Wembley HA9 8DQ', 'Harrow, Brent, Barnet, Ealing', 'Zurich', 'PL 40321', 5000000, 270,
    '[{"name":"CHAS accreditation","number":"CHAS 90217"}]'::jsonb,
    '[{"name":"Grace Owusu","role":"Supervisor","phone":"07700 900401","card":""},{"name":"Ana Silva","role":"Cleaner","phone":"07700 900402","card":""}]'::jsonb),
  ('Secure Access Ltd', 'Dan Hughes', '3 Mercury Park, Watford WD18 8PH', 'North London and Hertfordshire', 'QBE', 'PL 40358', 10000000, 330,
    '[{"name":"NSI Gold","number":"NSI 4471"}]'::jsonb,
    '[{"name":"Dan Hughes","role":"Security engineer","phone":"07700 900501","card":"CSCS 7712003"}]'::jsonb)
) d(name, contact, addr, areas, insurer, policy, pl, el, certs, workers)
where c.name = d.name and c.details = '{}'::jsonb;

-- V14.4: one schedule per building to start with, every current line on it, and an equal share for every flat (fictional)
insert into public.schedules (org_id, building_id, no, name)
select b.org_id, b.id, 1, 'Building' from public.buildings b
where not exists (select 1 from public.schedules s where s.building_id = b.id);
update public.budget_lines l set schedule_id = s.id
  from public.schedules s where s.building_id = l.building_id and s.no = 1 and l.schedule_id is null and l.year_end = public.year_end_of(current_date);
insert into public.apportionments (org_id, building_id, unit_id, schedule_id, pct)
select u.org_id, u.building_id, u.id, s.id, round(100.0 / count(*) over (partition by u.building_id), 6)
  from public.units u join public.schedules s on s.building_id = u.building_id and s.no = 1
on conflict do nothing;

-- V21: the invoices above are part of each heading's spend, so only the rest of it is spend brought over.
with x as (
  select public.budget_line_for(i.building_id, public.year_end_for(i.building_id, i.date), p.heading, p.schedule) id, sum(p.amount) s
    from public.invoices i, lateral public.invoice_parts(i) p where i.status in ('Approved', 'Paid') and i.fund = 'SC' group by 1)
update public.budget_lines l set brought = l.actual - x.s from x where x.id = l.id;
