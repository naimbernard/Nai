-- JFM V14 setup, part 26 of 29. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 26 of 29 done
begin;

create or replace function public.quote_invite_more(req uuid, cons uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare r public.quote_requests; c uuid; n int := 0; nm text; ins date; bn text;
begin
  select * into r from public.quote_requests where id = req;
  if r.id is null or not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  select name into bn from public.buildings where id = r.building_id;
  foreach c in array coalesce(cons, '{}') loop
    select name, insurance_expiry into nm, ins from public.contractors where id = c and org_id = r.org_id;
    if nm is null then raise exception 'Contractor not found.'; end if;
    if ins is not null and ins < current_date then raise exception '%''s insurance expired on %.', nm, to_char(ins, 'FMDD FMMonth YYYY'); end if;
    insert into public.quotes (org_id, request_id, contractor_id) values (r.org_id, req, c) on conflict do nothing;
    if found then perform public.cx_tell_con(c, format('Quote request %s at %s: %s. Quotes due by %s.', r.ref, bn, r.title, to_char(r.due_by, 'FMDD FMMonth YYYY')), false); n := n + 1; end if;
  end loop;
  return n;
end $$;

/* The contractor's quote: items (or one total), a note, how long it is valid, when they could start, and the PDF. They
   can send it again with a new price until JFM decides. */
create or replace function public.cx_quote_submit(q uuid, amt numeric, items jsonb, msg text, valid date, start_on date, fname text, fpath text)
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
  update public.quotes set status = 'Submitted', amount = tot, lines = coalesce(items, '[]'::jsonb), note = nullif(left(trim(coalesce(msg, '')), 1000), ''), valid_until = valid, start_by = start_on,
    file_name = coalesce(nullif(trim(fname), ''), file_name), file_path = coalesce(fpath, file_path), reason = null, submitted_at = now() where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s %s a quote for %s (%s): %s + VAT', cn, case when again then 'sent a new' else 'sent' end, r.title, r.ref, to_char(tot, 'FM£999,999,990.00')), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

create or replace function public.cx_quote_decline(q uuid, why text) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; cn text;
begin
  select * into x from public.quotes where id = q and contractor_id = public.my_contractor() for update;
  if x.id is null then raise exception 'Quote request not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id;
  if r.status <> 'Open' or x.status not in ('Invited', 'Submitted') then raise exception 'This quote request is closed.'; end if;
  if length(coalesce(trim(why), '')) < 3 then raise exception 'Say why you cannot quote.'; end if;
  update public.quotes set status = 'Declined', reason = left(trim(why), 300), decided_at = now() where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s will not quote for %s (%s): %s', cn, r.title, r.ref, left(trim(why), 100)), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

/* Accepting a quote: it becomes a works order with the quote's items, for that contractor; the others are told. */
create or replace function public.quote_accept(q uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; p public.purchase_orders; cn text; bn text; y record;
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
  if p.status = 'Awaiting approval' then
    perform public.cx_tell_con(x.contractor_id, format('Your quote for %s (%s) was chosen. The works order follows once it is approved.', r.title, r.ref), false);
  end if;  -- an issued order tells the contractor itself
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'quote_requests', r.id, 'update', auth.uid(), null, jsonb_build_object('summary', format('Accepted %s''s quote for %s (%s), %s + VAT: works order %s %s', cn, r.title, r.ref, to_char(x.amount, 'FM£999,999,990.00'), p.ref, lower(p.status))));
  return jsonb_build_object('po', to_jsonb(p), 'request', r.id);
end $$;

create or replace function public.quote_cancel(req uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare r public.quote_requests; y record; bn text;
begin
  select * into r from public.quote_requests where id = req for update;
  if r.id is null or not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if length(coalesce(trim(why), '')) < 3 then raise exception 'Say why the request is cancelled.'; end if;
  select name into bn from public.buildings where id = r.building_id;
  update public.quote_requests set status = 'Cancelled', reason = left(trim(why), 300), closed_at = now() where id = req;
  for y in select * from public.quotes where request_id = req and status in ('Invited', 'Submitted') loop
    update public.quotes set status = 'Not chosen', decided_at = now(), reason = 'Request cancelled' where id = y.id;
    perform public.cx_tell_con(y.contractor_id, format('Quote request %s at %s (%s) was cancelled: %s', r.ref, bn, r.title, left(trim(why), 100)), false);
  end loop;
end $$;

/* Quote requests for a building, each with its quotes, for staff. */
create or replace function public.quote_list(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('by', (select short_name from public.profiles where id = r.created_by),
           'po_ref', (select ref from public.purchase_orders where id = r.po_id),
           'quotes', (select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('contractor', c.name, 'trade', c.trade, 'insurance_expiry', c.insurance_expiry) order by q.amount nulls last, c.name), '[]'::jsonb)
                        from public.quotes q join public.contractors c on c.id = q.contractor_id where q.request_id = r.id)) order by r.created_at desc), '[]'::jsonb)
    from public.quote_requests r where r.building_id = b and public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(b) $$;

/* The contractor's account now includes their quote requests. */
create or replace function public.cx_quotes() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('ref', r.ref, 'title', r.title, 'scope', r.scope, 'due_by', r.due_by, 'needed_by', r.needed_by, 'req_status', r.status,
           'b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''), 'by', (select full_name from public.profiles where id = r.created_by)) order by r.created_at desc), '[]'::jsonb)
    from public.quotes q join public.quote_requests r on r.id = q.request_id join public.buildings b on b.id = r.building_id
   where q.contractor_id = public.my_contractor() $$;

/* A quote's PDF, for staff on the building or the contractor who sent it. */
create or replace function public.quote_file_ok(path text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.quotes q join public.quote_requests r on r.id = q.request_id
                  where q.file_path = path and (q.contractor_id = public.my_contractor() or (public.is_staff() and public.can_see_building(r.building_id)))) $$;

grant execute on function public.quote_request_create(uuid, text, text, text, text, date, date, uuid[], uuid), public.quote_invite_more(uuid, uuid[]),
  public.cx_quote_submit(uuid, numeric, jsonb, text, date, date, text, text), public.cx_quote_decline(uuid, text), public.quote_accept(uuid), public.quote_cancel(uuid, text),
  public.quote_list(uuid), public.cx_quotes(), public.quote_file_ok(text) to authenticated;

/* Live updates: a quote arriving shows on the staff screen without a refresh. */
do $$ begin
  alter publication supabase_realtime add table public.quotes;
exception when others then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.quote_requests;
exception when others then null; end $$;

-- ===== seed.sql =====
-- Demo data, the same fictional buildings and figures as V13. People are created by scripts/demo-users.mjs.
insert into public.organisations (id, name) values ('00000000-0000-0000-0000-00000000a001', 'JFM Management') on conflict do nothing;

commit;
select 'Part 26 of 29 done' as result;
-- END OF PART 26 OF 29
