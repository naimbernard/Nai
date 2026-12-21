-- JFM V14 setup, part 15 of 35. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 15 of 35 done
begin;

-- ===== 20261211000018_year_end.sql =====
-- V14.6: each building has its own service charge year end, set by the terms of its lease (Kadri, 11 Dec 2026).
-- Battersea Reach and Tamesis Place run January to December; others differ. The year always ends on the last day of a month.
-- Budgets, spend, approvals, statements and demands all follow the building's own year.

alter table public.buildings add column if not exists ye_month int not null default 3 check (ye_month between 1 and 12);

update public.buildings set ye_month = case lower(split_part(coalesce(year_end, ''), ' ', 2))
  when 'january' then 1 when 'february' then 2 when 'march' then 3 when 'april' then 4 when 'may' then 5 when 'june' then 6
  when 'july' then 7 when 'august' then 8 when 'september' then 9 when 'october' then 10 when 'november' then 11 when 'december' then 12 else 3 end;

/** The last day of the service charge year that contains date d, for a year ending in month m. */
create or replace function public.year_end_m(d date, m int) returns date language sql immutable as $$
  select (make_date(extract(year from d)::int + case when extract(month from d) > m then 1 else 0 end, m, 1) + interval '1 month - 1 day')::date $$;

/** The same, for a building. */
create or replace function public.year_end_for(b uuid, d date) returns date language sql stable security definer set search_path = public as $$
  select public.year_end_m(d, coalesce((select ye_month from public.buildings where id = b), 3)) $$;

grant execute on function public.year_end_m(date, int), public.year_end_for(uuid, date) to authenticated;

-- Approving an invoice counts it in its building's own year.
create or replace function public.add_invoice_to_budget(v public.invoices) returns void language plpgsql security definer set search_path = public as $$
declare p record; lid uuid;
begin
  for p in select x.heading, x.schedule, sum(x.amount) amount from public.invoice_parts(v) x group by x.heading, x.schedule loop
    lid := public.budget_line_for(v.building_id, public.year_end_for(v.building_id, v.date), p.heading, p.schedule);
    if lid is not null then update public.budget_lines set actual = actual + p.amount where id = lid; end if;
  end loop;
end $$;

-- What a leaseholder sees spent: this service charge year of their own building.
drop function if exists public.building_spend(uuid);

create or replace function public.building_spend(b uuid)
returns table (heading text, supplier text, description text, amount numeric, date date, schedule text)
language sql stable security definer set search_path = public as $$
  select coalesce(x->>'heading', i.heading), i.supplier, i.description, coalesce((x->>'amount')::numeric, i.amount), i.date, nullif(trim(coalesce(x->>'schedule', '')), '')
    from public.invoices i left join lateral jsonb_array_elements(case when jsonb_typeof(i.splits) = 'array' then i.splits else '[]'::jsonb end) x on true
   where i.building_id = b and i.status in ('Approved','Paid') and i.date > public.year_end_for(b, current_date) - interval '1 year'
     and public.my_role() = 'leaseholder' and public.can_see_building(b)
   order by i.date desc $$;

/* Sets a building's year end. Budget years already on the platform move with it: the current year becomes the year
   ending on the new date, and each earlier year the one before. Kept in the history. */
create or replace function public.set_year_end(b uuid, m int) returns date language plpgsql security definer set search_path = public as $$
declare old_m int; o uuid; cur date; r record;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change its year end.'; end if;
  if m is null or m < 1 or m > 12 then raise exception 'Choose the month the service charge year ends.'; end if;
  select ye_month, org_id into old_m, o from public.buildings where id = b;
  if old_m = m then return public.year_end_m(current_date, m); end if;
  cur := public.year_end_m(current_date, m);
  -- relabel each budget year, newest first, so nothing clashes on the way
  create temporary table if not exists _ye_map (old date, new date) on commit drop; delete from _ye_map;
  insert into _ye_map select y, (cur - make_interval(years => (rank() over (order by y desc))::int - 1))::date
    from (select distinct year_end y from public.budget_lines where building_id = b and year_end <= public.year_end_m(current_date, old_m)) t;
  update public.budget_lines l set year_end = l.year_end + interval '400 years' where building_id = b and year_end in (select old from _ye_map);
  update public.budget_lines l set year_end = mp.new from _ye_map mp where l.building_id = b and l.year_end = (mp.old + interval '400 years')::date;
  update public.accounts_versions v set year_end = mp.new from _ye_map mp where v.building_id = b and v.year_end = mp.old;
  update public.buildings set ye_month = m, year_end = to_char(make_date(2000, m, 1) + interval '1 month - 1 day', 'FMDD FMMonth') where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'buildings', b, 'update', auth.uid(), jsonb_build_object('ye_month', old_m),
          jsonb_build_object('ye_month', m, 'summary', format('Service charge year end changed to %s', to_char(cur, 'FMDD FMMonth'))));
  return cur;
end $$;

grant execute on function public.set_year_end(uuid, int) to authenticated;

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

commit;
select 'Part 15 of 35 done' as result;
-- END OF PART 15 OF 35
