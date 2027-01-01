-- JFM V14 setup, part 38 of 58. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 38 of 58 done
begin;

/* A test alert to this device, sent after a short wait so the person can lock the screen or close JFM first. */
create or replace function public.push_test(ep text, wait int default 10) returns void language plpgsql security definer set search_path = public as $$
declare s public.push_subscriptions;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into s from public.push_subscriptions where endpoint = ep and profile_id = auth.uid();
  if s.id is null then raise exception 'Turn on alerts on this device first.'; end if;
  if s.tested_at > now() - interval '15 seconds' then raise exception 'A test is already on its way. Wait a few seconds.'; end if;
  if not exists (select 1 from public.push_config where id = 1) then raise exception 'Alerts are not set up yet. A master admin switches them on in User settings.'; end if;
  update public.push_subscriptions set tested_at = now() where id = s.id;
  begin
    perform public.push_call(jsonb_build_object('test_id', s.id, 'wait', least(greatest(coalesce(wait, 0), 0), 20)));
  exception when others then raise exception 'The database could not reach the alert service (%).', sqlerrm; end;
end $$;

revoke all on function public.push_test(text, int) from public, anon;

grant execute on function public.push_test(text, int) to authenticated;

/* Whether alerts are set up, and this person's own devices. Master admins also get the totals. */
create or replace function public.push_status() returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'ready', exists (select 1 from public.push_config where id = 1),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'device', device, 'since', created_at, 'ok_at', last_ok_at,
        'error', case when last_error_at > coalesce(last_ok_at, '-infinity') then last_error end) order by created_at desc)
      from public.push_subscriptions where profile_id = auth.uid()), '[]'::jsonb),
    'all', case when (select role::text from public.profiles where id = auth.uid()) = 'admin' then (
      select jsonb_build_object('people', count(distinct s.profile_id), 'devices', count(*),
        'failing', count(*) filter (where s.last_error_at > coalesce(s.last_ok_at, '-infinity')), 'last_ok', max(s.last_ok_at))
      from public.push_subscriptions s join public.profiles p on p.id = s.profile_id
      where p.org_id = (select org_id from public.profiles where id = auth.uid())) end) end;
$$;

revoke all on function public.push_status() from public, anon;

grant execute on function public.push_status() to authenticated;

-- ===== 20261229000044_year_end_ledger.sql =====
-- JFM V21: year end accounts worked out from the ledger, accruals and prepayments, and an accountant's access.
-- Until now the year end figures came from the budget lines, so an accrual posted by the accountant was missing from the
-- accounts and from each flat's balancing charge. Now one rule holds everywhere:
--   spend on a line = spend brought over from before the platform + what the ledger holds for it (invoices and journals).
-- Also: an invoice paid from the reserve fund no longer counts as service charge spend; an invoice falls in the year of
-- its date in the ledger as it does in the budget; and nothing can be certified or charged while the two disagree.
-- Safe to run again.

-- Accountant -------------------------------------------------------------------------------------------------------
alter table public.profiles add column if not exists finance text;

do $$ begin alter table public.profiles add constraint profiles_finance_check check (finance is null or finance = 'accountant');
exception when duplicate_object then null; end $$;

/* Who may post journals, record accruals and close a year. */
create or replace function public.is_finance_lead() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role::text in ('ceo', 'senior', 'admin') or (role::text in ('kcm', 'staff') and finance = 'accountant')
                     from public.profiles where id = auth.uid()), false) $$;

grant execute on function public.is_finance_lead() to authenticated;

/* Only the CEO or a master admin gives or takes this access, however the change is made. */
create or replace function public.profile_finance_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.finance is distinct from (case when tg_op = 'UPDATE' then old.finance end) and not public.is_ceo_level() then
    raise exception 'Only the CEO or a master admin can give accountant access.'; end if;
  return new;
end $$;

drop trigger if exists profile_finance_guard on public.profiles;

create trigger profile_finance_guard before insert or update on public.profiles for each row execute function public.profile_finance_guard();

create or replace function public.set_accountant(p uuid, yes boolean) returns void language plpgsql security definer set search_path = public as $$
declare r public.profiles;
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can give accountant access.'; end if;
  select * into r from public.profiles where id = p and org_id = public.my_org();
  if r.id is null or r.role::text not in ('kcm', 'staff') then raise exception 'Choose a member of staff. The CEO and senior managers already have this access.'; end if;
  if (r.finance is not null) = yes then return; end if;
  update public.profiles set finance = case when yes then 'accountant' end where id = p;
  insert into public.activity (org_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, 'profiles', p, 'update', auth.uid(), null, jsonb_build_object('summary', format(case when yes then 'Accountant access given to %s' else 'Accountant access taken from %s' end, r.full_name)));
  insert into public.notifications (org_id, to_id, body) values (r.org_id, p,
    case when yes then 'You now have accountant access: journals, accruals and closing a year, on every building.' else 'Your accountant access has ended.' end);
end $$;

revoke all on function public.set_accountant(uuid, boolean) from public, anon;

grant execute on function public.set_accountant(uuid, boolean) to authenticated;

-- The ledger: accruals, prepayments, and the schedule each cost belongs to ------------------------------------------
create or replace function public.ledger_accounts() returns jsonb language sql immutable as $$ select '[
  {"code":"1000","name":"Client bank account","type":"Asset"},
  {"code":"1050","name":"Payments received, not yet banked","type":"Asset"},
  {"code":"1060","name":"Supplier payments, not yet on the statement","type":"Asset"},
  {"code":"1100","name":"Leaseholder debtors","type":"Asset"},
  {"code":"1150","name":"Prepayments","type":"Asset"},
  {"code":"2000","name":"Supplier creditors","type":"Liability"},
  {"code":"2050","name":"Accruals","type":"Liability"},
  {"code":"2200","name":"VAT on rent","type":"Liability"},
  {"code":"2900","name":"Bank lines to identify","type":"Liability"},
  {"code":"3000","name":"Fund brought forward","type":"Fund"},
  {"code":"3100","name":"Transfers between funds","type":"Fund"},
  {"code":"4000","name":"Service charge demanded","type":"Income"},
  {"code":"4100","name":"Reserve fund contributions","type":"Income"},
  {"code":"4200","name":"Ground rent","type":"Income"},
  {"code":"4210","name":"Commercial rent","type":"Income"},
  {"code":"4300","name":"Balancing charges and credits","type":"Income"},
  {"code":"4900","name":"Other income","type":"Income"},
  {"code":"5000","name":"Expenditure","type":"Expense"},
  {"code":"5900","name":"Bank charges","type":"Expense"}]'::jsonb $$;

alter table public.ledger_lines drop constraint if exists ledger_lines_account_check;

alter table public.ledger_lines add constraint ledger_lines_account_check
  check (account in ('1000','1050','1060','1100','1150','2000','2050','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5900'));

-- The schedule is a new detail on each line. Lines already posted from invoices get theirs from the invoice, once; no
-- amount, account or date is touched.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ledger_lines' and column_name = 'schedule') then
    alter table public.ledger_lines add column schedule text;
    alter table public.ledger_lines disable trigger ledger_lines_locked;
    update public.ledger_lines l set schedule = p.schedule
      from public.ledger_entries e, public.invoices i, lateral public.invoice_parts(i) p
     where e.id = l.entry_id and e.src_type = 'invoice' and i.id = e.src_id and l.account = '5000'
       and p.heading is not distinct from l.heading and p.amount = abs(l.amount) and p.schedule is not null;
    alter table public.ledger_lines enable trigger ledger_lines_locked;
  end if;
end $$;

/* The last date a building's spending is settled to: the last closed year, or the last year whose balancing was issued. */
create or replace function public.spend_locked_to(b uuid) returns date language sql stable security definer set search_path = public as $$
  select greatest((select max(year_end) from public.ledger_periods where building_id = b),
                  (select max(year_end) from public.year_end_accounts where building_id = b and status = 'Balancing issued')) $$;

revoke execute on function public.spend_locked_to(uuid) from public, authenticated;

/* As before, and: each line keeps its schedule, and service charge spending dated in a year whose balancing has been
   issued goes into the next year, so what flats were charged always matches the ledger. */
create or replace function public.ledger_post(b uuid, d date, memo text, st text, sid uuid, k text, lines jsonb, rev boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare o uuid; e uuid; n bigint; last date; bad text;
begin
  if not exists (select 1 from jsonb_array_elements(coalesce(lines, '[]')) x where round(coalesce((x->>'amount')::numeric, 0), 2) <> 0) then return null; end if;
  select t.f into bad from (select x->>'fund' f, sum(round((x->>'amount')::numeric, 2)) s from jsonb_array_elements(lines) x group by 1) t where t.s <> 0 or t.f not in ('SC','RF','GR') limit 1;
  if bad is not null then raise exception 'Ledger entry does not balance in the % fund.', bad; end if;
  select org_id into o from public.buildings where id = b;
  perform pg_advisory_xact_lock(hashtext('ledger-gl:' || b::text));
  select max(year_end) into last from public.ledger_periods where building_id = b;
  if st <> 'close' and exists (select 1 from jsonb_array_elements(lines) x where x->>'account' = '5000' and x->>'fund' = 'SC') then last := public.spend_locked_to(b); end if;
  if last is not null and d <= last then d := last + 1; end if;
  select coalesce(max(no), 0) + 1 into n from public.ledger_entries where building_id = b;
  insert into public.ledger_entries (org_id, building_id, no, date, memo, src_type, src_id, src_key, reversal)
  values (o, b, n, coalesce(d, current_date), left(memo, 300), st, sid, k, rev) returning id into e;
  insert into public.ledger_lines (entry_id, org_id, building_id, account, fund, unit_id, heading, schedule, amount)
  select e, o, b, x->>'account', x->>'fund', nullif(x->>'unit_id', '')::uuid, nullif(x->>'heading', ''), nullif(x->>'schedule', ''), round((x->>'amount')::numeric, 2)
    from jsonb_array_elements(lines) x where round((x->>'amount')::numeric, 2) <> 0;
  return e;
end $$;

revoke execute on function public.ledger_post(uuid, date, text, text, uuid, text, jsonb, boolean) from public, authenticated;

drop function if exists public.ledger_net(text, uuid);

commit;
select 'Part 38 of 58 done' as result;
-- END OF PART 38 OF 58
