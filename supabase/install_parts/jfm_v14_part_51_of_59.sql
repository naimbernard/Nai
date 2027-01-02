-- JFM V14 setup, part 51 of 59. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 51 of 59 done
begin;

-- Staff ask for prices for a contract.
create or replace function public.contract_quote_create(b uuid, f jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.quote_requests; k public.contracts; a public.quote_asks; j jsonb; cons uuid[]; st date := nullif(f->>'start', '')::date; due date := nullif(f->>'due_by', '')::date;
  mo int := coalesce(nullif(f->>'months', '')::int, 12); nd int := coalesce(nullif(f->>'notice_days', '')::int, 90); ren text := coalesce(nullif(f->>'renewal', ''), 'Fixed term'); sv text := trim(coalesce(f->>'service', ''));
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can ask for quotes.'; end if;
  if length(sv) < 3 or length(sv) > 120 then raise exception 'Say which service the contract is for.'; end if;
  if st is null then raise exception 'Give the date the contract starts.'; end if;
  if due is null or due < current_date then raise exception 'Choose the date quotes are due, today or later.'; end if;
  if st < due then raise exception 'The contract cannot start before the quotes are due.'; end if;
  if mo not between 1 and 120 then raise exception 'The length must be between 1 month and 10 years.'; end if;
  if nd not between 0 and 365 then raise exception 'The notice must be between 0 and 365 days.'; end if;
  if ren not in ('Fixed term', 'Rolls yearly', 'Rolls monthly') then raise exception 'Choose what happens at the end.'; end if;
  if nullif(f->>'contract_id', '') is not null then
    select * into k from public.contracts where id = (f->>'contract_id')::uuid and building_id = b;
    if k.id is null then raise exception 'Contract not found.'; end if;
    if k.ended_on is not null or k.replaced_by is not null then raise exception 'That contract has already ended or been replaced.'; end if;
    if exists (select 1 from public.quote_requests q where q.contract_id = k.id and q.status = 'Open') then raise exception 'Quotes are already being collected for that contract.'; end if;
  end if;
  if nullif(f->>'ask_id', '') is not null then
    select * into a from public.quote_asks where id = (f->>'ask_id')::uuid and building_id = b for update;
    if a.id is null or a.status <> 'Waiting' then raise exception 'That request has already been answered.'; end if;
  end if;
  select array_agg(distinct x::uuid) into cons from jsonb_array_elements_text(coalesce(f->'contractors', '[]'::jsonb)) x;
  if a.id is not null and not (a.contractor_id = any (coalesce(cons, '{}'))) then cons := cons || a.contractor_id; end if;
  j := public.quote_request_create(b, sv, f->>'scope', f->>'heading', null, st, due, cons);
  update public.quote_requests set kind = 'Contract', contract_id = k.id, terms = jsonb_build_object('start', st, 'months', mo, 'visits', nullif(left(trim(coalesce(f->>'visits', '')), 80), ''), 'renewal', ren, 'notice_days', nd)
   where id = (j->>'id')::uuid returning * into r;
  if a.id is not null then
    update public.quote_asks set status = 'Asked', request_id = r.id, decided_by = auth.uid(), decided_at = now() where id = a.id;
    -- A price they have already offered counts as their quote; they can still change it.
    if a.price is not null then update public.quotes set status = 'Submitted', amount = a.price, note = a.note, start_by = st, submitted_at = now() where request_id = r.id and contractor_id = a.contractor_id; end if;
  end if;
  return to_jsonb(r);
end $$;

-- Accepting a contract quote makes the contract. Over the approval limit, a manager picks and the CEO or a senior manager approves.
create or replace function public.contract_quote_accept(q uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; k public.contracts; old public.contracts; c public.contractors; bn text; y record; st date; en date; money text; top boolean := public.my_role()::text in ('ceo', 'senior', 'admin'); nb date; tid uuid;
begin
  select * into x from public.quotes where id = q for update;
  select * into r from public.quote_requests where id = x.request_id for update;
  if r.id is null or r.kind <> 'Contract' then raise exception 'Quote not found.'; end if;
  if not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can accept a quote.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if x.status <> 'Submitted' then raise exception 'Only a quote that has been sent can be accepted.'; end if;
  if x.valid_until is not null and x.valid_until < current_date then raise exception 'This quote expired on %. Ask the contractor to send it again.', to_char(x.valid_until, 'FMDD FMMonth YYYY'); end if;
  select * into c from public.contractors where id = x.contractor_id;
  select name into bn from public.buildings where id = r.building_id;
  money := to_char(x.amount, 'FM£999,999,990.00');
  if x.amount > public.approval_limit() and not top then
    update public.quote_requests set chosen_quote = q, chosen_by = auth.uid() where id = r.id;
    insert into public.notifications (org_id, to_id, body, link)
    select r.org_id, p.id, format('%s recommends %s for the %s contract at %s (%s): %s + VAT a year. It needs your approval.', (select short_name from public.profiles where id = auth.uid()), c.name, r.title, bn, r.ref, money), '/buildings/' || r.building_id || '?tab=quotes&spot=' || r.id
      from public.profiles p where p.org_id = r.org_id and p.role::text in ('ceo', 'senior') and p.id <> auth.uid();
    return jsonb_build_object('waiting', true, 'request', r.id);
  end if;
  if c.insurance_expiry is not null and c.insurance_expiry < current_date then raise exception '%''s insurance expired on %. Update it before accepting.', c.name, to_char(c.insurance_expiry, 'FMDD FMMonth YYYY'); end if;
  st := greatest((r.terms->>'start')::date, current_date); en := (st + ((r.terms->>'months')::int || ' months')::interval)::date - 1;
  insert into public.contracts (org_id, building_id, contractor_id, service, heading, start_date, end_date, renewal, notice_days, annual_value, contact_name, contact_phone, contact_email, notes)
  values (r.org_id, r.building_id, c.id, r.title, r.heading, st, en, r.terms->>'renewal', (r.terms->>'notice_days')::int, x.amount, nullif(c.details->>'contact', ''), c.phone, c.email, left('From quote ' || r.ref || coalesce('. ' || (r.terms->>'visits'), '') || '. ' || r.scope, 500)) returning * into k;
  if r.contract_id is not null then
    select * into old from public.contracts where id = r.contract_id for update;
    if old.ended_on is null then
      if st <= current_date then update public.contracts set ended_on = current_date, ended_reason = case when old.contractor_id = c.id then 'Renewed from quote ' else 'Replaced from quote ' end || r.ref, replaced_by = k.id where id = old.id;
      else update public.contracts set replaced_by = k.id, end_date = case when end_date is null or end_date >= st then greatest(start_date, st - 1) else end_date end where id = old.id; end if;
      update public.compliance set contract_id = k.id where contract_id = old.id;
      if old.contractor_id <> c.id then   -- the firm losing the contract must be given notice by a person
        nb := greatest(current_date + 2, least(coalesce(old.end_date, st - 1), st - 1) - old.notice_days);
        insert into public.tasks (org_id, building_id, title, category, priority, due, visibility, owner_id, internal_note)
        values (r.org_id, r.building_id, left(format('Give notice to %s: %s', (select name from public.contractors where id = old.contractor_id), old.service), 200), 'Finance', 'High', nb, 'Internal', coalesce(r.created_by, auth.uid()),
          left(format('%s takes over on %s (quote %s). The old contract asks for %s days notice.', c.name, to_char(st, 'FMDD FMMonth YYYY'), r.ref, old.notice_days), 500)) returning id into tid;
      end if;
    end if;
  end if;
  update public.quotes set status = 'Accepted', decided_at = now() where id = q;
  for y in select * from public.quotes where request_id = r.id and id <> q and status in ('Invited', 'Submitted') loop
    update public.quotes set status = 'Not chosen', decided_at = now() where id = y.id;
    perform public.cx_tell_con(y.contractor_id, format('Thank you for quoting for %s at %s (%s). JFM chose another quote this time.', r.title, bn, r.ref), false);
  end loop;
  update public.quote_requests set status = 'Awarded', new_contract_id = k.id, closed_at = now() where id = r.id;
  perform public.cx_tell_con(c.id, format('You have the %s contract at %s (%s): %s + VAT a year, from %s to %s.', r.title, bn, r.ref, money, to_char(st, 'FMDD FMMonth YYYY'), to_char(en, 'FMDD FMMonth YYYY')), false);
  if r.chosen_by is not null and r.chosen_by <> auth.uid() then
    insert into public.notifications (org_id, to_id, body, link) values (r.org_id, r.chosen_by, format('%s approved %s for the %s contract at %s (%s).', (select short_name from public.profiles where id = auth.uid()), c.name, r.title, bn, r.ref), '/buildings/' || r.building_id || '?tab=contracts&spot=' || k.id);
  end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'quote_requests', r.id, 'update', auth.uid(), null, jsonb_build_object('summary', format('Accepted %s''s quote for the %s contract (%s), %s + VAT a year, from %s', c.name, r.title, r.ref, money, to_char(st, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('contract', to_jsonb(k), 'request', r.id, 'notice_task', tid);
end $$;

-- What a contractor sees: their own contracts, the buildings they work at, and what they have asked for.
create or replace function public.cx_contracts() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'contracts', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'building_id', k.building_id, 'b_name', b.name, 'service', k.service, 'ref', k.ref, 'start_date', k.start_date, 'end_date', k.end_date, 'renewal', k.renewal, 'notice_days', k.notice_days,
        'annual_value', k.annual_value, 'ended_on', k.ended_on) order by k.ended_on nulls first, k.end_date nulls last) from public.contracts k join public.buildings b on b.id = k.building_id where k.contractor_id = c), '[]'::jsonb),
    'buildings', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name) from public.buildings b where b.id in (
        select building_id from public.contracts where contractor_id = c union select building_id from public.purchase_orders where contractor_id = c and status::text in ('Issued', 'Invoiced')
        union select r.building_id from public.quotes q join public.quote_requests r on r.id = q.request_id where q.contractor_id = c)), '[]'::jsonb),
    'asks', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'building_id', a.building_id, 'b_name', b.name, 'service', a.service, 'note', a.note, 'contract_id', a.contract_id, 'price', a.price, 'status', a.status, 'reason', a.reason, 'created_at', a.created_at,
        'ref', (select ref from public.quote_requests where id = a.request_id)) order by a.created_at desc) from public.quote_asks a join public.buildings b on b.id = a.building_id where a.contractor_id = c), '[]'::jsonb));
end $$;

commit;
select 'Part 51 of 59 done' as result;
-- END OF PART 51 OF 59
