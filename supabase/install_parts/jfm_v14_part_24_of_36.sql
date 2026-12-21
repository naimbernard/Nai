-- JFM V14 setup, part 24 of 36. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 24 of 36 done
begin;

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

commit;
select 'Part 24 of 36 done' as result;
-- END OF PART 24 OF 36
