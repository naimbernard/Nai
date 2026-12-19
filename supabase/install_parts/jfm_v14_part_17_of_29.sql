-- JFM V14 setup, part 17 of 29. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 17 of 29 done
begin;

/* Records that the accountant has certified the year's accounts, keeping the figures as certified. */
create or replace function public.certify_year_end(b uuid, ye date, accountant text, certified date) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid; f jsonb;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can record certified accounts.'; end if;
  if ye >= current_date then raise exception 'That service charge year has not ended yet.'; end if;
  if coalesce(trim(accountant), '') = '' then raise exception 'Enter who certified the accounts.'; end if;
  if certified is null or certified > current_date then raise exception 'Enter the date the accounts were certified.'; end if;
  if exists (select 1 from public.year_end_accounts where building_id = b and year_end = ye and status = 'Balancing issued') then
    raise exception 'Balancing charges for that year are already issued.'; end if;
  select org_id into o from public.buildings where id = b;
  f := public.year_end_figures(b, ye);
  insert into public.year_end_accounts (org_id, building_id, year_end, accountant, certified_on, figures)
  values (o, b, ye, left(trim(accountant), 160), certified, f)
  on conflict (building_id, year_end) do update set accountant = excluded.accountant, certified_on = excluded.certified_on, figures = excluded.figures,
    certified_by = auth.uid(), certified_at = now();
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'year_end_accounts', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Accounts for the year to %s certified by %s on %s', to_char(ye, 'FMDD FMMonth YYYY'), trim(accountant), to_char(certified, 'FMDD FMMonth YYYY'))));
end $$;

grant execute on function public.certify_year_end(uuid, date, text, date) to authenticated;

/* Issues the certified balancing charges and credits as demands. */
create or replace function public.issue_balancing(b uuid, ye date, issued date, due date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare y public.year_end_accounts; bl record; x jsonb; n int := 0; chg numeric := 0; cr numeric := 0; code text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can issue balancing charges.'; end if;
  select * into y from public.year_end_accounts where building_id = b and year_end = ye;
  if y.id is null then raise exception 'Record the certified accounts for that year first.'; end if;
  if y.status = 'Balancing issued' then raise exception 'Balancing charges for that year are already issued.'; end if;
  if due < issued then raise exception 'The due date cannot be before the issue date.'; end if;
  select * into bl from public.buildings where id = b;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then
    raise exception 'Add the landlord''s name and address for this building first (the law requires them on every demand).'; end if;
  if exists (select 1 from jsonb_array_elements(y.figures->'flats') f where (f->>'amount')::numeric > 0 and coalesce(f->>'use', 'Residential') = 'Residential')
     and coalesce(trim((select demand_summary from public.organisations where id = bl.org_id)), '') = '' then
    raise exception 'Enter the Summary of tenants'' rights and obligations in Settings first.'; end if;
  code := coalesce(bl.code, upper(left(regexp_replace(bl.name, '[^A-Za-z]', '', 'g'), 3)));
  for x in select * from jsonb_array_elements(y.figures->'flats') loop
    if (x->>'amount')::numeric = 0 then continue; end if;
    insert into public.demands (org_id, building_id, unit_id, ref, kind, year_end, period, issue_date, due_date, lines, amount)
    values (bl.org_id, b, (x->>'unit_id')::uuid, format('%s/%s/YE/%s', code, to_char(ye, 'YY'), coalesce(x->>'code', x->>'unit')), 'Balancing charge', ye, 'YE', issued, due, x->'lines', (x->>'amount')::numeric);
    n := n + 1;
    if (x->>'amount')::numeric > 0 then chg := chg + (x->>'amount')::numeric; else cr := cr - (x->>'amount')::numeric; end if;
  end loop;
  update public.year_end_accounts set status = 'Balancing issued', issued_by = auth.uid(), issued_at = now() where id = y.id;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (bl.org_id, b, 'demands', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Issued year end balancing for the year to %s: %s flats, £%s charged, £%s credited',
            to_char(ye, 'FMDD FMMonth YYYY'), n, to_char(chg, 'FM999,999,990.00'), to_char(cr, 'FM999,999,990.00'))));
  return jsonb_build_object('issued', n, 'charged', chg, 'credited', cr);
end $$;

grant execute on function public.issue_balancing(uuid, date, date, date) to authenticated;

-- ===== 20261213000021_push.sql =====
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

alter table public.push_config enable row level security;

-- no policies: only the database itself and the function (service role) read it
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

-- ===== 20261213000022_commercial.sql =====
-- JFM Property Platform V15.3: commercial leases (shops, offices), as Re-Leased keeps them.
-- A unit marked Commercial can have a lease: tenant company, term, rent and how often it is paid, VAT if the landlord has
-- opted to tax, rent reviews, break options and the deposit. Rent demands are issued for the usual quarter days (or monthly),
-- posted to the unit's balance like any demand. Lease ends, breaks and reviews show as coming up.

create table if not exists public.commercial_leases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null unique references public.units (id) on delete cascade,
  tenant text not null,
  contact_email text,
  start_date date not null,
  end_date date not null,
  rent numeric(12,2) not null check (rent >= 0),               -- a year, before VAT
  frequency text not null default 'Quarterly' check (frequency in ('Quarterly', 'Monthly')),
  vat boolean not null default false,                         -- landlord has opted to tax: 20% VAT on rent
  review_date date, review_basis text check (review_basis in ('Open market', 'RPI', 'CPI', 'Fixed increase', 'Turnover')),
  break_date date, break_notice_months int check (break_notice_months between 0 and 36),
  deposit numeric(12,2), notes text,
  updated_by uuid references public.profiles (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  check (end_date > start_date)
);

alter table public.commercial_leases enable row level security;

drop policy if exists cl_read on public.commercial_leases;

create policy cl_read on public.commercial_leases for select to authenticated using (public.is_staff() and public.can_see_building(building_id));

grant select on public.commercial_leases to authenticated;

commit;
select 'Part 17 of 29 done' as result;
-- END OF PART 17 OF 29
