-- JFM V14 setup, part 10 of 15. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 10 of 15 done
begin;

create or replace function public.complaint_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare me record; lead uuid; who text;
begin
  select * into me from public.profiles where id = auth.uid();
  who := coalesce(me.short_name || coalesce(' (' || me.title || ')', ''), 'JFM');
  if tg_op = 'INSERT' then
    new.org_id := coalesce(new.org_id, me.org_id); new.unit_id := coalesce(new.unit_id, me.unit_id);
    new.status := 'Received'; new.response := null; new.task_id := null;
    new.history := jsonb_build_array(jsonb_build_object('at', now(), 'status', 'Received', 'note', 'Complaint received', 'by', coalesce(me.short_name, 'Resident')));
    new.created_at := now(); new.updated_at := now();
    select lead_id into lead from public.buildings where id = new.building_id;
    if lead is not null then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, lead, 'New complaint at ' || (select name from public.buildings where id = new.building_id) || ': ' || new.subject, false);
    end if;
    return new;
  end if;
  -- Residents cannot change a complaint after raising it; staff cannot change what the resident wrote.
  if new.subject <> old.subject or new.details <> old.details or new.raised_by <> old.raised_by or new.building_id <> old.building_id then
    raise exception 'What the resident wrote cannot be changed.';
  end if;
  if new.status in ('Resolved','Closed') and new.status <> old.status and coalesce(trim(new.response), '') = '' then
    raise exception 'Say what was done before marking it %.', lower(new.status);
  end if;
  if new.status is distinct from old.status or new.response is distinct from old.response or new.task_id is distinct from old.task_id then
    new.history := old.history || jsonb_build_array(jsonb_build_object('at', now(), 'status', new.status,
      'note', coalesce(nullif(trim(new.response), ''), case when new.task_id is distinct from old.task_id and new.task_id is not null then 'Linked to a work' else 'Status changed' end), 'by', who));
    new.updated_at := now();
    if new.raised_by <> auth.uid() then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, new.raised_by, 'Your complaint "' || new.subject || '" is now ' || lower(new.status) || coalesce(': ' || nullif(trim(new.response), ''), ''), false);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists complaint_rules on public.complaints;

create trigger complaint_rules before insert or update on public.complaints for each row execute function public.complaint_rules();

drop trigger if exists log_activity on public.complaints;

create trigger log_activity after insert or update or delete on public.complaints for each row execute function public.log_activity();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.complaints; exception when duplicate_object then null; end;
  end if;
end $$;

-- ===== 20261210000014_invoice_amend.sql =====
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

commit;
select 'Part 10 of 15 done' as result;
-- END OF PART 10 OF 15
