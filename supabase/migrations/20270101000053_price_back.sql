-- V23.10: a contractor can send a works order back with the price they think is fair, and a comment. JFM agrees it or says why not.
alter table public.purchase_orders add column if not exists cx_offer jsonb;   -- {amount, lines, note, at, by, was, status: Waiting | Agreed | Declined | Withdrawn, reply, replied_at, replied_by}

create or replace function public.cx_offer(po uuid, amt numeric, items jsonb, msg text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text; tot numeric; again boolean;
begin
  if coalesce(o.cx_status, 'New') not in ('New', 'Accepted', 'Scheduled') then raise exception 'This job has started. Message JFM about the price instead.'; end if;
  tot := coalesce(public.quote_lines_ok(coalesce(items, '[]'::jsonb)), round(amt, 2));
  if coalesce(tot, 0) <= 0 then raise exception 'Enter your price.'; end if;
  if tot = o.amount then raise exception 'That is the same as the order. Accept the job instead.'; end if;
  if length(trim(coalesce(msg, ''))) < 3 then raise exception 'Add a comment saying why, so JFM can decide.'; end if;
  again := o.cx_offer->>'status' = 'Waiting'; select name into cn from public.contractors where id = o.contractor_id;
  perform set_config('jfm.offer', o.id::text, true);
  update public.purchase_orders set cx_offer = jsonb_build_object('amount', tot, 'lines', coalesce(items, '[]'::jsonb), 'note', left(trim(msg), 500), 'at', now(), 'by', public.cx_who(), 'was', o.amount, 'status', 'Waiting'),
    cx_updates = public.cx_step(o, 'New price sent', format('%s + VAT instead of %s: %s', to_char(tot, 'FM£999,999,990.00'), to_char(o.amount, 'FM£999,999,990.00'), trim(msg)), coalesce(o.cx_pct, 0)) where id = o.id returning * into o;
  perform set_config('jfm.offer', '', true);
  perform public.cx_tell(o.building_id, o.raised_by, format('%s %s works order %s: %s + VAT instead of %s. "%s"', cn, case when again then 'changed their price for' else 'sent back a price for' end, o.ref, to_char(tot, 'FM£999,999,990.00'), to_char(o.amount, 'FM£999,999,990.00'), left(trim(msg), 120)),
    false, '/buildings/' || o.building_id || '?tab=accounts&spot=' || o.id);
  return to_jsonb(o);
end $$;

create or replace function public.po_offer_reply(po uuid, ok boolean, msg text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders; f jsonb; amt numeric; bn text; cn text; me text; L jsonb;
begin
  select * into o from public.purchase_orders where id = po for update;
  if o.id is null or not public.can_edit_building(o.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  f := o.cx_offer; if o.status <> 'Issued' or f is null or f->>'status' <> 'Waiting' then raise exception 'There is no price waiting for an answer on this order.'; end if;
  amt := (f->>'amount')::numeric; select name into bn from public.buildings where id = o.building_id; select name into cn from public.contractors where id = o.contractor_id; select short_name into me from public.profiles where id = auth.uid();
  perform set_config('jfm.offer', o.id::text, true);
  if not ok then
    if length(trim(coalesce(msg, ''))) < 3 then raise exception 'Say why, so the contractor knows.'; end if;
    update public.purchase_orders set cx_offer = f || jsonb_build_object('status', 'Declined', 'reply', left(trim(msg), 500), 'replied_at', now(), 'replied_by', me), cx_nudged_at = null,
      cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', me || ' (JFM)', 'status', 'Price not agreed', 'note', left(trim(msg), 500))) where id = o.id returning * into o;
    perform set_config('jfm.offer', '', true);
    perform public.cx_tell_con(o.contractor_id, format('JFM cannot agree %s for works order %s at %s: %s. Accept it at %s, send another price, or decline.', to_char(amt, 'FM£999,999,990.00'), o.ref, bn, left(trim(msg), 160), to_char(o.amount, 'FM£999,999,990.00')), true);
    return to_jsonb(o);
  end if;
  if amt > o.amount and amt > public.approval_limit() and not public.is_top() then
    update public.purchase_orders set cx_offer = f || jsonb_build_object('asked_by', me) where id = o.id returning * into o;
    perform set_config('jfm.offer', '', true);
    insert into public.notifications (org_id, to_id, body, link)
    select o.org_id, p.id, format('%s needs approval for a new price on works order %s: %s at %s, %s + VAT instead of %s.', me, o.ref, cn, bn, to_char(amt, 'FM£999,999,990.00'), to_char(o.amount, 'FM£999,999,990.00')), '/buildings/' || o.building_id || '?tab=accounts&spot=' || o.id
      from public.profiles p where p.org_id = o.org_id and p.role::text in ('ceo', 'senior') and p.id <> auth.uid();
    return jsonb_build_object('waiting', true);
  end if;
  L := case when jsonb_array_length(coalesce(f->'lines', '[]'::jsonb)) > 0 then f->'lines'
            else jsonb_build_array(jsonb_build_object('d', case when jsonb_array_length(coalesce(o.lines, '[]'::jsonb)) = 1 then o.lines->0->>'d' else left(o.scope, 200) end, 'qty', 1, 'price', amt)) end;
  update public.purchase_orders set lines = L, amount = amt, cx_status = case when coalesce(cx_status, 'New') = 'New' then 'Accepted' else cx_status end, decided_by = auth.uid(), decided_at = now(),
    cx_offer = f || jsonb_build_object('status', 'Agreed', 'reply', nullif(left(trim(coalesce(msg, '')), 500), ''), 'replied_at', now(), 'replied_by', me),
    cx_updates = cx_updates || jsonb_build_array(jsonb_build_object('at', now(), 'by', me || ' (JFM)', 'status', 'Price agreed', 'note', format('%s + VAT%s', to_char(amt, 'FM£999,999,990.00'), coalesce('. ' || nullif(left(trim(coalesce(msg, '')), 400), ''), '')))) where id = o.id returning * into o;
  perform set_config('jfm.offer', '', true);
  perform public.cx_tell_con(o.contractor_id, format('Price agreed: works order %s at %s is now %s + VAT. Book the visit next.', o.ref, bn, to_char(amt, 'FM£999,999,990.00')), false);
  return to_jsonb(o);
end $$;

create or replace function public.po_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare ins date; total numeric; bad int;
begin
  if jsonb_typeof(new.lines) = 'array' and jsonb_array_length(new.lines) > 0 then
    select count(*) into bad from jsonb_array_elements(new.lines) l
      where coalesce(trim(l->>'d'), '') = '' or (l->>'qty')::numeric <= 0 or (l->>'price')::numeric < 0;
    if bad > 0 then raise exception 'Every line needs a description, a quantity above 0 and a price.'; end if;
    select round(sum((l->>'qty')::numeric * (l->>'price')::numeric), 2) into total from jsonb_array_elements(new.lines) l;
    if total <= 0 then raise exception 'The order total must be above £0.'; end if;
    if tg_op = 'INSERT' or new.lines is distinct from old.lines then new.amount := total; end if;
  end if;
  if tg_op = 'INSERT' then
    new.cx_offer := null;
    select insurance_expiry into ins from public.contractors where id = new.contractor_id;
    if ins is not null and ins < current_date and not new.retro then raise exception 'This contractor''s insurance expired on %. Update it before raising an order.', ins; end if;
    if new.retro and coalesce(trim(new.retro_inv), '') = '' then raise exception 'A retrospective order must name the invoice it covers.'; end if;
    new.status := case when new.amount <= public.approval_limit() then 'Issued' else 'Awaiting approval' end;
    new.raised_by := coalesce(auth.uid(), new.raised_by);
    if new.status = 'Issued' then new.decided_by := new.raised_by; new.decided_at := now(); end if;
    if new.ref is null then new.ref := nextval('public.works_order_no')::text; end if;
    return new;
  end if;
  if new.retro is distinct from old.retro or new.retro_inv is distinct from old.retro_inv then raise exception 'Whether an order was raised retrospectively cannot be changed.'; end if;
  /* V23.10: a price the contractor sent back is written only by cx_offer and po_offer_reply. Sending the job to someone else clears it;
     accepting, booking or declining the job at the order's own price withdraws it. */
  if new.contractor_id is distinct from old.contractor_id then new.cx_offer := null;
  elsif coalesce(current_setting('jfm.offer', true), '') <> new.id::text then
    new.cx_offer := old.cx_offer;
    if old.cx_offer->>'status' = 'Waiting' and new.cx_status is distinct from old.cx_status then new.cx_offer := old.cx_offer || '{"status":"Withdrawn"}'::jsonb; end if;
  end if;
  if new.amount <> old.amount and old.status <> 'Awaiting approval' and coalesce(current_setting('jfm.offer', true), '') <> new.id::text then raise exception 'An issued order cannot change its amount. Cancel it and raise a new one.'; end if;
  if old.status = 'Awaiting approval' and new.status in ('Issued','Rejected') then
    if not public.is_top() then raise exception 'Only the CEO or a senior manager can decide orders over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;

-- No reminder to accept while JFM is the one who has to answer.
create or replace function public.cx_checks() returns int language plpgsql security definer set search_path = public as $$
declare o record; c record; n int := 0; it record; w jsonb; org uuid := (select org_id from public.profiles where id = auth.uid());
begin
  for o in select p.*, b.name bname, x.name cname from public.purchase_orders p join public.buildings b on b.id = p.building_id join public.contractors x on x.id = p.contractor_id
            where p.status = 'Issued' and p.cx_status = 'New' and p.cx_sent < now() - interval '24 hours' and p.cx_nudged_at is null and coalesce(p.cx_offer->>'status', '') <> 'Waiting' and (org is null or p.org_id = org) loop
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
