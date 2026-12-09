-- JFM Property Platform V14 alpha 5: client money account per building, bank statement import and matching,
-- cheques and cash entered by hand (checked by a second person), and bank reconciliation.
-- Leaseholder balances change only through the database, so a payment can never be counted twice.

create table if not exists public.bank_accounts (
  building_id uuid primary key references public.buildings (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  bank text, account_name text, sort_code text, account_no text,
  opening_balance numeric(12,2) not null default 0,
  opening_date date not null default date_trunc('year', current_date)::date,
  updated_at timestamptz not null default now()
);

create table if not exists public.manual_payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id),
  amount numeric(12,2) not null check (amount > 0),
  received date not null,
  method text not null check (method in ('Cheque','Cash','Other')),
  cheque_no text,
  note text,
  entered_by uuid references public.profiles (id) default auth.uid(),
  entered_at timestamptz not null default now(),
  checked_by uuid references public.profiles (id),
  checked_at timestamptz,
  reversed_by uuid references public.profiles (id),
  reversed_at timestamptz,
  reversed_reason text,
  bank_tx_id uuid,                                      -- set when it appears on an imported statement (cleared)
  check (method <> 'Cheque' or coalesce(trim(cheque_no), '') <> '')
);

create table if not exists public.bank_tx (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  date date not null,
  description text not null,
  amount numeric(12,2) not null check (amount <> 0),
  fingerprint text not null,                            -- date|amount|description, so the same line is never imported twice
  batch uuid, file_name text,
  status text not null default 'Needs review' check (status in ('Matched','Suggested','Needs review','Not leaseholder','Bank charge')),
  how text,                                             -- Reference, Name, By hand, Invoice, Cheque entered by hand
  unit_id uuid references public.units (id),
  invoice_id uuid references public.invoices (id),
  manual_id uuid references public.manual_payments (id),
  imported_by uuid references public.profiles (id) default auth.uid(),
  imported_at timestamptz not null default now(),
  matched_by uuid references public.profiles (id),
  matched_at timestamptz,
  unique (building_id, fingerprint)
);
alter table public.manual_payments drop constraint if exists manual_payments_bank_tx_fk;
alter table public.manual_payments add constraint manual_payments_bank_tx_fk foreign key (bank_tx_id) references public.bank_tx (id) on delete set null deferrable initially deferred;

create table if not exists public.reconciliations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  statement_date date not null,
  bank_balance numeric(12,2) not null,
  platform_balance numeric(12,2) not null,
  difference numeric(12,2) generated always as (bank_balance - platform_balance) stored,
  done_by uuid references public.profiles (id) default auth.uid(),
  done_at timestamptz not null default now()
);

create index if not exists bank_tx_building_idx on public.bank_tx (building_id, date desc);
create index if not exists manual_building_idx on public.manual_payments (building_id, received desc);
create index if not exists recon_building_idx on public.reconciliations (building_id, statement_date desc);

/* What the platform says the account holds on a date: opening balance plus every imported line up to that date. */
create or replace function public.platform_balance(b uuid, d date) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select opening_balance from public.bank_accounts where building_id = b), 0)
       + coalesce((select sum(amount) from public.bank_tx where building_id = b and date <= d), 0)
$$;

/* Bank lines: a money in line matched to a flat (and not already counted as a hand entry) reduces that flat's balance. */
create or replace function public.bank_tx_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare was boolean := false; now_ boolean;
begin
  if tg_op = 'UPDATE' then
    was := old.status = 'Matched' and old.unit_id is not null and old.manual_id is null and old.amount > 0;
    if new.date <> old.date or new.amount <> old.amount or new.description <> old.description then raise exception 'Imported bank lines cannot be edited.'; end if;
  end if;
  if new.date > current_date then raise exception 'Bank lines cannot be dated in the future.'; end if;
  now_ := new.status = 'Matched' and new.unit_id is not null and new.manual_id is null and new.amount > 0;
  if new.status = 'Matched' and (tg_op = 'INSERT' or old.status is distinct from 'Matched') then new.matched_by := auth.uid(); new.matched_at := now(); end if;
  if new.status <> 'Matched' then new.matched_by := null; new.matched_at := null; end if;
  if was and (not now_ or new.unit_id <> old.unit_id) then update public.units set balance = balance + old.amount where id = old.unit_id; end if;
  if now_ and (not was or new.unit_id <> old.unit_id) then update public.units set balance = balance - new.amount where id = new.unit_id; end if;
  if new.invoice_id is not null and new.status = 'Matched' and (tg_op = 'INSERT' or old.invoice_id is distinct from new.invoice_id) then
    update public.invoices set status = 'Paid', paid_on = new.date where id = new.invoice_id and status = 'Approved';
  end if;
  if new.manual_id is not null and (tg_op = 'INSERT' or old.manual_id is distinct from new.manual_id) then
    update public.manual_payments set bank_tx_id = new.id where id = new.manual_id;
  end if;
  if tg_op = 'UPDATE' and old.manual_id is not null and new.manual_id is distinct from old.manual_id then
    update public.manual_payments set bank_tx_id = null where id = old.manual_id;
  end if;
  return new;
end $$;
drop trigger if exists bank_tx_rules on public.bank_tx;
create trigger bank_tx_rules before insert or update on public.bank_tx for each row execute function public.bank_tx_rules();
create or replace function public.bank_tx_delete() returns trigger language plpgsql security definer set search_path = public as $$
begin raise exception 'Imported bank lines are never deleted. Mark them instead.'; end $$;
drop trigger if exists bank_tx_delete on public.bank_tx;
create trigger bank_tx_delete before delete on public.bank_tx for each row execute function public.bank_tx_delete();

/* Hand entries: reduce the balance when entered, a different colleague checks, reversals put it back. Never deleted. */
create or replace function public.manual_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.received > current_date then raise exception 'The date received cannot be in the future.'; end if;
    new.entered_by := coalesce(auth.uid(), new.entered_by); new.entered_at := now(); new.checked_by := null; new.checked_at := null; new.reversed_by := null; new.reversed_at := null; new.bank_tx_id := null;
    update public.units set balance = balance - new.amount where id = new.unit_id;
    return new;
  end if;
  if new.amount <> old.amount or new.unit_id <> old.unit_id or new.received <> old.received or new.entered_by <> old.entered_by then
    raise exception 'A hand entry cannot be changed. Reverse it with a reason and enter it again.';
  end if;
  if new.checked_by is not null and old.checked_by is null then
    if old.reversed_at is not null then raise exception 'This entry was reversed.'; end if;
    if auth.uid() = old.entered_by then raise exception 'A different colleague must check this entry.'; end if;
    new.checked_by := auth.uid(); new.checked_at := now();
  end if;
  if new.reversed_at is not null and old.reversed_at is null then
    if coalesce(trim(new.reversed_reason), '') = '' then raise exception 'Give a reason for reversing.'; end if;
    if old.bank_tx_id is not null then raise exception 'This payment has cleared on the bank statement. Unmatch the bank line first.'; end if;
    new.reversed_by := auth.uid(); new.reversed_at := now();
    update public.units set balance = balance + old.amount where id = old.unit_id;
  end if;
  return new;
end $$;
drop trigger if exists manual_rules on public.manual_payments;
create trigger manual_rules before insert or update on public.manual_payments for each row execute function public.manual_rules();
create or replace function public.manual_delete() returns trigger language plpgsql as $$
begin raise exception 'Hand entries are never deleted. Reverse them with a reason.'; end $$;
drop trigger if exists manual_delete on public.manual_payments;
create trigger manual_delete before delete on public.manual_payments for each row execute function public.manual_delete();

/* Reconciliation: the platform balance is worked out by the database, never typed in. */
create or replace function public.recon_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.statement_date > current_date then raise exception 'The statement date cannot be in the future.'; end if;
  new.platform_balance := public.platform_balance(new.building_id, new.statement_date);
  new.done_by := coalesce(auth.uid(), new.done_by); new.done_at := now();
  return new;
end $$;
drop trigger if exists recon_rules on public.reconciliations;
create trigger recon_rules before insert on public.reconciliations for each row execute function public.recon_rules();

do $$ declare t text; begin
  foreach t in array array['bank_accounts','bank_tx','manual_payments','reconciliations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists fill_org on public.%I', t);
    execute format('create trigger fill_org before insert on public.%I for each row execute function public.fill_org()', t);
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_staff() and public.can_see_building(building_id))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org())', t || '_write', t);
  end loop;
end $$;

-- Leaseholders see their own flat's payments (for their statement), and the account details to pay into.
drop policy if exists bank_tx_mine on public.bank_tx;
create policy bank_tx_mine on public.bank_tx for select to authenticated using (public.my_role() = 'leaseholder' and unit_id = (select unit_id from public.profiles where id = auth.uid()) and status = 'Matched');
drop policy if exists manual_mine on public.manual_payments;
create policy manual_mine on public.manual_payments for select to authenticated using (public.my_role() = 'leaseholder' and unit_id = (select unit_id from public.profiles where id = auth.uid()) and reversed_at is null);
drop policy if exists bank_accounts_lh on public.bank_accounts;
create policy bank_accounts_lh on public.bank_accounts for select to authenticated using (public.my_role() = 'leaseholder' and public.can_see_building(building_id));

grant select, insert, update, delete on public.bank_accounts, public.bank_tx, public.manual_payments, public.reconciliations to authenticated;
grant execute on function public.platform_balance(uuid, date) to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.bank_accounts, public.bank_tx, public.manual_payments, public.reconciliations; exception when duplicate_object then null; end;
  end if;
end $$;
