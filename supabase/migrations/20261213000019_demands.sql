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
