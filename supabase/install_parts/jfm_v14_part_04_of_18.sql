-- JFM V14 setup, part 4 of 18. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 4 of 18 done
begin;

create trigger no_money before insert or update on public.letters for each row execute function public.no_money_to_tenants();

grant select, insert, update, delete on public.letters to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.letters; exception when duplicate_object then null; end;
  end if;
end $$;

-- ===== 20261209000003_accounts.sql =====
-- JFM Property Platform V14 alpha 4: contractors, supplier invoices with approvals, purchase orders, previous years.
-- Managers approve up to £5,000. Anything above goes to the CEO or a senior manager. The database enforces it.

create table if not exists public.contractors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  name text not null check (length(name) between 1 and 120),
  trade text, email text, phone text,
  insurance_expiry date,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  ref text,
  task_id uuid references public.tasks (id) on delete set null,
  contractor_id uuid not null references public.contractors (id),
  scope text not null check (length(scope) between 1 and 500),
  heading text not null,
  amount numeric(12,2) not null check (amount > 0),     -- excluding VAT
  needed_by date,
  status text not null default 'Awaiting approval' check (status in ('Awaiting approval','Issued','Rejected','Invoiced','Cancelled')),
  raised_by uuid references public.profiles (id) default auth.uid(),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  supplier text not null,
  contractor_id uuid references public.contractors (id),
  po_id uuid references public.purchase_orders (id),
  heading text not null,
  description text,
  amount numeric(12,2) not null check (amount > 0),
  date date not null default current_date,
  status text not null default 'Awaiting approval' check (status in ('Awaiting approval','Approved','Rejected','Paid')),
  approver_id uuid references public.profiles (id),      -- named approver for anything over the limit
  requested_by uuid references public.profiles (id) default auth.uid(),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  reason text,
  paid_on date,
  created_at timestamptz not null default now()
);

create index if not exists po_building_idx on public.purchase_orders (building_id, created_at desc);

create index if not exists invoices_building_idx on public.invoices (building_id, date desc);

create index if not exists invoices_approver_idx on public.invoices (approver_id, status);

create or replace function public.approval_limit() returns numeric language sql immutable as $$ select 5000::numeric $$;

create or replace function public.year_end_of(d date) returns date language sql immutable as $$
  select make_date(extract(year from d)::int + case when extract(month from d) >= 4 then 1 else 0 end, 3, 31) $$;

-- Purchase orders: issued straight away up to the limit, otherwise sent for approval. Expired insurance blocks the order.
create or replace function public.po_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare ins date;
begin
  if tg_op = 'INSERT' then
    select insurance_expiry into ins from public.contractors where id = new.contractor_id;
    if ins is not null and ins < current_date then raise exception 'This contractor''s insurance expired on %. Update it before raising an order.', ins; end if;
    new.status := case when new.amount <= public.approval_limit() then 'Issued' else 'Awaiting approval' end;
    new.raised_by := coalesce(auth.uid(), new.raised_by);
    if new.status = 'Issued' then new.decided_by := new.raised_by; new.decided_at := now(); end if;
    if new.ref is null then new.ref := 'PO' || to_char(now(), 'YYMMDD') || '-' || upper(substr(new.id::text, 1, 4)); end if;
    return new;
  end if;
  if new.amount <> old.amount and old.status <> 'Awaiting approval' then raise exception 'An issued order cannot change its amount. Cancel it and raise a new one.'; end if;
  if old.status = 'Awaiting approval' and new.status in ('Issued','Rejected') then
    if not public.is_top() then raise exception 'Only the CEO or a senior manager can decide orders over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;

drop trigger if exists po_rules on public.purchase_orders;

create trigger po_rules before insert or update on public.purchase_orders for each row execute function public.po_rules();

-- Invoices: over the limit needs a named approver who is the CEO or a senior manager.
-- Approving adds the amount to that heading's actual spend for the year, once. Paid dates cannot be in the future.
create or replace function public.invoice_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.date > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
    new.status := 'Awaiting approval'; new.requested_by := coalesce(auth.uid(), new.requested_by);
    if new.amount > public.approval_limit() and (new.approver_id is null or not exists
      (select 1 from public.profiles p where p.id = new.approver_id and (p.role in ('ceo','senior') or (p.role = 'admin')))) then
      raise exception 'Invoices over £5,000 need a named approver: the CEO or a senior manager.';
    end if;
    if new.po_id is not null then update public.purchase_orders set status = 'Invoiced' where id = new.po_id and status = 'Issued'; end if;
    return new;
  end if;
  if new.amount <> old.amount and old.status <> 'Awaiting approval' then raise exception 'A decided invoice cannot change its amount.'; end if;
  if old.status = 'Awaiting approval' and new.status in ('Approved','Rejected') then
    if old.amount > public.approval_limit() and not public.is_top() then raise exception 'Only the CEO or a senior manager can decide invoices over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
    if new.status = 'Approved' then
      update public.budget_lines set actual = actual + new.amount
       where building_id = new.building_id and heading = new.heading and year_end = public.year_end_of(new.date);
    end if;
  end if;
  if new.status = 'Paid' and old.status <> 'Paid' then
    if old.status <> 'Approved' then raise exception 'Only approved invoices can be paid.'; end if;
    if new.paid_on is null then new.paid_on := current_date; end if;
    if new.paid_on > current_date then raise exception 'The paid date cannot be in the future.'; end if;
  end if;
  return new;
end $$;

drop trigger if exists invoice_rules on public.invoices;

create trigger invoice_rules before insert or update on public.invoices for each row execute function public.invoice_rules();

do $$ declare t text; begin
  foreach t in array array['contractors','purchase_orders','invoices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists fill_org on public.%I', t);
    execute format('create trigger fill_org before insert on public.%I for each row execute function public.fill_org()', t);
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
  end loop;
end $$;

-- contractors: every staff member in the company can see and add them
drop policy if exists contractors_read on public.contractors;

create policy contractors_read on public.contractors for select to authenticated using (org_id = public.my_org() and public.is_staff());

drop policy if exists contractors_write on public.contractors;

create policy contractors_write on public.contractors for all to authenticated using (org_id = public.my_org() and public.is_staff()) with check (org_id = public.my_org() and public.is_staff());

-- orders and invoices: staff on the building; the named approver can see and decide theirs. Never residents.
drop policy if exists po_read on public.purchase_orders;

create policy po_read on public.purchase_orders for select to authenticated using (public.is_staff() and public.can_see_building(building_id));

drop policy if exists po_write on public.purchase_orders;

create policy po_write on public.purchase_orders for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());

drop policy if exists invoices_read on public.invoices;

create policy invoices_read on public.invoices for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id)) or approver_id = auth.uid());

drop policy if exists invoices_write on public.invoices;

create policy invoices_write on public.invoices for all to authenticated
  using (public.can_edit_building(building_id) or approver_id = auth.uid())
  with check ((public.can_edit_building(building_id) or approver_id = auth.uid()) and org_id = public.my_org());

grant select, insert, update, delete on public.contractors, public.purchase_orders, public.invoices to authenticated;

grant execute on function public.approval_limit(), public.year_end_of(date) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.contractors, public.purchase_orders, public.invoices; exception when duplicate_object then null; end;
  end if;
end $$;

-- ===== 20261209000004_client_account.sql =====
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

commit;
select 'Part 4 of 18 done' as result;
-- END OF PART 4 OF 18
