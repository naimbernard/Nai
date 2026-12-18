-- JFM V17 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V16. The contractor account: decline with a reason, book visits, photos and sign off, invoice
-- status and payment, their own insurance and certificates, reminders and expiry warnings, alerts by email.
-- Safe to run again.
begin;
-- JFM Property Platform V17: the contractor account brought up to the standard of the rest of the platform.
-- Job flow: accept or decline with a reason, book the visit, update progress, finish with photos and a sign off, invoice,
-- then see the invoice approved and paid. JFM is told at every step; a declined job can be sent to another contractor.
-- Each open job shows the building's access, parking and site contacts. Contractors keep their own insurance and
-- certificates up to date, with warnings to them and to JFM before anything expires. A job not accepted within 24 hours
-- gets a reminder. Alerts reach the contractor in the app, on their phone when the app is closed, and by email.

alter table public.purchase_orders add column if not exists cx_visit timestamptz;
alter table public.purchase_orders add column if not exists cx_visit_note text;
alter table public.purchase_orders add column if not exists cx_declined text;
alter table public.purchase_orders add column if not exists cx_declined_at timestamptz;
alter table public.purchase_orders add column if not exists cx_photos jsonb not null default '[]'::jsonb;
alter table public.purchase_orders add column if not exists cx_signoff jsonb;
alter table public.purchase_orders add column if not exists cx_nudged_at timestamptz;
alter table public.notifications add column if not exists emailed_at timestamptz;

-- Telling JFM: the person who raised the order, the building lead, staff on the building, the CEO and senior managers.
create or replace function public.cx_tell(b uuid, po_by uuid, msg text, urg boolean, lnk text) returns void language sql security definer set search_path = public as $$
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select distinct p.org_id, p.id, msg, urg, lnk from public.profiles p
   where p.org_id = (select org_id from public.buildings where id = b) and p.role::text <> 'contractor'
     and p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
     and (p.role::text in ('ceo','senior') or p.id = po_by or p.id = (select lead_id from public.buildings where id = b)
          or p.id in (select profile_id from public.building_staff where building_id = b)) $$;
create or replace function public.cx_tell_con(cid uuid, msg text, urg boolean) returns void language sql security definer set search_path = public as $$
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select org_id, id, msg, urg, '/contractor' from public.profiles where contractor_id = cid and role::text = 'contractor' $$;
revoke execute on function public.cx_tell(uuid, uuid, text, boolean, text), public.cx_tell_con(uuid, text, boolean) from public, anon, authenticated;

/* An open order of mine, locked for the change. */
create or replace function public.cx_my_order(po uuid) returns public.purchase_orders language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders;
begin
  select * into o from public.purchase_orders where id = po and contractor_id = public.my_contractor() for update;
  if not found then raise exception 'Works order not found.'; end if;
  if o.status <> 'Issued' then raise exception 'This works order is closed.'; end if;
  if o.cx_status = 'Declined' then raise exception 'You declined this job. JFM will send it to someone else.'; end if;
  return o;
end $$;
revoke execute on function public.cx_my_order(uuid) from public, anon, authenticated;

create or replace function public.cx_who() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select short_name from public.profiles where id = auth.uid()), 'Contractor') || ', ' || coalesce((select name from public.contractors where id = public.my_contractor()), '') $$;

create or replace function public.cx_step(o public.purchase_orders, st text, note text, pct int) returns jsonb language sql stable as $$
  select o.cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', public.cx_who(), 'status', st, 'note', left(trim(coalesce(note, '')), 500), 'pct', pct)) $$;

-- Progress, as before, but never on a declined job and never back to New.
create or replace function public.cx_progress(po uuid, st text, note text, pct int) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text;
begin
  if st not in ('Accepted','Scheduled','On site','In progress','Waiting for parts') then raise exception 'Choose a status.'; end if;
  select name into cn from public.contractors where id = o.contractor_id;
  pct := greatest(0, least(99, coalesce(pct, 0)));
  update public.purchase_orders set cx_status = st, cx_pct = pct, cx_updates = public.cx_step(o, st, note, pct) where id = po returning * into o;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s %s works order %s%s', cn, case st when 'Accepted' then 'accepted' else 'updated' end, o.ref,
    case when st = 'Accepted' then '' else ': ' || st end || case when coalesce(trim(note), '') <> '' and note <> 'Job accepted' then ' · ' || left(trim(note), 80) else '' end), false, '/contractors');
  return to_jsonb(o);
end $$;

/* Declining a job: a reason is required, JFM is told straight away, and the job can go to another contractor. */
create or replace function public.cx_decline(po uuid, why text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text;
begin
  if length(coalesce(trim(why), '')) < 3 then raise exception 'Say why you cannot take this job.'; end if;
  if o.cx_status not in ('New', 'Accepted', 'Scheduled') then raise exception 'This job has started. Message JFM instead.'; end if;
  select name into cn from public.contractors where id = o.contractor_id;
  update public.purchase_orders set cx_status = 'Declined', cx_declined = left(trim(why), 300), cx_declined_at = now(), cx_visit = null,
    cx_updates = public.cx_step(o, 'Declined', trim(why), 0) where id = po returning * into o;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s declined works order %s: %s. Send it to another contractor.', cn, o.ref, left(trim(why), 120)), true, '/contractors');
  return to_jsonb(o);
end $$;

/* Booking the visit: a date and time from now on, shown on the building's calendar. */
create or replace function public.cx_book(po uuid, at timestamptz, note text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text;
begin
  if at is null or at < now() - interval '5 minutes' then raise exception 'Choose a date and time from now on.'; end if;
  if at > now() + interval '1 year' then raise exception 'Choose a date within the next year.'; end if;
  select name into cn from public.contractors where id = o.contractor_id;
  update public.purchase_orders set cx_visit = at, cx_visit_note = nullif(left(trim(coalesce(note, '')), 300), ''),
    cx_status = case when cx_status in ('New', 'Accepted', 'Scheduled') then 'Scheduled' else cx_status end,
    cx_updates = public.cx_step(o, 'Scheduled', 'Visit booked for ' || to_char(at at time zone 'Europe/London', 'FMDy FMDD FMMon, HH24:MI') || case when coalesce(trim(note), '') <> '' then '. ' || trim(note) else '' end, coalesce(o.cx_pct, 0))
   where id = po returning * into o;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s booked a visit for works order %s: %s', cn, o.ref, to_char(at at time zone 'Europe/London', 'FMDy FMDD FMMon, HH24:MI')), false, '/contractors');
  return to_jsonb(o);
end $$;

/* Photos and certificates for a job (before, after, certificate, other). The file is already in the contractor's own folder. */
create or replace function public.cx_add_file(po uuid, kind text, fname text, fpath text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po);
begin
  if kind not in ('before', 'after', 'certificate', 'other') then raise exception 'Choose what the file is.'; end if;
  if coalesce(trim(fname), '') = '' or coalesce(fpath, '') = '' or split_part(fpath, '/', 1) <> public.my_contractor()::text then raise exception 'Upload the file first.'; end if;
  if jsonb_array_length(o.cx_photos) >= 40 then raise exception 'A job can have up to 40 files.'; end if;
  update public.purchase_orders set cx_photos = cx_photos || jsonb_build_array(jsonb_build_object('kind', kind, 'name', left(trim(fname), 120), 'path', fpath, 'at', now(), 'by', public.cx_who()))
   where id = po returning * into o;
  return to_jsonb(o);
end $$;

/* Job done: at least one after photo, and who signed it off on site. The invoice follows. */
create or replace function public.cx_done(po uuid, signed text, note text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text;
begin
  if o.cx_status = 'New' then raise exception 'Accept the job first.'; end if;
  if not exists (select 1 from jsonb_array_elements(o.cx_photos) x where x->>'kind' = 'after') then raise exception 'Add at least one photo of the finished work.'; end if;
  if length(coalesce(trim(signed), '')) < 2 then raise exception 'Say who signed the job off on site (for example the concierge), or your own name.'; end if;
  select name into cn from public.contractors where id = o.contractor_id;
  update public.purchase_orders set cx_status = 'Completed', cx_pct = 100, cx_signoff = jsonb_build_object('name', left(trim(signed), 80), 'note', nullif(left(trim(coalesce(note, '')), 300), ''), 'at', now(), 'by', public.cx_who()),
    cx_updates = public.cx_step(o, 'Completed', 'Job done, signed off by ' || trim(signed) || case when coalesce(trim(note), '') <> '' then '. ' || trim(note) else '' end, 100)
   where id = po returning * into o;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s finished works order %s, signed off by %s. The invoice follows.', cn, o.ref, trim(signed)), false, '/contractors');
  return to_jsonb(o);
end $$;

/* The invoice, as before, but not on a declined job. */
create or replace function public.cx_invoice(po uuid, no text, d date, amt numeric, note text, fname text, fpath text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); c uuid := public.my_contractor(); cn text; v public.invoices; ceo uuid;
begin
  if coalesce(trim(no), '') = '' then raise exception 'Enter your invoice number.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter the invoice amount.'; end if;
  if d is null or d > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
  if coalesce(trim(fname), '') = '' then raise exception 'Attach the invoice as a PDF.'; end if;
  if exists (select 1 from public.invoices where contractor_id = c and lower(trim(inv_no)) = lower(trim(no))) then raise exception 'You have already sent an invoice numbered %.', trim(no); end if;
  select name into cn from public.contractors where id = c;
  select id into ceo from public.profiles where org_id = o.org_id and role = 'ceo' limit 1;
  insert into public.invoices (org_id, building_id, supplier, contractor_id, po_id, heading, splits, description, amount, date, inv_no, approver_id, file_name, file_path, from_contractor)
  values (o.org_id, o.building_id, cn, c, o.id, o.heading,
    case when o.schedule is not null then jsonb_build_array(jsonb_build_object('heading', o.heading, 'schedule', o.schedule, 'amount', round(amt, 2))) end,
    coalesce(nullif(left(trim(coalesce(note, '')), 200), ''), 'Uploaded by ' || cn || ' from their contractor account'), round(amt, 2), d, trim(no),
    case when amt > public.approval_limit() then ceo end, trim(fname), fpath, true)
  returning * into v;
  update public.purchase_orders set status = 'Invoiced', cx_status = 'Completed', cx_pct = 100, cx_closed = now(),
    cx_updates = public.cx_step(o, 'Invoiced', 'Invoice ' || trim(no) || ' sent, works order closed.', 100) where id = po;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s sent invoice %s for works order %s%s. It is waiting in Invoice approvals.', cn, trim(no), o.ref,
    case when amt > o.amount * 1.1 then format(', %s over the order', to_char(round((amt / o.amount - 1) * 100), 'FM990') || '%') else '' end), amt > o.amount * 1.1, '/approvals');
  return to_jsonb(v);
end $$;

/* The contractor keeps their own insurance and certificates; JFM is told what changed. Documents are in their folder. */
create or replace function public.cx_compliance(ins jsonb, certs jsonb, docs jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); r public.contractors; cn text; d jsonb; x jsonb;
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  for x in select * from jsonb_array_elements(coalesce(docs, '[]'::jsonb)) loop
    if split_part(coalesce(x->>'path', ''), '/', 1) <> c::text then raise exception 'Upload the document first.'; end if;
  end loop;
  select * into r from public.contractors where id = c; cn := r.name;
  d := coalesce(r.details, '{}'::jsonb);
  if ins is not null then
    d := d || jsonb_build_object('ins', coalesce(d->'ins', '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
      'insurer', left(trim(ins->>'insurer'), 80), 'policy', left(trim(ins->>'policy'), 60),
      'pl_cover', nullif(ins->>'pl_cover', '')::numeric, 'pl_expiry', nullif(ins->>'pl_expiry', ''),
      'el_cover', nullif(ins->>'el_cover', '')::numeric, 'el_expiry', nullif(ins->>'el_expiry', ''))));
  end if;
  if certs is not null then
    d := d || jsonb_build_object('certs', coalesce((select jsonb_agg(jsonb_build_object('name', left(trim(z->>'name'), 80), 'number', left(trim(coalesce(z->>'number', '')), 40), 'expiry', nullif(z->>'expiry', '')))
      from jsonb_array_elements(certs) z where coalesce(trim(z->>'name'), '') <> ''), '[]'::jsonb));
  end if;
  if jsonb_array_length(coalesce(docs, '[]'::jsonb)) > 0 then
    d := d || jsonb_build_object('docs', coalesce(d->'docs', '[]'::jsonb) || (select jsonb_agg(jsonb_build_object('kind', left(coalesce(z->>'kind', 'Other'), 40), 'name', left(z->>'name', 120), 'path', z->>'path', 'at', now(), 'by', public.cx_who())) from jsonb_array_elements(docs) z));
  end if;
  d := d || jsonb_build_object('self_updated_at', now());
  update public.contractors set details = d, insurance_expiry = coalesce(nullif(d->'ins'->>'pl_expiry', '')::date, insurance_expiry) where id = c returning * into r;
  insert into public.notifications (org_id, to_id, body, link)
  select p.org_id, p.id, format('%s updated their %s.', cn, concat_ws(' and ', case when ins is not null then 'insurance' end, case when certs is not null then 'certificates' end,
           case when jsonb_array_length(coalesce(docs, '[]'::jsonb)) > 0 then 'documents' end)), '/contractors'
    from public.profiles p where p.org_id = r.org_id and p.role::text in ('ceo', 'senior');
  return to_jsonb(r);
end $$;

/* Staff send a declined (or not yet accepted) job to another contractor. The new contractor is told at once. */
create or replace function public.cx_reassign(po uuid, cid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders; old text; nn text; ins date;
begin
  select * into o from public.purchase_orders where id = po for update;
  if not found or not public.can_edit_building(o.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if o.status <> 'Issued' then raise exception 'This works order is closed.'; end if;
  if coalesce(o.cx_status, 'New') not in ('New', 'Declined') then raise exception 'The contractor has accepted this job. Message them first.'; end if;
  if cid = o.contractor_id then raise exception 'Choose a different contractor.'; end if;
  select name, insurance_expiry into nn, ins from public.contractors where id = cid and org_id = o.org_id;
  if nn is null then raise exception 'Contractor not found.'; end if;
  if ins is not null and ins < current_date then raise exception '%''s insurance expired on %. Update it before sending them work.', nn, to_char(ins, 'FMDD FMMonth YYYY'); end if;
  select name into old from public.contractors where id = o.contractor_id;
  update public.purchase_orders set contractor_id = cid, cx_sent = null, cx_status = null, cx_pct = null, cx_declined = null, cx_declined_at = null, cx_visit = null, cx_visit_note = null,
    cx_photos = '[]'::jsonb, cx_signoff = null, cx_nudged_at = null,
    cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', (select short_name from public.profiles where id = auth.uid()) || ' (JFM)', 'status', 'Reassigned', 'note', format('Sent to %s instead of %s', nn, old)))
   where id = po returning * into o;   -- cx_on_issue sends it to the new contractor
  return to_jsonb(o);
end $$;

/* Daily, and when anyone opens the app: reminders for jobs not accepted within 24 hours, and warnings before insurance,
   certificates or site cards expire (30 days before, and when expired), each once. */
create or replace function public.cx_checks() returns int language plpgsql security definer set search_path = public as $$
declare o record; c record; n int := 0; it record; w jsonb; org uuid := (select org_id from public.profiles where id = auth.uid());
begin
  for o in select p.*, b.name bname, x.name cname from public.purchase_orders p join public.buildings b on b.id = p.building_id join public.contractors x on x.id = p.contractor_id
            where p.status = 'Issued' and p.cx_status = 'New' and p.cx_sent < now() - interval '24 hours' and p.cx_nudged_at is null and (org is null or p.org_id = org) loop
    perform public.cx_tell_con(o.contractor_id, format('Reminder: works order %s at %s is waiting for you to accept or decline.', o.ref, o.bname), true);
    perform public.cx_tell(o.building_id, o.raised_by, format('%s has not accepted works order %s after 24 hours. Chase them or send it to someone else.', o.cname, o.ref), false, '/contractors');
    update public.purchase_orders set cx_nudged_at = now() where id = o.id; n := n + 1;
  end loop;
  for c in select * from public.contractors where org is null or org_id = org loop
    w := coalesce(c.details->'warned', '{}'::jsonb);
    for it in
      select * from (
        select 'Public liability insurance' what, coalesce(nullif(c.details->'ins'->>'pl_expiry', '')::date, c.insurance_expiry) d
        union all select 'Employers liability insurance', nullif(c.details->'ins'->>'el_expiry', '')::date
        union all select z->>'name', nullif(z->>'expiry', '')::date from jsonb_array_elements(coalesce(c.details->'certs', '[]'::jsonb)) z
        union all select 'Site card for ' || (z->>'name'), nullif(z->>'card_expiry', '')::date from jsonb_array_elements(coalesce(c.workers, '[]'::jsonb)) z) t
      where t.d is not null and t.d <= current_date + 30 loop
      declare st text := case when it.d < current_date then 'expired' else 'soon' end; k text := it.what || '|' || it.d;
      begin
        if w->>k is distinct from st then
          perform public.cx_tell_con(c.id, case when st = 'expired' then format('%s expired on %s. Upload the new one in your account: JFM cannot send you work until it is in date.', it.what, to_char(it.d, 'FMDD FMMonth YYYY'))
                                                else format('%s expires on %s. Upload the renewal in your account before then.', it.what, to_char(it.d, 'FMDD FMMonth YYYY')) end, st = 'expired');
          insert into public.notifications (org_id, to_id, body, link)
          select p.org_id, p.id, format('%s: %s %s %s.', c.name, it.what, case when st = 'expired' then 'expired on' else 'expires on' end, to_char(it.d, 'FMDD FMMonth YYYY')), '/contractors'
            from public.profiles p where p.org_id = c.org_id and p.role::text in ('ceo', 'senior');
          w := w || jsonb_build_object(k, st); n := n + 1;
        end if;
      end;
    end loop;
    if w is distinct from coalesce(c.details->'warned', '{}'::jsonb) then update public.contractors set details = details || jsonb_build_object('warned', w) where id = c.id; end if;
  end loop;
  return n;
end $$;

/* Telling the contractor when JFM decides on their invoice, and when it is paid. */
create or replace function public.cx_invoice_news() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.from_contractor and new.contractor_id is not null and new.status is distinct from old.status then
    perform public.cx_tell_con(new.contractor_id, case new.status
      when 'Approved' then format('Invoice %s for %s + VAT was approved. Payment follows.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'))
      when 'Rejected' then format('Invoice %s was not approved: %s. Message JFM if you have questions.', new.inv_no, coalesce(new.reason, 'no reason given'))
      when 'Paid' then format('Invoice %s for %s + VAT was paid%s.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'), case when new.paid_on is not null then ' on ' || to_char(new.paid_on, 'FMDD FMMonth YYYY') else '' end)
      else format('Invoice %s is now: %s.', new.inv_no, new.status) end, new.status = 'Rejected');
  end if;
  return new;
end $$;
drop trigger if exists cx_invoice_news on public.invoices;
create trigger cx_invoice_news after update of status on public.invoices for each row execute function public.cx_invoice_news();

/* The contractor's own account in one read: now with each open job's access details and the invoices' progress. */
create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) - 'details' || jsonb_build_object('details', coalesce(x.details, '{}'::jsonb) - 'warned') from public.contractors x where x.id = c),
    'me', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'short_name', p.short_name, 'email', p.email, 'phone', p.phone) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''),
        'b_site', case when o.status = 'Issued' and coalesce(o.cx_status, 'New') <> 'Declined' then jsonb_strip_nulls(jsonb_build_object('access', b.site->>'access', 'parking', b.site->>'parking', 'contacts', b.site->>'contacts', 'notes', b.site->>'notes')) end,
        'issued_by', (select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'email', p.email) from public.profiles p where p.id = coalesce(o.decided_by, o.raised_by)))
        order by o.created_at desc)
       from public.purchase_orders o join public.buildings b on b.id = o.building_id where o.contractor_id = c and (o.cx_sent is not null or o.status in ('Issued','Invoiced'))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'po_id', v.po_id, 'inv_no', v.inv_no, 'amount', v.amount, 'date', v.date, 'status', v.status, 'reason', v.reason,
        'decided_at', v.decided_at, 'paid_on', v.paid_on, 'file_name', v.file_name, 'created_at', v.created_at) order by v.created_at desc)
       from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 40) n), '[]'::jsonb),
    'alerts', exists (select 1 from public.push_subscriptions where profile_id = auth.uid()));
end $$;

/* Alerts when the app is closed now go to contractors by email as well (send-push sends it when email is connected). */
create or replace function public.push_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare c public.push_config;
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.to_id)
     and not exists (select 1 from public.profiles where id = new.to_id and role::text = 'contractor' and coalesce(email, '') like '%@%') then return new; end if;
  select * into c from public.push_config where id = 1; if c.fn_url is null then return new; end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using c.fn_url, jsonb_build_object('notification_id', new.id), jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret);
  exception when others then null;
  end;
  return new;
end $$;

grant execute on function public.cx_progress(uuid, text, text, int), public.cx_decline(uuid, text), public.cx_book(uuid, timestamptz, text), public.cx_add_file(uuid, text, text, text),
  public.cx_done(uuid, text, text), public.cx_invoice(uuid, text, date, numeric, text, text, text), public.cx_compliance(jsonb, jsonb, jsonb), public.cx_reassign(uuid, uuid),
  public.cx_checks(), public.cx_portal() to authenticated;

-- Every morning where the database runs scheduled jobs; otherwise when staff or contractors open the app.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('jfm-contractor-checks') where exists (select 1 from cron.job where jobname = 'jfm-contractor-checks');
    perform cron.schedule('jfm-contractor-checks', '10 7 * * *', 'select public.cx_checks()');
  end if;
exception when others then null; end $$;

commit;
select 'V17 update done' as result;
