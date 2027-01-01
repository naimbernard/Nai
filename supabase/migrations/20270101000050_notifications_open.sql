-- V23.3: tapping a notification always opens the exact thing it is about.
-- Worked out in one place as each notification is saved, from the references in its words, and applied to the ones already sent.
create index if not exists po_org_ref_idx on public.purchase_orders (org_id, ref);
create index if not exists invoices_org_no_idx on public.invoices (org_id, lower(trim(inv_no)));

create or replace function public.notification_go(o uuid, who uuid, lnk text, msg text) returns text language plpgsql stable security definer set search_path = public as $$
declare l text; r text; home uuid; b uuid; bn text; rf text; x uuid; y uuid; st text; con uuid; amt text;
begin
  l := public.notification_spot(o, lnk, msg);
  select role::text, building_id into r, home from public.profiles where id = who;
  if r is null then return l; end if;
  if r = 'contractor' then return coalesce(l, '/contractor'); end if;
  if l like '%spot=%' or l like '/settings%' or l like '/setup%' or l like '/rmc%' then return l; end if;

  if r in ('leaseholder', 'tenant') then
    if msg like 'Your maintenance issue "%' then
      select c.id, c.building_id into x, b from public.complaints c where c.raised_by = who and starts_with(msg, 'Your maintenance issue "' || c.subject || '"') order by c.created_at desc limit 1;
      if x is not null then return '/buildings/' || b || '?tab=board&spot=' || x; end if;
    end if;
    if l like '/buildings/%tab=board' and home is not null then
      select p.id into x from public.polls p where p.building_id = home and position(p.question in msg) > 0 order by p.created_at desc limit 1;
      if x is not null then return '/buildings/' || home || '?tab=board&spot=' || x; end if;
    end if;
    if l is null and home is not null then return '/buildings/' || home || case when msg like 'A credit of %' then '?tab=accounts' else '' end; end if;
    return l;
  end if;

  -- A message or a change from a contractor opens that contractor (checked first: their message may mention an order or invoice).
  if l is null or l = '/contractors' then
    select c.id into con from public.contractors c where c.org_id = o
       and (starts_with(msg, 'Message from ' || c.name || ': ') or starts_with(msg, c.name || ' updated their ') or starts_with(msg, c.name || ': ')) limit 1;
    if con is not null then return '/contractors?con=' || con || '&tab=' || case when msg like 'Message from %' then 'messages' when msg ~* 'insurance' then 'insurance' else 'certs' end; end if;
  end if;

  -- An order by its number, then an invoice by its number (with its supplier or its order, as two suppliers can use the same number).
  rf := substring(msg from 'order ([A-Za-z0-9/-]*[0-9])');
  if rf is not null then
    select p.id, p.building_id, p.status::text, p.contractor_id into y, b, st, con from public.purchase_orders p where p.org_id = o and p.ref = rf order by p.created_at desc limit 1;
  end if;
  rf := lower(trim(substring(msg || ' ' from '[Ii]nvoice (.+?)(?: for works order | from | \(|\. )')));
  if rf is not null then
    declare vb uuid; vs text; begin
      select v.id, v.building_id, v.status::text into x, vb, vs from public.invoices v
       where v.org_id = o and lower(trim(v.inv_no)) = rf and (v.po_id = y or position(lower(v.supplier) in lower(msg)) > 0) order by v.created_at desc limit 1;
      if x is not null then return case when vs = 'Awaiting approval' and msg not like 'Invoice % approved at %' then '/approvals?spot=' || x else '/buildings/' || vb || '?tab=accounts&spot=' || x end; end if;
    end;
  end if;
  if y is not null then
    if l = '/contractors' then return '/contractors?con=' || con || '&tab=orders&spot=' || y; end if;
    return case when st = 'Awaiting approval' then '/approvals?spot=' || y else '/buildings/' || b || '?tab=accounts&spot=' || y end;
  end if;

  rf := substring(msg from '\m((?:CN|RF|WO|PR)[0-9]+)\M');
  if rf is not null and l like '/buildings/%?tab=accounts' then
    select a.id into x from public.adjustments a where a.org_id = o and a.ref = rf; if x is not null then return l || '&spot=' || x; end if;
  elsif rf is not null and l like '/buildings/%?tab=client' then
    select a.id into x from public.payment_runs a where a.org_id = o and a.ref = rf; if x is not null then return l || '&spot=' || x; end if;
  end if;
  if l like '/buildings/%?tab=people' then return l || '&spot=dreq'; end if;
  if l is not null then return l; end if;

  -- Nothing but a building's name to go on.
  select q.id, q.name into b, bn from public.buildings q where q.org_id = o and position(q.name in msg) > 0 order by length(q.name) desc limit 1;
  if b is not null then
    select c.id into x from public.complaints c where c.building_id = b and msg = 'New maintenance issue at ' || bn || ': ' || c.subject order by c.created_at desc limit 1;
    if x is not null then return '/buildings/' || b || '?tab=board&spot=' || x; end if;
    amt := replace(substring(msg from '£([0-9,]+\.[0-9]{2}) from '), ',', '');
    if amt is not null then
      select v.id, v.status::text into x, st from public.invoices v where v.building_id = b and v.amount = amt::numeric and position(v.supplier in msg) > 0 order by v.created_at desc limit 1;
      if x is not null then return case when st = 'Awaiting approval' then '/approvals?spot=' || x else '/buildings/' || b || '?tab=accounts&spot=' || x end; end if;
    end if;
    if msg like '% took you off %' then return '/'; end if;
    return '/buildings/' || b || case when msg like 'Over budget%' or msg like 'Invoice %' then '?tab=accounts' when msg like 'New maintenance issue at %' then '?tab=board' else '' end;
  end if;
  return case when msg ~ 'took you off|handed you|handed your|added you to|You now have|access has ended' then '/' end;
exception when others then return lnk;   -- a notification is never lost because its link could not be worked out
end $$;

create or replace function public.notification_spot_set() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.task_id is null then new.link := public.notification_go(new.org_id, new.to_id, new.link, new.body); end if;   -- one about a work opens the work itself
  return new;
end $$;

revoke execute on function public.notification_go(uuid, uuid, text, text), public.notification_spot(uuid, text, text) from public, anon, authenticated;   -- only used as a notification is saved

-- The lead is told about a new maintenance issue just before it is saved, so point that alert at it once it is.
create or replace function public.complaint_spot() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.notifications n set link = '/buildings/' || new.building_id || '?tab=board&spot=' || new.id
   where n.org_id = new.org_id and n.created_at > now() - interval '1 minute' and n.body = 'New maintenance issue at ' || (select name from public.buildings where id = new.building_id) || ': ' || new.subject;
  return null;
end $$;
drop trigger if exists complaint_spot on public.complaints;
create trigger complaint_spot after insert on public.complaints for each row execute function public.complaint_spot();

-- Notifications already sent.
update public.notifications n set link = g.l from (select id, public.notification_go(org_id, to_id, link, body) l from public.notifications where task_id is null) g
 where g.id = n.id and g.l is distinct from n.link;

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
