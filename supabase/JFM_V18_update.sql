-- JFM V18 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V17.1 or V17.2. Residents portal: maintenance reports (BR) with photos and a progress tracker,
-- and polls on each building notice board. Safe to run again.
begin;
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

create or replace function public.poll_create(b uuid, q text, more text, opts text[], aud text, closes date) returns public.polls
language plpgsql security definer set search_path = public as $$
declare p public.polls; o text[]; bname text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can add a poll.'; end if;
  select array_agg(x) into o from (select trim(x) x from unnest(opts) x where trim(x) <> '') s;
  if coalesce(array_length(o, 1), 0) < 2 or array_length(o, 1) > 6 then raise exception 'Give between 2 and 6 answers.'; end if;
  if (select count(distinct lower(x)) from unnest(o) x) <> array_length(o, 1) then raise exception 'Each answer must be different.'; end if;
  if exists (select 1 from unnest(o) x where length(x) > 80) then raise exception 'Keep each answer under 80 characters.'; end if;
  if length(trim(coalesce(q, ''))) < 5 then raise exception 'Write the question.'; end if;
  if closes is null or closes < current_date then raise exception 'Choose a closing date, today or later.'; end if;
  if closes > current_date + 90 then raise exception 'A poll can run for up to 90 days.'; end if;
  if coalesce(aud, '') not in ('All residents','Leaseholders') then raise exception 'Choose who can vote.'; end if;
  if aud = 'All residents' and public.mentions_money(q || ' ' || coalesce(more, '') || ' ' || array_to_string(o, ' ')) then
    raise exception 'Polls for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  insert into public.polls (org_id, building_id, question, details, options, audience, closes_on)
  values ((select org_id from public.buildings where id = b), b, trim(q), nullif(trim(coalesce(more, '')), ''), to_jsonb(o), aud, closes) returning * into p;
  select name into bname from public.buildings where id = b;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select org_id, id, 'New poll at ' || bname || ': ' || p.question || ' Vote by ' || to_char(closes, 'DD Mon YYYY') || '.', false, '/buildings/' || b || '?tab=board'
    from public.profiles where building_id = b and (role::text = 'leaseholder' or (aud = 'All residents' and role::text = 'tenant'));
  return p;
end $$;

create or replace function public.poll_vote(p uuid, pick int) returns void language plpgsql security definer set search_path = public as $$
declare pl public.polls; me record;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into pl from public.polls where id = p;
  if pl.id is null or me.building_id is distinct from pl.building_id or me.role::text not in ('leaseholder','tenant')
     or (pl.audience = 'Leaseholders' and me.role::text <> 'leaseholder') then raise exception 'This poll is not open to you.'; end if;
  if pl.status <> 'Open' or pl.closes_on < current_date then raise exception 'This poll has closed.'; end if;
  if pick is null or pick < 0 or pick >= jsonb_array_length(pl.options) then raise exception 'Choose one of the answers.'; end if;
  insert into public.poll_votes (poll_id, profile_id, unit_id, choice) values (p, me.id, me.unit_id, pick)
  on conflict (poll_id, profile_id) do update set choice = excluded.choice, voted_at = now();
end $$;

create or replace function public.poll_close(p uuid) returns void language plpgsql security definer set search_path = public as $$
declare pl public.polls;
begin
  select * into pl from public.polls where id = p;
  if pl.id is null or not public.can_edit_building(pl.building_id) then raise exception 'Only staff on this building can close a poll.'; end if;
  if pl.status = 'Closed' then return; end if;
  update public.polls set status = 'Closed', closed_at = now() where id = p;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select distinct pl.org_id, v.profile_id, 'The poll "' || pl.question || '" has closed. See the results on the notice board.', false, '/buildings/' || pl.building_id || '?tab=board'
    from public.poll_votes v where v.poll_id = p;
end $$;

/* The building's polls with results: staff always see counts and turnout; residents see results once they have voted or the poll has closed. */
create or replace function public.poll_list(b uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare me record; st boolean;
begin
  select * into me from public.profiles where id = auth.uid();
  st := public.is_staff() and public.can_see_building(b);
  if not st and me.building_id is distinct from b then return '[]'::jsonb; end if;
  update public.polls set status = 'Closed', closed_at = coalesce(closed_at, now()) where building_id = b and status = 'Open' and closes_on < current_date;
  return coalesce((select jsonb_agg(x order by (x->>'open')::boolean desc, x->>'created_at' desc) from (
    select jsonb_build_object('id', p.id, 'question', p.question, 'details', p.details, 'options', p.options, 'audience', p.audience,
      'closes_on', p.closes_on, 'status', p.status, 'open', p.status = 'Open', 'created_at', p.created_at,
      'by', (select short_name from public.profiles where id = p.created_by),
      'mine', (select choice from public.poll_votes where poll_id = p.id and profile_id = auth.uid()),
      'votes', (select count(*) from public.poll_votes where poll_id = p.id),
      'eligible', (select count(*) from public.profiles where building_id = p.building_id and (role::text = 'leaseholder' or (p.audience = 'All residents' and role::text = 'tenant'))),
      'counts', case when st or p.status = 'Closed' or exists (select 1 from public.poll_votes where poll_id = p.id and profile_id = auth.uid())
        then (select jsonb_agg((select count(*) from public.poll_votes v where v.poll_id = p.id and v.choice = i) order by i) from generate_series(0, jsonb_array_length(p.options) - 1) i)
        else null end) x
    from public.polls p where p.building_id = b
      and (st or p.audience = 'All residents' or me.role::text = 'leaseholder')) s), '[]'::jsonb);
end $$;
grant execute on function public.poll_create(uuid, text, text, text[], text, date), public.poll_vote(uuid, int), public.poll_close(uuid), public.poll_list(uuid) to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.resident_reports; exception when others then null; end;
  begin alter publication supabase_realtime add table public.polls; exception when others then null; end;
end $$;

commit;
