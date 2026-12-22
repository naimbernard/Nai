-- JFM V14 setup, part 34 of 39. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 34 of 39 done
begin;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('v19-notice-files', 'v19-notice-files', false) on conflict (id) do nothing;
    execute $p$drop policy if exists nf_up on storage.objects$p$;
    execute $p$create policy nf_up on storage.objects for insert to authenticated with check (bucket_id = 'v19-notice-files' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$drop policy if exists nf_read on storage.objects$p$;
    execute $p$create policy nf_read on storage.objects for select to authenticated using (bucket_id = 'v19-notice-files' and (
      (public.is_staff() and public.can_see_building(((storage.foldername(name))[1])::uuid))
      or exists (select 1 from public.notices n where n.files @> jsonb_build_array(jsonb_build_object('path', name)))))$p$;
  end if;
end $$;

-- ===== 20261221000036_maintenance_wording.sql =====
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

-- ===== 20261222000037_resident_portal_v20.sql =====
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

commit;
select 'Part 34 of 39 done' as result;
-- END OF PART 34 OF 39
