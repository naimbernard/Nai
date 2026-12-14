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
