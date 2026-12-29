-- JFM V14 setup, part 44 of 48. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 44 of 48 done
begin;

create or replace function public.adjust_reverse(a uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare r public.adjustments;
begin
  select * into r from public.adjustments where id = a for update;
  if r.id is null or not public.can_edit_building(r.building_id) or not public.is_finance_lead() then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can reverse this.'; end if;
  if r.status <> 'Approved' then raise exception 'Only an approved one can be reversed.'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'Give a reason for reversing.'; end if;
  if exists (select 1 from public.bank_tx where adj_id = a) then raise exception 'This refund has left the bank. Unmatch the bank line first.'; end if;
  update public.adjustments set status = 'Reversed', reversed_by = auth.uid(), reversed_at = now(), reversed_reason = left(trim(why), 300) where id = a;
  perform public.ledger_sync_adjust(a);
  update public.units set balance = balance - case when r.kind = 'Refund' then r.amount else -r.amount end where id = r.unit_id;
end $$;

grant execute on function public.adjust_reverse(uuid, text) to authenticated;

/* A demand with a credit note against it is not cancelled as well, or the flat would be credited twice. */
create or replace function public.demand_credit_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if new.status = 'Cancelled' and old.status <> 'Cancelled' then
    select ref into r from public.adjustments where demand_id = new.id and status in ('Awaiting approval', 'Approved') limit 1;
    if r is not null then raise exception 'Credit note % is against this demand. Reverse or reject it first.', r; end if;
  end if;
  return new;
end $$;

drop trigger if exists demand_credit_guard on public.demands;

create trigger demand_credit_guard before update of status on public.demands for each row execute function public.demand_credit_guard();

-- Supplier bank details and payment runs -----------------------------------------------------------------------------
/* Entered by one person and checked by another, by phone on a number JFM already had: changed bank details are how
   payment fraud is done. Seen only by those who run the accounts, and the auditor. */
create table if not exists public.contractor_bank (
  contractor_id uuid primary key references public.contractors (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  account_name text not null, sort_code text not null, account_no text not null,
  set_by uuid references public.profiles (id), set_at timestamptz not null default now(),
  checked_by uuid references public.profiles (id), checked_at timestamptz, checked_how text
);

alter table public.contractor_bank enable row level security;

drop policy if exists contractor_bank_read on public.contractor_bank;

create policy contractor_bank_read on public.contractor_bank for select to authenticated using (org_id = public.my_org() and (public.is_finance_lead() or public.is_auditor()));

grant select on public.contractor_bank to authenticated;

create or replace function public.set_contractor_bank(c uuid, name_ text, sort_ text, no_ text) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; cn text; s text := regexp_replace(coalesce(sort_, ''), '[^0-9]', '', 'g'); n text := regexp_replace(coalesce(no_, ''), '[^0-9]', '', 'g');
begin
  if not public.is_finance_lead() then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can enter bank details.'; end if;
  select org_id, name into o, cn from public.contractors where id = c and org_id = public.my_org(); if o is null then raise exception 'Contractor not found.'; end if;
  if coalesce(trim(name_), '') = '' then raise exception 'Enter the name on the account.'; end if;
  if length(s) <> 6 then raise exception 'A sort code is 6 digits.'; end if;
  if length(n) <> 8 then raise exception 'An account number is 8 digits.'; end if;
  insert into public.contractor_bank (contractor_id, org_id, account_name, sort_code, account_no, set_by) values (c, o, left(trim(name_), 60), s, n, auth.uid())
  on conflict (contractor_id) do update set account_name = excluded.account_name, sort_code = excluded.sort_code, account_no = excluded.account_no, set_by = auth.uid(), set_at = now(), checked_by = null, checked_at = null, checked_how = null;
  insert into public.activity (org_id, table_name, row_id, action, actor_id, before, after) values (o, 'contractors', c, 'update', auth.uid(), null, jsonb_build_object('summary', format('Bank details entered for %s, account ending %s. Not checked yet.', cn, right(n, 4))));
end $$;

grant execute on function public.set_contractor_bank(uuid, text, text, text) to authenticated;

create or replace function public.check_contractor_bank(c uuid, how text) returns void language plpgsql security definer set search_path = public as $$
declare r public.contractor_bank;
begin
  if not public.is_finance_lead() then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can check bank details.'; end if;
  select * into r from public.contractor_bank where contractor_id = c and org_id = public.my_org(); if r.contractor_id is null then raise exception 'No bank details entered yet.'; end if;
  if r.set_by = auth.uid() then raise exception 'A different person must check them: you entered them.'; end if;
  if coalesce(trim(how), '') = '' then raise exception 'Say how you checked, for example who you spoke to.'; end if;
  update public.contractor_bank set checked_by = auth.uid(), checked_at = now(), checked_how = left(trim(how), 200) where contractor_id = c;
  insert into public.activity (org_id, table_name, row_id, action, actor_id, before, after) values (r.org_id, 'contractors', c, 'update', auth.uid(), null, jsonb_build_object('summary', format('Bank details checked, account ending %s: %s', right(r.account_no, 4), trim(how))));
end $$;

grant execute on function public.check_contractor_bank(uuid, text) to authenticated;

create table if not exists public.payment_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  ref text not null,
  pay_on date not null,
  status text not null default 'Awaiting approval' check (status in ('Awaiting approval', 'Approved', 'Paid', 'Rejected', 'Cancelled')),
  total numeric(12,2) not null check (total > 0),
  items jsonb not null,      -- [{invoice_id, contractor_id, supplier, inv_no, amount, account_name, sort_code, account_no}]
  created_by uuid references public.profiles (id) default auth.uid(), created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id), decided_at timestamptz, reason text,
  paid_on date, paid_by uuid references public.profiles (id),
  unique (org_id, ref)
);

create index if not exists payment_runs_building on public.payment_runs (building_id, created_at desc);

alter table public.payment_runs enable row level security;

drop policy if exists payment_runs_read on public.payment_runs;

create policy payment_runs_read on public.payment_runs for select to authenticated using (public.can_see_building(building_id) and (public.is_finance_lead() or public.is_auditor()));

grant select on public.payment_runs to authenticated;

/* The lines of a run as things stand now. Refuses anything that must not be paid. */
create or replace function public.run_items(b uuid, invs uuid[], me uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.invoices; k public.contractor_bank; out_ jsonb := '[]'; i uuid; r text;
begin
  foreach i in array invs loop
    select * into v from public.invoices where id = i and building_id = b;
    if v.id is null then raise exception 'An invoice in this run is not for this building.'; end if;
    if v.status <> 'Approved' then raise exception 'Invoice % from % is %, so it cannot be paid.', coalesce(v.inv_no, 'without a number'), v.supplier, lower(v.status); end if;
    if v.from_contractor and v.vat is null then raise exception 'Invoice % from % was sent before VAT was recorded, so its total may be short. Pay it by hand and mark it paid.', coalesce(v.inv_no, 'without a number'), v.supplier; end if;
    select ref into r from public.payment_runs p where p.id is distinct from me and p.status in ('Awaiting approval', 'Approved') and p.items @> jsonb_build_array(jsonb_build_object('invoice_id', i)) limit 1;
    if r is not null then raise exception 'Invoice % from % is already in payment run %.', coalesce(v.inv_no, 'without a number'), v.supplier, r; end if;
    select * into k from public.contractor_bank where contractor_id = v.contractor_id;
    if k.contractor_id is null then raise exception 'There are no bank details for %. Enter them first.', v.supplier; end if;
    if k.checked_by is null then raise exception 'The bank details for % have not been checked by a second person yet.', v.supplier; end if;
    out_ := out_ || jsonb_build_array(jsonb_build_object('invoice_id', v.id, 'contractor_id', v.contractor_id, 'supplier', v.supplier, 'inv_no', coalesce(v.inv_no, ''), 'amount', v.amount, 'account_name', k.account_name, 'sort_code', k.sort_code, 'account_no', k.account_no));
  end loop;
  return out_;
end $$;

revoke execute on function public.run_items(uuid, uuid[], uuid) from public, anon, authenticated;

create or replace function public.run_create(b uuid, invs uuid[], pay date) returns text language plpgsql security definer set search_path = public as $$
declare it jsonb; o uuid; r text; t numeric; x record; bn text;
begin
  if not (public.is_finance_lead() and public.can_edit_building(b)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can make a payment run.'; end if;
  invs := array(select distinct unnest(invs)); if coalesce(array_length(invs, 1), 0) = 0 then raise exception 'Choose at least one invoice.'; end if;
  if pay is null or pay < current_date then raise exception 'The payment date cannot be in the past.'; end if;
  perform pg_advisory_xact_lock(hashtext('runs:' || b::text));
  it := public.run_items(b, invs, null); select sum((z->>'amount')::numeric) into t from jsonb_array_elements(it) z;
  select org_id, name into o, bn from public.buildings where id = b; r := public.next_ref('PR', o, 'payment_runs');
  insert into public.payment_runs (org_id, building_id, ref, pay_on, total, items) values (o, b, r, pay, t, it);
  for x in select id from public.profiles where org_id = o and id <> auth.uid() and (role::text in ('ceo', 'senior') or (finance = 'accountant' and t <= public.approval_limit())) loop
    insert into public.notifications (org_id, to_id, body, urgent, link) values (o, x.id, format('Payment run %s at %s, %s to %s supplier invoice%s, needs your approval.', r, bn, to_char(t, 'FM£999,999,990.00'), array_length(invs, 1), case when array_length(invs, 1) = 1 then '' else 's' end), false, '/buildings/' || b || '?tab=client');
  end loop;
  return r;
end $$;

grant execute on function public.run_create(uuid, uuid[], date) to authenticated;

commit;
select 'Part 44 of 48 done' as result;
-- END OF PART 44 OF 48
