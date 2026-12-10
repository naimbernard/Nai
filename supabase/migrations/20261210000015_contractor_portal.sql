-- V14.3: contractor records for JFM staff and the contractor's own account.
-- Staff keep each contractor's details, insurance, health and safety, certificates and workers, and message them.
-- A contractor signs in to see only their own works orders, post progress, upload their invoice (which closes the order
-- and goes to Invoice approvals), keep their workers list and message JFM. They never see any other contractor or building data.
-- Works orders also carry a service charge schedule.

alter table public.profiles add column if not exists contractor_id uuid references public.contractors (id);
alter table public.contractors add column if not exists details jsonb not null default '{}'::jsonb;
alter table public.contractors add column if not exists workers jsonb not null default '[]'::jsonb;
alter table public.purchase_orders add column if not exists schedule text check (schedule is null or length(schedule) <= 60);
alter table public.purchase_orders add column if not exists cx_sent timestamptz;
alter table public.purchase_orders add column if not exists cx_status text;
alter table public.purchase_orders add column if not exists cx_pct int check (cx_pct is null or cx_pct between 0 and 100);
alter table public.purchase_orders add column if not exists cx_updates jsonb not null default '[]'::jsonb;
alter table public.purchase_orders add column if not exists cx_closed timestamptz;
alter table public.invoices add column if not exists file_name text;
alter table public.invoices add column if not exists file_path text;
alter table public.invoices add column if not exists from_contractor boolean not null default false;

create table if not exists public.cx_msgs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  contractor_id uuid not null references public.contractors (id) on delete cascade,
  from_id uuid references public.profiles (id),
  from_name text not null,
  side text not null check (side in ('jfm','contractor')),
  body text not null check (length(body) between 1 and 2000),
  at timestamptz not null default now()
);
create index if not exists cx_msgs_con_idx on public.cx_msgs (contractor_id, at);
alter table public.cx_msgs enable row level security;

-- Contractors are not staff, and see no building.
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select role::text not in ('leaseholder','tenant','contractor') from public.profiles where id = auth.uid()), false) $$;
create or replace function public.my_contractor() returns uuid language sql stable security definer set search_path = public as
$$ select contractor_id from public.profiles where id = auth.uid() and role::text = 'contractor' $$;

drop policy if exists contractors_self on public.contractors;
create policy contractors_self on public.contractors for select to authenticated using (id = public.my_contractor());
drop policy if exists po_contractor on public.purchase_orders;
create policy po_contractor on public.purchase_orders for select to authenticated using (contractor_id = public.my_contractor() and (cx_sent is not null or status in ('Issued','Invoiced')));
drop policy if exists invoices_contractor on public.invoices;
create policy invoices_contractor on public.invoices for select to authenticated using (contractor_id = public.my_contractor() and from_contractor);
drop policy if exists cx_msgs_read on public.cx_msgs;
create policy cx_msgs_read on public.cx_msgs for select to authenticated using ((public.is_staff() and org_id = public.my_org()) or contractor_id = public.my_contractor());
grant select on public.cx_msgs to authenticated;

-- Issuing an order shows it in the contractor's account straight away and tells them.
create or replace function public.cx_on_issue() returns trigger language plpgsql security definer set search_path = public as $$
declare b text;
begin
  if new.status = 'Issued' and new.cx_sent is null and not new.retro then
    new.cx_sent := now(); new.cx_status := coalesce(new.cx_status, 'New');
    new.cx_updates := coalesce(new.cx_updates, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'by', 'JFM', 'status', 'New', 'note', 'Works order issued to you'));
    select name into b from public.buildings where id = new.building_id;
    insert into public.notifications (org_id, to_id, body)
      select p.org_id, p.id, format('New works order %s at %s: %s. %s + VAT%s.', new.ref, coalesce(b, 'a building'), new.scope, to_char(new.amount, 'FM£999,999,990.00'),
        case when new.needed_by is not null then ', needed by ' || to_char(new.needed_by, 'FMDD Mon YYYY') else '' end)
        from public.profiles p where p.contractor_id = new.contractor_id and p.role::text = 'contractor';
  end if;
  return new;
end $$;
drop trigger if exists zz_cx_on_issue on public.purchase_orders;
create trigger zz_cx_on_issue before insert or update on public.purchase_orders for each row execute function public.cx_on_issue();

-- Tell JFM: the building lead, staff on the building, the CEO and senior managers.
create or replace function public.cx_tell_staff(b uuid, msg text) returns void language sql security definer set search_path = public as $$
  insert into public.notifications (org_id, to_id, body)
  select distinct p.org_id, p.id, msg from public.profiles p
   where p.org_id = public.my_org() and p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
     and (p.role::text in ('ceo','senior') or p.id = (select lead_id from public.buildings where id = b)
          or p.id in (select profile_id from public.building_staff where building_id = b)) $$;

/* The contractor's own account in one read. */
create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) from public.contractors x where x.id = c),
    'me', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, '')) order by o.created_at desc)
       from public.purchase_orders o join public.buildings b on b.id = o.building_id where o.contractor_id = c and (o.cx_sent is not null or o.status in ('Issued','Invoiced'))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(v)) from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 30) n), '[]'::jsonb));
end $$;

create or replace function public.cx_seen() returns void language sql security definer set search_path = public as $$
  update public.notifications set read_at = now() where to_id = auth.uid() and read_at is null $$;

create or replace function public.cx_progress(po uuid, st text, note text, pct int) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); o public.purchase_orders; cn text; me text;
begin
  select * into o from public.purchase_orders where id = po and contractor_id = c;
  if not found then raise exception 'Works order not found.'; end if;
  if o.status <> 'Issued' then raise exception 'This works order is closed.'; end if;
  if st not in ('Accepted','Scheduled','On site','In progress','Waiting for parts','Completed') then raise exception 'Choose a status.'; end if;
  select name into cn from public.contractors where id = c; select short_name into me from public.profiles where id = auth.uid();
  update public.purchase_orders set cx_status = st, cx_pct = greatest(0, least(100, coalesce(pct, 0))),
    cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', me || ', ' || cn, 'status', st, 'note', left(trim(coalesce(note, '')), 500), 'pct', greatest(0, least(100, coalesce(pct, 0)))))
   where id = po returning * into o;
  perform public.cx_tell_staff(o.building_id, format('%s updated works order %s: %s%s', cn, o.ref, st, case when coalesce(trim(note), '') <> '' then ' · ' || left(trim(note), 80) else '' end));
  return to_jsonb(o);
end $$;

-- The contractor's invoice: always against their own open order, closes the order, and waits in Invoice approvals.
create or replace function public.cx_invoice(po uuid, no text, d date, amt numeric, note text, fname text, fpath text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); o public.purchase_orders; cn text; me text; v public.invoices; ceo uuid;
begin
  select * into o from public.purchase_orders where id = po and contractor_id = c;
  if not found then raise exception 'Works order not found.'; end if;
  if o.status <> 'Issued' then raise exception 'This works order is closed.'; end if;
  if coalesce(trim(no), '') = '' then raise exception 'Enter your invoice number.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter the invoice amount.'; end if;
  if d is null or d > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
  if coalesce(trim(fname), '') = '' then raise exception 'Attach the invoice as a PDF.'; end if;
  select name into cn from public.contractors where id = c; select short_name into me from public.profiles where id = auth.uid();
  select id into ceo from public.profiles where org_id = o.org_id and role = 'ceo' limit 1;
  insert into public.invoices (org_id, building_id, supplier, contractor_id, po_id, heading, splits, description, amount, date, inv_no, approver_id, file_name, file_path, from_contractor)
  values (o.org_id, o.building_id, cn, c, o.id, o.heading,
    case when o.schedule is not null then jsonb_build_array(jsonb_build_object('heading', o.heading, 'schedule', o.schedule, 'amount', round(amt, 2))) end,
    coalesce(nullif(left(trim(coalesce(note, '')), 200), ''), 'Uploaded by ' || cn || ' from their contractor account'), round(amt, 2), d, trim(no),
    case when amt > public.approval_limit() then ceo end, trim(fname), fpath, true)
  returning * into v;
  update public.purchase_orders set status = 'Invoiced', cx_status = 'Completed', cx_pct = 100, cx_closed = now(),
    cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', me || ', ' || cn, 'status', 'Completed', 'note', 'Job complete. Invoice ' || trim(no) || ' uploaded, works order closed.', 'pct', 100))
   where id = po;
  perform public.cx_tell_staff(o.building_id, format('%s finished works order %s and uploaded invoice %s. It is waiting in Invoice approvals.', cn, o.ref, trim(no)));
  return to_jsonb(v);
end $$;

create or replace function public.cx_msg(body text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); cn text; me text; m public.cx_msgs;
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  if coalesce(trim(body), '') = '' then raise exception 'Write a message.'; end if;
  select name into cn from public.contractors where id = c; select short_name into me from public.profiles where id = auth.uid();
  insert into public.cx_msgs (org_id, contractor_id, from_id, from_name, side, body) values (public.my_org(), c, auth.uid(), me || ', ' || cn, 'contractor', left(trim(body), 2000)) returning * into m;
  perform public.cx_tell_staff(null, format('Message from %s: %s', cn, left(trim(body), 90)));
  return to_jsonb(m);
end $$;

create or replace function public.cx_staff_msg(cid uuid, body text) returns jsonb language plpgsql security definer set search_path = public as $$
declare me text; m public.cx_msgs;
begin
  if not public.is_staff() then raise exception 'Only JFM staff can do this.'; end if;
  if not exists (select 1 from public.contractors where id = cid and org_id = public.my_org()) then raise exception 'Contractor not found.'; end if;
  if coalesce(trim(body), '') = '' then raise exception 'Write a message.'; end if;
  select short_name into me from public.profiles where id = auth.uid();
  insert into public.cx_msgs (org_id, contractor_id, from_id, from_name, side, body) values (public.my_org(), cid, auth.uid(), me || ' (JFM)', 'jfm', left(trim(body), 2000)) returning * into m;
  insert into public.notifications (org_id, to_id, body) select org_id, id, format('Message from %s at JFM: %s', me, left(trim(body), 90)) from public.profiles where contractor_id = cid and role::text = 'contractor';
  return to_jsonb(m);
end $$;

create or replace function public.cx_workers(list jsonb, contact jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); r public.contractors;
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  update public.contractors set
    workers = coalesce((select jsonb_agg(jsonb_build_object('name', left(trim(w->>'name'), 80), 'role', left(trim(coalesce(w->>'role', '')), 60), 'phone', left(trim(coalesce(w->>'phone', '')), 30),
      'card', left(trim(coalesce(w->>'card', '')), 40), 'card_expiry', nullif(w->>'card_expiry', ''))) from jsonb_array_elements(coalesce(list, '[]'::jsonb)) w where coalesce(trim(w->>'name'), '') <> ''), '[]'::jsonb),
    phone = case when contact ? 'phone' then left(trim(contact->>'phone'), 30) else phone end,
    email = case when contact ? 'email' then left(trim(contact->>'email'), 120) else email end,
    details = case when contact ? 'contact' then details || jsonb_build_object('contact', left(trim(contact->>'contact'), 80)) else details end
   where id = c returning * into r;
  return to_jsonb(r);
end $$;

/* Everything about contractors for JFM staff in one read. Usernames are the sign in names. */
create or replace function public.cx_all() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Only JFM staff can do this.'; end if;
  return jsonb_build_object(
    'cons', coalesce((select jsonb_agg(to_jsonb(c) order by c.name) from public.contractors c where c.org_id = public.my_org()), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(to_jsonb(p)) from public.profiles p where p.org_id = public.my_org() and p.role::text = 'contractor'), '[]'::jsonb),
    'logins', coalesce((select jsonb_agg(jsonb_build_array(split_part(coalesce(p.email, ''), '@', 1), p.id)) from public.profiles p where p.org_id = public.my_org() and p.role::text = 'contractor'), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name)) from public.purchase_orders o join public.buildings b on b.id = o.building_id where public.can_see_building(o.building_id)), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(v)) from public.invoices v where v.contractor_id is not null and public.can_see_building(v.building_id)), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.org_id = public.my_org()), '[]'::jsonb));
end $$;

grant execute on function public.my_contractor(), public.cx_portal(), public.cx_seen(), public.cx_progress(uuid, text, text, int), public.cx_invoice(uuid, text, date, numeric, text, text, text),
  public.cx_msg(text), public.cx_staff_msg(uuid, text), public.cx_workers(jsonb, jsonb), public.cx_all() to authenticated;
revoke execute on function public.cx_tell_staff(uuid, text) from public, anon, authenticated;

do $$ begin
  execute 'drop trigger if exists fill_org on public.cx_msgs';
  execute 'create trigger fill_org before insert on public.cx_msgs for each row execute function public.fill_org()';
  begin alter publication supabase_realtime add table public.cx_msgs; exception when others then null; end;
end $$;

-- Contractors upload their invoice PDF to their own folder; staff can read them.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('v14-contractor-invoices', 'v14-contractor-invoices', false) on conflict (id) do nothing;
    execute $p$drop policy if exists cx_inv_upload on storage.objects$p$;
    execute $p$create policy cx_inv_upload on storage.objects for insert to authenticated with check (bucket_id = 'v14-contractor-invoices' and (storage.foldername(name))[1] = public.my_contractor()::text)$p$;
    execute $p$drop policy if exists cx_inv_read on storage.objects$p$;
    execute $p$create policy cx_inv_read on storage.objects for select to authenticated using (bucket_id = 'v14-contractor-invoices' and (public.is_staff() or (storage.foldername(name))[1] = public.my_contractor()::text))$p$;
  end if;
end $$;
