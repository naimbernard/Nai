-- JFM V14 setup, part 11 of 15. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 11 of 15 done
begin;

create or replace function public.invoice_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare top_heading text; changed text[] := '{}'; p record; po_status text;
begin
  if tg_op = 'INSERT' then
    if new.date > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
    if new.po_id is null then raise exception 'Every invoice must be against a works order. If there was none, raise one retrospectively from the invoice.'; end if;
    top_heading := public.check_splits(new.splits, new.amount);
    if top_heading is not null then new.heading := top_heading; else new.splits := null; end if;
    new.status := 'Awaiting approval'; new.requested_by := coalesce(auth.uid(), new.requested_by);
    new.amended_by := null; new.amended_at := null; new.amend_note := null; new.amend_log := '[]'::jsonb;
    if new.amount > public.approval_limit() and (new.approver_id is null or not exists
      (select 1 from public.profiles pr where pr.id = new.approver_id and pr.role in ('ceo','senior','admin'))) then
      raise exception 'Invoices over £5,000 need a named approver: the CEO or a senior manager.';
    end if;
    update public.purchase_orders set status = 'Invoiced' where id = new.po_id and status = 'Issued';
    return new;
  end if;

  if new.amend_log is distinct from old.amend_log then raise exception 'The amendment record cannot be edited.'; end if;
  if new.supplier is distinct from old.supplier then changed := array_append(changed, 'supplier'); end if;
  if new.contractor_id is distinct from old.contractor_id then changed := array_append(changed, 'contractor'); end if;
  if new.inv_no is distinct from old.inv_no then changed := array_append(changed, 'invoice number'); end if;
  if new.date is distinct from old.date then changed := array_append(changed, 'invoice date'); end if;
  if new.description is distinct from old.description then changed := array_append(changed, 'description'); end if;
  if new.amount is distinct from old.amount then changed := array_append(changed, 'amount'); end if;
  if new.heading is distinct from old.heading then changed := array_append(changed, 'heading'); end if;
  if new.splits is distinct from old.splits then changed := array_append(changed, 'split'); end if;
  if new.po_id is distinct from old.po_id then changed := array_append(changed, 'works order'); end if;
  if new.approver_id is distinct from old.approver_id then changed := array_append(changed, 'approver'); end if;

  if array_length(changed, 1) > 0 then
    if old.status <> 'Awaiting approval' then raise exception 'Only invoices waiting for approval can be amended. This one is %.', lower(old.status); end if;
    if new.status <> old.status then raise exception 'Amend the invoice first, then approve or reject it.'; end if;
    if coalesce(trim(new.amend_note), '') = '' then raise exception 'Say why the invoice is being amended.'; end if;
    if new.date > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
    if new.po_id is null then raise exception 'Every invoice must be against a works order.'; end if;
    if new.amount <= 0 then raise exception 'The amount must be above £0.'; end if;
    top_heading := public.check_splits(new.splits, new.amount);
    if top_heading is not null then new.heading := top_heading; else new.splits := null; end if;
    if new.amount > public.approval_limit() and (new.approver_id is null or not exists
      (select 1 from public.profiles pr where pr.id = new.approver_id and pr.role in ('ceo','senior','admin'))) then
      raise exception 'Over £5,000 it needs a named approver: the CEO or a senior manager.';
    end if;
    new.amended_by := auth.uid(); new.amended_at := now();
    new.amend_log := old.amend_log || jsonb_build_array(jsonb_build_object('at', now(), 'by', auth.uid(), 'note', trim(new.amend_note), 'changed', to_jsonb(changed),
      'before', jsonb_build_object('supplier', old.supplier, 'inv_no', old.inv_no, 'date', old.date, 'amount', old.amount, 'heading', old.heading, 'splits', old.splits, 'po_id', old.po_id, 'description', old.description)));
    if new.po_id is distinct from old.po_id then update public.purchase_orders set status = 'Invoiced' where id = new.po_id and status = 'Issued'; end if;
  elsif new.amend_note is distinct from old.amend_note or new.amended_by is distinct from old.amended_by or new.amended_at is distinct from old.amended_at then
    raise exception 'The amendment details are set by the database.';
  end if;

  if old.status = 'Awaiting approval' and new.status in ('Approved','Rejected') then
    if old.amount > public.approval_limit() and not public.is_top() then raise exception 'Only the CEO or a senior manager can decide invoices over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    if new.status = 'Approved' then
      if new.po_id is null then raise exception 'This invoice has no works order. Amend it and link one, or raise one retrospectively, before approving.'; end if;
      select status into po_status from public.purchase_orders where id = new.po_id;
      if po_status = 'Awaiting approval' then raise exception 'Its works order is still waiting for approval. Decide the order first.'; end if;
      if po_status in ('Rejected','Cancelled') then raise exception 'Its works order was %. Link a valid order before approving.', lower(po_status); end if;
    end if;
    new.decided_by := auth.uid(); new.decided_at := now();
    if new.status = 'Approved' then
      for p in select heading, sum(amount) amount from public.invoice_parts(new) group by heading loop
        update public.budget_lines set actual = actual + p.amount
         where building_id = new.building_id and heading = p.heading and year_end = public.year_end_of(new.date);
      end loop;
    end if;
  end if;
  if new.status = 'Paid' and old.status <> 'Paid' then
    if old.status <> 'Approved' then raise exception 'Only approved invoices can be paid.'; end if;
    if new.paid_on is null then new.paid_on := current_date; end if;
    if new.paid_on > current_date then raise exception 'The paid date cannot be in the future.'; end if;
  end if;
  return new;
end $$;

/* Leaseholders see each part of a split invoice under its own heading and schedule. */
drop function if exists public.building_spend(uuid);

create or replace function public.building_spend(b uuid)
returns table (heading text, supplier text, description text, amount numeric, date date, schedule text)
language sql stable security definer set search_path = public as $$
  select coalesce(x->>'heading', i.heading), i.supplier, i.description, coalesce((x->>'amount')::numeric, i.amount), i.date, nullif(trim(coalesce(x->>'schedule', '')), '')
    from public.invoices i left join lateral jsonb_array_elements(case when jsonb_typeof(i.splits) = 'array' then i.splits else '[]'::jsonb end) x on true
   where i.building_id = b and i.status in ('Approved','Paid') and i.date > public.year_end_of(current_date) - interval '1 year'
     and public.my_role() = 'leaseholder' and public.can_see_building(b)
   order by i.date desc $$;

grant execute on function public.building_spend(uuid) to authenticated;

grant execute on function public.invoice_parts(public.invoices) to authenticated;

-- ===== 20261210000015_contractor_portal.sql =====
-- V14.3: contractor records for JFM staff and the contractor's own account.
-- Staff keep each contractor's details, insurance, health and safety, certificates and workers, and message them.
-- A contractor signs in to see only their own works orders, post progress, upload their invoice (which closes the order
-- and goes to Invoice approvals), keep their workers list and message JFM. They never see any other contractor or building data.
-- Works orders also carry a service charge schedule.

alter table public.profiles add column if not exists contractor_id uuid references public.contractors (id);

alter table public.contractors add column if not exists details jsonb not null default '{}'::jsonb;

alter table public.contractors add column if not exists workers jsonb not null default '[]'::jsonb;

alter table public.purchase_orders add column if not exists schedule text check (schedule is null or length(schedule) <= 60);

alter table public.purchase_orders add column if not exists cx_sent timestamptz;

alter table public.purchase_orders add column if not exists cx_status text;

alter table public.purchase_orders add column if not exists cx_pct int check (cx_pct is null or cx_pct between 0 and 100);

alter table public.purchase_orders add column if not exists cx_updates jsonb not null default '[]'::jsonb;

alter table public.purchase_orders add column if not exists cx_closed timestamptz;

alter table public.invoices add column if not exists file_name text;

alter table public.invoices add column if not exists file_path text;

alter table public.invoices add column if not exists from_contractor boolean not null default false;

create table if not exists public.cx_msgs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  contractor_id uuid not null references public.contractors (id) on delete cascade,
  from_id uuid references public.profiles (id),
  from_name text not null,
  side text not null check (side in ('jfm','contractor')),
  body text not null check (length(body) between 1 and 2000),
  at timestamptz not null default now()
);

create index if not exists cx_msgs_con_idx on public.cx_msgs (contractor_id, at);

alter table public.cx_msgs enable row level security;

-- Contractors are not staff, and see no building.
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select role::text not in ('leaseholder','tenant','contractor') from public.profiles where id = auth.uid()), false) $$;

create or replace function public.my_contractor() returns uuid language sql stable security definer set search_path = public as
$$ select contractor_id from public.profiles where id = auth.uid() and role::text = 'contractor' $$;

drop policy if exists contractors_self on public.contractors;

create policy contractors_self on public.contractors for select to authenticated using (id = public.my_contractor());

drop policy if exists po_contractor on public.purchase_orders;

create policy po_contractor on public.purchase_orders for select to authenticated using (contractor_id = public.my_contractor() and (cx_sent is not null or status in ('Issued','Invoiced')));

drop policy if exists invoices_contractor on public.invoices;

create policy invoices_contractor on public.invoices for select to authenticated using (contractor_id = public.my_contractor() and from_contractor);

drop policy if exists cx_msgs_read on public.cx_msgs;

create policy cx_msgs_read on public.cx_msgs for select to authenticated using ((public.is_staff() and org_id = public.my_org()) or contractor_id = public.my_contractor());

grant select on public.cx_msgs to authenticated;

commit;
select 'Part 11 of 15 done' as result;
-- END OF PART 11 OF 15
