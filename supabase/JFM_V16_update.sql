-- JFM V16 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V15.3 (run JFM_V15.3_update.sql first if you have not). Adds the double entry ledger with the service
-- charge, reserve fund and ground rent kept apart, ground rent notices, and brings every building's existing figures
-- into the ledger as opening balances. Safe to run again: it only posts what is missing.
begin;
-- JFM Property Platform V16: a double entry ledger for each building.
-- Three funds are kept apart in every entry: SC (service charge), RF (reserve fund) and GR (ground rent and rent).
-- Every entry balances within each fund (debits positive, credits negative, adding up to nil), is numbered per
-- building and can never be changed or deleted. A change to a source (a demand cancelled, a bank line rematched)
-- posts a reversal and, where needed, a fresh entry, so the full trail stays.
-- Entries are posted automatically by the database from demands, invoices, bank lines, payments entered by hand and
-- the client account's opening balance. Staff can transfer between funds; the CEO, a senior manager or a master admin
-- can post a manual journal and close a year, which carries each fund's balance (the reserve included) forward.
-- Ground rent is demanded with its own notice (Commonhold and Leasehold Reform Act 2002, s166). The prescribed notes
-- are pasted once by the company in Settings, as with the summary of rights; the platform never writes them itself.

-- Chart of accounts -------------------------------------------------------------------------------------------------
create or replace function public.ledger_accounts() returns jsonb language sql immutable as $$ select '[
  {"code":"1000","name":"Client bank account","type":"Asset"},
  {"code":"1050","name":"Payments received, not yet banked","type":"Asset"},
  {"code":"1060","name":"Supplier payments, not yet on the statement","type":"Asset"},
  {"code":"1100","name":"Leaseholder debtors","type":"Asset"},
  {"code":"2000","name":"Supplier creditors","type":"Liability"},
  {"code":"2200","name":"VAT on rent","type":"Liability"},
  {"code":"2900","name":"Bank lines to identify","type":"Liability"},
  {"code":"3000","name":"Fund brought forward","type":"Fund"},
  {"code":"3100","name":"Transfers between funds","type":"Fund"},
  {"code":"4000","name":"Service charge demanded","type":"Income"},
  {"code":"4100","name":"Reserve fund contributions","type":"Income"},
  {"code":"4200","name":"Ground rent","type":"Income"},
  {"code":"4210","name":"Commercial rent","type":"Income"},
  {"code":"4300","name":"Balancing charges and credits","type":"Income"},
  {"code":"4900","name":"Other income","type":"Income"},
  {"code":"5000","name":"Expenditure","type":"Expense"},
  {"code":"5900","name":"Bank charges","type":"Expense"}]'::jsonb $$;

create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id),
  no bigint not null,
  date date not null,
  memo text not null,
  src_type text not null check (src_type in ('opening','balance','demand','invoice','invoice_paid','bank','manual','transfer','journal','close')),
  src_id uuid,
  src_key text,                         -- the state of the source this entry reflects; null on reversals
  reversal boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (building_id, no)
);
create index if not exists ledger_entries_src on public.ledger_entries (src_type, src_id, no desc);
create index if not exists ledger_entries_date on public.ledger_entries (building_id, date);

create table if not exists public.ledger_lines (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.ledger_entries (id),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id),
  account text not null check (account in ('1000','1050','1060','1100','2000','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5900')),
  fund text not null check (fund in ('SC','RF','GR')),
  unit_id uuid,
  heading text,
  amount numeric(14,2) not null check (amount <> 0)  -- debit positive, credit negative
);
create index if not exists ledger_lines_entry on public.ledger_lines (entry_id);
create index if not exists ledger_lines_acct on public.ledger_lines (building_id, account, fund);
create index if not exists ledger_lines_unit on public.ledger_lines (unit_id) where unit_id is not null;

create table if not exists public.ledger_periods (
  building_id uuid not null references public.buildings (id),
  org_id uuid not null references public.organisations (id),
  year_end date not null,
  entry_id uuid references public.ledger_entries (id),
  closed_by uuid references public.profiles (id) default auth.uid(),
  closed_at timestamptz not null default now(),
  primary key (building_id, year_end)
);

create or replace function public.ledger_locked_rows() returns trigger language plpgsql as $$
begin raise exception 'Ledger entries are never changed or deleted. Post a correcting entry instead.'; end $$;
drop trigger if exists ledger_entries_locked on public.ledger_entries;
create trigger ledger_entries_locked before update or delete on public.ledger_entries for each row execute function public.ledger_locked_rows();
drop trigger if exists ledger_lines_locked on public.ledger_lines;
create trigger ledger_lines_locked before update or delete on public.ledger_lines for each row execute function public.ledger_locked_rows();
drop trigger if exists ledger_periods_locked on public.ledger_periods;
create trigger ledger_periods_locked before update or delete on public.ledger_periods for each row execute function public.ledger_locked_rows();

alter table public.ledger_entries enable row level security;
alter table public.ledger_lines enable row level security;
alter table public.ledger_periods enable row level security;
drop policy if exists ledger_entries_read on public.ledger_entries;
create policy ledger_entries_read on public.ledger_entries for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
drop policy if exists ledger_lines_read on public.ledger_lines;
create policy ledger_lines_read on public.ledger_lines for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
drop policy if exists ledger_periods_read on public.ledger_periods;
create policy ledger_periods_read on public.ledger_periods for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
-- No write policies: the ledger is written only by the functions below.
grant select on public.ledger_entries, public.ledger_lines, public.ledger_periods to authenticated;

-- Invoices are paid from the service charge or the reserve fund.
alter table public.invoices add column if not exists fund text not null default 'SC';
do $$ begin alter table public.invoices add constraint invoices_fund_check check (fund in ('SC','RF'));
exception when duplicate_object then null; end $$;

create or replace function public.invoice_fund_rule() returns trigger language plpgsql as $$
begin
  if new.fund is distinct from old.fund and old.status <> 'Awaiting approval' then raise exception 'Which fund pays an invoice can only be changed while it waits for approval.'; end if;
  return new;
end $$;
drop trigger if exists invoice_fund_rule on public.invoices;
create trigger invoice_fund_rule before update of fund on public.invoices for each row execute function public.invoice_fund_rule();

-- Ground rent demands and the company's s166 notes.
alter table public.demands drop constraint if exists demands_kind_check;
alter table public.demands add constraint demands_kind_check check (kind in ('Service charge', 'Balancing charge', 'Rent', 'Ground rent', 'Other'));
alter table public.organisations add column if not exists ground_rent_notes text;
alter table public.organisations add column if not exists ground_rent_notes_by uuid references public.profiles (id);
alter table public.organisations add column if not exists ground_rent_notes_at timestamptz;

-- Posting --------------------------------------------------------------------------------------------------------
/* Posts one entry. lines: [{account, fund, unit_id, heading, amount}]. Refuses an entry that does not balance in every
   fund. An entry dated in a closed year is dated the day after the last closed year end instead. */
create or replace function public.ledger_post(b uuid, d date, memo text, st text, sid uuid, k text, lines jsonb, rev boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare o uuid; e uuid; n bigint; last date; bad text;
begin
  if not exists (select 1 from jsonb_array_elements(coalesce(lines, '[]')) x where round(coalesce((x->>'amount')::numeric, 0), 2) <> 0) then return null; end if;
  select t.f into bad from (select x->>'fund' f, sum(round((x->>'amount')::numeric, 2)) s from jsonb_array_elements(lines) x group by 1) t where t.s <> 0 or t.f not in ('SC','RF','GR') limit 1;
  if bad is not null then raise exception 'Ledger entry does not balance in the % fund.', bad; end if;
  select org_id into o from public.buildings where id = b;
  perform pg_advisory_xact_lock(hashtext('ledger-gl:' || b::text));
  select max(year_end) into last from public.ledger_periods where building_id = b;
  if last is not null and d <= last then d := last + 1; end if;
  select coalesce(max(no), 0) + 1 into n from public.ledger_entries where building_id = b;
  insert into public.ledger_entries (org_id, building_id, no, date, memo, src_type, src_id, src_key, reversal)
  values (o, b, n, coalesce(d, current_date), left(memo, 300), st, sid, k, rev) returning id into e;
  insert into public.ledger_lines (entry_id, org_id, building_id, account, fund, unit_id, heading, amount)
  select e, o, b, x->>'account', x->>'fund', nullif(x->>'unit_id', '')::uuid, nullif(x->>'heading', ''), round((x->>'amount')::numeric, 2)
    from jsonb_array_elements(lines) x where round((x->>'amount')::numeric, 2) <> 0;
  return e;
end $$;
revoke execute on function public.ledger_post(uuid, date, text, text, uuid, text, jsonb, boolean) from public, authenticated;

/* What the ledger holds for one source, net. */
create or replace function public.ledger_net(st text, sid uuid)
returns table (account text, fund text, unit_id uuid, heading text, amount numeric) language sql stable security definer set search_path = public as $$
  select l.account, l.fund, l.unit_id, l.heading, sum(l.amount) from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where e.src_type = st and e.src_id = sid group by 1, 2, 3, 4 having sum(l.amount) <> 0 $$;
revoke execute on function public.ledger_net(text, uuid) from public, authenticated;

/* Brings the ledger in line with a source: nothing if it already reflects state k; otherwise reverses what it holds
   and posts the lines for k (none when k is null). */
create or replace function public.ledger_set(b uuid, d date, memo text, st text, sid uuid, k text, lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare cur text; found_ boolean; rv jsonb;
begin
  select e.src_key, true into cur, found_ from public.ledger_entries e where e.src_type = st and e.src_id = sid order by e.no desc limit 1;
  if coalesce(found_, false) and cur is not distinct from k then return; end if;
  if not coalesce(found_, false) and k is null then return; end if;
  select jsonb_agg(jsonb_build_object('account', n.account, 'fund', n.fund, 'unit_id', n.unit_id, 'heading', n.heading, 'amount', -n.amount)) into rv from public.ledger_net(st, sid) n;
  if rv is not null then perform public.ledger_post(b, greatest(d, current_date), 'Reversed: ' || memo, st, sid, null, rv, true); end if;
  if k is not null then perform public.ledger_post(b, d, memo, st, sid, k, lines); end if;
end $$;
revoke execute on function public.ledger_set(uuid, date, text, text, uuid, text, jsonb) from public, authenticated;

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

/* A manual journal (accruals, prepayments, corrections). CEO, senior manager or master admin. The bank and the
   leaseholder debtors cannot be journalled: they follow the statement and the flats' accounts. */
create or replace function public.ledger_journal_post(b uuid, d date, memo text, lines jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; o uuid; x jsonb; tot numeric := 0;
begin
  if not (public.my_role() in ('ceo', 'senior', 'admin') and public.can_see_building(b)) then raise exception 'Only the CEO, a senior manager or a master admin can post a journal.'; end if;
  if coalesce(trim(memo), '') = '' then raise exception 'Say what the journal is for.'; end if;
  if d > current_date then raise exception 'A journal cannot be dated in the future.'; end if;
  if jsonb_array_length(coalesce(lines, '[]')) < 2 then raise exception 'A journal needs at least two lines.'; end if;
  for x in select * from jsonb_array_elements(lines) loop
    if x->>'account' in ('1000', '1100') then raise exception 'The bank and leaseholder debtors follow the statement and the flats'' accounts, so they cannot be journalled.'; end if;
    if x->>'account' not in ('1050','1060','2000','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5900') then raise exception 'Unknown account %.', x->>'account'; end if;
    if x->>'account' = '5000' and coalesce(trim(x->>'heading'), '') = '' then raise exception 'Give the budget heading for expenditure.'; end if;
    tot := tot + abs(coalesce((x->>'amount')::numeric, 0));
  end loop;
  e := public.ledger_post(b, d, 'Journal: ' || trim(memo), 'journal', null, null, (select jsonb_agg(j.v - 'unit_id') from jsonb_array_elements(lines) j(v)));
  select org_id into o from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_entries', e, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Journal posted, £%s: %s', to_char(tot / 2, 'FM999,999,990.00'), trim(memo))));
  return e;
end $$;
grant execute on function public.ledger_journal_post(uuid, date, text, jsonb) to authenticated;

/* Closes a service charge year: moves each fund's income and expenditure for the year into its fund brought forward,
   so the reserve and the other funds carry forward. Nothing can then be posted on or before that date. */
create or replace function public.ledger_close_year(b uuid, ye date) returns jsonb language plpgsql security definer set search_path = public as $$
declare last date; lines jsonb; e uuid; o uuid; res jsonb;
begin
  if not (public.my_role() in ('ceo', 'senior', 'admin') and public.can_see_building(b)) then raise exception 'Only the CEO, a senior manager or a master admin can close a year.'; end if;
  if ye > current_date then raise exception 'That year has not ended yet.'; end if;
  select max(year_end) into last from public.ledger_periods where building_id = b;
  if last is not null and ye <= last then raise exception 'The ledger is already closed to %.', to_char(last, 'FMDD FMMonth YYYY'); end if;
  perform public.ledger_bring_in(b, 'Adjustment to agree with the flat''s balance');
  with t as (select l.account, l.fund, l.heading, sum(l.amount) s from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
              where l.building_id = b and e.date <= ye and (last is null or e.date > last) and l.account in ('3100','4000','4100','4200','4210','4300','4900','5000','5900')
              group by 1, 2, 3 having sum(l.amount) <> 0)
  select (select coalesce(jsonb_agg(jsonb_build_object('account', account, 'fund', fund, 'heading', heading, 'amount', -s)), '[]') from t)
      || (select coalesce(jsonb_agg(jsonb_build_object('account', '3000', 'fund', fund, 'amount', s)), '[]') from (select fund, sum(s) s from t group by 1) f),
         (select coalesce(jsonb_object_agg(fund, -s), '{}') from (select fund, sum(s) s from t group by 1) f)
    into lines, res;
  e := public.ledger_post(b, ye, format('Year end %s: income and expenditure carried to each fund', to_char(ye, 'FMDD FMMonth YYYY')), 'close', b, null, lines);
  select org_id into o from public.buildings where id = b;
  insert into public.ledger_periods (building_id, org_id, year_end, entry_id) values (b, o, ye, e);
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_periods', b, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Ledger closed to %s', to_char(ye, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('surplus', res, 'carried', (select coalesce(jsonb_object_agg(fund, -s), '{}') from (select fund, sum(amount) s from public.ledger_lines where building_id = b and account in ('3000','3100','4000','4100','4200','4210','4300','4900','5000','5900') group by 1) x));
end $$;
grant execute on function public.ledger_close_year(uuid, date) to authenticated;

/* Brings the ledger in line after anything changed a flat's balance outside it. CEO, senior manager or master admin. */
create or replace function public.ledger_align(b uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int; o uuid;
begin
  if not (public.my_role() in ('ceo', 'senior', 'admin') and public.can_see_building(b)) then raise exception 'Only the CEO, a senior manager or a master admin can do this.'; end if;
  n := public.ledger_bring_in(b, 'Adjustment to agree with the flat''s balance');
  select org_id into o from public.buildings where id = b;
  if n > 0 then
    insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
    values (o, b, 'ledger_entries', b, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Ledger brought in line with %s flat balance%s', n, case when n = 1 then '' else 's' end)));
  end if;
  return n;
end $$;
grant execute on function public.ledger_align(uuid) to authenticated;

-- Ground rent ------------------------------------------------------------------------------------------------------
create or replace function public.gr_amount(rent numeric, pfrom date, pto date) returns numeric language sql immutable as $$
  select round(rent * case when pto = (pfrom + interval '1 year')::date - 1 then 1
                           when extract(day from age(pto + 1, pfrom)) = 0 then (extract(year from age(pto + 1, pfrom)) * 12 + extract(month from age(pto + 1, pfrom))) / 12
                           else (pto - pfrom + 1)::numeric / 365 end, 2) $$;

/* Ground rent for a period, per flat with a ground rent in its lease. Flats already demanded for the period are marked done. */
create or replace function public.ground_rent_preview(b uuid, pfrom date, pto date)
returns table (unit_id uuid, unit text, unit_code text, leaseholder text, ground_rent numeric, amount numeric, done boolean)
language sql stable security definer set search_path = public as $$
  select u.id, u.unit, u.unit_code, u.leaseholder, u.ground_rent, public.gr_amount(u.ground_rent, pfrom, pto),
         exists (select 1 from public.demands d where d.unit_id = u.id and d.kind = 'Ground rent' and d.period = to_char(pfrom, 'YYYY-MM-DD') || ' to ' || to_char(pto, 'YYYY-MM-DD') and d.status = 'Issued')
    from public.units u
   where u.building_id = b and coalesce(u.ground_rent, 0) > 0 and u.use = 'Residential' and public.is_staff() and public.can_see_building(b) and pto >= pfrom
   order by u.unit_code nulls last, u.unit $$;
grant execute on function public.ground_rent_preview(uuid, date, date) to authenticated;

/* Issues the ground rent notices for a period. The law: the notice is in the prescribed form, gives the landlord's name
   and address, and the date due is not less than 30 nor more than 60 days after the notice (s166). */
create or replace function public.issue_ground_rent(b uuid, pfrom date, pto date, issued date, due date) returns jsonb language plpgsql security definer set search_path = public as $$
declare bl record; p record; n int := 0; tot numeric := 0; code text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can issue ground rent notices.'; end if;
  select * into bl from public.buildings where id = b;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then raise exception 'Add the landlord''s name and address for this building first.'; end if;
  if coalesce(trim((select ground_rent_notes from public.organisations where id = bl.org_id)), '') = '' then
    raise exception 'Enter the notes for ground rent notices in Settings first. The notice must be in the prescribed form.'; end if;
  if pto < pfrom or pto > (pfrom + interval '1 year')::date - 1 then raise exception 'The period must end after it starts, and be a year or less.'; end if;
  if due < issued + 30 or due > issued + 60 then raise exception 'The date due must be between 30 and 60 days after the notice (section 166).'; end if;
  code := coalesce(bl.code, upper(left(regexp_replace(bl.name, '[^A-Za-z]', '', 'g'), 3)));
  for p in select * from public.ground_rent_preview(b, pfrom, pto) x where not x.done and x.amount > 0 loop
    insert into public.demands (org_id, building_id, unit_id, ref, kind, year_end, period, issue_date, due_date, lines, amount)
    values (bl.org_id, b, p.unit_id, format('%s/GR/%s/%s', code, to_char(pfrom, 'YYMMDD'), coalesce(p.unit_code, p.unit)), 'Ground rent', pto,
            to_char(pfrom, 'YYYY-MM-DD') || ' to ' || to_char(pto, 'YYYY-MM-DD'), issued, due,
            jsonb_build_array(jsonb_build_object('no', 1, 'name', format('Ground rent, %s to %s', to_char(pfrom, 'FMDD FMMonth YYYY'), to_char(pto, 'FMDD FMMonth YYYY')), 'amount', p.amount)), p.amount);
    n := n + 1; tot := tot + p.amount;
  end loop;
  if n = 0 then raise exception 'Nothing to issue: no flat with a ground rent is left to demand for that period.'; end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (bl.org_id, b, 'demands', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Issued %s ground rent notice%s, %s to %s, £%s in total, due %s', n, case when n = 1 then '' else 's' end,
            to_char(pfrom, 'FMDD FMMonth YYYY'), to_char(pto, 'FMDD FMMonth YYYY'), to_char(tot, 'FM999,999,990.00'), to_char(due, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('issued', n, 'total', tot);
end $$;
grant execute on function public.issue_ground_rent(uuid, date, date, date, date) to authenticated;

/* The company's notes for ground rent notices, pasted exactly as prescribed. CEO, senior manager or master admin. */
create or replace function public.set_ground_rent_notes(t text) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; old text;
begin
  if public.my_role() not in ('ceo', 'senior', 'admin') then raise exception 'Only the CEO, a senior manager or a master admin can change the ground rent notes.'; end if;
  select org_id into o from public.profiles where id = auth.uid();
  if length(coalesce(trim(t), '')) < 100 then raise exception 'Paste the full notes for the notice; that looks too short.'; end if;
  select ground_rent_notes into old from public.organisations where id = o;
  update public.organisations set ground_rent_notes = trim(t), ground_rent_notes_by = auth.uid(), ground_rent_notes_at = now() where id = o;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, null, 'organisations', o, 'update', auth.uid(), jsonb_build_object('ground_rent_notes', old),
          jsonb_build_object('ground_rent_notes', trim(t), 'summary', 'Notes for ground rent notices updated'));
end $$;
grant execute on function public.set_ground_rent_notes(text) to authenticated;

create or replace function public.demand_settings() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('summary', o.demand_summary, 'by', p.short_name, 'at', o.demand_summary_at, 'org', o.name,
                            'gr_notes', o.ground_rent_notes, 'gr_by', g.short_name, 'gr_at', o.ground_rent_notes_at)
    from public.organisations o left join public.profiles p on p.id = o.demand_summary_by left join public.profiles g on g.id = o.ground_rent_notes_by
   where o.id = (select org_id from public.profiles where id = auth.uid()) and (public.is_staff() or public.my_role() = 'leaseholder');
$$;
grant execute on function public.demand_settings() to authenticated;

-- Bring every building's existing figures into the ledger as opening balances.
do $$ declare x record; begin
  for x in select id from public.buildings loop perform public.ledger_bring_in(x.id, 'Opening balance brought into the ledger'); end loop;
end $$;

commit;
select 'V16 update done' as result;
