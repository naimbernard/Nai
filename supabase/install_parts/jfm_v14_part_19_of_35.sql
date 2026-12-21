-- JFM V14 setup, part 19 of 35. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 19 of 35 done
begin;

-- ===== 20261216000025_ledger.sql =====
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

commit;
select 'Part 19 of 35 done' as result;
-- END OF PART 19 OF 35
