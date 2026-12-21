-- JFM V14 setup, part 28 of 37. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 28 of 37 done
begin;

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

-- ===== 20261220000029_work_flats.sql =====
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

commit;
select 'Part 28 of 37 done' as result;
-- END OF PART 28 OF 37
