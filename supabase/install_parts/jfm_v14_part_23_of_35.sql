-- JFM V14 setup, part 23 of 35. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 23 of 35 done
begin;

create or replace function public.demand_settings() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('summary', o.demand_summary, 'by', p.short_name, 'at', o.demand_summary_at, 'org', o.name,
                            'gr_notes', o.ground_rent_notes, 'gr_by', g.short_name, 'gr_at', o.ground_rent_notes_at)
    from public.organisations o left join public.profiles p on p.id = o.demand_summary_by left join public.profiles g on g.id = o.ground_rent_notes_by
   where o.id = (select org_id from public.profiles where id = auth.uid()) and (public.is_staff() or public.my_role() = 'leaseholder');
$$;

grant execute on function public.demand_settings() to authenticated;

-- Bring every building's existing figures into the ledger as opening balances.
do $$ declare x record; begin
  for x in select id from public.buildings loop perform public.ledger_bring_in(x.id, 'Opening balance brought into the ledger'); end loop;
end $$;

-- ===== 20261218000026_contractor_v17.sql =====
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

commit;
select 'Part 23 of 35 done' as result;
-- END OF PART 23 OF 35
