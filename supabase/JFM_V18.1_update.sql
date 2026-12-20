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
