-- JFM V14 setup, part 42 of 59. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 42 of 59 done
begin;

/* An amendment to the VAT is kept like any other. */
do $$ declare f text := pg_get_functiondef('public.invoice_rules()'::regprocedure); g text;
begin
  if f like '%new.vat%' then return; end if;
  g := replace(f, 'if new.heading is distinct from old.heading then', 'if new.vat is distinct from old.vat then changed := array_append(changed, ''VAT''); end if;
  if new.heading is distinct from old.heading then');
  g := replace(g, '''amount'', old.amount,', '''amount'', old.amount, ''vat'', old.vat,');
  if g = f or g not like '%''vat'', old.vat%' then raise exception 'invoice_rules is not the version expected.'; end if;
  execute g;
end $$;

do $$ declare f text; g text;
begin
  f := pg_get_functiondef('public.cx_paid(uuid,date)'::regprocedure);
  if f not like '%inv_text%' then g := replace(replace(f, '%s + VAT', '%s'), 'to_char(v.amount, ''FM£999,999,990.00'')', 'public.inv_text(v)'); if g not like '%inv_text%' then raise exception 'cx_paid is not the version expected.'; end if; execute g; end if;
  f := pg_get_functiondef('public.cx_invoice_news()'::regprocedure);
  if f not like '%inv_text%' then g := replace(replace(f, '%s + VAT', '%s'), 'to_char(new.amount, ''FM£999,999,990.00'')', 'public.inv_text(new)'); if g not like '%inv_text%' then raise exception 'cx_invoice_news is not the version expected.'; end if; execute g; end if;
  f := pg_get_functiondef((select p.oid from pg_proc p where p.proname = 'cx_portal' and p.pronamespace = 'public'::regnamespace));
  if f not like '%''vat'', v.vat%' then g := replace(f, '''amount'', v.amount,', '''amount'', v.amount, ''vat'', v.vat,'); if g = f then raise exception 'cx_portal is not the version expected.'; end if; execute g; end if;
end $$;

-- Auditor ------------------------------------------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_finance_check;

alter table public.profiles add constraint profiles_finance_check check (finance is null or finance in ('accountant', 'auditor'));

create or replace function public.is_auditor() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select finance = 'auditor' from public.profiles where id = auth.uid()), false) $$;

/* The CEO gives or takes this access. Someone added with the position Auditor is view only from the first moment. */
create or replace function public.profile_finance_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role::text = 'staff' and trim(coalesce(new.title, '')) = 'Auditor' and new.finance is null and (tg_op = 'INSERT' or old.title is distinct from new.title) then
    new.finance := 'auditor'; new.sees_all := false; return new; end if;
  if auth.uid() is null then return new; end if;
  if new.finance is distinct from (case when tg_op = 'UPDATE' then old.finance end) and not public.is_ceo_level() then
    raise exception 'Only the CEO or a master admin can give accountant or auditor access.'; end if;
  return new;
end $$;

create or replace function public.set_finance(p uuid, kind text) returns void language plpgsql security definer set search_path = public as $$
declare r public.profiles;
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can give accountant or auditor access.'; end if;
  if kind is not null and kind not in ('accountant', 'auditor') then raise exception 'Choose accountant or auditor.'; end if;
  select * into r from public.profiles where id = p and org_id = public.my_org();
  if r.id is null or r.role::text not in ('kcm', 'staff') then raise exception 'Choose a member of staff. The CEO and senior managers already have this access.'; end if;
  if kind = 'auditor' and exists (select 1 from public.buildings where lead_id = p) then raise exception '% leads a building. Give it to someone else first: an auditor can only view.', r.short_name; end if;
  if r.finance is not distinct from kind then return; end if;
  update public.profiles set finance = kind, sees_all = case when kind = 'auditor' then false else sees_all end where id = p;
  insert into public.activity (org_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, 'profiles', p, 'update', auth.uid(), null, jsonb_build_object('summary', case when kind is null then format('%s access ended for %s', initcap(r.finance), r.full_name) else format('%s access given to %s', initcap(kind), r.full_name) end));
  insert into public.notifications (org_id, to_id, body) values (r.org_id, p, case kind when 'accountant' then 'You now have accountant access: journals, accruals, payment runs and closing a year, on every building.'
    when 'auditor' then 'You now have view only auditor access to the accounts of the buildings you are put on.' else 'Your ' || r.finance || ' access has ended.' end);
end $$;

grant execute on function public.set_finance(uuid, text) to authenticated;

create or replace function public.set_accountant(p uuid, yes boolean) returns void language sql security definer set search_path = public as $$ select public.set_finance(p, case when yes then 'accountant' end) $$;

/* An auditor sees only the buildings they are put on, and changes nothing. */
create or replace function public.can_see_building(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.buildings bl on bl.id = b and bl.org_id = p.org_id
    where p.id = auth.uid() and (
      (p.role::text not in ('leaseholder', 'tenant', 'contractor') and (p.finance is distinct from 'auditor'
         or exists (select 1 from public.building_staff s where s.building_id = b and s.profile_id = p.id)))
      or (p.role::text in ('leaseholder', 'tenant') and p.building_id = b))) $$;

create or replace function public.can_edit_building(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.is_staff() and not public.is_auditor() and public.can_see_building(b) $$;

create or replace function public.auditor_no_write() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_auditor() then raise exception 'This is a view only account. Nothing was changed.'; end if;
  return null;
end $$;

-- Tables an auditor may read (still limited by each table's own rules). Every other table is closed to them.
do $$ declare t text; open_ text[] := array['organisations','profiles','buildings','building_staff','budget_lines','schedules','apportionments','invoices','purchase_orders','contractors',
    'contracts','compliance','bank_accounts','bank_tx','manual_payments','reconciliations','demands','ledger_entries','ledger_lines','ledger_periods','year_end_accounts','accounts_versions',
    'commercial_leases','notifications','push_subscriptions','privacy_notice','activity','adjustments','payment_runs','contractor_bank'];
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop policy if exists auditor_closed on public.%I', t);
    if not t = any(open_) and (select relrowsecurity from pg_class where oid = format('public.%I', t)::regclass) then
      execute format('create policy auditor_closed on public.%I as restrictive for select to authenticated using (not public.is_auditor())', t); end if;
    execute format('drop trigger if exists auditor_no_write on public.%I', t);
    if t not in ('profiles', 'notifications', 'push_subscriptions') then
      execute format('create trigger auditor_no_write before insert or update or delete on public.%I for each statement execute function public.auditor_no_write()', t); end if;
  end loop;
end $$;

-- The history shows an auditor the money records only, and their own account's rows are the only profile they can change.
drop policy if exists auditor_activity on public.activity;

create policy auditor_activity on public.activity as restrictive for select to authenticated using (not public.is_auditor() or table_name in
  ('invoices','purchase_orders','budget_lines','bank_accounts','bank_tx','manual_payments','reconciliations','demands','ledger_entries','ledger_periods','year_end_accounts','accounts_versions','adjustments','payment_runs'));

drop policy if exists auditor_profiles on public.profiles;

create policy auditor_profiles on public.profiles as restrictive for select to authenticated using (not public.is_auditor() or id = auth.uid() or role::text not in ('leaseholder', 'tenant', 'contractor'));

do $do$ begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    execute 'drop policy if exists auditor_no_upload on storage.objects';
    execute 'create policy auditor_no_upload on storage.objects as restrictive for insert to authenticated with check (not public.is_auditor())';
    execute 'drop policy if exists auditor_files on storage.objects';
    execute 'create policy auditor_files on storage.objects as restrictive for select to authenticated using (not public.is_auditor() or (bucket_id = ''v14-contractor-invoices'' and exists (select 1 from public.invoices i where i.file_path = name)))';
    execute 'drop policy if exists auditor_no_delete on storage.objects';
    execute 'create policy auditor_no_delete on storage.objects as restrictive for delete to authenticated using (not public.is_auditor())';
  end if;
end $do$;

/* The flats an auditor needs for the accounts, without contact, household or evacuation details. */
create or replace function public.units_for_audit(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(u) || '{"details": {}, "tenant": null}'::jsonb), '[]') from public.units u where u.building_id = b and public.is_auditor() and public.can_see_building(b) $$;

-- Lists of works, quotes, residents' and RMC messages are not for auditors, whichever way they are asked for.
do $$ declare r record; f text;
begin
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('cx_all', 'quote_list', 'quote_req_staff', 'quote_file_ok', 'work_flats_list', 'work_thread', 'rmc_settings', 'rmc_thread', 'rmc_names') loop
    f := pg_get_functiondef(r.oid);
    if f like '%is_auditor%' or f not like '%public.is_staff()%' then continue; end if;
    execute replace(f, 'public.is_staff()', '(public.is_staff() and not public.is_auditor())');
  end loop;
end $$;

grant execute on function public.units_for_audit(uuid) to authenticated;

grant execute on function public.is_auditor() to authenticated;

-- Ledger additions ---------------------------------------------------------------------------------------------------
do $$ declare f text := pg_get_functiondef('public.ledger_accounts()'::regprocedure);
begin
  if f not like '%"5800"%' then
    execute replace(replace(f, 'Supplier payments, not yet on the statement', 'Payments out, not yet on the statement'), '{"code":"5900"', '{"code":"5800","name":"Debts written off","type":"Expense"},
  {"code":"5900"'); end if;
  if public.ledger_accounts()::text not like '%5800%' then raise exception 'The chart of accounts is not the version expected.'; end if;
end $$;

alter table public.ledger_lines drop constraint if exists ledger_lines_account_check;

alter table public.ledger_lines add constraint ledger_lines_account_check
  check (account in ('1000','1050','1060','1100','1150','2000','2050','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5800','5900'));

alter table public.ledger_entries drop constraint if exists ledger_entries_src_type_check;

alter table public.ledger_entries add constraint ledger_entries_src_type_check
  check (src_type in ('opening','balance','demand','invoice','invoice_paid','bank','manual','transfer','journal','close','adjust'));

commit;
select 'Part 42 of 59 done' as result;
-- END OF PART 42 OF 59
