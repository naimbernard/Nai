-- V14.1: invoice numbers on every invoice, and live contracts for each building, linked to compliance.

-- 1. The supplier's own invoice number. The same number from the same supplier on the same building is refused,
--    so an invoice can never be entered (and paid) twice.
alter table public.invoices add column if not exists inv_no text check (inv_no is null or length(inv_no) between 1 and 40);
create unique index if not exists invoices_no_once on public.invoices (building_id, lower(coalesce(contractor_id::text, supplier)), lower(inv_no)) where inv_no is not null;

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
