-- JFM V14 setup, part 18 of 28. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 18 of 28 done
begin;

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

-- ===== 20261214000023_setup_alerts.sql =====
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

-- ===== 20261215000024_monthly_inspections.sql =====
-- JFM Property Platform V15.3: every building is inspected once a month, as standard.
-- At the start of each month every building gets a "Monthly site inspection: <month>" work, owned by its lead and due
-- on the last day of the month. Finishing a site inspection in that month completes the work by itself.
-- The check runs when staff open the app, and every morning where the database has pg_cron.

create or replace function public.inspection_task_title(d date) returns text language sql immutable as $$
  select 'Monthly site inspection: ' || to_char(d, 'FMMonth YYYY');
$$;

/* Creates this month's inspection work for every building that has none and is not yet inspected this month. */
create or replace function public.inspection_check() returns int language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; m date := date_trunc('month', current_date)::date; t text := public.inspection_task_title(current_date);
begin
  if auth.uid() is not null and not public.is_staff() then return 0; end if;
  for b in select bl.id, bl.org_id, bl.lead_id from public.buildings bl where auth.uid() is null or bl.org_id = public.my_org() loop
    if exists (select 1 from public.inspections i where i.building_id = b.id and i.status = 'Completed' and i.completed_at >= m) then continue; end if;
    if exists (select 1 from public.tasks x where x.building_id = b.id and x.title = t) then continue; end if;
    insert into public.tasks (org_id, building_id, title, category, priority, due, owner_id, visibility, description)
    values (b.org_id, b.id, t, 'Compliance', 'Medium', (m + interval '1 month' - interval '1 day')::date, b.lead_id, 'Internal',
            'Every building is inspected once a month as standard. Do it on the building''s Site inspection tab; this work completes itself when the inspection is finished.');
    n := n + 1;
  end loop;
  return n;
end $$;

grant execute on function public.inspection_check() to authenticated;

/* Finishing a site inspection completes that month's inspection work for the building. */
create or replace function public.inspection_done() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'Completed' and (tg_op = 'INSERT' or old.status is distinct from 'Completed') then
    update public.tasks set stage = 4 where building_id = new.building_id and stage < 4
       and title = public.inspection_task_title(coalesce(new.completed_at, now())::date);
  end if;
  return new;
end $$;

drop trigger if exists inspection_done on public.inspections;

create trigger inspection_done after insert or update of status on public.inspections for each row execute function public.inspection_done();

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.unschedule('jfm-monthly-inspections'); exception when others then null; end;
    perform cron.schedule('jfm-monthly-inspections', '5 6 * * *', 'select public.inspection_check()');
  end if;
exception when others then raise notice 'Monthly inspection schedule not set: %', sqlerrm;
end $$;

commit;
select 'Part 18 of 28 done' as result;
-- END OF PART 18 OF 28
