-- JFM V14 setup, part 34 of 37. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 34 of 37 done
begin;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('v19-notice-files', 'v19-notice-files', false) on conflict (id) do nothing;
    execute $p$drop policy if exists nf_up on storage.objects$p$;
    execute $p$create policy nf_up on storage.objects for insert to authenticated with check (bucket_id = 'v19-notice-files' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$drop policy if exists nf_read on storage.objects$p$;
    execute $p$create policy nf_read on storage.objects for select to authenticated using (bucket_id = 'v19-notice-files' and (
      (public.is_staff() and public.can_see_building(((storage.foldername(name))[1])::uuid))
      or exists (select 1 from public.notices n where n.files @> jsonb_build_array(jsonb_build_object('path', name)))))$p$;
  end if;
end $$;

-- ===== 20261221000036_maintenance_wording.sql =====
/* V19.8: residents raise a maintenance issue, not a complaint. Only the wording changes: the alert to the building
   lead says "New maintenance issue at", the resident is told "Your maintenance issue ... is now", and a new one starts
   with "Maintenance issue raised". Earlier issues keep the words they were sent with. */
create or replace function public.complaint_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare me record; lead uuid; who text;
begin
  select * into me from public.profiles where id = auth.uid();
  who := coalesce(me.short_name || coalesce(' (' || me.title || ')', ''), 'JFM');
  if tg_op = 'INSERT' then
    new.org_id := coalesce(new.org_id, me.org_id); new.unit_id := coalesce(new.unit_id, me.unit_id);
    new.status := 'Received'; new.response := null; new.task_id := null;
    new.history := jsonb_build_array(jsonb_build_object('at', now(), 'status', 'Received', 'note', 'Maintenance issue raised', 'by', coalesce(me.short_name, 'Resident')));
    new.created_at := now(); new.updated_at := now();
    select lead_id into lead from public.buildings where id = new.building_id;
    if lead is not null then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, lead, 'New maintenance issue at ' || (select name from public.buildings where id = new.building_id) || ': ' || new.subject, false);
    end if;
    return new;
  end if;
  -- Residents cannot change an issue after raising it; staff cannot change what the resident wrote.
  if new.subject <> old.subject or new.details <> old.details or new.raised_by <> old.raised_by or new.building_id <> old.building_id then
    raise exception 'What the resident wrote cannot be changed.';
  end if;
  if new.status in ('Resolved','Closed') and new.status <> old.status and coalesce(trim(new.response), '') = '' then
    raise exception 'Say what was done before marking it %.', lower(new.status);
  end if;
  if new.status is distinct from old.status or new.response is distinct from old.response or new.task_id is distinct from old.task_id then
    new.history := old.history || jsonb_build_array(jsonb_build_object('at', now(), 'status', new.status,
      'note', coalesce(nullif(trim(new.response), ''), case when new.task_id is distinct from old.task_id and new.task_id is not null then 'Linked to a work' else 'Status changed' end), 'by', who));
    new.updated_at := now();
    if new.raised_by <> auth.uid() then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, new.raised_by, 'Your maintenance issue "' || new.subject || '" is now ' || lower(new.status) || coalesce(': ' || nullif(trim(new.response), ''), ''), false);
    end if;
  end if;
  return new;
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

commit;
select 'Part 34 of 37 done' as result;
-- END OF PART 34 OF 37
