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
