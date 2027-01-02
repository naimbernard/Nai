-- JFM V14 setup, part 45 of 59. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 45 of 59 done
begin;

create or replace function public.run_decide(r uuid, yes boolean, why text default null) returns void language plpgsql security definer set search_path = public as $$
declare p public.payment_runs; now_ jsonb;
begin
  select * into p from public.payment_runs where id = r for update;
  if p.id is null or not (public.is_finance_lead() and public.can_edit_building(p.building_id)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can decide a payment run.'; end if;
  if p.status <> 'Awaiting approval' then raise exception 'This run was already decided.'; end if;
  if p.created_by = auth.uid() then raise exception 'A different person must approve it: you made this run.'; end if;
  if p.total > public.approval_limit() and not public.is_top() then raise exception 'A run over £5,000 goes to the CEO or a senior manager.'; end if;
  if yes then
    now_ := public.run_items(p.building_id, array(select (z->>'invoice_id')::uuid from jsonb_array_elements(p.items) z), r);
    if exists (select 1 from (select z from jsonb_array_elements(now_) z except select z from jsonb_array_elements(p.items) z) q) then raise exception 'An invoice or bank details changed since this run was made. Cancel it and make a new one.'; end if;
  elsif coalesce(trim(why), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
  update public.payment_runs set status = case when yes then 'Approved' else 'Rejected' end, decided_by = auth.uid(), decided_at = now(), reason = nullif(left(trim(coalesce(why, '')), 300), '') where id = r;
  insert into public.notifications (org_id, to_id, body, link) values (p.org_id, p.created_by, format('Payment run %s was %s', p.ref, case when yes then 'approved. Download the bank file and pay it.' else 'rejected: ' || trim(why) end), '/buildings/' || p.building_id || '?tab=client');
end $$;

grant execute on function public.run_decide(uuid, boolean, text) to authenticated;

/* After the bank file has been paid: every invoice in the run is marked paid, and each contractor is told. */
create or replace function public.run_paid(r uuid, d date) returns void language plpgsql security definer set search_path = public as $$
declare p public.payment_runs;
begin
  select * into p from public.payment_runs where id = r for update;
  if p.id is null or not (public.is_finance_lead() and public.can_edit_building(p.building_id)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can do this.'; end if;
  if p.status <> 'Approved' then raise exception 'Only an approved run can be marked paid.'; end if;
  if d is null or d > current_date or d < p.decided_at::date then raise exception 'Enter the day the bank paid it: after it was approved, and not in the future.'; end if;
  update public.invoices set status = 'Paid', paid_on = d where status = 'Approved' and id in (select (z->>'invoice_id')::uuid from jsonb_array_elements(p.items) z);
  update public.payment_runs set status = 'Paid', paid_on = d, paid_by = auth.uid() where id = r;
end $$;

grant execute on function public.run_paid(uuid, date) to authenticated;

create or replace function public.run_cancel(r uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare p public.payment_runs;
begin
  select * into p from public.payment_runs where id = r for update;
  if p.id is null or not (public.is_finance_lead() and public.can_edit_building(p.building_id)) then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can do this.'; end if;
  if p.status not in ('Awaiting approval', 'Approved') then raise exception 'This run is already %.', lower(p.status); end if;
  if coalesce(trim(why), '') = '' then raise exception 'Give a reason for cancelling.'; end if;
  update public.payment_runs set status = 'Cancelled', reason = left(trim(why), 300) where id = r;
end $$;

grant execute on function public.run_cancel(uuid, text) to authenticated;

-- Matching them on the bank statement --------------------------------------------------------------------------------
alter table public.bank_tx add column if not exists adj_id uuid references public.adjustments (id);

alter table public.bank_tx add column if not exists run_id uuid references public.payment_runs (id);

create unique index if not exists bank_tx_adj on public.bank_tx (adj_id) where adj_id is not null;

create unique index if not exists bank_tx_run on public.bank_tx (run_id) where run_id is not null;

create or replace function public.bank_tx_out() returns trigger language plpgsql security definer set search_path = public as $$
declare a public.adjustments; p public.payment_runs;
begin
  if new.status <> 'Matched' then new.adj_id := null; new.run_id := null; return new; end if;
  if new.adj_id is not null and (tg_op = 'INSERT' or new.adj_id is distinct from old.adj_id) then
    select * into a from public.adjustments where id = new.adj_id;
    if a.id is null or a.kind <> 'Refund' or a.status <> 'Approved' or a.building_id <> new.building_id or a.amount <> -new.amount then raise exception 'That refund does not match this line.'; end if;
  end if;
  if new.run_id is not null and (tg_op = 'INSERT' or new.run_id is distinct from old.run_id) then
    select * into p from public.payment_runs where id = new.run_id;
    if p.id is null or p.status <> 'Paid' or p.building_id <> new.building_id or p.total <> -new.amount then raise exception 'That payment run does not match this line. Mark the run paid first.'; end if;
    if exists (select 1 from public.bank_tx t where t.id <> new.id and t.invoice_id in (select (z->>'invoice_id')::uuid from jsonb_array_elements(p.items) z)) then raise exception 'An invoice in that run is already matched to another bank line.'; end if;
  end if;
  if new.invoice_id is not null and (tg_op = 'INSERT' or new.invoice_id is distinct from old.invoice_id) then
    if exists (select 1 from public.bank_tx t where t.id <> new.id and t.status = 'Matched' and t.invoice_id = new.invoice_id)
       or exists (select 1 from public.bank_tx t join public.payment_runs p2 on p2.id = t.run_id where t.id <> new.id and p2.items @> jsonb_build_array(jsonb_build_object('invoice_id', new.invoice_id))) then
      raise exception 'That invoice is already matched to another bank line.'; end if;
  end if;
  return new;
end $$;

drop trigger if exists bank_tx_out on public.bank_tx;

create trigger bank_tx_out before insert or update on public.bank_tx for each row execute function public.bank_tx_out();

do $$ declare f text := pg_get_functiondef('public.ledger_sync_bank(uuid)'::regprocedure); g text;
begin
  if f like '%r.run_id%' then return; end if;
  g := replace(f, 'elsif r.status = ''Matched'' and r.unit_id is not null and r.amount > 0 then', 'elsif r.adj_id is not null and r.status = ''Matched'' then
    k := ''refund:'' || r.adj_id;   -- out of the funds the refund came from
    select coalesce(jsonb_object_agg(n.fund, n.amount), jsonb_build_object(''SC'', r.amount)) into sp from (select z.fund, sum(z.amount) amount from public.ledger_net(''adjust'', r.adj_id) z where z.account = ''1060'' group by 1) n;
    lines := public.ledger_pair(''1000'', ''1060'', sp, null, null);
  elsif r.run_id is not null and r.status = ''Matched'' then
    k := ''run:'' || r.run_id;
    select jsonb_object_agg(q.fund, -q.s) into sp from (select i.fund, sum((z->>''amount'')::numeric) s from public.payment_runs p, jsonb_array_elements(p.items) z join public.invoices i on i.id = (z->>''invoice_id'')::uuid where p.id = r.run_id group by 1) q;
    lines := public.ledger_pair(''1000'', ''1060'', sp, null, null);
  elsif r.status = ''Matched'' and r.unit_id is not null and r.amount > 0 then');
  if g = f then raise exception 'ledger_sync_bank is not the version expected.'; end if;
  execute g;
end $$;

-- Year end: write offs are pointed out, not charged to the other flats.
do $$ declare f text := pg_get_functiondef('public.year_end_check(uuid,date)'::regprocedure); g text;
begin
  if f like '%5800%' then return; end if;
  g := replace(f, 'return jsonb_build_object(''problems''', 'select coalesce(sum(l.amount), 0) into v from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where l.building_id = b and l.account = ''5800'' and e.src_type <> ''close'' and e.date <= ye and e.date > ye - 370 and public.year_end_for(b, e.date) = ye;
  if v <> 0 then n := n || format(''Debts written off (%s) are not in the flats'''' share. Check the lease before recharging them.'', to_char(v, m)); end if;
  select count(*) into k from public.invoices where building_id = b and status in (''Approved'', ''Paid'') and from_contractor and vat is null and public.year_end_for(b, date) = ye;
  if k > 0 then n := n || format(''%s contractor invoice%s may be recorded without VAT, because they were sent before it was asked for. Compare them with the invoices.'', k, case when k = 1 then '''' else ''s'' end); end if;
  return jsonb_build_object(''problems''');
  if g = f then raise exception 'year_end_check is not the version expected.'; end if;
  execute g;
end $$;

/* What happened, without the bank details a run holds. */
create or replace function public.log_money_step() returns trigger language plpgsql security definer set search_path = public as $$
declare w text; un text; r jsonb := to_jsonb(new);
begin
  if tg_op = 'UPDATE' and old.status = new.status then return null; end if;
  if tg_table_name = 'adjustments' then
    select unit into un from public.units where id = (r->>'unit_id')::uuid;
    w := format('%s %s, %s for flat %s', r->>'kind', new.ref, to_char((r->>'amount')::numeric, 'FM£999,999,990.00'), un);
  else w := format('Payment run %s, %s', new.ref, to_char((r->>'total')::numeric, 'FM£999,999,990.00')); end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (new.org_id, new.building_id, tg_table_name, new.id, lower(tg_op), auth.uid(), null, jsonb_build_object('summary', w || case when tg_op = 'INSERT' then case when tg_table_name = 'adjustments' then ': raised' else ': made' end else ': ' || lower(new.status) end));
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['adjustments', 'payment_runs'] loop
    execute format('drop trigger if exists log_step on public.%I', t);
    execute format('create trigger log_step after insert or update on public.%I for each row execute function public.log_money_step()', t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t); end if;
  end loop;
end $$;

-- Who may run each function, set again now that there are new ones.
do $$ declare f record; auth_ boolean; srv boolean; has_srv boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  for f in select p.oid, p.oid::regprocedure sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and pg_has_role(current_user, p.proowner, 'usage')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    auth_ := has_function_privilege('authenticated', f.oid, 'execute');
    srv := has_srv and has_function_privilege('service_role', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.sig);
    if auth_ then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if srv then execute format('grant execute on function %s to service_role', f.sig); end if;
    if f.proname = 'privacy_public' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;

commit;
select 'Part 45 of 59 done' as result;
-- END OF PART 45 OF 59
