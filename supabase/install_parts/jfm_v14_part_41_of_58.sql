-- JFM V14 setup, part 41 of 58. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 41 of 58 done
begin;

/* As before, and: the accountant may post; service charge spending names a heading in that year's budget (and its
   schedule), so it reaches the budget, the year end accounts and the flats' balancing. */
create or replace function public.ledger_journal_post(b uuid, d date, memo text, lines jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; o uuid; x jsonb; tot numeric := 0; ye date; dd date;
begin
  if not (public.is_finance_lead() and public.can_see_building(b)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can post a journal.'; end if;
  if coalesce(trim(memo), '') = '' then raise exception 'Say what the journal is for.'; end if;
  if d > current_date then raise exception 'A journal cannot be dated in the future.'; end if;
  if jsonb_array_length(coalesce(lines, '[]')) < 2 then raise exception 'A journal needs at least two lines.'; end if;
  for x in select * from jsonb_array_elements(lines) loop
    if x->>'account' in ('1000', '1100') then raise exception 'The bank and leaseholder debtors follow the statement and the flats'' accounts, so they cannot be journalled.'; end if;
    if x->>'account' not in ('1050','1060','1150','2000','2050','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5900') then raise exception 'Unknown account %.', x->>'account'; end if;
    if x->>'account' = '5000' and coalesce(trim(x->>'heading'), '') = '' then raise exception 'Give the budget heading for expenditure.'; end if;
    tot := tot + abs(coalesce((x->>'amount')::numeric, 0));
  end loop;
  dd := d; if exists (select 1 from jsonb_array_elements(lines) z where z->>'account' = '5000' and z->>'fund' = 'SC') and d <= public.spend_locked_to(b) then dd := public.spend_locked_to(b) + 1; end if;
  ye := public.year_end_for(b, dd);
  e := public.ledger_post(b, dd, 'Journal: ' || trim(memo), 'journal', null, null, (select jsonb_agg(j.v - 'unit_id') from jsonb_array_elements(lines) j(v)));
  for x in select * from jsonb_array_elements(lines) loop
    if x->>'account' = '5000' and x->>'fund' = 'SC' and round((x->>'amount')::numeric, 2) <> 0
       and not public.spend_to_budget(b, ye, x->>'heading', nullif(x->>'schedule', ''), round((x->>'amount')::numeric, 2)) then
      raise exception '"%" is not a spending heading in the budget for the year to %.', x->>'heading', to_char(ye, 'FMDD FMMonth YYYY'); end if;
  end loop;
  select org_id into o from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_entries', e, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Journal posted, £%s: %s', to_char(tot / 2, 'FM999,999,990.00'), trim(memo))));
  return e;
end $$;

grant execute on function public.ledger_journal_post(uuid, date, text, jsonb) to authenticated;

/* A cost that belongs to a finished year but is billed after it (Accrual), or paid in it for the next (Prepayment).
   Posts it on the last day of the year and takes it back out on the first day of the next, so it counts once. */
create or replace function public.ledger_accrual(b uuid, ye date, kind text, h text, sched text, amt numeric, memo text) returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; o uuid; other text; s int; ln jsonb; nxt date := ye + 1; label text;
begin
  if not (public.is_finance_lead() and public.can_see_building(b)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can record an accrual.'; end if;
  if kind not in ('Accrual', 'Prepayment') then raise exception 'Choose accrual or prepayment.'; end if;
  if public.year_end_for(b, ye) <> ye then raise exception 'That is not a service charge year end for this building.'; end if;
  if ye >= current_date then raise exception 'That service charge year has not ended yet.'; end if;
  if ye <= public.spend_locked_to(b) then raise exception 'The year to % is settled: it was closed or its balancing was issued. Record it in the next year.', to_char(ye, 'FMDD FMMonth YYYY'); end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter an amount above £0.'; end if;
  if coalesce(trim(memo), '') = '' then raise exception 'Say what it is for.'; end if;
  amt := round(amt, 2); other := case when kind = 'Accrual' then '2050' else '1150' end; s := case when kind = 'Accrual' then 1 else -1 end;
  ln := jsonb_build_array(jsonb_build_object('account', '5000', 'fund', 'SC', 'heading', h, 'schedule', sched, 'amount', s * amt), jsonb_build_object('account', other, 'fund', 'SC', 'amount', -s * amt));
  e := public.ledger_post(b, ye, format('%s: %s', kind, trim(memo)), 'journal', null, null, ln);
  if not public.spend_to_budget(b, ye, h, nullif(sched, ''), s * amt) then raise exception '"%" is not a spending heading in the budget for the year to %.', h, to_char(ye, 'FMDD FMMonth YYYY'); end if;
  perform public.ledger_post(b, nxt, format('%s taken back out: %s', kind, trim(memo)), 'journal', null, null,
    (select jsonb_agg(z || jsonb_build_object('amount', -(z->>'amount')::numeric)) from jsonb_array_elements(ln) z));
  perform public.spend_to_budget(b, public.year_end_for(b, nxt), h, nullif(sched, ''), -s * amt);  -- no line next year: the year end check says so
  select org_id into o from public.buildings where id = b; label := to_char(ye, 'FMDD FMMonth YYYY');
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_entries', e, 'insert', auth.uid(), null, jsonb_build_object('summary', format('%s of £%s on %s for the year to %s: %s', kind, to_char(amt, 'FM999,999,990.00'), h, label, trim(memo))));
  return e;
end $$;

revoke all on function public.ledger_accrual(uuid, date, text, text, text, numeric, text) from public, anon;

grant execute on function public.ledger_accrual(uuid, date, text, text, text, numeric, text) to authenticated;

-- ===== 20261229000045_lock_functions.sql =====
-- JFM V21: who may run each database function, set in one place: signed in people and the server keep what they use,
-- visitors get the privacy notice only, now and for functions added later. Safe to run again.
do $$ declare f record; auth_ boolean; srv boolean; has_srv boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  for f in select p.oid, p.oid::regprocedure sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and pg_has_role(current_user, p.proowner, 'usage')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop  -- not an extension's own
    auth_ := has_function_privilege('authenticated', f.oid, 'execute');
    srv := has_srv and has_function_privilege('service_role', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.sig);
    if auth_ then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if srv then execute format('grant execute on function %s to service_role', f.sig); end if;
    if f.proname = 'privacy_public' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;

alter default privileges in schema public revoke execute on functions from anon;

-- Used only inside the database.
revoke execute on function public.add_invoice_to_budget(public.invoices) from authenticated;

revoke execute on function public.platform_balance(uuid, date) from authenticated;

-- ===== 20261230000046_accounts_controls.sql =====
-- JFM V21.1: what JFM pays includes VAT, credit notes, refunds and write offs, supplier payment runs, and a view only
-- auditor login. Safe to run again.

-- VAT ----------------------------------------------------------------------------------------------------------------
-- invoices.amount is the total to pay, VAT included; vat is the part of it that is VAT. Null: entered before V21.1.
alter table public.invoices add column if not exists vat numeric(12,2);

do $$ begin alter table public.invoices add constraint invoices_vat_check check (vat is null or (vat >= 0 and vat < amount));
exception when duplicate_object then null; end $$;

create or replace function public.invoice_vat_rule() returns trigger language plpgsql as $$
begin
  if new.vat is distinct from old.vat and old.status <> 'Awaiting approval' then raise exception 'The VAT on an invoice can only be changed while it waits for approval.'; end if;
  return new;
end $$;

drop trigger if exists invoice_vat_rule on public.invoices;

create trigger invoice_vat_rule before update of vat on public.invoices for each row execute function public.invoice_vat_rule();

create or replace function public.inv_text(v public.invoices) returns text language sql immutable as $$
  select to_char(v.amount, 'FM£999,999,990.00') || case when v.vat is null then ' + VAT' when v.vat = 0 then '' else ' including VAT' end $$;

/* The contractor gives the amount before VAT and the VAT; JFM records and pays the total. */
drop function if exists public.cx_invoice(uuid, text, date, numeric, text, text, text);

create or replace function public.cx_invoice(po uuid, no text, d date, amt numeric, note text, fname text, fpath text, vat numeric default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); c uuid := public.my_contractor(); cn text; v public.invoices; ceo uuid; tot numeric := round(coalesce(amt, 0) + coalesce(cx_invoice.vat, 0), 2);
begin
  if coalesce(trim(no), '') = '' then raise exception 'Enter your invoice number.'; end if;
  if coalesce(amt, 0) <= 0 then raise exception 'Enter the invoice amount.'; end if;
  if coalesce(cx_invoice.vat, 0) < 0 then raise exception 'The VAT cannot be below £0.'; end if;
  if d is null or d > current_date then raise exception 'The invoice date cannot be in the future.'; end if;
  if coalesce(trim(fname), '') = '' then raise exception 'Attach the invoice as a PDF.'; end if;
  if exists (select 1 from public.invoices i where i.contractor_id = c and lower(trim(i.inv_no)) = lower(trim(no))) then raise exception 'You have already sent an invoice numbered %.', trim(no); end if;
  select name into cn from public.contractors where id = c;
  select id into ceo from public.profiles where org_id = o.org_id and role = 'ceo' limit 1;
  insert into public.invoices (org_id, building_id, supplier, contractor_id, po_id, heading, splits, description, amount, vat, date, inv_no, approver_id, file_name, file_path, from_contractor)
  values (o.org_id, o.building_id, cn, c, o.id, o.heading,
    case when o.schedule is not null then jsonb_build_array(jsonb_build_object('heading', o.heading, 'schedule', o.schedule, 'amount', tot)) end,
    coalesce(nullif(left(trim(coalesce(note, '')), 200), ''), 'Uploaded by ' || cn || ' from their contractor account'), tot, round(cx_invoice.vat, 2), d, trim(no),
    case when tot > public.approval_limit() then ceo end, trim(fname), fpath, true)
  returning * into v;
  update public.purchase_orders set status = 'Invoiced', cx_status = 'Completed', cx_pct = 100, cx_closed = now(),
    cx_updates = public.cx_step(o, 'Invoiced', 'Invoice ' || trim(no) || ' sent, works order closed.', 100) where id = po;
  perform public.cx_tell(o.building_id, o.raised_by, format('%s sent invoice %s for works order %s%s. It is waiting in Invoice approvals.', cn, trim(no), o.ref,
    case when amt > o.amount * 1.1 then format(', %s over the order', to_char(round((amt / o.amount - 1) * 100), 'FM990') || '%') else '' end), amt > o.amount * 1.1, '/approvals');
  return to_jsonb(v);
end $$;

grant execute on function public.cx_invoice(uuid, text, date, numeric, text, text, text, numeric) to authenticated;

commit;
select 'Part 41 of 58 done' as result;
-- END OF PART 41 OF 58
