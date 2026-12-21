-- JFM: everything from V18.1 to V19.2 in one go. Safe to run even if some or all of it is already in.
-- Supabase, SQL Editor, New query, paste all of this, Run (choose "Run without RLS" if asked).
-- Runs V18.1, then V19, then V19.1, in that order. V19.2 needed no database change.

-- JFM V18.1 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V18. Flats involved in a work with a private comment thread per flat, and residents read works
-- only through resident_works() (no internal notes, staff notes, checklists or files). Safe to run again.
begin;
/* V18.1: flats involved in a work, and a private comment thread per flat.
   A manager can link a work to the flats it directly involves. Those residents follow the work (even when it is
   internal) and, if allowed, comment on it; staff reply in the same thread. Each flat sees only its own thread.

   Also closes a gap: residents no longer read the tasks table directly. They get works through resident_works(),
   which returns only what residents may see (title, stage, due date, public description), never internal notes,
   staff notes, checklists, files or assignment. */

create table if not exists public.work_flats (
  task_id uuid not null references public.tasks (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  can_comment boolean not null default true,
  added_by uuid references public.profiles (id) default auth.uid(),
  added_at timestamptz not null default now(),
  primary key (task_id, unit_id)
);
create table if not exists public.work_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  author_id uuid not null references public.profiles (id) default auth.uid(),
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists work_comments_idx on public.work_comments (task_id, unit_id, created_at);
alter table public.work_flats enable row level security;
alter table public.work_comments enable row level security;
/* Read and write only through the functions below. */
revoke all on public.work_flats, public.work_comments from anon, authenticated;

/* Residents stop reading tasks (and their notes, steps and files) directly. */
drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated using (
  (building_id is null and owner_id = auth.uid())
  or (building_id is not null and public.is_staff() and public.can_see_building(building_id))
  or (assign->>'to')::uuid = auth.uid());

/* What a resident may see of a building's works. */
create or replace function public.resident_works(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'org_id', t.org_id, 'building_id', t.building_id, 'ref', t.ref, 'title', t.title, 'category', t.category,
    'priority', t.priority, 'stage', t.stage, 'due', t.due, 'visibility', t.visibility, 'description', t.description, 'created_at', t.created_at, 'updated_at', t.updated_at,
    'owner_id', null, 'internal_note', null, 'assign', null, 'repeat', null,
    'my_flat', wf.unit_id is not null, 'can_comment', coalesce(wf.can_comment, false)) order by t.due nulls last), '[]'::jsonb)
  from public.tasks t
  join public.profiles me on me.id = auth.uid() and me.building_id = t.building_id and me.role::text in ('leaseholder','tenant')
  left join public.work_flats wf on wf.task_id = t.id and wf.unit_id = me.unit_id
  where t.building_id = b and (t.visibility = 'Residents' or wf.unit_id is not null) $$;

/* Staff link or unlink a flat, and choose whether it can comment. */
create or replace function public.work_flat_set(t uuid, u uuid, link boolean, comment boolean) returns void
language plpgsql security definer set search_path = public as $$
declare tk public.tasks; un public.units; was boolean;
begin
  select * into tk from public.tasks where id = t;
  if tk.id is null or tk.building_id is null or not public.can_edit_building(tk.building_id) then raise exception 'Only staff on this building can change who follows this work.'; end if;
  select * into un from public.units where id = u;
  if un.id is null or un.building_id <> tk.building_id then raise exception 'That flat is not in this building.'; end if;
  was := exists (select 1 from public.work_flats where task_id = t and unit_id = u);
  if not link then delete from public.work_flats where task_id = t and unit_id = u; return; end if;
  insert into public.work_flats (task_id, unit_id, can_comment) values (t, u, coalesce(comment, true))
  on conflict (task_id, unit_id) do update set can_comment = excluded.can_comment;
  if not was then
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'You can now follow the work "' || tk.title || '"' || case when coalesce(comment, true) then ' and comment on it' else '' end || ', as it involves your flat.', false, '/buildings/' || tk.building_id || '?tab=works'
      from public.profiles p where p.unit_id = u and p.role::text in ('leaseholder','tenant');
  end if;
end $$;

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

commit;


-- JFM V19 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V18.1. RMC accounts (resident management companies) with access set by the CEO per building,
-- and calendar events shared with residents, leaseholders or chosen blocks, including accepted contractor jobs. Safe to run again.
begin;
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

create or replace function public.rmc_set_access(b uuid, co text, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare k text; clean jsonb := '{}'::jsonb; bname text;
begin
  if not (public.is_ceo_level() and public.can_see_building(b)) then raise exception 'Only the CEO can set RMC access.'; end if;
  foreach k in array array['works','works_comment','works_request','compliance','budget','reports','invoices','arrears'] loop
    clean := clean || jsonb_build_object(k, coalesce((p->>k)::boolean, false));
  end loop;
  if not (clean->>'works')::boolean then clean := clean || '{"works_comment":false}'::jsonb; end if;
  insert into public.rmc_access (building_id, org_id, company, perms, updated_by, updated_at)
  values (b, (select org_id from public.buildings where id = b), trim(coalesce(co, '')), clean, auth.uid(), now())
  on conflict (building_id) do update set company = excluded.company, perms = excluded.perms, updated_by = excluded.updated_by, updated_at = now();
  select name into bname from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, after)
  values ((select org_id from public.buildings where id = b), b, 'rmc_access', b, 'update', auth.uid(), jsonb_build_object('summary', 'RMC access for ' || bname || ' set', 'perms', clean));
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select p2.org_id, p2.id, 'JFM updated what your RMC account can see for ' || bname || '.', false, '/rmc'
    from public.rmc_members m join public.profiles p2 on p2.id = m.profile_id where m.building_id = b and m.active;
end $$;

/* Called once the sign in exists (the invite-employee function creates it, CEO only). */
create or replace function public.rmc_member_add(pid uuid, b uuid, pos text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_ceo_level() and public.can_see_building(b)) then raise exception 'Only the CEO can add an RMC account.'; end if;
  if exists (select 1 from public.profiles where id = pid and (role::text <> 'leaseholder' or unit_id is not null)) then raise exception 'That sign in is not an RMC account.'; end if;
  update public.profiles set building_id = b where id = pid;
  insert into public.rmc_members (profile_id, building_id, position, added_by) values (pid, b, coalesce(nullif(trim(pos), ''), 'Director'), auth.uid())
  on conflict (profile_id) do update set building_id = excluded.building_id, position = excluded.position, active = true;
  insert into public.rmc_access (building_id, org_id) values (b, (select org_id from public.buildings where id = b)) on conflict (building_id) do nothing;
end $$;

create or replace function public.rmc_member_active(pid uuid, on_ boolean) returns void language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  select building_id into b from public.rmc_members where profile_id = pid;
  if b is null or not (public.is_ceo_level() and public.can_see_building(b)) then raise exception 'Only the CEO can change RMC accounts.'; end if;
  update public.rmc_members set active = on_ where profile_id = pid;
end $$;

/* ---------- The RMC portal ---------- */
create or replace function public.rmc_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b uuid; a public.rmc_access; bl public.buildings; ye date; r jsonb; me record;
begin
  b := public.my_rmc(); if b is null then return null; end if;
  select * into a from public.rmc_access where building_id = b;
  select * into bl from public.buildings where id = b;
  select p.*, m.position into me from public.profiles p join public.rmc_members m on m.profile_id = p.id where p.id = auth.uid();
  r := jsonb_build_object('building', jsonb_build_object('id', bl.id, 'name', bl.name, 'address', coalesce(nullif(bl.address, ''), bl.site->>'address', ''), 'units', bl.units_count),
    'company', a.company, 'position', me.position, 'perms', a.perms,
    'manager', (select jsonb_build_object('name', full_name, 'title', title, 'phone', phone, 'email', email) from public.profiles where id = bl.lead_id));
  if (a.perms->>'works')::boolean then
    r := r || jsonb_build_object('works', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'ref', t.ref, 'title', t.title, 'category', t.category, 'priority', t.priority,
        'stage', t.stage, 'due', t.due, 'description', t.description, 'updated_at', t.updated_at,
        'comments', (select count(*) from public.rmc_comments c where c.task_id = t.id)) order by t.stage = 4, t.due nulls last)
      from public.tasks t where t.building_id = b and (t.stage < 4 or t.updated_at > now() - interval '30 days')), '[]'::jsonb));
  end if;
  if (a.perms->>'compliance')::boolean then
    r := r || jsonb_build_object('compliance', coalesce((select jsonb_agg(jsonb_build_object('item', c.item, 'due', c.due, 'last_done', c.last_done,
        'status', case when c.due is null then 'Missing' when c.due < current_date then 'Overdue' when c.due < current_date + 30 then 'Due soon' else 'OK' end) order by c.due nulls first)
      from public.compliance c where c.building_id = b), '[]'::jsonb),
      'inspections', coalesce((select jsonb_agg(x order by x->>'completed_at' desc) from (select jsonb_build_object('completed_at', i.completed_at,
        'issues', (select count(*) from jsonb_each(coalesce(i.items, '{}'::jsonb)) e where e.value->>'st' = 'issue'),
        'checks', (select count(*) from jsonb_each(coalesce(i.items, '{}'::jsonb)))) x
        from public.inspections i where i.building_id = b and i.status = 'Completed' order by i.completed_at desc limit 6) s), '[]'::jsonb));
  end if;
  if (a.perms->>'budget')::boolean then
    ye := public.year_end_for(b, current_date);
    r := r || jsonb_build_object('budget', jsonb_build_object('year_end', ye, 'lines', coalesce((select jsonb_agg(jsonb_build_object('heading', l.heading, 'budget', l.budget, 'spent', l.actual) order by l.heading)
      from public.budget_lines l where l.building_id = b and l.year_end = ye), '[]'::jsonb), 'reserve', bl.reserve));
  end if;
  if (a.perms->>'reports')::boolean then
    r := r || jsonb_build_object('reports', coalesce((select jsonb_agg(jsonb_build_object('ref', x.ref, 'category', x.category, 'location', x.location, 'subject', x.subject,
        'urgency', x.urgency, 'status', x.status, 'created_at', x.created_at, 'from_rmc', x.raised_by = auth.uid() or x.raised_by in (select profile_id from public.rmc_members where building_id = b)) order by x.created_at desc)
      from public.resident_reports x where x.building_id = b and (x.status not in ('Resolved','Closed') or x.updated_at > now() - interval '60 days')), '[]'::jsonb));
  end if;
  if (a.perms->>'invoices')::boolean then
    r := r || jsonb_build_object('invoices', coalesce((select jsonb_agg(jsonb_build_object('date', i.date, 'supplier', i.supplier, 'heading', i.heading, 'amount', i.amount, 'status', i.status, 'paid_on', i.paid_on) order by i.date desc)
      from public.invoices i where i.building_id = b and i.date > current_date - 365), '[]'::jsonb));
  end if;
  if (a.perms->>'arrears')::boolean then
    r := r || jsonb_build_object('arrears', jsonb_build_object('total', coalesce((select sum(balance) from public.units where building_id = b and balance > 0), 0),
      'flats', (select count(*) from public.units where building_id = b and balance > 0)));
  end if;
  if (a.perms->>'works_request')::boolean then
    r := r || jsonb_build_object('my_requests', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'ref', x.ref, 'subject', x.subject, 'status', x.status, 'response', x.response, 'created_at', x.created_at) order by x.created_at desc)
      from public.resident_reports x where x.raised_by = auth.uid()), '[]'::jsonb));
  end if;
  return r;
end $$;

/* The RMC's conversation on a work: RMC accounts of the building (if allowed) and staff on the building. */
create or replace function public.rmc_thread(t uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tk public.tasks;
begin
  select * into tk from public.tasks where id = t;
  if tk.id is null then return '[]'::jsonb; end if;
  if not ((public.is_staff() and public.can_see_building(tk.building_id)) or (public.my_rmc() = tk.building_id and public.rmc_can('works'))) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'at', c.created_at, 'mine', c.author_id = auth.uid(),
      'staff', exists (select 1 from public.profiles x where x.id = c.author_id and x.role::text not in ('leaseholder','tenant','contractor')),
      'who', coalesce(p.short_name, 'JFM') || coalesce(' (' || coalesce((select position from public.rmc_members where profile_id = p.id) || ', RMC', p.title) || ')', '')) order by c.created_at)
    from public.rmc_comments c join public.profiles p on p.id = c.author_id where c.task_id = t), '[]'::jsonb);
end $$;

create or replace function public.rmc_comment_add(t uuid, msg text) returns void language plpgsql security definer set search_path = public as $$
declare tk public.tasks; me record; co text;
begin
  select * into tk from public.tasks where id = t;
  select * into me from public.profiles where id = auth.uid();
  if tk.id is null then raise exception 'Work not found.'; end if;
  if length(trim(coalesce(msg, ''))) = 0 then raise exception 'Write a comment.'; end if;
  if length(msg) > 1000 then raise exception 'Keep a comment under 1000 characters.'; end if;
  if public.my_rmc() = tk.building_id then
    if not (public.rmc_can('works') and public.rmc_can('works_comment')) then raise exception 'Comments on works are not part of your RMC access. Contact your property manager.'; end if;
    insert into public.rmc_comments (task_id, body) values (t, trim(msg));
    select coalesce(nullif(company, ''), 'The RMC') into co from public.rmc_access where building_id = tk.building_id;
    insert into public.notifications (org_id, to_id, body, urgent, task_id)
    select distinct p.org_id, p.id, me.full_name || ' (' || co || ') commented on "' || tk.title || '": ' || left(trim(msg), 120), false, t
      from public.profiles p where p.id in (tk.owner_id, (select lead_id from public.buildings where id = tk.building_id)) or p.id in (select profile_id from public.building_staff where building_id = tk.building_id);
  elsif public.is_staff() and public.can_edit_building(tk.building_id) then
    insert into public.rmc_comments (task_id, body) values (t, trim(msg));
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'JFM replied on "' || tk.title || '": ' || left(trim(msg), 120), false, '/rmc'
      from public.rmc_members m join public.profiles p on p.id = m.profile_id where m.building_id = tk.building_id and m.active;
  else raise exception 'You cannot comment on this work.'; end if;
end $$;

/* An RMC request for a new job goes through Reports (BR) like a resident's, but only with works_request. */
create or replace function public.rmc_request_check() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.my_rmc() is not null and not public.rmc_can('works_request') then raise exception 'Requesting jobs is not part of your RMC access. Contact your property manager.'; end if;
  return new;
end $$;
drop trigger if exists rmc_request_check on public.resident_reports;
create trigger rmc_request_check before insert on public.resident_reports for each row execute function public.rmc_request_check();

/* Staff see who is in the building's RMC on the reports and works screens. */
create or replace function public.rmc_names(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_staff() and public.can_see_building(b) then coalesce((select jsonb_object_agg(m.profile_id, m.position) from public.rmc_members m where m.building_id = b), '{}'::jsonb) else '{}'::jsonb end $$;

grant execute on function public.rmc_settings(uuid), public.rmc_set_access(uuid, text, jsonb), public.rmc_member_add(uuid, uuid, text), public.rmc_member_active(uuid, boolean),
  public.rmc_portal(), public.rmc_thread(uuid), public.rmc_comment_add(uuid, text), public.rmc_names(uuid), public.my_rmc() to authenticated;
revoke execute on function public.rmc_can(text), public.is_ceo_level() from public, anon;
grant execute on function public.rmc_can(text), public.is_ceo_level() to authenticated;

/* V19: share calendar events with residents.
   A building's calendar event (key date or planned maintenance) can now run over a period (for example a section 20
   consultation, 30 days), carry a note for residents, and be shared with: all residents, or leaseholders only, of the
   whole building or chosen blocks (the building's service charge schedules). Staff only stays the default.
   Residents get a Calendar tab with the events shared with them, plus the due dates of works they can see. */

alter table public.key_dates add column if not exists ends date;
alter table public.key_dates add column if not exists details text check (details is null or length(details) <= 500);
alter table public.key_dates add column if not exists audience text not null default 'Staff';
alter table public.key_dates add column if not exists blocks uuid[];          -- schedules; null = the whole building
/* A contractor job's booked date, put on the calendar by the manager once the job is accepted. */
alter table public.key_dates add column if not exists po_id uuid references public.purchase_orders (id) on delete set null;
create unique index if not exists key_dates_po on public.key_dates (po_id) where po_id is not null;
alter table public.key_dates drop constraint if exists key_dates_kind_check;
alter table public.key_dates add constraint key_dates_kind_check check (kind in ('Key date','Planned maintenance','Section 20 consultation','Works','Access needed','Meeting','Other'));
alter table public.key_dates drop constraint if exists key_dates_audience_check;
alter table public.key_dates add constraint key_dates_audience_check check (audience in ('Staff','All residents','Leaseholders'));
alter table public.key_dates drop constraint if exists key_dates_ends_check;
alter table public.key_dates add constraint key_dates_ends_check check (ends is null or ends >= date);
alter table public.key_dates alter column what type text;
alter table public.key_dates drop constraint if exists key_dates_what_check;
alter table public.key_dates add constraint key_dates_what_check check (length(what) between 1 and 120);

/* The rules for a shared event: tenants see it only if it says nothing about money, blocks must be this building's. */
create or replace function public.key_date_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.audience = 'All residents' and public.mentions_money(new.what || ' ' || coalesce(new.details, '')) then
    raise exception 'Events for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  if new.blocks is not null then
    if cardinality(new.blocks) = 0 then new.blocks := null;
    elsif exists (select 1 from unnest(new.blocks) x where not exists (select 1 from public.schedules s where s.id = x and s.building_id = new.building_id)) then
      raise exception 'Choose blocks from this building.';
    end if;
  end if;
  if new.audience = 'Staff' then new.blocks := null; end if;
  if new.po_id is not null and not exists (select 1 from public.purchase_orders o where o.id = new.po_id and o.building_id = new.building_id
       and o.status in ('Issued','Invoiced') and coalesce(o.cx_status, 'New') not in ('New','Declined')) then
    raise exception 'Only a job the contractor has accepted can be put on the calendar.';
  end if;
  return new;
end $$;
drop trigger if exists key_date_rules on public.key_dates;
create trigger key_date_rules before insert or update on public.key_dates for each row execute function public.key_date_rules();

/* Tell the residents an event is shared with, once, when it is first shared. */
create or replace function public.key_date_tell() returns trigger language plpgsql security definer set search_path = public as $$
declare bname text;
begin
  if new.audience <> 'Staff' and (tg_op = 'INSERT' or old.audience = 'Staff') then
    select name into bname from public.buildings where id = new.building_id;
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'New on the ' || bname || ' calendar: ' || new.what || ', ' || to_char(new.date, 'DD Mon YYYY') || coalesce(' to ' || to_char(new.ends, 'DD Mon YYYY'), '') || '.', false,
           '/buildings/' || new.building_id || '?tab=calendar'
      from public.profiles p
     where p.building_id = new.building_id and p.unit_id is not null
       and (p.role::text = 'leaseholder' or (new.audience = 'All residents' and p.role::text = 'tenant'))
       and (new.blocks is null or exists (select 1 from public.apportionments a where a.unit_id = p.unit_id and a.schedule_id = any (new.blocks)));
  end if;
  return new;
end $$;
drop trigger if exists key_date_tell on public.key_dates;
create trigger key_date_tell after insert or update on public.key_dates for each row execute function public.key_date_tell();

/* A resident's calendar: shared events for them, and the due dates of works they can see. */
create or replace function public.resident_calendar(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me record;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.building_id is distinct from b or me.role::text not in ('leaseholder','tenant') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'date') from (
    select jsonb_build_object('id', k.id, 'kind', k.kind, 'title', k.what, 'details', k.details, 'date', k.date, 'ends', k.ends, 'every', k.every,
      'blocks', (select string_agg(s.name, ', ' order by s.no) from public.schedules s where s.id = any (k.blocks))) x
      from public.key_dates k
     where k.building_id = b and k.audience <> 'Staff'
       and (k.audience = 'All residents' or me.role::text = 'leaseholder')
       and (k.blocks is null or (me.unit_id is not null and exists (select 1 from public.apportionments a where a.unit_id = me.unit_id and a.schedule_id = any (k.blocks)))
            or exists (select 1 from public.rmc_members m where m.profile_id = me.id and m.building_id = b and m.active))
       and coalesce(k.ends, k.date) >= current_date - 60
    union all
    select jsonb_build_object('id', w->>'id', 'kind', 'Works', 'title', w->>'title', 'details', w->>'description', 'date', w->>'due', 'ends', null, 'every', null, 'blocks', null, 'work', true)
      from jsonb_array_elements(public.resident_works(b)) w where w->>'due' is not null and (w->>'stage')::int < 4
  ) s), '[]'::jsonb);
end $$;
grant execute on function public.resident_calendar(uuid) to authenticated;

commit;


-- JFM V19.1 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V19. Blocks per building, separate from schedules; calendar events, notices and shared works for chosen
-- blocks. Any V19 calendar event shared by schedule goes back to staff only. Safe to run again.
begin;
/* V19.1: blocks, set up per building, separate from service charge schedules.
   A lease may allow only one schedule while the development has five blocks. Each building now has its own list of
   blocks and every flat can be put in one. Calendar events, notice board posts and works shared with residents can be
   limited to chosen blocks, so only the residents of those blocks see them and are told, whoever pays for it. */

create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists blocks_name on public.blocks (building_id, lower(name));
alter table public.units add column if not exists block_id uuid references public.blocks (id) on delete set null;
create index if not exists units_block_idx on public.units (block_id);

alter table public.blocks enable row level security;
drop trigger if exists fill_org on public.blocks;
create trigger fill_org before insert on public.blocks for each row execute function public.fill_org();
drop trigger if exists log_activity on public.blocks;
create trigger log_activity after insert or update or delete on public.blocks for each row execute function public.log_activity();
drop policy if exists blocks_read on public.blocks;
create policy blocks_read on public.blocks for select to authenticated using (public.can_see_building(building_id));
drop policy if exists blocks_write on public.blocks;
create policy blocks_write on public.blocks for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());
grant select, insert, update, delete on public.blocks to authenticated;

/* Staff put flats in a block (or take them out with blk null). */
create or replace function public.assign_block(b uuid, flats uuid[], blk uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int; bn text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can set blocks.'; end if;
  if blk is not null and not exists (select 1 from public.blocks where id = blk and building_id = b) then raise exception 'That block is not in this building.'; end if;
  update public.units set block_id = blk where building_id = b and id = any (flats);
  get diagnostics n = row_count;
  select name into bn from public.blocks where id = blk;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, after)
  values ((select org_id from public.buildings where id = b), b, 'blocks', coalesce(blk, b), 'update', auth.uid(), jsonb_build_object('summary', n || ' flat' || case when n = 1 then '' else 's' end || case when blk is null then ' taken out of their block' else ' put in ' || bn end));
  return n;
end $$;
grant execute on function public.assign_block(uuid, uuid[], uuid) to authenticated;

create or replace function public.my_block() returns uuid language sql stable security definer set search_path = public as $$
  select u.block_id from public.profiles p join public.units u on u.id = p.unit_id where p.id = auth.uid() $$;
grant execute on function public.my_block() to authenticated;

create or replace function public.blocks_ok(b uuid, ids uuid[]) returns boolean language sql stable security definer set search_path = public as $$
  select ids is null or not exists (select 1 from unnest(ids) x where not exists (select 1 from public.blocks k where k.id = x and k.building_id = b)) $$;

/* ---------- Calendar events now use blocks ---------- */
/* Events shared by schedule in V19 are taken back to staff only, so nobody sees what they should not. */
update public.key_dates set audience = 'Staff', blocks = null where blocks is not null and not public.blocks_ok(building_id, blocks);

create or replace function public.key_date_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.audience = 'All residents' and public.mentions_money(new.what || ' ' || coalesce(new.details, '')) then
    raise exception 'Events for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  if new.blocks is not null and cardinality(new.blocks) = 0 then new.blocks := null; end if;
  if not public.blocks_ok(new.building_id, new.blocks) then raise exception 'Choose blocks from this building.'; end if;
  if new.audience = 'Staff' then new.blocks := null; end if;
  if new.po_id is not null and not exists (select 1 from public.purchase_orders o where o.id = new.po_id and o.building_id = new.building_id
       and o.status in ('Issued','Invoiced') and coalesce(o.cx_status, 'New') not in ('New','Declined')) then
    raise exception 'Only a job the contractor has accepted can be put on the calendar.';
  end if;
  return new;
end $$;

create or replace function public.key_date_tell() returns trigger language plpgsql security definer set search_path = public as $$
declare bname text;
begin
  if new.audience <> 'Staff' and (tg_op = 'INSERT' or old.audience = 'Staff') then
    select name into bname from public.buildings where id = new.building_id;
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'New on the ' || bname || ' calendar: ' || new.what || ', ' || to_char(new.date, 'DD Mon YYYY') || coalesce(' to ' || to_char(new.ends, 'DD Mon YYYY'), '') || '.', false,
           '/buildings/' || new.building_id || '?tab=calendar'
      from public.profiles p join public.units u on u.id = p.unit_id
     where p.building_id = new.building_id
       and (p.role::text = 'leaseholder' or (new.audience = 'All residents' and p.role::text = 'tenant'))
       and (new.blocks is null or u.block_id = any (new.blocks));
  end if;
  return new;
end $$;

create or replace function public.resident_calendar(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me record; blk uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.building_id is distinct from b or me.role::text not in ('leaseholder','tenant') then return '[]'::jsonb; end if;
  select block_id into blk from public.units where id = me.unit_id;
  return coalesce((select jsonb_agg(x order by x->>'date') from (
    select jsonb_build_object('id', k.id, 'kind', k.kind, 'title', k.what, 'details', k.details, 'date', k.date, 'ends', k.ends, 'every', k.every,
      'blocks', (select string_agg(bl.name, ', ' order by bl.sort, bl.name) from public.blocks bl where bl.id = any (k.blocks))) x
      from public.key_dates k
     where k.building_id = b and k.audience <> 'Staff'
       and (k.audience = 'All residents' or me.role::text = 'leaseholder')
       and (k.blocks is null or blk = any (k.blocks) or exists (select 1 from public.rmc_members m where m.profile_id = me.id and m.building_id = b and m.active))
       and coalesce(k.ends, k.date) >= current_date - 60
    union all
    select jsonb_build_object('id', w->>'id', 'kind', 'Works', 'title', w->>'title', 'details', w->>'description', 'date', w->>'due', 'ends', null, 'every', null, 'blocks', null, 'work', true)
      from jsonb_array_elements(public.resident_works(b)) w where w->>'due' is not null and (w->>'stage')::int < 4
  ) s), '[]'::jsonb);
end $$;

/* ---------- Notices for chosen blocks ---------- */
alter table public.notices add column if not exists blocks uuid[];
drop policy if exists notices_read on public.notices;
create policy notices_read on public.notices for select to authenticated using (
  public.can_see_building(building_id) and (public.is_staff()
    or ((ends is null or ends >= current_date) and (audience = 'All residents' or public.my_role() = 'leaseholder')
        and (blocks is null or public.my_block() = any (blocks) or public.my_rmc() = building_id))));
create or replace function public.notice_blocks_check() returns trigger language plpgsql as $$
begin
  if new.blocks is not null and cardinality(new.blocks) = 0 then new.blocks := null; end if;
  if not public.blocks_ok(new.building_id, new.blocks) then raise exception 'Choose blocks from this building.'; end if;
  return new;
end $$;
drop trigger if exists notice_blocks_check on public.notices;
create trigger notice_blocks_check before insert or update on public.notices for each row execute function public.notice_blocks_check();

/* ---------- Works shared with residents of chosen blocks ---------- */
alter table public.tasks add column if not exists blocks uuid[];
create or replace function public.task_blocks_check() returns trigger language plpgsql as $$
begin
  if new.blocks is not null and cardinality(new.blocks) = 0 then new.blocks := null; end if;
  if new.building_id is null then new.blocks := null; end if;
  if not public.blocks_ok(new.building_id, new.blocks) then raise exception 'Choose blocks from this building.'; end if;
  return new;
end $$;
drop trigger if exists task_blocks_check on public.tasks;
create trigger task_blocks_check before insert or update on public.tasks for each row execute function public.task_blocks_check();

create or replace function public.resident_works(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'org_id', t.org_id, 'building_id', t.building_id, 'ref', t.ref, 'title', t.title, 'category', t.category,
    'priority', t.priority, 'stage', t.stage, 'due', t.due, 'visibility', t.visibility, 'description', t.description, 'created_at', t.created_at, 'updated_at', t.updated_at,
    'owner_id', null, 'internal_note', null, 'assign', null, 'repeat', null,
    'my_flat', wf.unit_id is not null, 'can_comment', coalesce(wf.can_comment, false)) order by t.due nulls last), '[]'::jsonb)
  from public.tasks t
  join public.profiles me on me.id = auth.uid() and me.building_id = t.building_id and me.role::text in ('leaseholder','tenant')
  left join public.units mu on mu.id = me.unit_id
  left join public.work_flats wf on wf.task_id = t.id and wf.unit_id = me.unit_id
  where t.building_id = b and ((t.visibility = 'Residents' and (t.blocks is null or mu.block_id = any (t.blocks) or me.unit_id is null)) or wf.unit_id is not null) $$;

do $$ begin
  begin alter publication supabase_realtime add table public.blocks; exception when others then null; end;
end $$;

commit;


select 'JFM database is on V19.2' as result;
