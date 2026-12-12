-- JFM V14 setup, part 9 of 18. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 9 of 18 done
begin;

-- 2. Contracts: who holds each service contract for the building, for how long, and what it is worth.
create table if not exists public.contracts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  contractor_id uuid not null references public.contractors (id),
  service text not null check (length(service) between 1 and 120),
  ref text check (ref is null or length(ref) <= 40),
  heading text,                                        -- budget heading the contract is paid from
  start_date date not null,
  end_date date,                                       -- null: rolling with no fixed end
  renewal text not null default 'Fixed term' check (renewal in ('Fixed term', 'Rolls yearly', 'Rolls monthly')),
  notice_days integer not null default 90 check (notice_days between 0 and 365),
  annual_value numeric(12,2) check (annual_value is null or annual_value >= 0),
  contact_name text, contact_phone text, contact_email text,
  notes text check (notes is null or length(notes) <= 500),
  ended_on date, ended_reason text,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);

create index if not exists contracts_building_idx on public.contracts (building_id, end_date);

alter table public.compliance add column if not exists contract_id uuid references public.contracts (id) on delete set null;

-- Staff on the building see and manage contracts. Residents never see them (they carry values).
alter table public.contracts enable row level security;

drop policy if exists contracts_read on public.contracts;

create policy contracts_read on public.contracts for select to authenticated using (public.is_staff() and public.can_see_building(building_id));

drop policy if exists contracts_write on public.contracts;

create policy contracts_write on public.contracts for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());

grant select, insert, update, delete on public.contracts to authenticated;

create or replace function public.contract_rules() returns trigger language plpgsql as $$
begin
  if new.ended_on is not null and (new.ended_reason is null or length(trim(new.ended_reason)) = 0) then
    raise exception 'Give a reason for ending the contract.';
  end if;
  if new.ended_on is not null and new.ended_on > current_date then raise exception 'The end date cannot be in the future.'; end if;
  return new;
end $$;

drop trigger if exists contract_rules on public.contracts;

create trigger contract_rules before insert or update on public.contracts for each row execute function public.contract_rules();

-- A contract is ended with a reason, never deleted, so its history stays.
create or replace function public.contract_keep() returns trigger language plpgsql as $$
begin raise exception 'Contracts are never deleted. End the contract with a reason instead.'; end $$;

drop trigger if exists contract_keep on public.contracts;

create trigger contract_keep before delete on public.contracts for each row execute function public.contract_keep();

drop trigger if exists fill_org on public.contracts;

create trigger fill_org before insert on public.contracts for each row execute function public.fill_org();

drop trigger if exists log_activity on public.contracts;

create trigger log_activity after insert or update or delete on public.contracts for each row execute function public.log_activity();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.contracts; exception when duplicate_object then null; end;
  end if;
end $$;

-- ===== 20261209000012_works_orders.sql =====
-- V14.2: works orders in the JFM format. Raised from an email, a site inspection issue, a work or Accounts.
-- Line items with quantity and price, the contractor's quote reference, a deadline, special terms, the expense account
-- (budget heading) and who the invoice goes to. Numbered like JFM's works orders (23408 and so on).

alter table public.purchase_orders add column if not exists lines jsonb not null default '[]'::jsonb;

alter table public.purchase_orders add column if not exists quote_ref text check (quote_ref is null or length(quote_ref) <= 40);

alter table public.purchase_orders add column if not exists terms text check (terms is null or length(terms) <= 500);

alter table public.purchase_orders add column if not exists invoice_to text check (invoice_to is null or length(invoice_to) <= 120);

alter table public.purchase_orders add column if not exists email_id uuid references public.emails (id) on delete set null;

alter table public.purchase_orders add column if not exists insp_id uuid references public.inspections (id) on delete set null;

alter table public.purchase_orders add column if not exists insp_key text;

create sequence if not exists public.works_order_no start 23501;

grant usage on sequence public.works_order_no to authenticated;

create or replace function public.po_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare ins date; total numeric; bad int;
begin
  -- Line items decide the amount, so the order and its lines always agree.
  if jsonb_typeof(new.lines) = 'array' and jsonb_array_length(new.lines) > 0 then
    select count(*) into bad from jsonb_array_elements(new.lines) l
      where coalesce(trim(l->>'d'), '') = '' or (l->>'qty')::numeric <= 0 or (l->>'price')::numeric < 0;
    if bad > 0 then raise exception 'Every line needs a description, a quantity above 0 and a price.'; end if;
    select round(sum((l->>'qty')::numeric * (l->>'price')::numeric), 2) into total from jsonb_array_elements(new.lines) l;
    if total <= 0 then raise exception 'The order total must be above £0.'; end if;
    if tg_op = 'INSERT' or new.lines is distinct from old.lines then new.amount := total; end if;
  end if;
  if tg_op = 'INSERT' then
    select insurance_expiry into ins from public.contractors where id = new.contractor_id;
    if ins is not null and ins < current_date then raise exception 'This contractor''s insurance expired on %. Update it before raising an order.', ins; end if;
    new.status := case when new.amount <= public.approval_limit() then 'Issued' else 'Awaiting approval' end;
    new.raised_by := coalesce(auth.uid(), new.raised_by);
    if new.status = 'Issued' then new.decided_by := new.raised_by; new.decided_at := now(); end if;
    if new.ref is null then new.ref := nextval('public.works_order_no')::text; end if;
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

-- ===== 20261209000013_complaints.sql =====
-- V14.2: complaints. Residents raise them from their building's notice board and follow their progress;
-- only the JFM team moves them on. Every step is kept, with who and when, for the resident to see.

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  raised_by uuid not null references public.profiles (id) default auth.uid(),
  category text not null default 'Other' check (category in ('Repairs','Cleaning','Noise','Security','Parking','Bins and rubbish','Lifts','Staff or service','Other')),
  subject text not null check (length(trim(subject)) between 3 and 120),
  details text not null check (length(trim(details)) between 3 and 2000),
  status text not null default 'Received' check (status in ('Received','Acknowledged','In progress','Resolved','Closed')),
  response text check (response is null or length(response) <= 1000),
  task_id uuid references public.tasks (id) on delete set null,
  history jsonb not null default '[]'::jsonb,   -- [{at, status, note, by}] shown to the resident
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists complaints_building_idx on public.complaints (building_id, created_at desc);

alter table public.complaints enable row level security;

-- Residents see their own; staff on the building see all of that building's.
drop policy if exists complaints_read on public.complaints;

create policy complaints_read on public.complaints for select to authenticated using (
  org_id = public.my_org() and (raised_by = auth.uid() or (public.is_staff() and public.can_see_building(building_id))));

-- Residents raise them for their own building only.
drop policy if exists complaints_raise on public.complaints;

create policy complaints_raise on public.complaints for insert to authenticated with check (
  raised_by = auth.uid() and building_id = (select building_id from public.profiles where id = auth.uid()));

-- Only staff on the building move them on.
drop policy if exists complaints_staff on public.complaints;

create policy complaints_staff on public.complaints for update to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id));

grant select, insert, update on public.complaints to authenticated;

commit;
select 'Part 9 of 18 done' as result;
-- END OF PART 9 OF 18
