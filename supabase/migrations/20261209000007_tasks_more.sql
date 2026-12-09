-- JFM Property Platform V14 alpha 10: repeating works, reminders for unanswered assignments, mentions.

alter table public.tasks add column if not exists next_id uuid references public.tasks (id) on delete set null;
alter table public.task_notes add column if not exists mentions uuid[] not null default '{}';

/* Repeating works: when one is completed, the next is created with the due date moved on and the checklist reset. Only once per work. */
create or replace function public.next_due(d date, every text) returns date language sql immutable as $$
  select (case every when 'week' then d + 7 when 'month' then (d + interval '1 month')::date when 'quarter' then (d + interval '3 months')::date when 'year' then (d + interval '1 year')::date end)
$$;
create or replace function public.spawn_repeat() returns trigger language plpgsql security definer set search_path = public as $$
declare nid uuid := gen_random_uuid();
begin
  if new.repeat is null or new.stage <> 4 or old.stage = 4 or new.next_id is not null then return new; end if;
  insert into public.tasks (id, org_id, building_id, ref, title, category, priority, stage, due, owner_id, visibility, description, internal_note, repeat, created_by, source)
  values (nid, new.org_id, new.building_id, new.ref, new.title, new.category, new.priority, 0, public.next_due(coalesce(new.due, current_date), new.repeat), new.owner_id, new.visibility, new.description, new.internal_note, new.repeat, auth.uid(), 'Repeats every ' || new.repeat);
  insert into public.task_steps (task_id, position, body) select nid, position, body from public.task_steps where task_id = new.id;
  new.next_id := nid;
  return new;
end $$;
drop trigger if exists spawn_repeat on public.tasks;
create trigger spawn_repeat before update on public.tasks for each row execute function public.spawn_repeat();

/* Assignment reminders, run every 15 minutes by pg_cron:
   24 hours unanswered: remind the colleague. 48 hours: flag urgent to the managers.
   Sent to a manager and not reassigned within 4 hours: remind the managers and tell the sender. */
create or replace function public.assignment_reminders() returns integer language plpgsql security definer set search_path = public as $$
declare t record; n integer := 0; tops uuid[];
begin
  for t in select * from public.tasks where stage < 4 and assign->>'status' in ('Sent','Escalated') loop
    select array_agg(id) into tops from public.profiles where org_id = t.org_id and role in ('ceo','senior') and not away and active;
    if t.assign->>'status' = 'Sent' and (t.assign->>'at')::timestamptz < now() - interval '24 hours' and (t.assign->>'r24') is null then
      insert into public.notifications (org_id, to_id, body, task_id) values (t.org_id, (t.assign->>'to')::uuid, 'Reminder: ' || t.title || ' is waiting for you to accept or decline.', t.id);
      update public.tasks set assign = assign || jsonb_build_object('r24', now()) where id = t.id; n := n + 1;
    end if;
    if t.assign->>'status' = 'Sent' and (t.assign->>'at')::timestamptz < now() - interval '48 hours' and (t.assign->>'r48') is null then
      insert into public.notifications (org_id, to_id, body, task_id, urgent) select t.org_id, x, 'Urgent: ' || t.title || ' has had no answer for 48 hours.', t.id, true from unnest(tops) x;
      update public.tasks set assign = assign || jsonb_build_object('r48', now()) where id = t.id; n := n + 1;
    end if;
    if t.assign->>'status' = 'Escalated' and (t.assign->>'escalated_at')::timestamptz < now() - interval '4 hours' and (t.assign->>'r4') is null then
      insert into public.notifications (org_id, to_id, body, task_id, urgent) select t.org_id, x, 'Still waiting: choose who takes ' || t.title || '.', t.id, true from unnest(tops) x;
      insert into public.notifications (org_id, to_id, body, task_id) values (t.org_id, (t.assign->>'from')::uuid, t.title || ' is still waiting for a manager. They have been reminded.', t.id);
      update public.tasks set assign = assign || jsonb_build_object('r4', now()) where id = t.id; n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.assignment_reminders() from public, authenticated;

/* The reminder job marks tasks with no signed in user, so the assignment rules apply to people only. */
drop trigger if exists assign_rules on public.tasks;
create trigger assign_rules before update on public.tasks for each row when (auth.uid() is not null) execute function public.assign_rules();

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('jfm-assignment-reminders', '*/15 * * * *', 'select public.assignment_reminders()');
  end if;
end $$;
