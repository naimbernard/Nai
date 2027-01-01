-- V23.4: quotes for contracts (cleaning, lifts, fire, gardening and so on), from both sides.
-- Staff ask contractors to price a contract by the year, for a new one or to replace one that is ending. Accepting a quote makes the
-- contract. Contractors see their own contracts, ask to quote for a service, and offer a renewal price.

alter table public.quote_requests add column if not exists kind text not null default 'Job' check (kind in ('Job', 'Contract'));
alter table public.quote_requests add column if not exists terms jsonb;                                            -- {start, months, visits, renewal, notice_days}
alter table public.quote_requests add column if not exists contract_id uuid references public.contracts (id);      -- the contract it replaces, if any
alter table public.quote_requests add column if not exists new_contract_id uuid references public.contracts (id);  -- the contract made from it
alter table public.quote_requests add column if not exists chosen_quote uuid references public.quotes (id) on delete set null;   -- picked by the manager, over the approval limit, waiting for the CEO or a senior manager
alter table public.quote_requests add column if not exists chosen_by uuid references public.profiles (id);
alter table public.contracts add column if not exists replaced_by uuid references public.contracts (id);

create table if not exists public.quote_asks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  contractor_id uuid not null references public.contractors (id),
  service text not null check (length(service) between 3 and 120),
  note text check (note is null or length(note) <= 1000),
  contract_id uuid references public.contracts (id),                       -- their own contract, when it is a renewal offer
  price numeric(12,2) check (price is null or price > 0),                  -- a year, before VAT
  status text not null default 'Waiting' check (status in ('Waiting', 'Asked', 'Declined')),
  reason text, request_id uuid references public.quote_requests (id) on delete set null,
  created_by uuid references public.profiles (id) default auth.uid(), created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id), decided_at timestamptz
);
create index if not exists quote_asks_b on public.quote_asks (building_id, created_at desc);
create index if not exists quote_asks_c on public.quote_asks (contractor_id);
alter table public.quote_asks enable row level security;
drop policy if exists quote_asks_read on public.quote_asks;
create policy quote_asks_read on public.quote_asks for select to authenticated using ((public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(building_id)) or contractor_id = public.my_contractor());
revoke all on public.quote_asks from anon; revoke insert, update, delete on public.quote_asks from authenticated; grant select on public.quote_asks to authenticated;
drop policy if exists auditor_closed on public.quote_asks;
create policy auditor_closed on public.quote_asks as restrictive for select to authenticated using (not public.is_auditor());
drop trigger if exists auditor_no_write on public.quote_asks;
create trigger auditor_no_write before insert or update or delete on public.quote_asks for each statement execute function public.auditor_no_write();
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'quote_asks') then
    alter publication supabase_realtime add table public.quote_asks; end if;
end $$;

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

create or replace function public.quote_list(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('by', (select short_name from public.profiles where id = r.created_by),
           'po_ref', (select ref from public.purchase_orders where id = r.po_id),
           'old', (select jsonb_build_object('service', k.service, 'who', kc.name, 'contractor_id', k.contractor_id, 'end_date', k.end_date, 'annual_value', k.annual_value, 'notice_days', k.notice_days) from public.contracts k join public.contractors kc on kc.id = k.contractor_id where k.id = r.contract_id),
           'chosen_by_name', (select short_name from public.profiles where id = r.chosen_by),
           'quotes', (select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('contractor', c.name, 'trade', c.trade, 'insurance_expiry', c.insurance_expiry) order by q.amount nulls last, c.name), '[]'::jsonb)
                        from public.quotes q join public.contractors c on c.id = q.contractor_id where q.request_id = r.id)) order by r.created_at desc), '[]'::jsonb)
    from public.quote_requests r where r.building_id = b and public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(b) and not public.is_auditor() $$;

create or replace function public.cx_quotes() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('ref', r.ref, 'title', r.title, 'scope', r.scope, 'due_by', r.due_by, 'needed_by', r.needed_by, 'req_status', r.status, 'kind', r.kind, 'terms', r.terms,
           'b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''), 'by', (select full_name from public.profiles where id = r.created_by)) order by r.created_at desc), '[]'::jsonb)
    from public.quotes q join public.quote_requests r on r.id = q.request_id join public.buildings b on b.id = r.building_id
   where q.contractor_id = public.my_contractor() $$;

revoke execute on function public.contract_quote_accept(uuid) from public, anon, authenticated;   -- only through quote_accept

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
