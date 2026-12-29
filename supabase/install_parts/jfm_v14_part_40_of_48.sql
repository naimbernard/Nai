-- JFM V14 setup, part 40 of 48. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 40 of 48 done
begin;

revoke execute on function public.ledger_spend(uuid, date) from public, authenticated;

/* The year's figures from the ledger: each schedule, and each flat's balancing charge (positive) or credit (negative). */
create or replace function public.year_end_figures(b uuid, ye date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sch jsonb; fl jsonb;
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  with led as (select line_id, sum(amount) a from public.ledger_spend(b, ye) where line_id is not null group by 1),
  bl as (select l.schedule_id, l.budget, coalesce(l.reserve, false) reserve,
                case when coalesce(l.reserve, false) then l.budget else coalesce(l.brought, 0) + coalesce(led.a, 0) end spent
           from public.budget_lines l left join led on led.line_id = l.id where l.building_id = b and l.year_end = ye),
  s as (
    select sc.id, sc.no, sc.name, coalesce(sum(l.budget), 0) budget, coalesce(sum(l.budget) filter (where l.reserve), 0) reserve, coalesce(sum(l.spent), 0) actual
      from public.schedules sc left join bl l on (l.schedule_id = sc.id or (l.schedule_id is null and sc.no = (select min(z.no) from public.schedules z where z.building_id = b)))  -- lines with no schedule count in the first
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

/* Whether the year's accounts can be relied on. problems stop certifying and balancing; notes are for the accountant to weigh. */
create or replace function public.year_end_check(b uuid, ye date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p text[] := '{}'; n text[] := '{}'; c jsonb; x record; led numeric; jr numeric; br numeric; tab numeric; v numeric; k int; m text := 'FM£999,999,990.00';
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  c := public.ledger_check(b);
  if exists (select 1 from jsonb_array_elements(c->'funds') f where (f->>'debits')::numeric <> (f->>'credits')::numeric) then p := p || 'A fund in the ledger does not balance.'::text; end if;
  if (c->>'bank_ledger')::numeric <> (c->>'bank_platform')::numeric then
    p := p || format('The ledger''s bank balance (%s) differs from the client account (%s).', to_char((c->>'bank_ledger')::numeric, m), to_char((c->>'bank_platform')::numeric, m)); end if;
  if (c->>'units_out')::int > 0 then p := p || format('%s flat balance%s differ from the ledger. Use Bring the ledger into line first.', c->>'units_out', case when (c->>'units_out')::int = 1 then '' else 's' end); end if;
  for x in select heading, sum(amount) a from public.ledger_spend(b, ye) where line_id is null group by 1 having sum(amount) <> 0 loop
    p := p || format('%s was spent on "%s", which has no budget line this year, so it cannot be shared between the flats. Move it to a heading in the budget with a journal.', to_char(x.a, m), x.heading);
  end loop;
  select coalesce(sum(amount) filter (where line_id is not null), 0), coalesce(sum(journals), 0) into led, jr from public.ledger_spend(b, ye);
  select coalesce(sum(brought), 0), coalesce(sum(actual), 0) into br, tab from public.budget_lines where building_id = b and year_end = ye and not coalesce(reserve, false);
  if br <> 0 then n := n || format('%s of the spend was brought over or typed in with an accounts upload, so it has no invoice on the platform. Check it against the earlier records.', to_char(br, m)); end if;
  if tab <> br + led then n := n || format('The Accounts tab shows %s and the ledger %s. The ledger is used, and the Accounts tab is brought into line when the accounts are certified.', to_char(tab, m), to_char(br + led, m)); end if;
  select count(*), coalesce(sum(amount), 0) into k, v from public.invoices where building_id = b and status = 'Awaiting approval' and public.year_end_for(b, date) = ye;
  if k > 0 then n := n || format('%s invoice%s dated in the year (%s) still wait for approval and are not counted.', k, case when k = 1 then '' else 's' end, to_char(v, m)); end if;
  select count(*), coalesce(sum(amount), 0) into k, v from public.bank_tx where building_id = b and status in ('Needs review', 'Suggested') and date <= ye;
  if k > 0 then n := n || format('%s bank line%s up to the year end still need review.', k, case when k = 1 then '' else 's' end); end if;
  select coalesce(sum(l.amount), 0) into v from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where l.building_id = b and l.account = '5900' and l.fund = 'SC' and e.src_type <> 'close' and e.date <= ye and e.date > ye - 370 and public.year_end_for(b, e.date) = ye;
  if v <> 0 then n := n || format('Bank charges of %s are not in the flats'' share. To include them, journal them to a budget heading.', to_char(v, m)); end if;
  return jsonb_build_object('problems', to_jsonb(p), 'notes', to_jsonb(n), 'brought', br, 'invoices', led - jr, 'journals', jr, 'total', br + led);
end $$;

revoke all on function public.year_end_check(uuid, date) from public, anon;

grant execute on function public.year_end_check(uuid, date) to authenticated;

create or replace function public.year_end_ok(b uuid, ye date) returns void language plpgsql stable security definer set search_path = public as $$
declare c jsonb := public.year_end_check(b, ye);
begin
  if jsonb_array_length(c->'problems') > 0 then raise exception 'The accounts do not agree with the ledger yet. %', c->'problems'->>0; end if;
end $$;

revoke execute on function public.year_end_ok(uuid, date) from public, authenticated;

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
  perform public.year_end_ok(b, ye);
  -- the Accounts tab shows the same spend as the certified figures
  perform set_config('jfm.spend', 'on', true);
  with led as (select line_id, sum(amount) a from public.ledger_spend(b, ye) where line_id is not null group by 1),
       w as (select l.id, coalesce(l.brought, 0) + coalesce(led.a, 0) v from public.budget_lines l left join led on led.line_id = l.id
              where l.building_id = b and l.year_end = ye and not coalesce(l.reserve, false))
  update public.budget_lines l set actual = w.v from w where w.id = l.id and l.actual <> w.v;
  perform set_config('jfm.spend', '', true);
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

/* Balancing is refused if the ledger has a problem, or if any schedule or flat has moved since the accounts were certified. */
do $$ declare f text := pg_get_functiondef('public.issue_balancing(uuid,date,date,date)'::regprocedure); g text;
begin
  if f like '%year_end_ok%' then return; end if;
  g := replace(f, 'if due < issued then', 'perform public.year_end_ok(b, ye);
  if exists (with c as (select public.year_end_figures(b, ye) now_),
       a as (select ''f'' || (z->>''unit_id'') k, (z->>''amount'')::numeric v from jsonb_array_elements(y.figures->''flats'') z union all select ''s'' || (z->>''no''), (z->>''actual'')::numeric from jsonb_array_elements(y.figures->''schedules'') z),
       n as (select ''f'' || (z->>''unit_id'') k, (z->>''amount'')::numeric v from c, jsonb_array_elements(c.now_->''flats'') z union all select ''s'' || (z->>''no''), (z->>''actual'')::numeric from c, jsonb_array_elements(c.now_->''schedules'') z)
       select 1 from a full join n using (k) where a.v is distinct from n.v) then
    raise exception ''The figures have changed since the accounts were certified. Have the accountant check them, then record the certified accounts again.''; end if;
  if due < issued then');
  if g = f then raise exception 'issue_balancing is not the version expected. Nothing was changed.'; end if;
  execute g;
end $$;

-- Journals, accruals and prepayments --------------------------------------------------------------------------------
do $$ declare f text; g text; s text;
begin
  foreach s in array array['public.ledger_close_year(uuid,date)', 'public.ledger_align(uuid)'] loop
    f := pg_get_functiondef(s::regprocedure); if f like '%is_finance_lead%' then continue; end if;
    g := replace(replace(f, 'public.my_role() in (''ceo'', ''senior'', ''admin'')', 'public.is_finance_lead()'), 'Only the CEO, a senior manager or a master admin', 'Only the accountant, the CEO, a senior manager or a master admin');
    if g not like '%is_finance_lead%' then raise exception '% is not the version expected. Nothing was changed.', s; end if;
    execute g;
  end loop;
end $$;

commit;
select 'Part 40 of 48 done' as result;
-- END OF PART 40 OF 48
