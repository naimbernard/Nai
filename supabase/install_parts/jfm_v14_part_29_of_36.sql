-- JFM V14 setup, part 29 of 36. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 29 of 36 done
begin;

/* Staff: the flats on a work, with their threads' size. */
create or replace function public.work_flats_list(t uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tk public.tasks;
begin
  select * into tk from public.tasks where id = t;
  if tk.id is null or not (public.is_staff() and public.can_see_building(tk.building_id)) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('unit_id', wf.unit_id, 'unit', un.unit, 'can_comment', wf.can_comment, 'added_at', wf.added_at,
      'people', (select string_agg(full_name, ', ') from public.profiles where unit_id = wf.unit_id and role::text in ('leaseholder','tenant')),
      'comments', (select count(*) from public.work_comments c where c.task_id = t and c.unit_id = wf.unit_id),
      'last_resident', (select max(c.created_at) from public.work_comments c join public.profiles a on a.id = c.author_id where c.task_id = t and c.unit_id = wf.unit_id and a.role::text in ('leaseholder','tenant')))
    order by un.unit) from public.work_flats wf join public.units un on un.id = wf.unit_id where wf.task_id = t), '[]'::jsonb);
end $$;

/* One flat's thread on a work: staff on the building, or a resident of that flat. */
create or replace function public.work_thread(t uuid, u uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tk public.tasks;
begin
  select * into tk from public.tasks where id = t;
  if tk.id is null then return '[]'::jsonb; end if;
  if not ((public.is_staff() and public.can_see_building(tk.building_id))
          or exists (select 1 from public.profiles p join public.work_flats wf on wf.unit_id = p.unit_id and wf.task_id = t where p.id = auth.uid() and p.unit_id = u)) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'at', c.created_at, 'mine', c.author_id = auth.uid(),
      'staff', a.role::text not in ('leaseholder','tenant'),
      'who', case when a.role::text in ('leaseholder','tenant') then a.full_name else coalesce(a.short_name, 'JFM') || coalesce(' (' || a.title || ')', '') end) order by c.created_at)
    from public.work_comments c join public.profiles a on a.id = c.author_id where c.task_id = t and c.unit_id = u), '[]'::jsonb);
end $$;

create or replace function public.work_comment_add(t uuid, u uuid, msg text) returns void language plpgsql security definer set search_path = public as $$
declare tk public.tasks; me record; wf public.work_flats; flat text;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into tk from public.tasks where id = t;
  select * into wf from public.work_flats where task_id = t and unit_id = u;
  if tk.id is null or wf.task_id is null then raise exception 'This work is not shared with that flat.'; end if;
  if length(trim(coalesce(msg, ''))) = 0 then raise exception 'Write a comment.'; end if;
  if length(msg) > 1000 then raise exception 'Keep a comment under 1000 characters.'; end if;
  select unit into flat from public.units where id = u;
  if me.role::text in ('leaseholder','tenant') then
    if me.unit_id is distinct from u then raise exception 'You can only comment for your own flat.'; end if;
    if not wf.can_comment then raise exception 'Comments are not open on this work. Contact the team instead.'; end if;
    if tk.stage >= 4 then raise exception 'This work is complete, so comments are closed.'; end if;
    insert into public.work_comments (task_id, unit_id, body) values (t, u, trim(msg));
    insert into public.notifications (org_id, to_id, body, urgent, task_id)
    select distinct p.org_id, p.id, me.full_name || ' (flat ' || flat || ') commented on "' || tk.title || '": ' || left(trim(msg), 120), false, t
      from public.profiles p where p.id in (tk.owner_id, (select lead_id from public.buildings where id = tk.building_id)) or p.id in (select profile_id from public.building_staff where building_id = tk.building_id);
  elsif public.is_staff() and public.can_edit_building(tk.building_id) then
    insert into public.work_comments (task_id, unit_id, body) values (t, u, trim(msg));
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'The team replied on "' || tk.title || '": ' || left(trim(msg), 120), false, '/buildings/' || tk.building_id || '?tab=works'
      from public.profiles p where p.unit_id = u and p.role::text in ('leaseholder','tenant');
  else
    raise exception 'You cannot comment on this work.';
  end if;
end $$;

grant execute on function public.resident_works(uuid), public.work_flat_set(uuid, uuid, boolean, boolean), public.work_flats_list(uuid), public.work_thread(uuid, uuid), public.work_comment_add(uuid, uuid, text) to authenticated;

-- ===== 20261220000030_rmc.sql =====
/* V19: Resident Management Company (RMC) accounts.
   On request, the CEO (or a master admin) gives a building's RMC its own account(s): directors or the company
   secretary. They see more of their building than a leaseholder, within limits the CEO sets per building, and
   interact with jobs: comment on works and request new ones.

   What an RMC account can be given (per building, CEO only):
     works          works in progress and recently completed (title, stage, due, public description)
     works_comment  a conversation with the team on each work
     works_request  ask for a new job (lands in Reports (BR), marked as from the RMC)
     compliance     compliance register, insurance and site inspection results
     budget         this year's budget against spend, by heading
     reports        maintenance reported by residents, anonymised (no names or flats)
     invoices       supplier invoices on the building (supplier, heading, amount, status)
     arrears        the total owed by leaseholders (never who owes what)
   Never: residents' personal details, individual balances, staff notes, bank details, or other buildings.

   An RMC account is a resident-type profile (role leaseholder) with no flat, linked in rmc_members. It does not vote
   in residents' polls and is not counted as a resident. If a director is also a leaseholder, they keep a separate
   resident login for their flat. */

create table if not exists public.rmc_access (
  building_id uuid primary key references public.buildings (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  company text not null default '' check (length(company) <= 120),
  perms jsonb not null default '{"works":true,"works_comment":true,"works_request":true,"compliance":true,"budget":true,"reports":true,"invoices":false,"arrears":false}'::jsonb,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);

create table if not exists public.rmc_members (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  position text not null default 'Director' check (length(position) between 2 and 60),
  active boolean not null default true,
  added_by uuid references public.profiles (id),
  added_at timestamptz not null default now()
);

create table if not exists public.rmc_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  author_id uuid not null references public.profiles (id) default auth.uid(),
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);

alter table public.rmc_access enable row level security;

alter table public.rmc_members enable row level security;

alter table public.rmc_comments enable row level security;

revoke all on public.rmc_access, public.rmc_members, public.rmc_comments from anon, authenticated;

create or replace function public.is_ceo_level() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role::text in ('ceo','admin') from public.profiles where id = auth.uid()), false) $$;

/* The building of the signed in RMC account, if any. */
create or replace function public.my_rmc() returns uuid language sql stable security definer set search_path = public as $$
  select m.building_id from public.rmc_members m where m.profile_id = auth.uid() and m.active $$;

create or replace function public.rmc_can(p text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (a.perms->>p)::boolean from public.rmc_access a where a.building_id = public.my_rmc()), false) $$;

/* An RMC account is not a resident: no polls. */
create or replace function public.poll_vote(p uuid, pick int) returns void language plpgsql security definer set search_path = public as $$
declare pl public.polls; me record;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into pl from public.polls where id = p;
  if pl.id is null or me.building_id is distinct from pl.building_id or me.role::text not in ('leaseholder','tenant') or me.unit_id is null
     or (pl.audience = 'Leaseholders' and me.role::text <> 'leaseholder') then raise exception 'This poll is not open to you.'; end if;
  if pl.status <> 'Open' or pl.closes_on < current_date then raise exception 'This poll has closed.'; end if;
  if pick is null or pick < 0 or pick >= jsonb_array_length(pl.options) then raise exception 'Choose one of the answers.'; end if;
  insert into public.poll_votes (poll_id, profile_id, unit_id, choice) values (p, me.id, me.unit_id, pick)
  on conflict (poll_id, profile_id) do update set choice = excluded.choice, voted_at = now();
end $$;

/* ---------- CEO: settings and accounts ---------- */
create or replace function public.rmc_settings(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  return jsonb_build_object(
    'company', (select company from public.rmc_access where building_id = b),
    'perms', coalesce((select perms from public.rmc_access where building_id = b), '{"works":true,"works_comment":true,"works_request":true,"compliance":true,"budget":true,"reports":true,"invoices":false,"arrears":false}'::jsonb),
    'set_up', exists (select 1 from public.rmc_access where building_id = b),
    'can_edit', public.is_ceo_level() and public.can_see_building(b),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email, 'position', m.position, 'active', m.active, 'added_at', m.added_at) order by p.full_name)
       from public.rmc_members m join public.profiles p on p.id = m.profile_id where m.building_id = b), '[]'::jsonb));
end $$;

commit;
select 'Part 29 of 36 done' as result;
-- END OF PART 29 OF 36
