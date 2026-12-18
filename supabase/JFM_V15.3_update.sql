-- JFM V15.3 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V15. Adds the CEO set up reminder (V15.2) and the monthly site inspection standard (V15.3). Safe to run again.
begin;
-- JFM Property Platform V15.2: urgent set up alerts for the CEO.
-- Until the company's Summary of tenants' rights and obligations is entered, the CEO gets an urgent notification
-- (red pop up, and a phone alert if they are on). Tapping it opens Settings at the right place. It clears itself once saved.

alter table public.notifications add column if not exists link text;

/* Run by the app when a staff member opens it. Sends the CEO the urgent reminder once (not again while it is unread). */
create or replace function public.setup_check() returns int language plpgsql security definer set search_path = public as $$
declare o uuid; n int := 0; p record; msg constant text := 'Action needed before any demand can be issued: enter the Summary of tenants'' rights and obligations. Tap to do it now.';
begin
  if not public.is_staff() then return 0; end if;
  select org_id into o from public.profiles where id = auth.uid();
  if coalesce(trim((select demand_summary from public.organisations where id = o)), '') <> '' then return 0; end if;
  for p in select id from public.profiles where org_id = o and role = 'ceo' and coalesce(active, true) loop
    if not exists (select 1 from public.notifications x where x.to_id = p.id and x.link = '/settings?sec=demands' and x.read_at is null) then
      insert into public.notifications (org_id, to_id, body, urgent, link) values (o, p.id, msg, true, '/settings?sec=demands'); n := n + 1;
    end if;
  end loop;
  return n;
end $$;
grant execute on function public.setup_check() to authenticated;

/* Once the summary is saved, the reminder is marked done for everyone. */
create or replace function public.setup_done() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(new.demand_summary), '') <> '' then
    update public.notifications set read_at = now() where org_id = new.id and link = '/settings?sec=demands' and read_at is null;
  end if;
  return new;
end $$;
drop trigger if exists setup_done on public.organisations;
create trigger setup_done after update of demand_summary on public.organisations for each row execute function public.setup_done();

-- JFM Property Platform V15.3: every building is inspected once a month, as standard.
-- At the start of each month every building gets a "Monthly site inspection: <month>" work, owned by its lead and due
-- on the last day of the month. Finishing a site inspection in that month completes the work by itself.
-- The check runs when staff open the app, and every morning where the database has pg_cron.

create or replace function public.inspection_task_title(d date) returns text language sql immutable as $$
  select 'Monthly site inspection: ' || to_char(d, 'FMMonth YYYY');
$$;

/* Creates this month's inspection work for every building that has none and is not yet inspected this month. */
create or replace function public.inspection_check() returns int language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; m date := date_trunc('month', current_date)::date; t text := public.inspection_task_title(current_date);
begin
  if auth.uid() is not null and not public.is_staff() then return 0; end if;
  for b in select bl.id, bl.org_id, bl.lead_id from public.buildings bl where auth.uid() is null or bl.org_id = public.my_org() loop
    if exists (select 1 from public.inspections i where i.building_id = b.id and i.status = 'Completed' and i.completed_at >= m) then continue; end if;
    if exists (select 1 from public.tasks x where x.building_id = b.id and x.title = t) then continue; end if;
    insert into public.tasks (org_id, building_id, title, category, priority, due, owner_id, visibility, description)
    values (b.org_id, b.id, t, 'Compliance', 'Medium', (m + interval '1 month' - interval '1 day')::date, b.lead_id, 'Internal',
            'Every building is inspected once a month as standard. Do it on the building''s Site inspection tab; this work completes itself when the inspection is finished.');
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.inspection_check() to authenticated;

/* Finishing a site inspection completes that month's inspection work for the building. */
create or replace function public.inspection_done() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'Completed' and (tg_op = 'INSERT' or old.status is distinct from 'Completed') then
    update public.tasks set stage = 4 where building_id = new.building_id and stage < 4
       and title = public.inspection_task_title(coalesce(new.completed_at, now())::date);
  end if;
  return new;
end $$;
drop trigger if exists inspection_done on public.inspections;
create trigger inspection_done after insert or update of status on public.inspections for each row execute function public.inspection_done();

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.unschedule('jfm-monthly-inspections'); exception when others then null; end;
    perform cron.schedule('jfm-monthly-inspections', '5 6 * * *', 'select public.inspection_check()');
  end if;
exception when others then raise notice 'Monthly inspection schedule not set: %', sqlerrm;
end $$;
commit;
select 'V15.3 update done' as result;
