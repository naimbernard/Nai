-- JFM V14 setup, part 33 of 36. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 33 of 36 done
begin;

/* JFM confirms the visit (or asks for another time). */
create or replace function public.quote_visit_reply(q uuid, ok boolean, msg text) returns void language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; bn text;
begin
  select * into x from public.quotes where id = q;
  select * into r from public.quote_requests where id = x.request_id;
  if x.id is null or not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if x.visit_at is null then raise exception 'No visit has been proposed.'; end if;
  select name into bn from public.buildings where id = r.building_id;
  if ok then
    update public.quotes set visit_ok = true where id = q;
    perform public.cx_tell_con(x.contractor_id, format('Visit confirmed: %s, %s, for %s (%s)%s', bn, to_char(x.visit_at at time zone 'Europe/London', 'Dy DD Mon, HH24:MI'), r.title, r.ref, coalesce('. ' || nullif(trim(msg), ''), '')), false);
  else
    if length(trim(coalesce(msg, ''))) < 3 then raise exception 'Say what time would suit instead.'; end if;
    update public.quotes set visit_at = null, visit_ok = false where id = q;
    perform public.cx_tell_con(x.contractor_id, format('Please propose another visit time for %s at %s (%s): %s', r.title, bn, r.ref, left(trim(msg), 200)), false);
  end if;
end $$;

grant execute on function public.cx_quote_submit(uuid, numeric, jsonb, text, date, date, text, text, text), public.cx_quote_visit(uuid, timestamptz, text), public.quote_visit_reply(uuid, boolean, text) to authenticated;

-- ===== 20261221000034_notification_spots.sql =====
/* V19.5: accepting a quote moves its work on (or creates the work), and
   tapping a notification takes you to the exact item and highlights it.
   Notifications about a quote request (Q1001) or a resident report (BR1001) now link to the right tab with the item's
   id (?tab=quotes&spot=... or ?tab=reports&spot=...). Done in one place, as the notification is saved, and applied to
   the notifications already there. */

create or replace function public.notification_spot(o uuid, lnk text, msg text) returns text language plpgsql stable security definer set search_path = public as $$
declare b text; rf text; xid uuid;
begin
  if lnk is null or lnk not like '/buildings/%' or lnk like '%spot=%' then return lnk; end if;
  b := split_part(split_part(substr(lnk, 12), '?', 1), '/', 1);
  rf := substring(msg from '\((Q[0-9]+)\)');
  if rf is not null then
    select r.id into xid from public.quote_requests r where r.ref = rf and r.building_id::text = b limit 1;
    if xid is not null then return '/buildings/' || b || '?tab=quotes&spot=' || xid; end if;
  end if;
  rf := coalesce(substring(msg from '\((BR[0-9]+)\)'), substring(msg from 'report (BR[0-9]+)'));
  if rf is not null then
    select x.id into xid from public.resident_reports x where x.ref = rf and x.org_id = o and x.building_id::text = b limit 1;
    if xid is not null then return '/buildings/' || b || '?tab=reports&spot=' || xid; end if;
  end if;
  return lnk;
end $$;

create or replace function public.notification_spot_set() returns trigger language plpgsql as $$
begin
  new.link := public.notification_spot(new.org_id, new.link, new.body);
  return new;
end $$;

drop trigger if exists notification_spot on public.notifications;

create trigger notification_spot before insert on public.notifications for each row execute function public.notification_spot_set();

/* Quote notifications that linked to the building's front page, and those already sent. */
update public.notifications set link = '/buildings/' || split_part(substr(link, 12), '?', 1) || '?tab=quotes'
 where link like '/buildings/%' and link not like '%?%' and body ~ '\(Q[0-9]+\)';

update public.notifications set link = public.notification_spot(org_id, link, body)
 where link like '/buildings/%' and link not like '%spot=%' and (body ~ '\(Q[0-9]+\)' or body ~ 'BR[0-9]+');

/* A new report alerts the team before the report row exists, so point those alerts at it once it does. */
create or replace function public.resident_report_spot() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.notifications set link = '/buildings/' || new.building_id || '?tab=reports&spot=' || new.id
   where link = '/buildings/' || new.building_id || '?tab=reports' and body like '%(' || new.ref || ')%' and created_at > now() - interval '1 minute';
  return null;
end $$;

drop trigger if exists resident_report_spot on public.resident_reports;

create trigger resident_report_spot after insert on public.resident_reports for each row execute function public.resident_report_spot();

/* Accepting a quote moves the work on and notes it on the work. */
create or replace function public.quote_accept(q uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; p public.purchase_orders; cn text; bn text; y record; tid uuid; made boolean := false;
begin
  select * into x from public.quotes where id = q for update;
  if x.id is null then raise exception 'Quote not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id for update;
  if not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can accept a quote.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if x.status <> 'Submitted' then raise exception 'Only a quote that has been sent can be accepted.'; end if;
  if x.valid_until is not null and x.valid_until < current_date then raise exception 'This quote expired on %. Ask the contractor to send it again.', to_char(x.valid_until, 'FMDD FMMonth YYYY'); end if;
  select name into cn from public.contractors where id = x.contractor_id;
  select name into bn from public.buildings where id = r.building_id;
  /* V19.5: every accepted quote has a work. Use the one the request was for, or create one. */
  tid := r.task_id;
  if tid is null or not exists (select 1 from public.tasks where id = tid) then
    insert into public.tasks (org_id, building_id, title, category, priority, due, visibility, owner_id, internal_note)
    values (r.org_id, r.building_id, left(r.title, 200), 'Maintenance', 'Medium', r.needed_by, 'Internal', auth.uid(), left('From quote request ' || r.ref || ': ' || r.scope, 500))
    returning id into tid;
    update public.quote_requests set task_id = tid where id = r.id; r.task_id := tid; made := true;
  end if;
  insert into public.purchase_orders (org_id, building_id, task_id, contractor_id, scope, heading, schedule, amount, needed_by, lines, quote_ref)
  values (r.org_id, r.building_id, r.task_id, x.contractor_id, left(r.title || ': ' || r.scope, 500), r.heading, r.schedule, x.amount, r.needed_by,
          case when jsonb_array_length(x.lines) > 0 then x.lines else jsonb_build_array(jsonb_build_object('d', r.title, 'qty', 1, 'price', x.amount)) end, left(r.ref, 40))
  returning * into p;
  update public.quotes set status = 'Accepted', decided_at = now() where id = q;
  for y in select * from public.quotes where request_id = r.id and id <> q and status in ('Invited', 'Submitted') loop
    update public.quotes set status = 'Not chosen', decided_at = now() where id = y.id;
    perform public.cx_tell_con(y.contractor_id, format('Thank you for quoting for %s at %s (%s). JFM chose another quote this time.', r.title, bn, r.ref), false);
  end loop;
  update public.quote_requests set status = 'Awarded', po_id = p.id, closed_at = now() where id = r.id;
  /* The work moves on, as when a works order is raised by hand: issued means Underway, waiting for approval means Arranging. */
  update public.tasks set stage = greatest(stage, case when p.status = 'Issued' then 3 else 2 end), updated_at = now() where id = tid and stage < 4;
  insert into public.task_notes (task_id, body) values (tid, left(format('Quote %s accepted: %s, %s + VAT. Works order %s %s.', r.ref, cn, to_char(x.amount, 'FM£999,999,990.00'), p.ref, case when p.status = 'Issued' then 'issued' else 'waiting for approval' end), 140));
  if p.status = 'Awaiting approval' then
    perform public.cx_tell_con(x.contractor_id, format('Your quote for %s (%s) was chosen. The works order follows once it is approved.', r.title, r.ref), false);
  end if;  -- an issued order tells the contractor itself
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'quote_requests', r.id, 'update', auth.uid(), null, jsonb_build_object('summary', format('Accepted %s''s quote for %s (%s), %s + VAT: works order %s %s', cn, r.title, r.ref, to_char(x.amount, 'FM£999,999,990.00'), p.ref, lower(p.status))));
  return jsonb_build_object('po', to_jsonb(p), 'request', r.id, 'task', tid, 'made_work', made);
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

commit;
select 'Part 33 of 36 done' as result;
-- END OF PART 33 OF 36
