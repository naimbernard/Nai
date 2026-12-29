-- JFM V21 update: run once in Supabase (SQL Editor, New query, paste, Run). For a database on V20.4 or later.
-- It includes V20.10 (alerts with the screen off), so the V20.10 file is not needed. Safe to run again.
begin;
-- JFM V20.10: alerts that arrive with the screen off, and proof that they do.
-- Each device records its last delivery and last failure, anyone can send themselves a test alert that takes the same
-- route as a real one, and master admins see whether alerts are set up and which are failing. Safe to run again.
alter table public.push_subscriptions add column if not exists last_ok_at timestamptz;
alter table public.push_subscriptions add column if not exists last_error text;
alter table public.push_subscriptions add column if not exists last_error_at timestamptz;
alter table public.push_subscriptions add column if not exists tested_at timestamptz;

/* The one route from the database to the send-push function. Allows 15 seconds, so a function that is waking up still answers. */
create or replace function public.push_call(payload jsonb) returns bigint language plpgsql security definer set search_path = public as $$
declare c public.push_config; r bigint;
begin
  select * into c from public.push_config where id = 1;
  if c.fn_url is null then return null; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 15000)' into r
    using c.fn_url, payload, jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret);
  return r;
end $$;
revoke all on function public.push_call(jsonb) from public, anon, authenticated;

/* After a notification is written. Never blocks the notification itself. */
create or replace function public.push_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.to_id)
     and not exists (select 1 from public.profiles where id = new.to_id and role::text = 'contractor' and coalesce(email, '') like '%@%') then return new; end if;
  begin perform public.push_call(jsonb_build_object('notification_id', new.id)); exception when others then null; end;
  return new;
end $$;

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
create function public.ledger_net(st text, sid uuid)
returns table (account text, fund text, unit_id uuid, heading text, schedule text, amount numeric) language sql stable security definer set search_path = public as $$
  select l.account, l.fund, l.unit_id, l.heading, l.schedule, sum(l.amount) from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where e.src_type = st and e.src_id = sid group by 1, 2, 3, 4, 5 having sum(l.amount) <> 0 $$;
revoke execute on function public.ledger_net(text, uuid) from public, authenticated;

create or replace function public.ledger_set(b uuid, d date, memo text, st text, sid uuid, k text, lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare cur text; found_ boolean; rv jsonb;
begin
  select e.src_key, true into cur, found_ from public.ledger_entries e where e.src_type = st and e.src_id = sid order by e.no desc limit 1;
  if coalesce(found_, false) and cur is not distinct from k then return; end if;
  if not coalesce(found_, false) and k is null then return; end if;
  select jsonb_agg(jsonb_build_object('account', n.account, 'fund', n.fund, 'unit_id', n.unit_id, 'heading', n.heading, 'schedule', n.schedule, 'amount', -n.amount)) into rv from public.ledger_net(st, sid) n;
  if rv is not null then perform public.ledger_post(b, greatest(d, current_date), 'Reversed: ' || memo, st, sid, null, rv, true); end if;
  if k is not null then perform public.ledger_post(b, d, memo, st, sid, k, lines); end if;
end $$;
revoke execute on function public.ledger_set(uuid, date, text, text, uuid, text, jsonb) from public, authenticated;

/* An invoice is a cost on its own date (it was the day it was approved), so the ledger and the budget use the same year. */
create or replace function public.ledger_sync_invoice(i uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.invoices; lines jsonb; t uuid; memo text;
begin
  select * into r from public.invoices where id = i; if r.id is null then return; end if;
  memo := format('Invoice %s, %s', coalesce(nullif(trim(r.inv_no), ''), 'no number'), r.supplier);
  if r.status in ('Approved', 'Paid') then
    select jsonb_agg(jsonb_build_object('account', '5000', 'fund', r.fund, 'heading', p.heading, 'schedule', p.schedule, 'amount', p.amount)) || jsonb_build_array(jsonb_build_object('account', '2000', 'fund', r.fund, 'amount', -r.amount))
      into lines from public.invoice_parts(r) p;
  end if;
  perform public.ledger_set(r.building_id, r.date, memo, 'invoice', i,
    case when r.status in ('Approved', 'Paid') then 'approved:' || r.fund || ':' || r.amount || ':' || md5(coalesce(r.splits::text, r.heading)) end, lines);
  perform public.ledger_set(r.building_id, coalesce(r.paid_on, current_date), memo || ', paid', 'invoice_paid', i,
    case when r.status = 'Paid' then 'paid:' || r.fund || ':' || r.amount end,
    public.ledger_pair('2000', '1060', jsonb_build_object(r.fund, r.amount), null, null));
  for t in select id from public.bank_tx where invoice_id = i loop perform public.ledger_sync_bank(t); end loop;
end $$;
revoke execute on function public.ledger_sync_invoice(uuid) from public, authenticated;

-- Spend on each budget line -----------------------------------------------------------------------------------------
-- brought: spend from before the platform, or typed in with an accounts upload, that has no invoice or journal here.
alter table public.budget_lines add column if not exists brought numeric(12,2);

do $$ begin
  if exists (select 1 from public.budget_lines where brought is null) then
    alter table public.budget_lines disable trigger user;
    with x as (
      select public.budget_line_for(i.building_id, public.year_end_for(i.building_id, i.date), p.heading, p.schedule) id,
             coalesce(sum(p.amount) filter (where i.fund = 'SC'), 0) sc, coalesce(sum(p.amount) filter (where i.fund = 'RF'), 0) rf
        from public.invoices i, lateral public.invoice_parts(i) p where i.status in ('Approved', 'Paid') group by 1)
    update public.budget_lines l set brought = l.actual - x.sc - x.rf, actual = l.actual - x.rf from x where x.id = l.id and l.brought is null;
    update public.budget_lines set brought = actual where brought is null;
    -- journals already posted to spending now show on their line
    with j as (
      select public.budget_line_for(l.building_id, public.year_end_for(l.building_id, e.date), l.heading, l.schedule) id, sum(l.amount) s
        from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id where e.src_type = 'journal' and l.account = '5000' and l.fund = 'SC' group by 1)
    update public.budget_lines l set actual = l.actual + j.s from j where j.id = l.id and not coalesce(l.reserve, false);
    alter table public.budget_lines enable trigger user;
  end if;
end $$;

/* Spend added by an invoice or a journal is marked as such; any other change to a line's spend counts as brought over. */
create or replace function public.budget_brought() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.brought := coalesce(new.brought, new.actual, 0); return new; end if;
  if new.actual is distinct from old.actual and coalesce(current_setting('jfm.spend', true), '') <> 'on' and new.brought is not distinct from old.brought then
    new.brought := coalesce(old.brought, 0) + new.actual - old.actual; end if;
  return new;
end $$;
drop trigger if exists budget_brought on public.budget_lines;
create trigger budget_brought before insert or update on public.budget_lines for each row execute function public.budget_brought();

/* A new budget upload keeps each line's spend, and which part of it was brought over. */
do $$ declare f text := pg_get_functiondef('public.import_budget(uuid,date,jsonb,jsonb,jsonb,jsonb)'::regprocedure); g text;
begin
  if f like '%old_brought%' then return; end if;
  g := replace(f, 'old_actual numeric;', 'old_actual numeric; old_brought numeric;');
  g := replace(g, 'l2.heading, l2.actual)', 'l2.heading, jsonb_build_array(l2.actual, l2.brought))');
  g := replace(g, 'old_actual := coalesce((keep->>((l->>''no'') || ''|'' || (l->>''heading'')))::numeric, 0);',
                  'old_actual := coalesce((keep->((l->>''no'') || ''|'' || (l->>''heading''))->>0)::numeric, 0); old_brought := coalesce((keep->((l->>''no'') || ''|'' || (l->>''heading''))->>1)::numeric, 0);');
  g := replace(g, 'grp, budget, actual, reserve)', 'grp, budget, actual, brought, reserve)');
  g := replace(g, 'old_actual, coalesce((l->>''reserve'')', 'old_actual, old_brought, coalesce((l->>''reserve'')');
  if (length(g) - length(replace(g, 'old_brought', ''))) / 11 <> 3 or g not like '%actual, brought, reserve)%' or g not like '%jsonb_build_array(l2.actual, l2.brought)%' then
    raise exception 'import_budget is not the version expected. Nothing was changed.'; end if;
  execute g;
end $$;

/* Adds spend from the ledger to its budget line. False when no line for that heading exists that year. */
create or replace function public.spend_to_budget(b uuid, ye date, h text, sched text, amt numeric) returns boolean language plpgsql security definer set search_path = public as $$
declare lid uuid := public.budget_line_for(b, ye, h, sched);
begin
  if lid is null or exists (select 1 from public.budget_lines where id = lid and coalesce(reserve, false)) then return false; end if;
  perform set_config('jfm.spend', 'on', true);
  update public.budget_lines set actual = actual + amt where id = lid;
  perform set_config('jfm.spend', '', true);
  return true;
end $$;
revoke execute on function public.spend_to_budget(uuid, date, text, text, numeric) from public, authenticated;

/* Approving an invoice adds each part to its line, as before, and: an invoice paid from the reserve fund is not service
   charge spend, so it does not count against the budget; one dated in a settled year counts in the next. */
create or replace function public.add_invoice_to_budget(v public.invoices) returns void language plpgsql security definer set search_path = public as $$
declare p record; lid uuid; l public.budget_lines; before_ numeric; pct int; bname text; parts text[] := '{}'; overs text[] := '{}'; ye date; d date := v.date; settled date;
  m text := 'FM£999,999,990.00';
begin
  settled := public.spend_locked_to(v.building_id); if d <= settled then d := settled + 1; end if;
  ye := public.year_end_for(v.building_id, d);
  for p in select x.heading, x.schedule, sum(x.amount) amount from public.invoice_parts(v) x group by x.heading, x.schedule loop
    if v.fund = 'RF' then parts := parts || format('%s on %s, paid from the reserve fund, so not counted against the budget', to_char(p.amount, m), p.heading); continue; end if;
    lid := public.budget_line_for(v.building_id, ye, p.heading, p.schedule);
    if lid is null then
      parts := parts || format('%s on %s (no budget line for it this year)', to_char(p.amount, m), p.heading);
      continue;
    end if;
    perform set_config('jfm.spend', 'on', true);
    update public.budget_lines set actual = actual + p.amount where id = lid returning * into l;
    perform set_config('jfm.spend', '', true);
    before_ := l.actual - p.amount;
    if l.budget > 0 then
      pct := round(l.actual / l.budget * 100);
      parts := parts || format('%s added to %s: %s of %s used (%s%%)%s', to_char(p.amount, m), p.heading,
        to_char(l.actual, m), to_char(l.budget, m), pct,
        case when before_ < l.budget * 0.8 and l.actual >= l.budget * 0.8 and l.actual <= l.budget then '. Now over 80% of its budget' else '' end);
      if before_ <= l.budget and l.actual > l.budget then
        overs := overs || format('%s is %s over budget (%s%% of %s)', p.heading, to_char(l.actual - l.budget, m), pct, to_char(l.budget, m));
      end if;
    else
      parts := parts || format('%s added to %s: %s spent, no budget set for this heading', to_char(p.amount, m), p.heading, to_char(l.actual, m));
    end if;
  end loop;
  select name into bname from public.buildings where id = v.building_id;
  if array_length(parts, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Invoice %s (%s) approved at %s. %s.', coalesce(v.inv_no, 'without a number'),
      coalesce(v.supplier, 'supplier'), bname, array_to_string(parts, '; ')), false, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
  if array_length(overs, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Over budget at %s: %s, after invoice %s.', bname, array_to_string(overs, '; '),
      coalesce(v.inv_no, 'without a number')), true, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
end $$;

-- Year end ---------------------------------------------------------------------------------------------------------
/* What the ledger holds as service charge spending in a year, by budget line. line_id is null where the year has no
   ordinary budget line for the heading, so its cost cannot be shared out. */
create or replace function public.ledger_spend(b uuid, ye date) returns table (line_id uuid, heading text, schedule text, amount numeric, journals numeric)
language sql stable security definer set search_path = public as $$
  select (select bl.id from public.budget_lines bl where bl.id = public.budget_line_for(b, ye, t.h, t.s) and not coalesce(bl.reserve, false)), t.h, t.s, t.a, t.j
    from (select coalesce(l.heading, 'Other') h, l.schedule s, sum(l.amount) a, coalesce(sum(l.amount) filter (where e.src_type = 'journal'), 0) j
            from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
           where l.building_id = b and l.account = '5000' and l.fund = 'SC' and e.src_type <> 'close'
             and e.date <= ye and e.date > ye - 370 and public.year_end_for(b, e.date) = ye
           group by 1, 2) t where t.a <> 0 or t.j <> 0 $$;
revoke execute on function public.ledger_spend(uuid, date) from public, authenticated;

/* The year's figures from the ledger: each schedule, and each flat's balancing charge (positive) or credit (negative). */
create or replace function public.year_end_figures(b uuid, ye date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sch jsonb; fl jsonb;
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  with led as (select line_id, sum(amount) a from public.ledger_spend(b, ye) where line_id is not null group by 1),
  bl as (select l.schedule_id, l.budget, coalesce(l.reserve, false) reserve,
                case when coalesce(l.reserve, false) then l.budget else coalesce(l.brought, 0) + coalesce(led.a, 0) end spent
           from public.budget_lines l left join led on led.line_id = l.id where l.building_id = b and l.year_end = ye),
  s as (
    select sc.id, sc.no, sc.name, coalesce(sum(l.budget), 0) budget, coalesce(sum(l.budget) filter (where l.reserve), 0) reserve, coalesce(sum(l.spent), 0) actual
      from public.schedules sc left join bl l on (l.schedule_id = sc.id or (l.schedule_id is null and sc.no = (select min(z.no) from public.schedules z where z.building_id = b)))  -- lines with no schedule count in the first
     where sc.building_id = b group by sc.id, sc.no, sc.name),
  f as (
    select a.unit_id, s.no, s.name,
           case when not a.charged or a.method = 'Fixed' then 0
                when a.method = 'Equal' then round((s.actual - s.budget) / greatest((select count(*) from public.apportionments x where x.schedule_id = a.schedule_id and x.charged and x.method = 'Equal'), 1), 2)
                else round((s.actual - s.budget) * a.pct / 100, 2) end amount
      from public.apportionments a join s on s.id = a.schedule_id),
  q as (
    select jsonb_build_object('unit_id', u.id, 'unit', u.unit, 'code', u.unit_code, 'leaseholder', u.leaseholder, 'use', u.use,
             'lines', coalesce(jsonb_agg(jsonb_build_object('no', f.no, 'name', f.name, 'amount', f.amount) order by f.no) filter (where f.amount <> 0), '[]'),
             'amount', coalesce(sum(f.amount), 0)) x
      from public.units u join f on f.unit_id = u.id where u.building_id = b
     group by u.id, u.unit, u.unit_code, u.leaseholder, u.use having coalesce(sum(f.amount), 0) <> 0)
  select (select coalesce(jsonb_agg(jsonb_build_object('no', s.no, 'name', s.name, 'budget', s.budget, 'reserve', s.reserve, 'actual', s.actual, 'variance', s.actual - s.budget) order by s.no), '[]') from s),
         (select coalesce(jsonb_agg(q.x order by q.x->>'code', q.x->>'unit'), '[]') from q)
    into sch, fl;
  return jsonb_build_object('year_end', ye, 'schedules', sch, 'flats', fl);
end $$;
grant execute on function public.year_end_figures(uuid, date) to authenticated;

/* Whether the year's accounts can be relied on. problems stop certifying and balancing; notes are for the accountant to weigh. */
create or replace function public.year_end_check(b uuid, ye date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p text[] := '{}'; n text[] := '{}'; c jsonb; x record; led numeric; jr numeric; br numeric; tab numeric; v numeric; k int; m text := 'FM£999,999,990.00';
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  c := public.ledger_check(b);
  if exists (select 1 from jsonb_array_elements(c->'funds') f where (f->>'debits')::numeric <> (f->>'credits')::numeric) then p := p || 'A fund in the ledger does not balance.'::text; end if;
  if (c->>'bank_ledger')::numeric <> (c->>'bank_platform')::numeric then
    p := p || format('The ledger''s bank balance (%s) differs from the client account (%s).', to_char((c->>'bank_ledger')::numeric, m), to_char((c->>'bank_platform')::numeric, m)); end if;
  if (c->>'units_out')::int > 0 then p := p || format('%s flat balance%s differ from the ledger. Use Bring the ledger into line first.', c->>'units_out', case when (c->>'units_out')::int = 1 then '' else 's' end); end if;
  for x in select heading, sum(amount) a from public.ledger_spend(b, ye) where line_id is null group by 1 having sum(amount) <> 0 loop
    p := p || format('%s was spent on "%s", which has no budget line this year, so it cannot be shared between the flats. Move it to a heading in the budget with a journal.', to_char(x.a, m), x.heading);
  end loop;
  select coalesce(sum(amount) filter (where line_id is not null), 0), coalesce(sum(journals), 0) into led, jr from public.ledger_spend(b, ye);
  select coalesce(sum(brought), 0), coalesce(sum(actual), 0) into br, tab from public.budget_lines where building_id = b and year_end = ye and not coalesce(reserve, false);
  if br <> 0 then n := n || format('%s of the spend was brought over or typed in with an accounts upload, so it has no invoice on the platform. Check it against the earlier records.', to_char(br, m)); end if;
  if tab <> br + led then n := n || format('The Accounts tab shows %s and the ledger %s. The ledger is used, and the Accounts tab is brought into line when the accounts are certified.', to_char(tab, m), to_char(br + led, m)); end if;
  select count(*), coalesce(sum(amount), 0) into k, v from public.invoices where building_id = b and status = 'Awaiting approval' and public.year_end_for(b, date) = ye;
  if k > 0 then n := n || format('%s invoice%s dated in the year (%s) still wait for approval and are not counted.', k, case when k = 1 then '' else 's' end, to_char(v, m)); end if;
  select count(*), coalesce(sum(amount), 0) into k, v from public.bank_tx where building_id = b and status in ('Needs review', 'Suggested') and date <= ye;
  if k > 0 then n := n || format('%s bank line%s up to the year end still need review.', k, case when k = 1 then '' else 's' end); end if;
  select coalesce(sum(l.amount), 0) into v from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
   where l.building_id = b and l.account = '5900' and l.fund = 'SC' and e.src_type <> 'close' and e.date <= ye and e.date > ye - 370 and public.year_end_for(b, e.date) = ye;
  if v <> 0 then n := n || format('Bank charges of %s are not in the flats'' share. To include them, journal them to a budget heading.', to_char(v, m)); end if;
  return jsonb_build_object('problems', to_jsonb(p), 'notes', to_jsonb(n), 'brought', br, 'invoices', led - jr, 'journals', jr, 'total', br + led);
end $$;
revoke all on function public.year_end_check(uuid, date) from public, anon;
grant execute on function public.year_end_check(uuid, date) to authenticated;

create or replace function public.year_end_ok(b uuid, ye date) returns void language plpgsql stable security definer set search_path = public as $$
declare c jsonb := public.year_end_check(b, ye);
begin
  if jsonb_array_length(c->'problems') > 0 then raise exception 'The accounts do not agree with the ledger yet. %', c->'problems'->>0; end if;
end $$;
revoke execute on function public.year_end_ok(uuid, date) from public, authenticated;

create or replace function public.certify_year_end(b uuid, ye date, accountant text, certified date) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid; f jsonb;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can record certified accounts.'; end if;
  if ye >= current_date then raise exception 'That service charge year has not ended yet.'; end if;
  if coalesce(trim(accountant), '') = '' then raise exception 'Enter who certified the accounts.'; end if;
  if certified is null or certified > current_date then raise exception 'Enter the date the accounts were certified.'; end if;
  if exists (select 1 from public.year_end_accounts where building_id = b and year_end = ye and status = 'Balancing issued') then
    raise exception 'Balancing charges for that year are already issued.'; end if;
  perform public.year_end_ok(b, ye);
  -- the Accounts tab shows the same spend as the certified figures
  perform set_config('jfm.spend', 'on', true);
  with led as (select line_id, sum(amount) a from public.ledger_spend(b, ye) where line_id is not null group by 1),
       w as (select l.id, coalesce(l.brought, 0) + coalesce(led.a, 0) v from public.budget_lines l left join led on led.line_id = l.id
              where l.building_id = b and l.year_end = ye and not coalesce(l.reserve, false))
  update public.budget_lines l set actual = w.v from w where w.id = l.id and l.actual <> w.v;
  perform set_config('jfm.spend', '', true);
  select org_id into o from public.buildings where id = b;
  f := public.year_end_figures(b, ye);
  insert into public.year_end_accounts (org_id, building_id, year_end, accountant, certified_on, figures)
  values (o, b, ye, left(trim(accountant), 160), certified, f)
  on conflict (building_id, year_end) do update set accountant = excluded.accountant, certified_on = excluded.certified_on, figures = excluded.figures,
    certified_by = auth.uid(), certified_at = now();
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'year_end_accounts', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Accounts for the year to %s certified by %s on %s', to_char(ye, 'FMDD FMMonth YYYY'), trim(accountant), to_char(certified, 'FMDD FMMonth YYYY'))));
end $$;
grant execute on function public.certify_year_end(uuid, date, text, date) to authenticated;

/* Balancing is refused if the ledger has a problem, or if any schedule or flat has moved since the accounts were certified. */
do $$ declare f text := pg_get_functiondef('public.issue_balancing(uuid,date,date,date)'::regprocedure); g text;
begin
  if f like '%year_end_ok%' then return; end if;
  g := replace(f, 'if due < issued then', 'perform public.year_end_ok(b, ye);
  if exists (with c as (select public.year_end_figures(b, ye) now_),
       a as (select ''f'' || (z->>''unit_id'') k, (z->>''amount'')::numeric v from jsonb_array_elements(y.figures->''flats'') z union all select ''s'' || (z->>''no''), (z->>''actual'')::numeric from jsonb_array_elements(y.figures->''schedules'') z),
       n as (select ''f'' || (z->>''unit_id'') k, (z->>''amount'')::numeric v from c, jsonb_array_elements(c.now_->''flats'') z union all select ''s'' || (z->>''no''), (z->>''actual'')::numeric from c, jsonb_array_elements(c.now_->''schedules'') z)
       select 1 from a full join n using (k) where a.v is distinct from n.v) then
    raise exception ''The figures have changed since the accounts were certified. Have the accountant check them, then record the certified accounts again.''; end if;
  if due < issued then');
  if g = f then raise exception 'issue_balancing is not the version expected. Nothing was changed.'; end if;
  execute g;
end $$;

-- Journals, accruals and prepayments --------------------------------------------------------------------------------
do $$ declare f text; g text; s text;
begin
  foreach s in array array['public.ledger_close_year(uuid,date)', 'public.ledger_align(uuid)'] loop
    f := pg_get_functiondef(s::regprocedure); if f like '%is_finance_lead%' then continue; end if;
    g := replace(replace(f, 'public.my_role() in (''ceo'', ''senior'', ''admin'')', 'public.is_finance_lead()'), 'Only the CEO, a senior manager or a master admin', 'Only the accountant, the CEO, a senior manager or a master admin');
    if g not like '%is_finance_lead%' then raise exception '% is not the version expected. Nothing was changed.', s; end if;
    execute g;
  end loop;
end $$;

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

commit;
