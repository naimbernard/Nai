-- JFM V20.3 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked), or with GitHub Actions, "Update the database".
-- For a database on V19.7 or later: includes V19.8, V20, V20.1, V20.2 (budget alerts) and V20.3 (polls for leaseholders only).
-- Safe to run again, also after the V20.1 or V20.2 file.
begin;
/* V19.8: residents raise a maintenance issue, not a complaint. Only the wording changes: the alert to the building
   lead says "New maintenance issue at", the resident is told "Your maintenance issue ... is now", and a new one starts
   with "Maintenance issue raised". Earlier issues keep the words they were sent with. */
create or replace function public.complaint_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare me record; lead uuid; who text;
begin
  select * into me from public.profiles where id = auth.uid();
  who := coalesce(me.short_name || coalesce(' (' || me.title || ')', ''), 'JFM');
  if tg_op = 'INSERT' then
    new.org_id := coalesce(new.org_id, me.org_id); new.unit_id := coalesce(new.unit_id, me.unit_id);
    new.status := 'Received'; new.response := null; new.task_id := null;
    new.history := jsonb_build_array(jsonb_build_object('at', now(), 'status', 'Received', 'note', 'Maintenance issue raised', 'by', coalesce(me.short_name, 'Resident')));
    new.created_at := now(); new.updated_at := now();
    select lead_id into lead from public.buildings where id = new.building_id;
    if lead is not null then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, lead, 'New maintenance issue at ' || (select name from public.buildings where id = new.building_id) || ': ' || new.subject, false);
    end if;
    return new;
  end if;
  -- Residents cannot change an issue after raising it; staff cannot change what the resident wrote.
  if new.subject <> old.subject or new.details <> old.details or new.raised_by <> old.raised_by or new.building_id <> old.building_id then
    raise exception 'What the resident wrote cannot be changed.';
  end if;
  if new.status in ('Resolved','Closed') and new.status <> old.status and coalesce(trim(new.response), '') = '' then
    raise exception 'Say what was done before marking it %.', lower(new.status);
  end if;
  if new.status is distinct from old.status or new.response is distinct from old.response or new.task_id is distinct from old.task_id then
    new.history := old.history || jsonb_build_array(jsonb_build_object('at', now(), 'status', new.status,
      'note', coalesce(nullif(trim(new.response), ''), case when new.task_id is distinct from old.task_id and new.task_id is not null then 'Linked to a work' else 'Status changed' end), 'by', who));
    new.updated_at := now();
    if new.raised_by <> auth.uid() then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, new.raised_by, 'Your maintenance issue "' || new.subject || '" is now ' || lower(new.status) || coalesce(': ' || nullif(trim(new.response), ''), ''), false);
    end if;
  end if;
  return new;
end $$;

/* V20: the residents' portal, and staff only site details kept from residents.

   1. Staff only site details. A building's door codes and key safe (Access and entry), fire alarm panel, meter and
      stopcock locations, and staff notes are now kept in their own table, which only staff can read. Until now a
      resident could read them through the database, even though the app never showed them. The app still shows staff
      everything on the Site tab; contractors still get the access details on a job they are doing.
   2. Building information for residents. Staff write what residents should know (bins and recycling, parking, the fire
      assembly point, what to do in an emergency, out of hours numbers, the concierge, moving in and out, useful
      numbers). Residents read it on their Building information tab.
   3. Residents' own details. A leaseholder or tenant sees the details JFM holds for them and asks for changes (phone,
      email, address, who lives there, PEEP, emergency contact). The building team checks and approves or rejects each
      request, with a reason; the resident is told. Residents can also confirm their details are still right. */

/* ---------- 1. Staff only site details ---------- */
create table if not exists public.building_private (
  building_id uuid primary key references public.buildings (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  site jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now());
alter table public.building_private enable row level security;
drop policy if exists bp_staff on public.building_private;
create policy bp_staff on public.building_private for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
grant select on public.building_private to authenticated;

insert into public.building_private (building_id, org_id, site)
select id, org_id, jsonb_strip_nulls(jsonb_build_object('access', site->>'access', 'alarm', site->>'alarm', 'meters', site->>'meters', 'stopcock', site->>'stopcock', 'notes', site->>'notes'))
  from public.buildings
on conflict (building_id) do update set site = public.building_private.site || excluded.site;
update public.buildings set site = site - 'access' - 'alarm' - 'meters' - 'stopcock' - 'notes'
 where site ?| array['access', 'alarm', 'meters', 'stopcock', 'notes'];

create or replace function public.set_building_info(b uuid, new_site jsonb default null, new_facts jsonb default null)
returns public.buildings language plpgsql security definer set search_path = public as $$
declare r public.buildings; f text; priv constant text[] := array['access', 'alarm', 'meters', 'stopcock', 'notes'];
begin
  if not public.can_edit_building(b) then raise exception 'You are not on this building.'; end if;
  if new_facts is not null then
    foreach f in array array['acc_issued','hs','fra'] loop
      if (new_facts->>f) is not null and (new_facts->>f)::date > current_date then raise exception 'Dates cannot be in the future.'; end if;
    end loop;
  end if;
  if new_site is not null then
    insert into public.building_private (building_id, org_id, site)
    select b, org_id, (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(new_site) x(k, v) where k = any (priv)) from public.buildings where id = b
    on conflict (building_id) do update set site = excluded.site, updated_at = now();
    new_site := (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(new_site) x(k, v) where not (k = any (priv)));
  end if;
  update public.buildings set site = coalesce(new_site, site), facts = coalesce(new_facts, facts) where id = b returning * into r;
  r.site := r.site || coalesce((select site from public.building_private where building_id = b), '{}'::jsonb);
  return r;
end $$;
grant execute on function public.set_building_info(uuid, jsonb, jsonb) to authenticated;

/* However site details arrive (the Site tab, an import, a direct update), the staff only ones are moved across. */
create or replace function public.building_site_private() returns trigger language plpgsql security definer set search_path = public as $$
declare priv constant text[] := array['access', 'alarm', 'meters', 'stopcock', 'notes'];
begin
  if new.site ?| priv then
    insert into public.building_private (building_id, org_id, site)
    values (new.id, new.org_id, (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(new.site) x(k, v) where k = any (priv)))
    on conflict (building_id) do update set site = public.building_private.site || excluded.site, updated_at = now();
    update public.buildings set site = site - priv where id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists building_site_private on public.buildings;
create trigger building_site_private after insert or update of site on public.buildings for each row execute function public.building_site_private();

/* ---------- 2. Building information for residents ---------- */
alter table public.buildings add column if not exists resident_info jsonb not null default '{}'::jsonb;
create or replace function public.set_resident_info(b uuid, info jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not (public.is_staff() and public.can_edit_building(b)) then raise exception 'Only the building team can change building information.'; end if;
  if jsonb_typeof(info) <> 'object' then raise exception 'Building information must be a set of sections.'; end if;
  for k in select jsonb_object_keys(info) loop
    if k not in ('bins', 'parking', 'assembly', 'emergency', 'out_of_hours', 'concierge', 'moving', 'useful', 'other') then raise exception 'Unknown section %.', k; end if;
    if length(coalesce(info->>k, '')) > 2000 then raise exception 'Each section can be up to 2,000 characters.'; end if;
  end loop;
  if exists (select 1 from jsonb_each_text(info) x where x.value ~* '(key ?safe|door ?code|alarm ?code|code is|pin is)') then
    raise exception 'Do not put door codes, key safe or alarm codes in information residents can see.'; end if;
  update public.buildings set resident_info = jsonb_strip_nulls(info) where id = b;
  return info;
end $$;
grant execute on function public.set_resident_info(uuid, jsonb) to authenticated;

/* ---------- 3. Residents' own details ---------- */
create table if not exists public.detail_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  profile_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('leaseholder', 'tenant')),
  changes jsonb not null,
  before jsonb not null default '{}'::jsonb,
  note text check (note is null or length(note) <= 300),
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected', 'Withdrawn')),
  reason text, decided_by uuid references public.profiles (id), decided_at timestamptz,
  created_at timestamptz not null default now());
alter table public.detail_requests enable row level security;
drop policy if exists dr_read on public.detail_requests;
create policy dr_read on public.detail_requests for select to authenticated using (profile_id = auth.uid() or (public.is_staff() and public.can_see_building(building_id)));
grant select on public.detail_requests to authenticated;

create or replace function public.detail_fields(kind text) returns text[] language sql immutable as $$
  select case when kind = 'leaseholder' then array['lh_phone', 'lh_email', 'lh_addr', 'occ', 'help', 'help_note', 'ec_name', 'ec_rel', 'ec_phone']
              else array['t_phone', 't_email', 'occ', 'help', 'help_note', 'ec_name', 'ec_rel', 'ec_phone'] end $$;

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

create or replace function public.privacy_default() returns text language sql immutable as $notice_fn$ select $notice$DRAFT: JFM must check this notice with its data protection lead before real residents use the platform.

How JFM Management uses your information

Who we are
JFM Management manages your building on behalf of the landlord or the resident management company. We use this platform to run the building: repairs, notices, service charges and safety.

What we hold about you
Your name, flat, phone, email and correspondence address; who lives in the flat; your emergency contact; whether you need a Personal Emergency Evacuation Plan (PEEP) and what help you need; for leaseholders, your service charge and ground rent account, demands, payments and letters; repairs and maintenance issues you raise, with any photos; your votes in polls; and a record of what you do on the platform.

Why we use it
To manage the building under your lease or tenancy; to meet our legal duties (for example service charge law and fire safety); to keep you and others safe in an emergency; and to run the building well. We hold PEEP information so the fire service and the building team can help you leave safely; we only use it for that.

Who sees it
The JFM team. The landlord or resident management company, only what they need (never your personal details or your own balance unless the law requires it). Contractors see your flat and contact details only when they need access for a repair. Our accountants and auditors, and lawyers if there is a dispute. We never sell your information.

How long we keep it
While you live in or own the flat, and then for as long as the law requires for accounts and records (usually 6 years after the end of the service charge year, 15 years for building safety records).

Your rights
You can ask for a copy of what we hold, ask us to correct it (you can change your own details under My details), and in some cases ask us to delete it or stop using it. You can complain to the Information Commissioner's Office (ico.org.uk).

Contractors
If you work for a contractor, we hold your name, company, phone, email, insurance, certificates and site cards, the jobs you do and the photos and invoices you send, to manage the work and keep the buildings safe.

Contact
Email your building team, or JFM Management's data protection lead.$notice$::text $notice_fn$;
insert into public.privacy_notice (org_id, body) select id, public.privacy_default() from public.organisations on conflict (org_id) do nothing;
/* Every new company starts with the draft. */
create or replace function public.privacy_for_new_org() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.privacy_notice (org_id, body) values (new.id, public.privacy_default()) on conflict (org_id) do nothing; return null; end $$;
drop trigger if exists privacy_for_new_org on public.organisations;
create trigger privacy_for_new_org after insert on public.organisations for each row execute function public.privacy_for_new_org();

/* The notice, its version, and whether the signed in person has accepted this version. */
create or replace function public.privacy_get() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('body', n.body, 'version', n.version, 'draft', n.draft, 'at', n.updated_at,
    'by', (select full_name from public.profiles where id = n.updated_by),
    'accepted', coalesce(p.privacy_version, 0) >= n.version, 'accepted_at', p.privacy_at, 'staff', public.is_staff(),
    'count', case when public.is_ceo_level() then (select jsonb_build_object('accepted', count(*) filter (where q.privacy_version >= n.version), 'all', count(*)) from public.profiles q where q.org_id = n.org_id) end)
  from public.profiles p join public.privacy_notice n on n.org_id = p.org_id where p.id = auth.uid() $$;
grant execute on function public.privacy_get() to authenticated;

create or replace function public.privacy_accept(v integer) returns void language plpgsql security definer set search_path = public as $$
begin
  if v <> (select version from public.privacy_notice where org_id = public.my_org()) then raise exception 'The notice has changed. Read the new version.'; end if;
  update public.profiles set privacy_version = v, privacy_at = now() where id = auth.uid();
end $$;
grant execute on function public.privacy_accept(integer) to authenticated;

/* The CEO or a master admin changes the notice. A real change asks everyone to read and accept it again. */
create or replace function public.privacy_set(txt text, ask_again boolean, final boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can change the privacy notice.'; end if;
  if length(coalesce(trim(txt), '')) < 50 then raise exception 'The notice is too short.'; end if;
  update public.privacy_notice set body = trim(txt), version = version + case when ask_again then 1 else 0 end, draft = not final, updated_by = auth.uid(), updated_at = now()
   where org_id = public.my_org();
end $$;
grant execute on function public.privacy_set(text, boolean, boolean) to authenticated;

/* Anyone, signed in or not, can read the notice from the sign in page. One company for now. */
create or replace function public.privacy_public() returns text language sql stable security definer set search_path = public as $$
  select body from public.privacy_notice order by updated_at limit 1 $$;
grant execute on function public.privacy_public() to anon, authenticated;

-- JFM V20.1: contractors tell JFM, in one tap, that an invoice has been paid.
-- An approved invoice is marked paid on the date they give and JFM's accounts are told.
-- An invoice still waiting for approval is noted as paid by the contractor, and JFM is told to approve it.

alter table public.invoices add column if not exists cx_received_on date;
alter table public.invoices add column if not exists cx_received_at timestamptz;

create or replace function public.cx_paid(inv uuid, d date) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); v public.invoices; cn text; o public.purchase_orders;
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  select * into v from public.invoices where id = inv and contractor_id = c and from_contractor for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v.status = 'Paid' then raise exception 'This invoice is already marked as paid.'; end if;
  if v.status = 'Rejected' then raise exception 'This invoice was not approved. Message JFM if you were paid for it.'; end if;
  if v.cx_received_on is not null then raise exception 'You have already told JFM this invoice is paid.'; end if;
  d := coalesce(d, current_date);
  if d > current_date then raise exception 'The paid date cannot be in the future.'; end if;
  if d < v.date then raise exception 'The paid date cannot be before the invoice date.'; end if;
  select name into cn from public.contractors where id = c;
  select * into o from public.purchase_orders where id = v.po_id;
  if v.status = 'Approved' then
    update public.invoices set cx_received_on = d, cx_received_at = now(), status = 'Paid', paid_on = d where id = inv returning * into v;
    perform public.cx_tell(v.building_id, o.raised_by, format('%s confirmed invoice %s (%s + VAT) was paid on %s. It is now marked as paid.',
      cn, v.inv_no, to_char(v.amount, 'FM£999,999,990.00'), to_char(d, 'FMDD FMMonth YYYY')), false, '/approvals');
  else
    update public.invoices set cx_received_on = d, cx_received_at = now() where id = inv returning * into v;
    perform public.cx_tell(v.building_id, o.raised_by, format('%s says invoice %s (%s + VAT) was paid on %s, but it is still waiting for approval. Approve it, then mark it as paid.',
      cn, v.inv_no, to_char(v.amount, 'FM£999,999,990.00'), to_char(d, 'FMDD FMMonth YYYY')), true, '/approvals');
  end if;
  return jsonb_build_object('id', v.id, 'status', v.status, 'paid_on', v.paid_on, 'cx_received_on', v.cx_received_on);
end $$;
revoke execute on function public.cx_paid(uuid, date) from public, anon;
grant execute on function public.cx_paid(uuid, date) to authenticated;

/* The contractor is not told about a payment they reported themselves. */
create or replace function public.cx_invoice_news() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.from_contractor and new.contractor_id is not null and new.status is distinct from old.status
     and not (new.status = 'Paid' and new.cx_received_at is not null and old.cx_received_at is null) then
    perform public.cx_tell_con(new.contractor_id, case new.status
      when 'Approved' then format('Invoice %s for %s + VAT was approved. Payment follows.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'))
      when 'Rejected' then format('Invoice %s was not approved: %s. Message JFM if you have questions.', new.inv_no, coalesce(new.reason, 'no reason given'))
      when 'Paid' then format('Invoice %s for %s + VAT was paid%s.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'), case when new.paid_on is not null then ' on ' || to_char(new.paid_on, 'FMDD FMMonth YYYY') else '' end)
      else format('Invoice %s is now: %s.', new.inv_no, new.status) end, new.status = 'Rejected');
  end if;
  return new;
end $$;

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
        'decided_at', v.decided_at, 'paid_on', v.paid_on, 'cx_received_on', v.cx_received_on, 'file_name', v.file_name, 'created_at', v.created_at) order by v.created_at desc)
       from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 40) n), '[]'::jsonb),
    'alerts', exists (select 1 from public.push_subscriptions where profile_id = auth.uid()));
end $$;

-- JFM V20.2: approving an invoice tells the building team what it did to the budget.
-- One line per approval: the amount added to each heading and how much of its budget is now used.
-- Passing 80% of a heading's budget is flagged in that line. Going over 100% sends an urgent alert,
-- which also reaches the CEO and senior managers. Safe to run again.

create or replace function public.add_invoice_to_budget(v public.invoices) returns void language plpgsql security definer set search_path = public as $$
declare p record; lid uuid; l public.budget_lines; before_ numeric; pct int; bname text; parts text[] := '{}'; overs text[] := '{}'; ye date;
  m text := 'FM£999,999,990.00';
begin
  ye := public.year_end_for(v.building_id, v.date);
  for p in select x.heading, x.schedule, sum(x.amount) amount from public.invoice_parts(v) x group by x.heading, x.schedule loop
    lid := public.budget_line_for(v.building_id, ye, p.heading, p.schedule);
    if lid is null then
      parts := parts || format('%s on %s (no budget line for it this year)', to_char(p.amount, m), p.heading);
      continue;
    end if;
    update public.budget_lines set actual = actual + p.amount where id = lid returning * into l;
    before_ := l.actual - p.amount;
    if l.budget > 0 then
      pct := round(l.actual / l.budget * 100);
      parts := parts || format('%s added to %s: %s of %s used (%s%%)%s', to_char(p.amount, m), p.heading,
        to_char(l.actual, m), to_char(l.budget, m), pct,
        case when before_ < l.budget * 0.8 and l.actual >= l.budget * 0.8 and l.actual <= l.budget then '. Now over 80% of its budget' else '' end);
      if before_ <= l.budget and l.actual > l.budget then
        overs := overs || format('%s is %s over budget (%s%% of %s)', p.heading, to_char(l.actual - l.budget, m), pct, to_char(l.budget, m));
      end if;
    else
      parts := parts || format('%s added to %s: %s spent, no budget set for this heading', to_char(p.amount, m), p.heading, to_char(l.actual, m));
    end if;
  end loop;
  select name into bname from public.buildings where id = v.building_id;
  if array_length(parts, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Invoice %s (%s) approved at %s. %s.', coalesce(v.inv_no, 'without a number'),
      coalesce(v.supplier, 'supplier'), bname, array_to_string(parts, '; ')), false, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
  if array_length(overs, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Over budget at %s: %s, after invoice %s.', bname, array_to_string(overs, '; '),
      coalesce(v.inv_no, 'without a number')), true, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
end $$;

-- JFM V20.3: only leaseholders take part in polls. Tenants do not see polls, are not told about them and cannot vote.
-- Every poll, old and new, is for leaseholders only. Safe to run again.

update public.polls set audience = 'Leaseholders' where audience is distinct from 'Leaseholders';
alter table public.polls alter column audience set default 'Leaseholders';

create or replace function public.polls_leaseholders() returns trigger language plpgsql as $$
begin new.audience := 'Leaseholders'; return new; end $$;
drop trigger if exists polls_leaseholders on public.polls;
create trigger polls_leaseholders before insert or update on public.polls for each row execute function public.polls_leaseholders();

/* Same as before, except the audience is always leaseholders, so tenants are never told about a poll. */
create or replace function public.poll_create(b uuid, q text, more text, opts text[], aud text, closes date) returns public.polls
language plpgsql security definer set search_path = public as $$
declare p public.polls; o text[]; bname text;
begin
  aud := 'Leaseholders';
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can add a poll.'; end if;
  select array_agg(x) into o from (select trim(x) x from unnest(opts) x where trim(x) <> '') s;
  if coalesce(array_length(o, 1), 0) < 2 or array_length(o, 1) > 6 then raise exception 'Give between 2 and 6 answers.'; end if;
  if (select count(distinct lower(x)) from unnest(o) x) <> array_length(o, 1) then raise exception 'Each answer must be different.'; end if;
  if exists (select 1 from unnest(o) x where length(x) > 80) then raise exception 'Keep each answer under 80 characters.'; end if;
  if length(trim(coalesce(q, ''))) < 5 then raise exception 'Write the question.'; end if;
  if closes is null or closes < current_date then raise exception 'Choose a closing date, today or later.'; end if;
  if closes > current_date + 90 then raise exception 'A poll can run for up to 90 days.'; end if;
  insert into public.polls (org_id, building_id, question, details, options, audience, closes_on)
  values ((select org_id from public.buildings where id = b), b, trim(q), nullif(trim(coalesce(more, '')), ''), to_jsonb(o), aud, closes) returning * into p;
  select name into bname from public.buildings where id = b;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select org_id, id, 'New poll at ' || bname || ': ' || p.question || ' Vote by ' || to_char(closes, 'DD Mon YYYY') || '.', false, '/buildings/' || b || '?tab=board'
    from public.profiles where building_id = b and role::text = 'leaseholder' and unit_id is not null;
  return p;
end $$;

commit;
