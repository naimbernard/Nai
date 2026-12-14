-- JFM V15 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database already on V14.7. Adds demands, year end accounts, alerts when JFM is closed, and commercial leases.
-- Runs as one step: if anything fails, nothing is changed. Safe to run again. When it works the result shows: V15 update done
begin;

-- ===== 20261213000019_demands.sql =====
-- JFM Property Platform V15: issuing service charge demands.
-- A demand is issued per flat for one quarter of the building's service charge year, from the flat's lease schedules
-- (the same figures the leaseholder sees in their breakdown). Issuing posts it to the flat's balance; a wrong demand is
-- cancelled with a reason, never deleted, and the balance goes back down. Every run is kept in the history.
-- The law (England): a residential demand must carry the landlord's name and address (LTA 1987 s47), an address for
-- notices (s48) and the prescribed Summary of tenants' rights and obligations (SI 2007/1257). The platform will not issue
-- a residential demand until the building has the first two and the company has entered the summary.

alter table public.buildings add column if not exists landlord_name text;
alter table public.buildings add column if not exists landlord_address text;
alter table public.buildings add column if not exists notices_address text;

alter table public.organisations add column if not exists demand_summary text;
alter table public.organisations add column if not exists demand_summary_by uuid references public.profiles (id);
alter table public.organisations add column if not exists demand_summary_at timestamptz;

-- Residential flats need the summary of rights; commercial units do not.
alter table public.units add column if not exists use text not null default 'Residential';
do $$ begin
  alter table public.units add constraint units_use_check check (use in ('Residential', 'Commercial'));
exception when duplicate_object then null; end $$;

create table if not exists public.demands (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  ref text not null,
  kind text not null default 'Service charge' check (kind in ('Service charge', 'Balancing charge', 'Rent', 'Other')),
  year_end date not null,
  period text not null,                       -- Q1 to Q4, YE for a balancing charge, or a rent period
  issue_date date not null default current_date,
  due_date date not null,
  lines jsonb not null default '[]',          -- [{no, name, amount}]
  amount numeric(12,2) not null check (amount <> 0),
  status text not null default 'Issued' check (status in ('Issued', 'Cancelled')),
  issued_by uuid references public.profiles (id) default auth.uid(),
  issued_at timestamptz not null default now(),
  cancelled_by uuid references public.profiles (id),
  cancelled_at timestamptz,
  cancelled_reason text,
  emailed_at timestamptz,
  check (status <> 'Cancelled' or coalesce(trim(cancelled_reason), '') <> '')
);
create index if not exists demands_building_idx on public.demands (building_id, year_end, period);
create index if not exists demands_unit_idx on public.demands (unit_id, issue_date);
create unique index if not exists demands_once on public.demands (unit_id, kind, year_end, period) where status = 'Issued';

alter table public.demands enable row level security;
drop policy if exists demands_read on public.demands;
create policy demands_read on public.demands for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id))
  or (public.my_role() = 'leaseholder' and unit_id = (select unit_id from public.profiles where id = auth.uid())));
-- No write policies: demands change only through the functions below.
grant select on public.demands to authenticated;

-- A demand counts on the balance while it is issued (a credit, with a negative amount, lowers it).
create or replace function public.demand_balance() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.status = 'Issued' then update public.units set balance = balance + new.amount where id = new.unit_id; end if;
  if tg_op = 'UPDATE' and old.status = 'Issued' and new.status = 'Cancelled' then update public.units set balance = balance - old.amount where id = old.unit_id; end if;
  return new;
end $$;
drop trigger if exists demand_balance on public.demands;
create trigger demand_balance after insert or update on public.demands for each row execute function public.demand_balance();

/* What a quarter's demands would be, without issuing anything: one row per flat with something to pay.
   Flats already demanded for that quarter are marked done. Staff only. */
create or replace function public.demand_preview(b uuid, ye date, q int)
returns table (unit_id uuid, unit text, unit_code text, leaseholder text, use text, lines jsonb, amount numeric, done boolean)
language plpgsql stable security definer set search_path = public as $$
declare r record; l jsonb; t numeric;
begin
  if not (public.is_staff() and public.can_see_building(b)) then return; end if;
  if q not between 1 and 4 then raise exception 'Choose quarter 1, 2, 3 or 4.'; end if;
  for r in select * from public.units un where un.building_id = b order by un.unit_code nulls last, un.unit loop
    select coalesce(jsonb_agg(jsonb_build_object('no', c.no, 'name', c.name, 'amount', (case q when 1 then c.q1 when 2 then c.q2 when 3 then c.q3 else c.q4 end)) order by c.no), '[]'),
           coalesce(sum(case q when 1 then c.q1 when 2 then c.q2 when 3 then c.q3 else c.q4 end), 0)
      into l, t
      from public.unit_charge(r.id, ye) c where c.charged and (case q when 1 then c.q1 when 2 then c.q2 when 3 then c.q3 else c.q4 end) > 0;
    if t > 0 then
      unit_id := r.id; unit := r.unit; unit_code := r.unit_code; leaseholder := r.leaseholder; use := r.use; lines := l; amount := t;
      done := exists (select 1 from public.demands d where d.unit_id = r.id and d.kind = 'Service charge' and d.year_end = ye and d.period = 'Q' || q and d.status = 'Issued');
      return next;
    end if;
  end loop;
end $$;
grant execute on function public.demand_preview(uuid, date, int) to authenticated;

/* Issues a quarter's service charge demands for every flat not yet demanded. Returns how many and the total. */
create or replace function public.issue_demands(b uuid, ye date, q int, issued date, due date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid; bl record; p record; n int := 0; tot numeric := 0; code text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can issue demands.'; end if;
  select * into bl from public.buildings where id = b; o := bl.org_id;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then
    raise exception 'Add the landlord''s name and address for this building first (the law requires them on every demand).'; end if;
  if due < issued then raise exception 'The due date cannot be before the issue date.'; end if;
  if exists (select 1 from public.demand_preview(b, ye, q) x where not x.done and x.use = 'Residential')
     and coalesce(trim((select demand_summary from public.organisations where id = o)), '') = '' then
    raise exception 'Enter the Summary of tenants'' rights and obligations in Settings first. A residential demand without it can be withheld.'; end if;
  code := coalesce(bl.code, upper(left(regexp_replace(bl.name, '[^A-Za-z]', '', 'g'), 3)));
  for p in select * from public.demand_preview(b, ye, q) x where not x.done loop
    insert into public.demands (org_id, building_id, unit_id, ref, kind, year_end, period, issue_date, due_date, lines, amount)
    values (o, b, p.unit_id, format('%s/%s/Q%s/%s', code, to_char(ye, 'YY'), q, coalesce(p.unit_code, p.unit)), 'Service charge', ye, 'Q' || q, issued, due, p.lines, p.amount);
    n := n + 1; tot := tot + p.amount;
  end loop;
  if n = 0 then raise exception 'Nothing to issue: every flat with a charge this quarter already has its demand.'; end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'demands', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Issued %s service charge demand%s, quarter %s of the year to %s, £%s in total, due %s',
            n, case when n = 1 then '' else 's' end, q, to_char(ye, 'FMDD FMMonth YYYY'), to_char(tot, 'FM999,999,990.00'), to_char(due, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('issued', n, 'total', tot);
end $$;
grant execute on function public.issue_demands(uuid, date, int, date, date) to authenticated;

/* Cancels one demand with a reason. It stays on record; the flat's balance goes back down. */
create or replace function public.cancel_demand(d uuid, reason text) returns void language plpgsql security definer set search_path = public as $$
declare r public.demands;
begin
  select * into r from public.demands where id = d;
  if r.id is null then raise exception 'Demand not found.'; end if;
  if not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can cancel a demand.'; end if;
  if r.status = 'Cancelled' then raise exception 'That demand is already cancelled.'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Give the reason for cancelling.'; end if;
  update public.demands set status = 'Cancelled', cancelled_by = auth.uid(), cancelled_at = now(), cancelled_reason = left(trim(reason), 300) where id = d;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'demands', d, 'update', auth.uid(), jsonb_build_object('status', 'Issued'),
          jsonb_build_object('status', 'Cancelled', 'summary', format('Cancelled demand %s, £%s: %s', r.ref, to_char(r.amount, 'FM999,999,990.00'), left(trim(reason), 300))));
end $$;
grant execute on function public.cancel_demand(uuid, text) to authenticated;

/* Records that demands were emailed. */
create or replace function public.demands_emailed(ids uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.demands d set emailed_at = now() where d.id = any(ids) and public.can_edit_building(d.building_id);
  get diagnostics n = row_count; return n;
end $$;
grant execute on function public.demands_emailed(uuid[]) to authenticated;

/* The company's Summary of tenants' rights and obligations, as printed on every residential demand.
   Only the CEO or a master admin can change it; each change is kept in the history. */
create or replace function public.set_demand_summary(t text) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; old text;
begin
  if public.my_role() not in ('ceo', 'senior', 'admin') then raise exception 'Only the CEO, a senior manager or a master admin can change the summary of rights.'; end if;
  select org_id into o from public.profiles where id = auth.uid();
  if length(coalesce(trim(t), '')) < 200 then raise exception 'Paste the full summary of rights; that looks too short.'; end if;
  select demand_summary into old from public.organisations where id = o;
  update public.organisations set demand_summary = trim(t), demand_summary_by = auth.uid(), demand_summary_at = now() where id = o;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, null, 'organisations', o, 'update', auth.uid(), jsonb_build_object('had_summary', old is not null),
          jsonb_build_object('summary', 'Summary of tenants'' rights and obligations updated'));
end $$;
grant execute on function public.set_demand_summary(text) to authenticated;

/* Staff read the company's demand settings. */
create or replace function public.demand_settings() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('summary', o.demand_summary, 'by', p.short_name, 'at', o.demand_summary_at, 'org', o.name)
    from public.organisations o left join public.profiles p on p.id = o.demand_summary_by
   where o.id = (select org_id from public.profiles where id = auth.uid()) and (public.is_staff() or public.my_role() = 'leaseholder');
$$;
grant execute on function public.demand_settings() to authenticated;

/* Staff on the building set the landlord's name and address and the address for notices. Kept in the history. */
create or replace function public.set_landlord(b uuid, l_name text, l_address text, n_address text) returns void language plpgsql security definer set search_path = public as $$
declare old jsonb; o uuid;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change the landlord details.'; end if;
  if coalesce(trim(l_name), '') = '' or coalesce(trim(l_address), '') = '' then raise exception 'Enter the landlord''s name and address.'; end if;
  select org_id, jsonb_build_object('landlord_name', landlord_name, 'landlord_address', landlord_address, 'notices_address', notices_address) into o, old from public.buildings where id = b;
  update public.buildings set landlord_name = left(trim(l_name), 160), landlord_address = left(trim(l_address), 300), notices_address = nullif(left(trim(coalesce(n_address, '')), 300), '') where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'buildings', b, 'update', auth.uid(), old, jsonb_build_object('landlord_name', trim(l_name), 'summary', 'Landlord details for demands updated'));
end $$;
grant execute on function public.set_landlord(uuid, text, text, text) to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.demands;
exception when others then null; end $$;

-- ===== 20261213000020_year_end_accounts.sql =====
-- JFM Property Platform V15.1: year end service charge accounts.
-- For a finished service charge year: budget against actual spend for each schedule (reserve fund contributions count as
-- spent as budgeted), and each flat's share of the difference as its lease schedules say (percentage or equal share;
-- a fixed charge has no balancing). Once the accountant has certified the accounts, staff issue the balancing charges
-- (a deficit) and credits (a surplus) as demands, posted to each flat's balance. Figures are kept as certified.

create table if not exists public.year_end_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  year_end date not null,
  status text not null default 'Certified' check (status in ('Certified', 'Balancing issued')),
  accountant text not null,
  certified_on date not null,
  figures jsonb not null,
  certified_by uuid references public.profiles (id) default auth.uid(),
  certified_at timestamptz not null default now(),
  issued_by uuid references public.profiles (id),
  issued_at timestamptz,
  unique (building_id, year_end)
);
alter table public.year_end_accounts enable row level security;
drop policy if exists yea_read on public.year_end_accounts;
create policy yea_read on public.year_end_accounts for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
grant select on public.year_end_accounts to authenticated;

/* The year's figures: each schedule, and each flat's balancing charge (positive) or credit (negative). Staff only. */
create or replace function public.year_end_figures(b uuid, ye date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sch jsonb; fl jsonb;
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  with s as (
    select sc.id, sc.no, sc.name,
           coalesce(sum(l.budget), 0) budget,
           coalesce(sum(l.budget) filter (where l.reserve), 0) reserve,
           coalesce(sum(l.actual) filter (where not coalesce(l.reserve, false)), 0) + coalesce(sum(l.budget) filter (where l.reserve), 0) actual
      from public.schedules sc left join public.budget_lines l on l.year_end = ye and l.building_id = b
           and (l.schedule_id = sc.id or (l.schedule_id is null and sc.no = (select min(z.no) from public.schedules z where z.building_id = b)))  -- lines with no schedule count in the first
     where sc.building_id = b group by sc.id, sc.no, sc.name),
  f as (
    select a.unit_id, s.no, s.name,
           case when not a.charged or a.method = 'Fixed' then 0
                when a.method = 'Equal' then round((s.actual - s.budget) / greatest((select count(*) from public.apportionments x where x.schedule_id = a.schedule_id and x.charged and x.method = 'Equal'), 1), 2)
                else round((s.actual - s.budget) * a.pct / 100, 2) end amount
      from public.apportionments a join s on s.id = a.schedule_id),
  q as (
    select jsonb_build_object('unit_id', u.id, 'unit', u.unit, 'code', u.unit_code, 'leaseholder', u.leaseholder, 'use', u.use,
             'lines', coalesce(jsonb_agg(jsonb_build_object('no', f.no, 'name', f.name, 'amount', f.amount) order by f.no) filter (where f.amount <> 0), '[]'),
             'amount', coalesce(sum(f.amount), 0)) x
      from public.units u join f on f.unit_id = u.id where u.building_id = b
     group by u.id, u.unit, u.unit_code, u.leaseholder, u.use having coalesce(sum(f.amount), 0) <> 0)
  select (select coalesce(jsonb_agg(jsonb_build_object('no', s.no, 'name', s.name, 'budget', s.budget, 'reserve', s.reserve, 'actual', s.actual, 'variance', s.actual - s.budget) order by s.no), '[]') from s),
         (select coalesce(jsonb_agg(q.x order by q.x->>'code', q.x->>'unit'), '[]') from q)
    into sch, fl;
  return jsonb_build_object('year_end', ye, 'schedules', sch, 'flats', fl);
end $$;
grant execute on function public.year_end_figures(uuid, date) to authenticated;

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

/* Saves a commercial unit's lease (new or changed). Staff on the building only; kept in the history. */
create or replace function public.save_commercial_lease(u uuid, l jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare un record; old jsonb; id_ uuid;
begin
  select * into un from public.units where id = u; if un.id is null then raise exception 'Unit not found.'; end if;
  if not public.can_edit_building(un.building_id) then raise exception 'Only staff on this building can change a lease.'; end if;
  if coalesce(trim(l->>'tenant'), '') = '' then raise exception 'Enter the tenant.'; end if;
  if (l->>'start_date') is null or (l->>'end_date') is null or (l->>'end_date')::date <= (l->>'start_date')::date then raise exception 'The lease must end after it starts.'; end if;
  if coalesce((l->>'rent')::numeric, -1) < 0 then raise exception 'Enter the yearly rent.'; end if;
  if (l->>'break_date') is not null and ((l->>'break_date')::date <= (l->>'start_date')::date or (l->>'break_date')::date >= (l->>'end_date')::date) then raise exception 'A break date must fall within the lease.'; end if;
  update public.units set use = 'Commercial' where id = u and use <> 'Commercial';
  select to_jsonb(c) - 'org_id' into old from public.commercial_leases c where c.unit_id = u;
  insert into public.commercial_leases (org_id, building_id, unit_id, tenant, contact_email, start_date, end_date, rent, frequency, vat, review_date, review_basis, break_date, break_notice_months, deposit, notes)
  values (un.org_id, un.building_id, u, left(trim(l->>'tenant'), 160), nullif(trim(l->>'contact_email'), ''), (l->>'start_date')::date, (l->>'end_date')::date, (l->>'rent')::numeric,
          coalesce(l->>'frequency', 'Quarterly'), coalesce((l->>'vat')::boolean, false), (l->>'review_date')::date, nullif(l->>'review_basis', ''), (l->>'break_date')::date,
          (l->>'break_notice_months')::int, (l->>'deposit')::numeric, nullif(left(trim(l->>'notes'), 1000), ''))
  on conflict (unit_id) do update set tenant = excluded.tenant, contact_email = excluded.contact_email, start_date = excluded.start_date, end_date = excluded.end_date, rent = excluded.rent,
    frequency = excluded.frequency, vat = excluded.vat, review_date = excluded.review_date, review_basis = excluded.review_basis, break_date = excluded.break_date,
    break_notice_months = excluded.break_notice_months, deposit = excluded.deposit, notes = excluded.notes, updated_by = auth.uid(), updated_at = now()
  returning id into id_;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (un.org_id, un.building_id, 'commercial_leases', id_, case when old is null then 'insert' else 'update' end, auth.uid(), old,
          jsonb_build_object('summary', format('%s commercial lease for unit %s: %s, £%s a year', case when old is null then 'Added' else 'Changed' end, un.unit, trim(l->>'tenant'), to_char((l->>'rent')::numeric, 'FM999,999,990.00'))));
  return id_;
end $$;
grant execute on function public.save_commercial_lease(uuid, jsonb) to authenticated;

/* Issues rent demands for one rent period to every commercial unit whose lease covers that date.
   rent_day: the date the rent falls due (a quarter day, or the first of the month for monthly rent). */
create or replace function public.issue_rent_demands(b uuid, rent_day date, due date) returns jsonb language plpgsql security definer set search_path = public as $$
declare bl record; c record; n int := 0; tot numeric := 0; net numeric; code text; per int;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can issue rent demands.'; end if;
  select * into bl from public.buildings where id = b;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then
    raise exception 'Add the landlord''s name and address for this building first.'; end if;
  code := coalesce(bl.code, upper(left(regexp_replace(bl.name, '[^A-Za-z]', '', 'g'), 3)));
  for c in select l.*, u.unit, u.unit_code from public.commercial_leases l join public.units u on u.id = l.unit_id
            where l.building_id = b and rent_day >= l.start_date and rent_day < l.end_date and l.rent > 0
              and ((l.frequency = 'Quarterly' and to_char(rent_day, 'MM-DD') in ('03-25', '06-24', '09-29', '12-25')) or (l.frequency = 'Monthly' and extract(day from rent_day) = 1)) loop
    if exists (select 1 from public.demands d where d.unit_id = c.unit_id and d.kind = 'Rent' and d.period = to_char(rent_day, 'YYYY-MM-DD') and d.status = 'Issued') then continue; end if;
    per := case when c.frequency = 'Monthly' then 12 else 4 end; net := round(c.rent / per, 2);
    insert into public.demands (org_id, building_id, unit_id, ref, kind, year_end, period, issue_date, due_date, lines, amount)
    values (bl.org_id, b, c.unit_id, format('%s/RENT/%s/%s', code, to_char(rent_day, 'YYMMDD'), coalesce(c.unit_code, c.unit)), 'Rent', rent_day, to_char(rent_day, 'YYYY-MM-DD'), current_date, due,
            jsonb_build_array(jsonb_build_object('no', 1, 'name', format('Rent, %s from %s', lower(c.frequency), to_char(rent_day, 'FMDD FMMonth YYYY')), 'amount', net))
              || case when c.vat then jsonb_build_array(jsonb_build_object('no', 2, 'name', 'VAT at 20%', 'amount', round(net * 0.2, 2))) else '[]'::jsonb end,
            net + case when c.vat then round(net * 0.2, 2) else 0 end);
    n := n + 1; tot := tot + net + case when c.vat then round(net * 0.2, 2) else 0 end;
  end loop;
  if n = 0 then raise exception 'No commercial lease has rent due on that date that is not already demanded. Quarterly rent falls on 25 March, 24 June, 29 September and 25 December; monthly rent on the 1st.'; end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (bl.org_id, b, 'demands', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Issued %s rent demand%s for %s, £%s in total', n, case when n = 1 then '' else 's' end, to_char(rent_day, 'FMDD FMMonth YYYY'), to_char(tot, 'FM999,999,990.00'))));
  return jsonb_build_object('issued', n, 'total', tot);
end $$;
grant execute on function public.issue_rent_demands(uuid, date, date) to authenticated;

commit;
select 'V15 update done' as result;
