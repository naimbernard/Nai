-- JFM Property Platform V15.2: phone and computer alerts when JFM is closed (Web Push).
-- Each device that turns alerts on saves its push subscription. When a notification is written for someone, the database
-- asks the send-push function to deliver it to their devices. The function makes its own keys the first time a master
-- admin sets it up (Settings), so no secret has to be copied anywhere. Private keys never leave the database and function.

create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_key text not null,
  hook_secret text not null,
  fn_url text not null,
  set_by uuid references public.profiles (id),
  set_at timestamptz not null default now()
);
alter table public.push_config enable row level security;   -- no policies: only the database itself and the function (service role) read it
revoke all on public.push_config from anon, authenticated;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for select to authenticated using (profile_id = auth.uid());
drop policy if exists push_own_delete on public.push_subscriptions;
create policy push_own_delete on public.push_subscriptions for delete to authenticated using (profile_id = auth.uid());
grant select, delete on public.push_subscriptions to authenticated;

/* The public key the browser needs to subscribe. Null until a master admin has set alerts up. */
create or replace function public.push_public_key() returns text language sql stable security definer set search_path = public as $$
  select public_key from public.push_config where id = 1 and auth.uid() is not null;
$$;
grant execute on function public.push_public_key() to authenticated;

/* Saves this device for the signed in person (or moves it to them if someone else used the device before). */
create or replace function public.save_push_subscription(ep text, key text, au text, dev text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if coalesce(ep, '') !~ '^https://' or coalesce(key, '') = '' or coalesce(au, '') = '' then raise exception 'That device could not be registered for alerts.'; end if;
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth, device) values (auth.uid(), ep, key, au, left(dev, 120))
  on conflict (endpoint) do update set profile_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device, created_at = now();
end $$;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

/* Removes this device (alerts turned off, or signing out). */
create or replace function public.drop_push_subscription(ep text) returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = ep and profile_id = auth.uid();
$$;
grant execute on function public.drop_push_subscription(text) to authenticated;

-- pg_net lets the database call the function. Supabase has it; elsewhere alerts simply stay in the app.
do $$ begin create extension if not exists pg_net; exception when others then null; end $$;

/* After a notification is written: if the person has a device saved and alerts are set up, ask send-push to deliver it.
   Never blocks the notification itself. */
create or replace function public.push_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare c public.push_config;
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.to_id) then return new; end if;
  select * into c from public.push_config where id = 1; if c.fn_url is null then return new; end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using c.fn_url, jsonb_build_object('notification_id', new.id), jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret);
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists push_notify on public.notifications;
create trigger push_notify after insert on public.notifications for each row execute function public.push_notify();
