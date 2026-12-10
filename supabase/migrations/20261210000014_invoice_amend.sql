-- V14.3: invoices can be amended while they wait for approval, split across budget headings and service charge schedules,
-- and every invoice is against a works order. Where there was no order, one is raised retrospectively from the invoice.
-- Every amendment is kept with who, when, why and what changed (amend_log), on top of the sealed activity record.

alter table public.invoices add column if not exists splits jsonb;
alter table public.invoices add column if not exists amend_note text check (amend_note is null or length(amend_note) <= 300);
alter table public.invoices add column if not exists amended_by uuid references public.profiles (id);
alter table public.invoices add column if not exists amended_at timestamptz;
alter table public.invoices add column if not exists amend_log jsonb not null default '[]'::jsonb;

alter table public.purchase_orders add column if not exists retro boolean not null default false;
alter table public.purchase_orders add column if not exists retro_inv text check (retro_inv is null or length(retro_inv) <= 60);

/* The parts of an invoice: its split lines, or the whole amount on its one heading. */
create or replace function public.invoice_parts(i public.invoices)
returns table (heading text, schedule text, amount numeric) language sql immutable as $$
  select coalesce(x->>'heading', i.heading), nullif(trim(coalesce(x->>'schedule', '')), ''), coalesce((x->>'amount')::numeric, i.amount)
    from (select i.splits sp) t left join lateral jsonb_array_elements(case when jsonb_typeof(t.sp) = 'array' then t.sp else '[]'::jsonb end) x on true $$;

create or replace function public.check_splits(s jsonb, total numeric) returns text language plpgsql immutable as $$
declare n int; bad int; sm numeric;
begin
  if s is null or jsonb_typeof(s) <> 'array' or jsonb_array_length(s) = 0 then return null; end if;
  n := jsonb_array_length(s);
  if n > 12 then raise exception 'An invoice can be split into 12 parts at most.'; end if;
  select count(*) into bad from jsonb_array_elements(s) x
   where coalesce(trim(x->>'heading'), '') = '' or coalesce((x->>'amount')::numeric, 0) <= 0 or length(coalesce(x->>'schedule', '')) > 60;
  if bad > 0 then raise exception 'Every part of the split needs a budget heading and an amount above £0.'; end if;
  select round(sum((x->>'amount')::numeric), 2) into sm from jsonb_array_elements(s) x;
  if sm <> round(total, 2) then raise exception 'The split adds up to £% but the invoice is £%. Make them match.', sm, round(total, 2); end if;
  -- the heading kept on the invoice itself is its largest part
  return (select x->>'heading' from jsonb_array_elements(s) x order by (x->>'amount')::numeric desc limit 1);
end $$;

-- Retrospective orders: the work is already done, so an expired insurance is recorded rather than blocking the order.
create or replace function public.po_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare ins date; total numeric; bad int;
begin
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
    if ins is not null and ins < current_date and not new.retro then raise exception 'This contractor''s insurance expired on %. Update it before raising an order.', ins; end if;
    if new.retro and coalesce(trim(new.retro_inv), '') = '' then raise exception 'A retrospective order must name the invoice it covers.'; end if;
    new.status := case when new.amount <= public.approval_limit() then 'Issued' else 'Awaiting approval' end;
    new.raised_by := coalesce(auth.uid(), new.raised_by);
    if new.status = 'Issued' then new.decided_by := new.raised_by; new.decided_at := now(); end if;
    if new.ref is null then new.ref := nextval('public.works_order_no')::text; end if;
    return new;
  end if;
  if new.retro is distinct from old.retro or new.retro_inv is distinct from old.retro_inv then raise exception 'Whether an order was raised retrospectively cannot be changed.'; end if;
  if new.amount <> old.amount and old.status <> 'Awaiting approval' then raise exception 'An issued order cannot change its amount. Cancel it and raise a new one.'; end if;
  if old.status = 'Awaiting approval' and new.status in ('Issued','Rejected') then
    if not public.is_top() then raise exception 'Only the CEO or a senior manager can decide orders over £5,000.'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;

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
