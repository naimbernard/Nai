-- JFM V14 setup, part 21 of 39. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 21 of 39 done
begin;

/* Posts everything for a building that is not in the ledger yet, then brings each flat's debtor balance in line with
   the flat's balance on the platform (an opening balance the first time, an adjustment after). */
create or replace function public.ledger_bring_in(b uuid, memo text) returns int language plpgsql security definer set search_path = public as $$
declare x record; n int := 0; od date;
begin
  perform public.ledger_sync_opening(b);
  for x in select id from public.demands where building_id = b order by issued_at loop perform public.ledger_sync_demand(x.id); end loop;
  for x in select id from public.invoices where building_id = b order by created_at loop perform public.ledger_sync_invoice(x.id); end loop;
  for x in select id from public.manual_payments where building_id = b order by entered_at loop perform public.ledger_sync_manual(x.id); end loop;
  for x in select id from public.bank_tx where building_id = b order by date, imported_at loop perform public.ledger_sync_bank(x.id); end loop;
  select coalesce((select opening_date from public.bank_accounts where building_id = b), current_date) into od;
  for x in select u.id, coalesce(u.unit_code, u.unit) un, u.balance - coalesce((select sum(l.amount) from public.ledger_lines l where l.account = '1100' and l.unit_id = u.id), 0) diff
             from public.units u where u.building_id = b loop
    if x.diff <> 0 then
      perform public.ledger_post(b, case when exists (select 1 from public.ledger_entries e where e.src_type = 'balance' and e.src_id = x.id) then current_date else od end,
        format('%s, %s', memo, x.un), 'balance', x.id, null, public.ledger_pair('1100', '3000', jsonb_build_object('SC', x.diff), x.id, null));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke execute on function public.ledger_bring_in(uuid, text) from public, authenticated;

-- Reports ----------------------------------------------------------------------------------------------------------
/* Trial balance for a period: each account and fund (expenditure by heading), with the balance before, the debits and
   credits in the period (leaving out the year end closing entry, so a closed year still shows its income and
   expenditure), and the balance at the end (after closing). Staff on the building. */
create or replace function public.ledger_trial(b uuid, dfrom date, dto date)
returns table (account text, fund text, heading text, opening numeric, debit numeric, credit numeric, closing numeric)
language sql stable security definer set search_path = public as $$
  select l.account, l.fund, case when l.account = '5000' then coalesce(l.heading, 'Other') else '' end,
         coalesce(sum(l.amount) filter (where e.date < dfrom), 0),
         coalesce(sum(l.amount) filter (where e.date between dfrom and dto and l.amount > 0 and e.src_type <> 'close'), 0),
         coalesce(-sum(l.amount) filter (where e.date between dfrom and dto and l.amount < 0 and e.src_type <> 'close'), 0),
         coalesce(sum(l.amount) filter (where e.date <= dto), 0)
    from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where l.building_id = b and public.is_staff() and public.can_see_building(b)
   group by 1, 2, 3 order by 1, 2, 3 $$;

grant execute on function public.ledger_trial(uuid, date, date) to authenticated;

/* Journal: newest first, with their lines. Filters by fund, account and flat. */
create or replace function public.ledger_journal(b uuid, f text default null, acct text default null, u uuid default null, lim int default 100, before_no bigint default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(j order by (j->>'no')::bigint desc), '[]'::jsonb) from (
    select jsonb_build_object('id', e.id, 'no', e.no, 'date', e.date, 'memo', e.memo, 'src_type', e.src_type, 'src_id', e.src_id, 'reversal', e.reversal,
             'by', p.short_name, 'at', e.created_at,
             'lines', (select jsonb_agg(jsonb_build_object('account', l.account, 'fund', l.fund, 'unit_id', l.unit_id, 'unit', coalesce(un.unit_code, un.unit), 'heading', l.heading, 'amount', l.amount) order by l.amount desc)
                         from public.ledger_lines l left join public.units un on un.id = l.unit_id where l.entry_id = e.id)) j
      from public.ledger_entries e left join public.profiles p on p.id = e.created_by
     where e.building_id = b and public.is_staff() and public.can_see_building(b)
       and (before_no is null or e.no < before_no)
       and (f is null and acct is null and u is null or exists (select 1 from public.ledger_lines l where l.entry_id = e.id
             and (f is null or l.fund = f) and (acct is null or l.account = acct) and (u is null or l.unit_id = u)))
     order by e.no desc limit least(greatest(coalesce(lim, 100), 1), 500)) t $$;

grant execute on function public.ledger_journal(uuid, text, text, uuid, int, bigint) to authenticated;

/* Checks: every fund balances; the ledger's bank balance equals the client account on the platform; each flat's
   debtor balance equals its balance on the platform. Also the closed years. */
create or replace function public.ledger_check(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare funds jsonb; bank numeric; plat numeric; units_ jsonb; nbad int; periods jsonb; n bigint;
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('fund', f, 'debits', d, 'credits', c) order by f), '[]') into funds
    from (select l.fund f, coalesce(sum(l.amount) filter (where l.amount > 0), 0) d, coalesce(-sum(l.amount) filter (where l.amount < 0), 0) c from public.ledger_lines l where l.building_id = b group by 1) t;
  select coalesce(sum(amount), 0) into bank from public.ledger_lines where building_id = b and account = '1000';
  plat := public.platform_balance(b, current_date);
  with x as (select u.id, coalesce(u.unit_code, u.unit) unit, u.balance, coalesce((select sum(l.amount) from public.ledger_lines l where l.account = '1100' and l.unit_id = u.id), 0) ledger
               from public.units u where u.building_id = b)
  select (select count(*) from x where x.balance <> x.ledger),
         coalesce((select jsonb_agg(jsonb_build_object('unit_id', id, 'unit', unit, 'balance', balance, 'ledger', ledger)) from (select * from x where x.balance <> x.ledger order by unit limit 50) y), '[]')
    into nbad, units_;
  select coalesce(jsonb_agg(jsonb_build_object('year_end', p.year_end, 'at', p.closed_at, 'by', pr.short_name) order by p.year_end desc), '[]') into periods
    from public.ledger_periods p left join public.profiles pr on pr.id = p.closed_by where p.building_id = b;
  select count(*) into n from public.ledger_entries where building_id = b;
  return jsonb_build_object('funds', funds, 'bank_ledger', bank, 'bank_platform', plat, 'units_out', nbad, 'units', units_, 'periods', periods, 'entries', n);
end $$;

grant execute on function public.ledger_check(uuid) to authenticated;

/* What a flat owes in each fund. Staff, or the flat's own leaseholder. */
create or replace function public.unit_funds(u uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('SC', coalesce(sum(amount) filter (where fund = 'SC'), 0), 'RF', coalesce(sum(amount) filter (where fund = 'RF'), 0), 'GR', coalesce(sum(amount) filter (where fund = 'GR'), 0))
    from public.ledger_lines l
   where l.account = '1100' and l.unit_id = u
     and exists (select 1 from public.units un where un.id = u and ((public.is_staff() and public.can_see_building(un.building_id))
                 or (public.my_role() = 'leaseholder' and u = (select unit_id from public.profiles where id = auth.uid())))) $$;

grant execute on function public.unit_funds(uuid) to authenticated;

-- Actions ----------------------------------------------------------------------------------------------------------
create or replace function public.fund_name(f text) returns text language sql immutable as $$
  select case f when 'SC' then 'service charge' when 'RF' then 'reserve fund' when 'GR' then 'ground rent' else f end $$;

/* Moves money between funds (for example the year's contribution into the reserve). Staff on the building. */
create or replace function public.ledger_transfer(b uuid, f_from text, f_to text, amt numeric, d date, memo text) returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; o uuid;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can move money between funds.'; end if;
  if f_from not in ('SC','RF','GR') or f_to not in ('SC','RF','GR') or f_from = f_to then raise exception 'Choose two different funds.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter an amount above £0.'; end if;
  if d > current_date then raise exception 'A transfer cannot be dated in the future.'; end if;
  if coalesce(trim(memo), '') = '' then raise exception 'Say what the transfer is for.'; end if;
  e := public.ledger_post(b, d, format('Transfer from %s to %s: %s', public.fund_name(f_from), public.fund_name(f_to), trim(memo)), 'transfer', null, null,
    jsonb_build_array(jsonb_build_object('account', '1000', 'fund', f_to, 'amount', amt), jsonb_build_object('account', '3100', 'fund', f_to, 'amount', -amt),
                      jsonb_build_object('account', '1000', 'fund', f_from, 'amount', -amt), jsonb_build_object('account', '3100', 'fund', f_from, 'amount', amt)));
  select org_id into o from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_entries', e, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Moved £%s from the %s to the %s: %s', to_char(amt, 'FM999,999,990.00'), public.fund_name(f_from), public.fund_name(f_to), trim(memo))));
  return e;
end $$;

grant execute on function public.ledger_transfer(uuid, text, text, numeric, date, text) to authenticated;

commit;
select 'Part 21 of 39 done' as result;
-- END OF PART 21 OF 39
