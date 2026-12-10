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
