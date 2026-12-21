-- JFM V14 setup, part 27 of 36. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 27 of 36 done
begin;

-- ===== 20261220000028_resident_portal.sql =====
/* V18: the residents' portal.
   1. Maintenance reports (BR): residents report a maintenance issue for their building, with photos. Each gets a
      reference (BR1001 onwards), lands in the building's Reports (BR) tab and alerts the building team. Staff move it
      on, raise a work from it, and the resident follows every step.
   2. Polls: staff ask the residents of a building a question; residents vote (and can change their vote until it
      closes); staff see the results and turnout, residents see the results once they have voted. */

/* ---------- 1. Maintenance reports ---------- */
create sequence if not exists public.resident_report_no start 1001;

create table if not exists public.resident_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  raised_by uuid not null references public.profiles (id) default auth.uid(),
  ref text not null,
  category text not null default 'Other' check (category in ('Leak or water','Lights and electrics','Lift','Doors, entry and keys','Heating and hot water','Bins and rubbish','Cleaning','Damage','Pests','Other')),
  location text not null default '' check (length(location) <= 120),
  urgency text not null default 'Normal' check (urgency in ('Normal','Urgent')),
  subject text not null check (length(trim(subject)) between 3 and 120),
  details text not null check (length(trim(details)) between 3 and 2000),
  photos jsonb not null default '[]'::jsonb,      -- [{name, path}] in the v18-resident-reports store
  status text not null default 'Received' check (status in ('Received','Acknowledged','In progress','Resolved','Closed')),
  response text check (response is null or length(response) <= 1000),
  task_id uuid references public.tasks (id) on delete set null,
  history jsonb not null default '[]'::jsonb,     -- [{at, status, note, by}] shown to the resident
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists resident_reports_ref on public.resident_reports (org_id, ref);

create index if not exists resident_reports_building_idx on public.resident_reports (building_id, created_at desc);

alter table public.resident_reports enable row level security;

drop policy if exists rr_read on public.resident_reports;

create policy rr_read on public.resident_reports for select to authenticated using (
  org_id = public.my_org() and (raised_by = auth.uid() or (public.is_staff() and public.can_see_building(building_id))));

drop policy if exists rr_raise on public.resident_reports;

create policy rr_raise on public.resident_reports for insert to authenticated with check (
  raised_by = auth.uid() and not public.is_staff() and building_id = (select building_id from public.profiles where id = auth.uid()));

drop policy if exists rr_staff on public.resident_reports;

create policy rr_staff on public.resident_reports for update to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id));

grant select, insert, update on public.resident_reports to authenticated;

/* The building team: its lead and everyone working on it. */
create or replace function public.building_team_tell(b uuid, msg text, urg boolean, lnk text) returns void language sql security definer set search_path = public as $$
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select distinct p.org_id, p.id, msg, urg, lnk from public.profiles p
   where p.org_id = (select org_id from public.buildings where id = b) and p.role::text not in ('contractor','leaseholder','tenant')
     and p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
     and (p.id = (select lead_id from public.buildings where id = b) or p.id in (select profile_id from public.building_staff where building_id = b)
          or (urg and p.role::text in ('ceo','senior'))) $$;

revoke execute on function public.building_team_tell(uuid, text, boolean, text) from public, anon, authenticated;

create or replace function public.resident_report_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare me record; who text; bname text;
begin
  select * into me from public.profiles where id = auth.uid();
  who := coalesce(me.short_name || coalesce(' (' || me.title || ')', ''), 'JFM');
  select name into bname from public.buildings where id = new.building_id;
  if tg_op = 'INSERT' then
    new.org_id := coalesce(new.org_id, me.org_id); new.unit_id := coalesce(new.unit_id, me.unit_id);
    new.ref := 'BR' || nextval('public.resident_report_no');
    new.status := 'Received'; new.response := null; new.task_id := null;
    if jsonb_typeof(new.photos) <> 'array' or jsonb_array_length(new.photos) > 4 then raise exception 'Up to 4 photos.'; end if;
    if exists (select 1 from jsonb_array_elements(new.photos) x where coalesce(x->>'path', '') not like auth.uid()::text || '/%') then raise exception 'Photos must be your own uploads.'; end if;
    new.history := jsonb_build_array(jsonb_build_object('at', now(), 'status', 'Received', 'note', 'Report received', 'by', coalesce(me.short_name, 'Resident')));
    new.created_at := now(); new.updated_at := now();
    perform public.building_team_tell(new.building_id,
      case when new.urgency = 'Urgent' then 'URGENT maintenance reported at ' else 'Maintenance reported at ' end || bname || ' (' || new.ref || '): ' || new.subject
        || ', by ' || coalesce(me.full_name, 'a resident') || coalesce(', flat ' || (select unit from public.units where id = new.unit_id), ''),
      new.urgency = 'Urgent', '/buildings/' || new.building_id || '?tab=reports');
    return new;
  end if;
  if new.subject <> old.subject or new.details <> old.details or new.raised_by <> old.raised_by or new.building_id <> old.building_id
     or new.category <> old.category or new.location <> old.location or new.photos <> old.photos or new.ref <> old.ref then
    raise exception 'What the resident reported cannot be changed.';
  end if;
  if new.status in ('Resolved','Closed') and new.status <> old.status and coalesce(trim(new.response), '') = '' then
    raise exception 'Say what was done before marking it %.', lower(new.status);
  end if;
  if new.status is distinct from old.status or new.response is distinct from old.response or new.task_id is distinct from old.task_id or new.urgency is distinct from old.urgency then
    new.history := old.history || jsonb_build_array(jsonb_build_object('at', now(), 'status', new.status,
      'note', coalesce(nullif(trim(new.response), ''), case when new.task_id is distinct from old.task_id and new.task_id is not null then 'Linked to a work'
        when new.urgency is distinct from old.urgency then 'Marked ' || lower(new.urgency) else 'Status changed' end), 'by', who));
    new.updated_at := now();
    if new.raised_by <> auth.uid() and (new.status is distinct from old.status or new.response is distinct from old.response) then
      insert into public.notifications (org_id, to_id, body, urgent, link) values (new.org_id, new.raised_by,
        'Your report ' || new.ref || ' "' || new.subject || '" is now ' || lower(new.status) || coalesce(': ' || nullif(trim(new.response), ''), ''), false, '/buildings/' || new.building_id || '?tab=board');
    end if;
  end if;
  return new;
end $$;

drop trigger if exists resident_report_rules on public.resident_reports;

create trigger resident_report_rules before insert or update on public.resident_reports for each row execute function public.resident_report_rules();

drop trigger if exists log_activity on public.resident_reports;

create trigger log_activity after insert or update or delete on public.resident_reports for each row execute function public.log_activity();

/* Photos: residents upload to their own folder; they and staff can read them. */
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('v18-resident-reports', 'v18-resident-reports', false) on conflict (id) do nothing;
    execute $p$drop policy if exists rr_photo_up on storage.objects$p$;
    execute $p$create policy rr_photo_up on storage.objects for insert to authenticated with check (bucket_id = 'v18-resident-reports' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$drop policy if exists rr_photo_read on storage.objects$p$;
    execute $p$create policy rr_photo_read on storage.objects for select to authenticated using (bucket_id = 'v18-resident-reports' and (public.is_staff() or (storage.foldername(name))[1] = auth.uid()::text))$p$;
  end if;
end $$;

/* ---------- 2. Polls ---------- */
create table if not exists public.polls (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  question text not null check (length(trim(question)) between 5 and 200),
  details text check (details is null or length(details) <= 1000),
  options jsonb not null,                          -- ["Yes","No", ...] 2 to 6
  audience text not null default 'All residents' check (audience in ('All residents','Leaseholders')),
  closes_on date not null,
  status text not null default 'Open' check (status in ('Open','Closed')),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists polls_building_idx on public.polls (building_id, created_at desc);

create table if not exists public.poll_votes (
  poll_id uuid not null references public.polls (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  choice int not null,
  voted_at timestamptz not null default now(),
  primary key (poll_id, profile_id)
);

alter table public.polls enable row level security;

alter table public.poll_votes enable row level security;

/* Everything goes through the functions below; residents never read other people's votes. */
drop policy if exists polls_read on public.polls;

create policy polls_read on public.polls for select to authenticated using (
  org_id = public.my_org() and ((public.is_staff() and public.can_see_building(building_id))
    or (building_id = (select building_id from public.profiles where id = auth.uid()) and (audience = 'All residents' or (select role::text from public.profiles where id = auth.uid()) = 'leaseholder'))));

drop policy if exists poll_votes_mine on public.poll_votes;

create policy poll_votes_mine on public.poll_votes for select to authenticated using (profile_id = auth.uid());

grant select on public.polls, public.poll_votes to authenticated;

commit;
select 'Part 27 of 36 done' as result;
-- END OF PART 27 OF 36
