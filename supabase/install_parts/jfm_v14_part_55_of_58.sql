-- JFM V14 setup, part 55 of 58. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 55 of 58 done
begin;

-- A quote's comment shows in the alert to JFM.
create or replace function public.cx_quote_submit(q uuid, amt numeric, items jsonb, msg text, valid date, start_on date, fname text, fpath text, takes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; tot numeric; cn text; again boolean;
begin
  select * into x from public.quotes where id = q and contractor_id = public.my_contractor() for update;
  if x.id is null then raise exception 'Quote request not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if x.status not in ('Invited', 'Submitted', 'Declined') then raise exception 'JFM has already decided on this quote.'; end if;
  tot := public.quote_lines_ok(coalesce(items, '[]'::jsonb));
  tot := coalesce(tot, round(amt, 2));
  if coalesce(tot, 0) <= 0 then raise exception 'Enter your price.'; end if;
  if valid is not null and valid < current_date then raise exception 'The quote cannot already have expired.'; end if;
  if fpath is not null and split_part(fpath, '/', 1) <> public.my_contractor()::text then raise exception 'Upload the quote first.'; end if;
  again := x.status = 'Submitted';
  update public.quotes set status = 'Submitted', amount = tot, lines = coalesce(items, '[]'::jsonb), note = nullif(left(trim(coalesce(msg, '')), 1000), ''), valid_until = valid, start_by = start_on, duration = nullif(left(trim(coalesce(takes, '')), 60), ''),
    file_name = coalesce(nullif(trim(fname), ''), file_name), file_path = coalesce(fpath, file_path), reason = null, submitted_at = now() where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s %s quote for %s (%s): %s + VAT%s%s%s%s', cn, case when again then 'sent an updated' else 'sent a' end, r.title, r.ref, to_char(tot, 'FM£999,999,990.00'), case when r.kind = 'Contract' then ' a year' else '' end, coalesce(', can start ' || to_char(start_on, 'DD Mon'), ''), coalesce(', takes ' || nullif(trim(takes), ''), ''), coalesce('. "' || left(nullif(trim(coalesce(msg, '')), ''), 120) || '"', '')), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

-- Who may run each function, set again now that there are new ones.
do $$ declare f record; auth_ boolean; srv boolean; has_srv boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  for f in select p.oid, p.oid::regprocedure sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and pg_has_role(current_user, p.proowner, 'usage')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    auth_ := has_function_privilege('authenticated', f.oid, 'execute');
    srv := has_srv and has_function_privilege('service_role', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.sig);
    if auth_ then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if srv then execute format('grant execute on function %s to service_role', f.sig); end if;
    if f.proname = 'privacy_public' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;

-- ===== seed.sql =====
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

commit;
select 'Part 55 of 58 done' as result;
-- END OF PART 55 OF 58
