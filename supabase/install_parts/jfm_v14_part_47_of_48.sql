-- JFM V14 setup, part 47 of 48. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 47 of 48 done
begin;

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

commit;
select 'Part 47 of 48 done' as result;
-- END OF PART 47 OF 48
