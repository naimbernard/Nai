-- JFM V14 setup, part 52 of 58. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 52 of 58 done
begin;

-- A contractor asks to quote for a service, or offers a price to renew their own contract.
create or replace function public.cx_quote_ask(b uuid, service text, msg text, contract uuid default null, price numeric default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); cn text; bn text; o uuid; k public.contracts; a public.quote_asks; sv text := left(trim(coalesce(service, '')), 120);
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  if contract is not null then
    select * into k from public.contracts where id = contract and contractor_id = c;
    if k.id is null or k.ended_on is not null or k.replaced_by is not null then raise exception 'That contract has ended or has already been renewed.'; end if;
    if coalesce(price, 0) <= 0 then raise exception 'Enter your price a year.'; end if;
    if exists (select 1 from public.quote_requests r where r.contract_id = k.id and r.status = 'Open') then raise exception 'JFM is already asking for prices for this contract. If you were asked, it is on your Quotes tab.'; end if;
    b := k.building_id; sv := k.service;
  elsif not exists (select 1 from jsonb_array_elements(public.cx_contracts()->'buildings') z where (z->>'id')::uuid = b) then raise exception 'Choose one of the buildings you work at.'; end if;
  if length(sv) < 3 then raise exception 'Say which service you would like to quote for.'; end if;
  if exists (select 1 from public.quote_asks q where q.contractor_id = c and q.building_id = b and lower(q.service) = lower(sv) and q.status = 'Waiting') then raise exception 'You have already asked about this. JFM will answer you here.'; end if;
  if (select count(*) from public.quote_asks q where q.contractor_id = c and q.created_at > now() - interval '1 day') >= 20 then raise exception 'You have asked about a lot today. Please wait for an answer first.'; end if;
  select org_id, name into o, bn from public.buildings where id = b; select name into cn from public.contractors where id = c;
  insert into public.quote_asks (org_id, building_id, contractor_id, service, note, contract_id, price) values (o, b, c, sv, nullif(left(trim(coalesce(msg, '')), 1000), ''), k.id, round(price, 2)) returning * into a;
  perform public.cx_tell(b, null, case when k.id is not null then format('%s offers to renew the %s contract at %s for %s + VAT a year.', cn, sv, bn, to_char(a.price, 'FM£999,999,990.00')) else format('%s would like to quote for %s at %s.', cn, sv, bn) end, false, '/buildings/' || b || '?tab=quotes&spot=' || a.id);
  return to_jsonb(a);
end $$;

create or replace function public.quote_ask_list(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object('contractor', c.name, 'trade', c.trade, 'insurance_expiry', c.insurance_expiry, 'now_value', k.annual_value, 'end_date', k.end_date) order by a.created_at desc), '[]'::jsonb)
    from public.quote_asks a join public.contractors c on c.id = a.contractor_id left join public.contracts k on k.id = a.contract_id
   where a.building_id = b and a.status = 'Waiting' and public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(b) and not public.is_auditor() $$;

create or replace function public.quote_ask_decline(ask uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare a public.quote_asks;
begin
  select * into a from public.quote_asks where id = ask for update;
  if a.id is null or not public.can_edit_building(a.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if a.status <> 'Waiting' then raise exception 'That request has already been answered.'; end if;
  if length(trim(coalesce(why, ''))) < 3 then raise exception 'Say why, so the contractor knows.'; end if;
  update public.quote_asks set status = 'Declined', reason = left(trim(why), 300), decided_by = auth.uid(), decided_at = now() where id = ask;
  perform public.cx_tell_con(a.contractor_id, format('JFM is not asking for quotes for %s at %s just now: %s', a.service, (select name from public.buildings where id = a.building_id), left(trim(why), 200)), false);
end $$;

-- The quote functions, now knowing about contracts.
create or replace function public.quote_accept(q uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; p public.purchase_orders; cn text; bn text; y record; tid uuid; made boolean := false;
begin
  select * into x from public.quotes where id = q for update;
  if x.id is null then raise exception 'Quote not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id for update;
  if not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can accept a quote.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if r.kind = 'Contract' then return public.contract_quote_accept(q); end if;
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
  perform public.cx_tell(r.building_id, r.created_by, format('%s %s a quote for %s (%s): %s + VAT%s%s%s', cn, case when again then 'sent a new' else 'sent' end, r.title, r.ref, to_char(tot, 'FM£999,999,990.00'), case when r.kind = 'Contract' then ' a year' else '' end, coalesce(', can start ' || to_char(start_on, 'DD Mon'), ''), coalesce(', takes ' || nullif(trim(takes), ''), '')), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

commit;
select 'Part 52 of 58 done' as result;
-- END OF PART 52 OF 58
