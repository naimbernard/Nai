-- JFM V14 setup, part 16 of 36. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 16 of 36 done
begin;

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

commit;
select 'Part 16 of 36 done' as result;
-- END OF PART 16 OF 36
