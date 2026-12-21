-- JFM V14 setup, part 20 of 35. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 20 of 35 done
begin;

/* Splits money received from a flat across the funds it owes, in proportion to what it owes each; anything over goes
   to the service charge as a credit. */
create or replace function public.ledger_alloc(u uuid, amt numeric) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare sc numeric; rf numeric; gr numeric; pos numeric; a_rf numeric; a_gr numeric;
begin
  select greatest(coalesce(sum(amount) filter (where fund = 'SC'), 0), 0), greatest(coalesce(sum(amount) filter (where fund = 'RF'), 0), 0), greatest(coalesce(sum(amount) filter (where fund = 'GR'), 0), 0)
    into sc, rf, gr from public.ledger_lines where account = '1100' and unit_id = u;
  pos := sc + rf + gr;
  if amt <= 0 or pos <= 0 then return jsonb_build_object('SC', amt, 'RF', 0, 'GR', 0); end if;
  if amt >= pos then return jsonb_build_object('SC', amt - rf - gr, 'RF', rf, 'GR', gr); end if;
  a_rf := round(amt * rf / pos, 2); a_gr := round(amt * gr / pos, 2);
  return jsonb_build_object('SC', amt - a_rf - a_gr, 'RF', a_rf, 'GR', a_gr);
end $$;

revoke execute on function public.ledger_alloc(uuid, numeric) from public, authenticated;

-- Lines for two accounts, one per fund in a split: debit account a, credit account c.
create or replace function public.ledger_pair(a text, c text, split jsonb, ua uuid, uc uuid) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select jsonb_build_object('account', a, 'fund', f, 'unit_id', ua, 'amount', (split->>f)::numeric) x from unnest(array['SC','RF','GR']) f where coalesce((split->>f)::numeric, 0) <> 0
    union all
    select jsonb_build_object('account', c, 'fund', f, 'unit_id', uc, 'amount', -(split->>f)::numeric) from unnest(array['SC','RF','GR']) f where coalesce((split->>f)::numeric, 0) <> 0) t $$;

-- Sources --------------------------------------------------------------------------------------------------------
create or replace function public.ledger_sync_demand(d uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.demands; un text; res numeric := 0; vat numeric := 0; l jsonb; frac numeric; lines jsonb; k text;
begin
  select * into r from public.demands where id = d; if r.id is null then return; end if;
  select coalesce(unit_code, unit) into un from public.units where id = r.unit_id;
  k := case when r.status = 'Issued' then 'issued' end;
  if k is not null then
    if r.kind = 'Service charge' then
      for l in select * from jsonb_array_elements(r.lines) loop
        select case when sum(bl.budget) > 0 then coalesce(sum(bl.budget) filter (where bl.reserve), 0) / sum(bl.budget) else 0 end into frac
          from public.schedules s join public.budget_lines bl on bl.schedule_id = s.id and bl.year_end = r.year_end
         where s.building_id = r.building_id and s.no = (l->>'no')::int;
        res := res + round(coalesce((l->>'amount')::numeric, 0) * coalesce(frac, 0), 2);
      end loop;
      lines := public.ledger_pair('1100', '4000', jsonb_build_object('SC', r.amount - res), r.unit_id, null)
            || public.ledger_pair('1100', '4100', jsonb_build_object('RF', res), r.unit_id, null);
    elsif r.kind = 'Balancing charge' then lines := public.ledger_pair('1100', '4300', jsonb_build_object('SC', r.amount), r.unit_id, null);
    elsif r.kind = 'Ground rent' then lines := public.ledger_pair('1100', '4200', jsonb_build_object('GR', r.amount), r.unit_id, null);
    elsif r.kind = 'Rent' then
      select coalesce(sum((x->>'amount')::numeric), 0) into vat from jsonb_array_elements(r.lines) x where x->>'name' ilike 'VAT%';
      lines := public.ledger_pair('1100', '4210', jsonb_build_object('GR', r.amount - vat), r.unit_id, null)
            || public.ledger_pair('1100', '2200', jsonb_build_object('GR', vat), r.unit_id, null);
    else lines := public.ledger_pair('1100', '4900', jsonb_build_object('SC', r.amount), r.unit_id, null); end if;
  end if;
  perform public.ledger_set(r.building_id, r.issue_date, format('%s demand %s, %s', r.kind, r.ref, un), 'demand', d, k, lines);
end $$;

create or replace function public.ledger_sync_invoice(i uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.invoices; lines jsonb; t uuid; memo text;
begin
  select * into r from public.invoices where id = i; if r.id is null then return; end if;
  memo := format('Invoice %s, %s', coalesce(nullif(trim(r.inv_no), ''), 'no number'), r.supplier);
  if r.status in ('Approved', 'Paid') then
    select jsonb_agg(jsonb_build_object('account', '5000', 'fund', r.fund, 'heading', p.heading, 'amount', p.amount)) || jsonb_build_array(jsonb_build_object('account', '2000', 'fund', r.fund, 'amount', -r.amount))
      into lines from public.invoice_parts(r) p;
  end if;
  perform public.ledger_set(r.building_id, coalesce(r.decided_at::date, r.date), memo, 'invoice', i,
    case when r.status in ('Approved', 'Paid') then 'approved:' || r.fund || ':' || r.amount || ':' || md5(coalesce(r.splits::text, r.heading)) end, lines);
  perform public.ledger_set(r.building_id, coalesce(r.paid_on, current_date), memo || ', paid', 'invoice_paid', i,
    case when r.status = 'Paid' then 'paid:' || r.fund || ':' || r.amount end,
    public.ledger_pair('2000', '1060', jsonb_build_object(r.fund, r.amount), null, null));
  for t in select id from public.bank_tx where invoice_id = i loop perform public.ledger_sync_bank(t); end loop;
end $$;

create or replace function public.ledger_sync_bank(t uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.bank_tx; k text; lines jsonb; f text; sp jsonb; m record; tot numeric;
begin
  select * into r from public.bank_tx where id = t; if r.id is null then return; end if;
  if r.manual_id is not null then
    select coalesce(sum(n.amount) filter (where n.fund = 'SC'), 0) sc, coalesce(sum(n.amount) filter (where n.fund = 'RF'), 0) rf, coalesce(sum(n.amount) filter (where n.fund = 'GR'), 0) gr
      into m from public.ledger_net('manual', r.manual_id) n where n.account = '1050';
    tot := greatest(m.sc, 0) + greatest(m.rf, 0) + greatest(m.gr, 0);
    if tot <= 0 then sp := jsonb_build_object('SC', r.amount);
    else sp := jsonb_build_object('RF', round(r.amount * greatest(m.rf, 0) / tot, 2), 'GR', round(r.amount * greatest(m.gr, 0) / tot, 2));
         sp := sp || jsonb_build_object('SC', r.amount - (sp->>'RF')::numeric - (sp->>'GR')::numeric); end if;
    k := 'manual:' || r.manual_id; lines := public.ledger_pair('1000', '1050', sp, null, null);
  elsif r.invoice_id is not null and r.status = 'Matched' then
    select fund into f from public.invoices where id = r.invoice_id;
    k := 'invoice:' || r.invoice_id || ':' || coalesce(f, 'SC'); lines := public.ledger_pair('1000', '1060', jsonb_build_object(coalesce(f, 'SC'), r.amount), null, null);
  elsif r.status = 'Matched' and r.unit_id is not null and r.amount > 0 then
    k := 'unit:' || r.unit_id;
    if exists (select 1 from public.ledger_entries e where e.src_type = 'bank' and e.src_id = t and e.src_key = k and e.no = (select max(no) from public.ledger_entries x where x.src_type = 'bank' and x.src_id = t)) then return; end if;
    lines := public.ledger_pair('1000', '1100', public.ledger_alloc(r.unit_id, r.amount), null, r.unit_id);
  elsif r.status = 'Bank charge' then k := 'charge'; lines := public.ledger_pair('1000', '5900', jsonb_build_object('SC', r.amount), null, null);
  elsif r.status = 'Not leaseholder' then k := 'other'; lines := public.ledger_pair('1000', '4900', jsonb_build_object('SC', r.amount), null, null);
  else k := 'identify'; lines := public.ledger_pair('1000', '2900', jsonb_build_object('SC', r.amount), null, null); end if;
  perform public.ledger_set(r.building_id, r.date, format('Bank %s: %s', to_char(r.date, 'DD/MM/YYYY'), left(r.description, 120)), 'bank', t, k, lines);
end $$;

create or replace function public.ledger_sync_manual(mid uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.manual_payments; k text; lines jsonb; un text;
begin
  select * into r from public.manual_payments where id = mid; if r.id is null then return; end if;
  k := case when r.reversed_at is null then 'entered' end;
  if k is not null and exists (select 1 from public.ledger_entries e where e.src_type = 'manual' and e.src_id = mid and e.src_key = 'entered'
       and e.no = (select max(no) from public.ledger_entries x where x.src_type = 'manual' and x.src_id = mid)) then return; end if;
  select coalesce(unit_code, unit) into un from public.units where id = r.unit_id;
  if k is not null then lines := public.ledger_pair('1050', '1100', public.ledger_alloc(r.unit_id, r.amount), null, r.unit_id); end if;
  perform public.ledger_set(r.building_id, r.received, format('%s received from %s%s', r.method, un, case when r.cheque_no is not null then ', cheque ' || r.cheque_no else '' end), 'manual', mid, k, lines);
end $$;

/* The client account's opening balance: the building's reserve is the reserve fund's share (up to the balance), the rest the service charge's. */
create or replace function public.ledger_sync_opening(b uuid) returns void language plpgsql security definer set search_path = public as $$
declare ob numeric; od date; rf numeric;
begin
  select coalesce(opening_balance, 0), opening_date into ob, od from public.bank_accounts where building_id = b;
  select greatest(coalesce(reserve, 0), 0) into rf from public.buildings where id = b;
  ob := coalesce(ob, 0); rf := least(rf, greatest(ob, 0));
  perform public.ledger_set(b, coalesce(od, current_date), 'Opening balance of the client account', 'opening', b, ob || '|' || rf || '|' || coalesce(od::text, ''),
    public.ledger_pair('1000', '3000', jsonb_build_object('SC', ob - rf, 'RF', rf), null, null));
end $$;

do $$ declare f text; begin
  foreach f in array array['ledger_sync_demand','ledger_sync_invoice','ledger_sync_bank','ledger_sync_manual','ledger_sync_opening'] loop
    execute format('revoke execute on function public.%I(uuid) from public, authenticated', f);
  end loop;
end $$;

create or replace function public.ledger_on_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'demands' then perform public.ledger_sync_demand(new.id);
  elsif tg_table_name = 'invoices' then perform public.ledger_sync_invoice(new.id);
  elsif tg_table_name = 'bank_tx' then perform public.ledger_sync_bank(new.id);
  elsif tg_table_name = 'manual_payments' then perform public.ledger_sync_manual(new.id);
  elsif tg_table_name = 'bank_accounts' then perform public.ledger_sync_opening(new.building_id);
  elsif tg_table_name = 'buildings' then
    if new.reserve is distinct from old.reserve then perform public.ledger_sync_opening(new.id); end if;
  end if;
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['demands','invoices','bank_tx','manual_payments','bank_accounts'] loop
    execute format('drop trigger if exists ledger_on_change on public.%I', t);
    execute format('create trigger ledger_on_change after insert or update on public.%I for each row execute function public.ledger_on_change()', t);
  end loop;
end $$;

drop trigger if exists ledger_on_change on public.buildings;

create trigger ledger_on_change after update of reserve on public.buildings for each row execute function public.ledger_on_change();

commit;
select 'Part 20 of 35 done' as result;
-- END OF PART 20 OF 35
