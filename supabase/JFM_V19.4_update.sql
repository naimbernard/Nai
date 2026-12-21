-- JFM V19.4 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V19.1 or later. Contractors can propose a visit before quoting and say how long the job takes. Safe to run again.
begin;
/* V19.4: contractors can visit before quoting, and say how long the job takes.
   On a quote request a contractor can either send a price (with when they can start and how long it takes), or say
   they need to see it first and propose a date and time to visit. JFM is told and can confirm the visit (which can
   go on the building calendar). Once they have been, they send the price as usual. */

alter table public.quotes add column if not exists duration text check (duration is null or length(duration) <= 60);
alter table public.quotes add column if not exists visit_at timestamptz;
alter table public.quotes add column if not exists visit_note text check (visit_note is null or length(visit_note) <= 500);
alter table public.quotes add column if not exists visit_ok boolean not null default false;

drop function if exists public.cx_quote_submit(uuid, numeric, jsonb, text, date, date, text, text);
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
  perform public.cx_tell(r.building_id, r.created_by, format('%s %s a quote for %s (%s): %s + VAT%s%s', cn, case when again then 'sent a new' else 'sent' end, r.title, r.ref, to_char(tot, 'FM£999,999,990.00'), coalesce(', can start ' || to_char(start_on, 'DD Mon'), ''), coalesce(', takes ' || nullif(trim(takes), ''), '')), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

/* The contractor needs to see it first: propose a date and time to visit. */
create or replace function public.cx_quote_visit(q uuid, at_ timestamptz, msg text) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; cn text;
begin
  select * into x from public.quotes where id = q and contractor_id = public.my_contractor() for update;
  if x.id is null then raise exception 'Quote request not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id;
  if r.status <> 'Open' or x.status not in ('Invited','Submitted') then raise exception 'This quote request is closed.'; end if;
  if at_ is null or at_ < now() then raise exception 'Choose a date and time in the future.'; end if;
  if at_ > now() + interval '120 days' then raise exception 'Choose a visit within the next 4 months.'; end if;
  update public.quotes set visit_at = at_, visit_note = nullif(left(trim(coalesce(msg, '')), 500), ''), visit_ok = false where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s needs to see %s (%s) before quoting. Proposed visit: %s%s', cn, r.title, r.ref,
    to_char(at_ at time zone 'Europe/London', 'Dy DD Mon, HH24:MI'), coalesce('. ' || nullif(trim(msg), ''), '')), false, '/buildings/' || r.building_id || '?tab=quotes');
  return to_jsonb(x);
end $$;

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

commit;
select 'JFM database is on V19.4' as result;
