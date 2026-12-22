-- JFM V14 setup, part 35 of 40. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 35 of 40 done
begin;

/* What JFM holds for the signed in resident, only the fields that are theirs, and any request waiting. */
create or replace function public.my_details() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.profiles; u public.units; k text;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.role::text not in ('leaseholder', 'tenant') or me.unit_id is null then raise exception 'Only residents have details here.'; end if;
  select * into u from public.units where id = me.unit_id;
  k := me.role::text;
  return jsonb_build_object('kind', k, 'unit', u.unit, 'unit_code', u.unit_code, 'building', (select name from public.buildings where id = u.building_id),
    'name', case when k = 'leaseholder' then u.leaseholder else u.tenant end,
    'details', (select coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb) from jsonb_each(u.details) x where x.key = any (public.detail_fields(k))),
    'checked', u.details->>'checked', 'confirmed', u.details->>(k || '_confirmed'),
    'pending', (select to_jsonb(r) from public.detail_requests r where r.unit_id = u.id and r.profile_id = me.id and r.status = 'Pending' order by created_at desc limit 1),
    'history', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (select * from public.detail_requests where unit_id = u.id and profile_id = me.id order by created_at desc limit 10) r), '[]'::jsonb));
end $$;

grant execute on function public.my_details() to authenticated;

create or replace function public.detail_request(changes jsonb, msg text default null) returns public.detail_requests
language plpgsql security definer set search_path = public as $$
declare me public.profiles; u public.units; r public.detail_requests; k text; f text; ch jsonb := '{}'::jsonb; bf jsonb := '{}'::jsonb; bname text;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.role::text not in ('leaseholder', 'tenant') or me.unit_id is null then raise exception 'Only residents can ask to change their details.'; end if;
  select * into u from public.units where id = me.unit_id; k := me.role::text;
  if jsonb_typeof(changes) <> 'object' then raise exception 'Nothing to change.'; end if;
  for f in select jsonb_object_keys(changes) loop
    if not (f = any (public.detail_fields(k))) then raise exception 'You cannot change %.', f; end if;
    if length(coalesce(changes->>f, '')) > 300 then raise exception 'Each detail can be up to 300 characters.'; end if;
    if coalesce(changes->>f, '') is distinct from coalesce(u.details->>f, '') then ch := ch || jsonb_build_object(f, changes->f); bf := bf || jsonb_build_object(f, coalesce(u.details->f, 'null'::jsonb)); end if;
  end loop;
  if ch = '{}'::jsonb then raise exception 'Nothing has changed.'; end if;
  if ch ? 'help' and (ch->>'help') not in ('yes', 'no') then raise exception 'Say yes or no for PEEP required.'; end if;
  if ch ? 'occ' and (ch->>'occ') !~ '^[0-9]{1,2}$' then raise exception 'People living in the flat must be a number.'; end if;
  update public.detail_requests set status = 'Withdrawn', decided_at = now(), reason = 'Replaced by a newer request' where unit_id = u.id and profile_id = me.id and status = 'Pending';
  insert into public.detail_requests (org_id, building_id, unit_id, profile_id, kind, changes, before, note)
  values (u.org_id, u.building_id, u.id, me.id, k, ch, bf, nullif(trim(coalesce(msg, '')), '')) returning * into r;
  select name into bname from public.buildings where id = u.building_id;
  perform public.building_team_tell(u.building_id, format('%s (flat %s, %s) asked to update their details at %s. Check and approve them on People.', me.full_name, u.unit, k, bname),
    (ch ? 'help'), '/buildings/' || u.building_id || '?tab=people');
  return r;
end $$;

grant execute on function public.detail_request(jsonb, text) to authenticated;

create or replace function public.detail_decide(req uuid, ok boolean, why text default null) returns public.detail_requests
language plpgsql security definer set search_path = public as $$
declare r public.detail_requests; me public.profiles;
begin
  select * into r from public.detail_requests where id = req for update;
  if r.id is null then raise exception 'Request not found.'; end if;
  if not (public.is_staff() and public.can_edit_building(r.building_id)) then raise exception 'Only the building team can decide this.'; end if;
  if r.status <> 'Pending' then raise exception 'This request has already been %.', lower(r.status); end if;
  if not ok and length(trim(coalesce(why, ''))) < 3 then raise exception 'Say why, so the resident knows.'; end if;
  select * into me from public.profiles where id = auth.uid();
  if ok then
    update public.units set details = details || r.changes || jsonb_build_object('checked', current_date::text) where id = r.unit_id;
  end if;
  update public.detail_requests set status = case when ok then 'Approved' else 'Rejected' end, reason = nullif(trim(coalesce(why, '')), ''), decided_by = me.id, decided_at = now()
   where id = req returning * into r;
  insert into public.notifications (org_id, to_id, body, link)
  values (r.org_id, r.profile_id, case when ok then 'Your details have been updated. Thank you.' else 'Your request to update your details was not approved: ' || trim(why) end, '/buildings/' || r.building_id || '?tab=mydetails');
  return r;
end $$;

grant execute on function public.detail_decide(uuid, boolean, text) to authenticated;

create or replace function public.detail_confirm() returns void language plpgsql security definer set search_path = public as $$
declare me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.role::text not in ('leaseholder', 'tenant') or me.unit_id is null then raise exception 'Only residents can confirm their details.'; end if;
  update public.units set details = details || jsonb_build_object(me.role::text || '_confirmed', current_date::text) where id = me.unit_id;
end $$;

grant execute on function public.detail_confirm() to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'detail_requests') then
    alter publication supabase_realtime add table public.detail_requests; end if;
end $$;

/* The contractor portal reads the access details from the staff only table. */
create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) - 'details' || jsonb_build_object('details', coalesce(x.details, '{}'::jsonb) - 'warned') from public.contractors x where x.id = c),
    'me', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'short_name', p.short_name, 'email', p.email, 'phone', p.phone) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''),
        'b_site', case when o.status = 'Issued' and coalesce(o.cx_status, 'New') <> 'Declined' then jsonb_strip_nulls(jsonb_build_object('access', (select bp.site->>'access' from public.building_private bp where bp.building_id = b.id), 'parking', b.site->>'parking', 'contacts', b.site->>'contacts', 'notes', b.site->>'notes')) end,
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

-- ===== 20261222000038_privacy.sql =====
/* V20: data protection. A privacy notice that every resident, contractor and RMC account reads and accepts on first
   sign in (and again when it changes), and a short set of rules every member of staff accepts, now that everyone
   working can open every building. The CEO or a master admin edits the notice in Settings. The text put in here is a
   draft for JFM to check with its data protection lead; the platform does not decide the wording. */

create table if not exists public.privacy_notice (
  org_id uuid primary key references public.organisations (id),
  body text not null check (length(body) between 50 and 40000),
  version integer not null default 1,
  draft boolean not null default true,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now());

alter table public.privacy_notice enable row level security;

drop policy if exists pn_read on public.privacy_notice;

create policy pn_read on public.privacy_notice for select to authenticated using (org_id = public.my_org());

grant select on public.privacy_notice to authenticated;

alter table public.profiles add column if not exists privacy_version integer;

alter table public.profiles add column if not exists privacy_at timestamptz;

commit;
select 'Part 35 of 40 done' as result;
-- END OF PART 35 OF 40
