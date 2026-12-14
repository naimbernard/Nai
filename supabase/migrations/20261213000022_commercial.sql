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
