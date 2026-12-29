-- JFM V20.10: alerts that arrive with the screen off, and proof that they do.
-- Each device records its last delivery and last failure, anyone can send themselves a test alert that takes the same
-- route as a real one, and master admins see whether alerts are set up and which are failing. Safe to run again.
alter table public.push_subscriptions add column if not exists last_ok_at timestamptz;
alter table public.push_subscriptions add column if not exists last_error text;
alter table public.push_subscriptions add column if not exists last_error_at timestamptz;
alter table public.push_subscriptions add column if not exists tested_at timestamptz;

/* The one route from the database to the send-push function. Allows 15 seconds, so a function that is waking up still answers. */
create or replace function public.push_call(payload jsonb) returns bigint language plpgsql security definer set search_path = public as $$
declare c public.push_config; r bigint;
begin
  select * into c from public.push_config where id = 1;
  if c.fn_url is null then return null; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 15000)' into r
    using c.fn_url, payload, jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret);
  return r;
end $$;
revoke all on function public.push_call(jsonb) from public, anon, authenticated;

/* After a notification is written. Never blocks the notification itself. */
create or replace function public.push_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.to_id)
     and not exists (select 1 from public.profiles where id = new.to_id and role::text = 'contractor' and coalesce(email, '') like '%@%') then return new; end if;
  begin perform public.push_call(jsonb_build_object('notification_id', new.id)); exception when others then null; end;
  return new;
end $$;

/* A test alert to this device, sent after a short wait so the person can lock the screen or close JFM first. */
create or replace function public.push_test(ep text, wait int default 10) returns void language plpgsql security definer set search_path = public as $$
declare s public.push_subscriptions;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into s from public.push_subscriptions where endpoint = ep and profile_id = auth.uid();
  if s.id is null then raise exception 'Turn on alerts on this device first.'; end if;
  if s.tested_at > now() - interval '15 seconds' then raise exception 'A test is already on its way. Wait a few seconds.'; end if;
  if not exists (select 1 from public.push_config where id = 1) then raise exception 'Alerts are not set up yet. A master admin switches them on in User settings.'; end if;
  update public.push_subscriptions set tested_at = now() where id = s.id;
  begin
    perform public.push_call(jsonb_build_object('test_id', s.id, 'wait', least(greatest(coalesce(wait, 0), 0), 20)));
  exception when others then raise exception 'The database could not reach the alert service (%).', sqlerrm; end;
end $$;
revoke all on function public.push_test(text, int) from public, anon;
grant execute on function public.push_test(text, int) to authenticated;

/* Whether alerts are set up, and this person's own devices. Master admins also get the totals. */
create or replace function public.push_status() returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'ready', exists (select 1 from public.push_config where id = 1),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'device', device, 'since', created_at, 'ok_at', last_ok_at,
        'error', case when last_error_at > coalesce(last_ok_at, '-infinity') then last_error end) order by created_at desc)
      from public.push_subscriptions where profile_id = auth.uid()), '[]'::jsonb),
    'all', case when (select role::text from public.profiles where id = auth.uid()) = 'admin' then (
      select jsonb_build_object('people', count(distinct s.profile_id), 'devices', count(*),
        'failing', count(*) filter (where s.last_error_at > coalesce(s.last_ok_at, '-infinity')), 'last_ok', max(s.last_ok_at))
      from public.push_subscriptions s join public.profiles p on p.id = s.profile_id
      where p.org_id = (select org_id from public.profiles where id = auth.uid())) end) end;
$$;
revoke all on function public.push_status() from public, anon;
grant execute on function public.push_status() to authenticated;
