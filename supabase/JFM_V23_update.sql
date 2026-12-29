-- JFM V23 update: run once in Supabase (SQL Editor, New query, paste, Run). For a database on V20.4 or later.
-- It includes V20.10, V21, V21.1, V22 and V22.1, so the earlier files are not needed. Safe to run again, and safe if any of them was already run.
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
do $$ declare f text := pg_get_functiondef('public.ledger_close_year(uuid,date)'::regprocedure);
begin
  if f not like '%''5800''%' then execute replace(f, '''5000'',''5900''', '''5000'',''5800'',''5900'''); end if;
  if pg_get_functiondef('public.ledger_close_year(uuid,date)'::regprocedure) not like '%''5800''%' then raise exception 'ledger_close_year is not the version expected.'; end if;
end $$;

-- Credit notes, refunds and write offs -------------------------------------------------------------------------------
create table if not exists public.adjustments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id),
  ref text not null,
  kind text not null check (kind in ('Credit note', 'Refund', 'Write off')),
  demand_id uuid references public.demands (id),            -- credit notes: the demand being reduced
  amount numeric(12,2) not null check (amount > 0),
  reason text not null check (trim(reason) <> ''),
  status text not null default 'Awaiting approval' check (status in ('Awaiting approval', 'Approved', 'Rejected', 'Reversed')),
  raised_by uuid references public.profiles (id) default auth.uid(),
  raised_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  decided_reason text,
  posted_on date,
  reversed_by uuid references public.profiles (id),
  reversed_at timestamptz,
  reversed_reason text,
  unique (org_id, ref)
);
create index if not exists adjustments_building on public.adjustments (building_id, raised_at desc);
alter table public.adjustments enable row level security;
drop policy if exists adjustments_read on public.adjustments;
create policy adjustments_read on public.adjustments for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id))
  or (public.my_role()::text = 'leaseholder' and status = 'Approved' and unit_id = (select unit_id from public.profiles where id = auth.uid())));
grant select on public.adjustments to authenticated;   -- written only by the functions below

create or replace function public.next_ref(prefix text, o uuid, tbl text) returns text language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext('ref:' || prefix || o::text));
  execute format('select coalesce(max(substring(ref from ''[0-9]+$'')::int), 1000) + 1 from public.%I where org_id = $1 and ref like $2', tbl) into n using o, prefix || '%';
  return prefix || n;
end $$;
revoke execute on function public.next_ref(text, uuid, text) from public, anon, authenticated;

/* What an adjustment may be for: a credit note no more than its demand, a refund no more than the flat's credit, a
   write off no more than its debt. Checked when raised and again when approved. */
create or replace function public.adjust_ok(k text, u uuid, dem uuid, amt numeric, me uuid) returns void language plpgsql stable security definer set search_path = public as $$
declare bal numeric; d public.demands; used numeric; m text := 'FM£999,999,990.00';
begin
  select balance into bal from public.units where id = u;
  if k = 'Credit note' then
    select * into d from public.demands where id = dem and unit_id = u;
    if d.id is null or d.status <> 'Issued' or d.amount <= 0 then raise exception 'Choose the demand the credit note is for.'; end if;
    select coalesce(sum(amount), 0) into used from public.adjustments where demand_id = dem and status = 'Approved' and id is distinct from me;
    if amt >= d.amount and used = 0 then raise exception 'That is the whole demand. Cancel the demand instead.'; end if;
    if amt > d.amount - used then raise exception 'Demand % is %, with % already credited. The credit note is too much.', d.ref, to_char(d.amount, m), to_char(used, m); end if;
  elsif k = 'Refund' then
    if bal >= 0 or amt > -bal then raise exception 'This flat is % in credit. A refund cannot be more than that.', to_char(greatest(-bal, 0), m); end if;
  elsif bal <= 0 or amt > bal then raise exception 'This flat owes %. A write off cannot be more than that.', to_char(greatest(bal, 0), m); end if;
end $$;
revoke execute on function public.adjust_ok(text, uuid, uuid, numeric, uuid) from public, anon, authenticated;

create or replace function public.adjust_raise(u uuid, kind text, amt numeric, why text, dem uuid default null) returns text language plpgsql security definer set search_path = public as $$
declare un public.units; r text; p text; x record;
begin
  select * into un from public.units where id = u;
  if un.id is null or not public.can_edit_building(un.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if kind not in ('Credit note', 'Refund', 'Write off') then raise exception 'Choose a credit note, a refund or a write off.'; end if;
  amt := round(coalesce(amt, 0), 2); if amt <= 0 then raise exception 'Enter an amount above £0.'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'Say why. The approver and the auditor read this.'; end if;
  perform public.adjust_ok(kind, u, dem, amt, null);
  p := case kind when 'Credit note' then 'CN' when 'Refund' then 'RF' else 'WO' end;
  r := public.next_ref(p, un.org_id, 'adjustments');
  insert into public.adjustments (org_id, building_id, unit_id, ref, kind, demand_id, amount, reason) values (un.org_id, un.building_id, u, r, kind, case when kind = 'Credit note' then dem end, amt, left(trim(why), 500));
  for x in select id from public.profiles where org_id = un.org_id and id <> auth.uid() and (role::text in ('ceo') or finance = 'accountant') loop
    insert into public.notifications (org_id, to_id, body, link) values (un.org_id, x.id, format('%s %s of %s for flat %s needs your approval.', kind, r, to_char(amt, 'FM£999,999,990.00'), un.unit), '/buildings/' || un.building_id || '?tab=accounts');
  end loop;
  return r;
end $$;
grant execute on function public.adjust_raise(uuid, text, numeric, text, uuid) to authenticated;

/* The double entry for an approved adjustment, kept to the funds the flat's debt or credit is in. */
create or replace function public.ledger_sync_adjust(a uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.adjustments; un text; ln jsonb; d public.demands; rest numeric; f record; part numeric;
begin
  select * into r from public.adjustments where id = a; if r.id is null then return; end if;
  if r.status not in ('Approved', 'Reversed') then return; end if;
  select coalesce(unit_code, unit) into un from public.units where id = r.unit_id;
  if r.status = 'Approved' and not exists (select 1 from public.ledger_entries where src_type = 'adjust' and src_id = a) then
    if r.kind = 'Credit note' then
      select * into d from public.demands where id = r.demand_id; ln := '[]'; rest := r.amount;
      -- the same income accounts and funds the demand used, in the same proportions; pennies go to the largest
      for f in select n.account, n.fund, -n.amount amt, row_number() over (order by -n.amount) k, count(*) over () c from public.ledger_net('demand', r.demand_id) n where n.account <> '1100' order by -n.amount loop
        part := case when f.k = f.c then rest else round(r.amount * f.amt / d.amount, 2) end; rest := rest - part;
        ln := ln || jsonb_build_array(jsonb_build_object('account', f.account, 'fund', f.fund, 'amount', part), jsonb_build_object('account', '1100', 'fund', f.fund, 'unit_id', r.unit_id, 'amount', -part));
      end loop;
      if ln = '[]' then raise exception 'Demand % is not in the ledger. Bring the ledger into line first.', d.ref; end if;
    elsif r.kind = 'Write off' then ln := public.ledger_pair('5800', '1100', public.ledger_alloc(r.unit_id, r.amount), null, r.unit_id);
    else
      ln := '[]'; rest := r.amount;   -- a refund comes out of the funds the credit is in
      for f in select l.fund, -sum(l.amount) cr from public.ledger_lines l where l.account = '1100' and l.unit_id = r.unit_id group by 1 having sum(l.amount) < 0 order by array_position(array['SC','RF','GR'], l.fund) loop
        part := least(rest, f.cr); rest := rest - part; if part > 0 then ln := ln || public.ledger_pair('1100', '1060', jsonb_build_object(f.fund, part), r.unit_id, null); end if;
      end loop;
      if rest > 0 then ln := ln || public.ledger_pair('1100', '1060', jsonb_build_object('SC', rest), r.unit_id, null); end if;
    end if;
  end if;
  perform public.ledger_set(r.building_id, r.posted_on, format('%s %s, %s: %s', r.kind, r.ref, un, r.reason), 'adjust', a, case when r.status = 'Approved' then 'approved' end, ln);
end $$;
revoke execute on function public.ledger_sync_adjust(uuid) from public, anon, authenticated;

create or replace function public.adjust_decide(a uuid, yes boolean, why text default null) returns void language plpgsql security definer set search_path = public as $$
declare r public.adjustments; un public.units;
begin
  select * into r from public.adjustments where id = a for update;
  if r.id is null or not public.can_edit_building(r.building_id) or not public.is_finance_lead() then raise exception 'Only the accountant, the CEO, a senior manager or a master admin can decide this.'; end if;
  if r.status <> 'Awaiting approval' then raise exception 'This was already decided.'; end if;
  if r.raised_by = auth.uid() then raise exception 'A different person must decide this: you raised it.'; end if;
  if r.amount > public.approval_limit() and not public.is_top() then raise exception 'Over £5,000 goes to the CEO or a senior manager.'; end if;
  if not yes then
    if coalesce(trim(why), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    update public.adjustments set status = 'Rejected', decided_by = auth.uid(), decided_at = now(), decided_reason = left(trim(why), 300) where id = a;
  else
    select * into un from public.units where id = r.unit_id for update;
    perform public.adjust_ok(r.kind, r.unit_id, r.demand_id, r.amount, a);
    update public.adjustments set status = 'Approved', decided_by = auth.uid(), decided_at = now(), decided_reason = nullif(left(trim(coalesce(why, '')), 300), ''), posted_on = current_date where id = a;
    perform public.ledger_sync_adjust(a);
    update public.units set balance = balance + case when r.kind = 'Refund' then r.amount else -r.amount end where id = r.unit_id;
    if r.kind = 'Credit note' then
      insert into public.notifications (org_id, to_id, body) select r.org_id, p.id, format('A credit of %s was added to your account: %s', to_char(r.amount, 'FM£999,999,990.00'), r.reason) from public.profiles p where p.unit_id = r.unit_id and p.role::text = 'leaseholder'; end if;
  end if;
  insert into public.notifications (org_id, to_id, body, link) values (r.org_id, r.raised_by, format('%s %s was %s%s', r.kind, r.ref, case when yes then 'approved.' else 'rejected: ' end, case when yes then '' else trim(why) end), '/buildings/' || r.building_id || '?tab=accounts');
end $$;
grant execute on function public.adjust_decide(uuid, boolean, text) to authenticated;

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

-- JFM V22.1: the forms in the Service and Administration Charges (England) Regulations 2026 (SI 2026/1190).
-- What staff type into them, and the future demand notices given. The wording of the forms is in the app. Safe to run again.

/* One row per form and period: setup, budget categories, budget notes, annual report, statement of account, administration charges. */
create table if not exists public.building_forms (
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  kind text not null check (kind in ('setup', 'categories', 'budget', 'annual', 'statement', 'admin')),
  key text not null default '',
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (building_id, kind, key)
);
alter table public.building_forms enable row level security;
drop policy if exists building_forms_read on public.building_forms;
create policy building_forms_read on public.building_forms for select to authenticated using (public.can_see_building(building_id)
  and (public.is_staff() or (public.my_role()::text = 'leaseholder' and kind in ('setup', 'categories', 'budget', 'admin'))));
grant select on public.building_forms to authenticated;

create or replace function public.save_building_form(b uuid, k text, ky text, d jsonb) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; nm text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change its forms.'; end if;
  if jsonb_typeof(coalesce(d, 'null')) <> 'object' then raise exception 'Nothing to save.'; end if;
  if length(d::text) > 200000 then raise exception 'That is too much text for one form.'; end if;
  nm := case k when 'setup' then 'Landlord type' when 'categories' then 'Budget categories' when 'budget' then 'Budget notes' when 'annual' then 'Annual report' when 'statement' then 'Statement of account' when 'admin' then 'Administration charge schedule' end;
  if nm is null then raise exception 'Unknown form.'; end if;
  select org_id into o from public.buildings where id = b;
  insert into public.building_forms (org_id, building_id, kind, key, data, updated_by) values (o, b, k, coalesce(ky, ''), d, auth.uid())
  on conflict (building_id, kind, key) do update set data = excluded.data, updated_by = auth.uid(), updated_at = now();
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'building_forms', b, 'update', auth.uid(), null, jsonb_build_object('summary', nm || ' saved' || case when coalesce(ky, '') ~ '^\d{4}-\d{2}-\d{2}$' then ', year to ' || to_char(ky::date, 'FMDD FMMonth YYYY') else '' end));
end $$;
grant execute on function public.save_building_form(uuid, text, text, jsonb) to authenticated;

/* Future demand notices (section 20B). Kept for good: each flat's estimated share is fixed when the notice is given. */
create table if not exists public.future_notices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  ref text not null,
  original_id uuid references public.future_notices (id),   -- set on a revised notice
  issued_on date not null,
  items jsonb not null,     -- original: [{item, cost, incurred, schedule_id, expected}]; revised: [{n, item, was, expected}]
  shares jsonb not null default '{}'::jsonb,   -- {unit_id: [amount for each item]}
  reason text not null,
  extra text,
  status text not null default 'Given' check (status in ('Given', 'Void')),
  void_reason text,
  given_by uuid references public.profiles (id) default auth.uid(),
  given_at timestamptz not null default now(),
  unique (org_id, ref)
);
create index if not exists future_notices_building on public.future_notices (building_id, issued_on desc);
alter table public.future_notices enable row level security;
drop policy if exists future_notices_read on public.future_notices;
create policy future_notices_read on public.future_notices for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
grant select on public.future_notices to authenticated;

/* Each home's estimated contribution to a cost: its percentage of the schedule, or an equal share where that is how the
   schedule is charged or there are no schedules. Homes on a fixed charge, and commercial units, are left out. */
create or replace function public.future_shares(b uuid, sch uuid, cost numeric) returns table (unit_id uuid, amount numeric) language plpgsql stable security definer set search_path = public as $$
declare n int;
begin
  if sch is null then
    select count(*) into n from public.units where building_id = b and coalesce(use, 'Residential') = 'Residential';
    return query select u.id, round(cost / greatest(n, 1), 2) from public.units u where u.building_id = b and coalesce(u.use, 'Residential') = 'Residential';
  else
    select count(*) into n from public.apportionments a where a.schedule_id = sch and coalesce(a.charged, true) and a.method = 'Equal';
    return query select a.unit_id, case when a.method = 'Equal' then round(cost / greatest(n, 1), 2) else round(cost * a.pct / 100, 2) end
      from public.apportionments a join public.units u on u.id = a.unit_id
      where a.schedule_id = sch and a.building_id = b and coalesce(a.charged, true) and coalesce(a.method, 'Percentage') <> 'Fixed' and coalesce(u.use, 'Residential') = 'Residential';
  end if;
end $$;
revoke execute on function public.future_shares(uuid, uuid, numeric) from public, anon, authenticated;

create or replace function public.future_shares_preview(b uuid, items jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_staff() and public.can_see_building(b)) then return '{}'; end if;
  return coalesce((select jsonb_object_agg(q.unit_id, q.a) from (
    select u.id unit_id, jsonb_agg(coalesce(s.amount, 0) order by x.n) a
      from public.units u cross join jsonb_array_elements(items) with ordinality x(i, n)
      left join lateral (select f.amount from public.future_shares(b, nullif(x.i->>'schedule_id', '')::uuid, coalesce(nullif(x.i->>'cost', '')::numeric, 0)) f where f.unit_id = u.id) s on true
     where u.building_id = b and coalesce(u.use, 'Residential') = 'Residential' group by u.id having sum(coalesce(s.amount, 0)) > 0) q), '{}');
end $$;
grant execute on function public.future_shares_preview(uuid, jsonb) to authenticated;

/* The rules, with the day passed in so they can be tested. */
create or replace function public.future_notice_put(b uuid, items jsonb, why text, extra text, issued date, orig uuid, tod date) returns text language plpgsql security definer set search_path = public as $$
declare bl public.buildings; r text; x jsonb; o public.future_notices; cur date; out_ jsonb := '[]'; sh jsonb := '{}'; n int; k int := 0;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can give notices.'; end if;
  select * into bl from public.buildings where id = b;
  if issued < date '2027-04-01' then raise exception 'This form starts on 1 April 2027. Until then, download the preview only.'; end if;
  if issued > tod then raise exception 'The date of issue cannot be in the future.'; end if;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then raise exception 'Add the landlord''s name and address for this building first.'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'Give the reason. The form requires it.'; end if;
  if jsonb_array_length(coalesce(items, '[]')) = 0 then raise exception 'Add at least one cost.'; end if;
  if orig is null then
    for x in select * from jsonb_array_elements(items) loop
      if coalesce(trim(x->>'item'), '') = '' then raise exception 'Say what each cost is for.'; end if;
      if coalesce(nullif(x->>'cost', '')::numeric, 0) <= 0 then raise exception 'Enter the estimated cost of "%".', x->>'item'; end if;
      if nullif(x->>'incurred', '') is null or (x->>'incurred')::date > issued then raise exception 'Enter when "%" was incurred: on or before the notice.', x->>'item'; end if;
      if nullif(x->>'expected', '') is null or (x->>'expected')::date <= issued then raise exception 'The expected demand date for "%" must be after the notice.', x->>'item'; end if;
      if nullif(x->>'schedule_id', '') is not null and not exists (select 1 from public.schedules where id = (x->>'schedule_id')::uuid and building_id = b) then raise exception 'That schedule is not in this building.'; end if;
      out_ := out_ || jsonb_build_array(jsonb_build_object('item', left(trim(x->>'item'), 200), 'cost', round((x->>'cost')::numeric, 2), 'incurred', x->>'incurred', 'schedule_id', nullif(x->>'schedule_id', ''), 'expected', x->>'expected'));
    end loop;
    sh := public.future_shares_preview(b, out_);
    if sh = '{}' then raise exception 'No home pays towards these costs, so there is nobody to notify.'; end if;
  else
    select * into o from public.future_notices where id = orig and building_id = b and original_id is null for update;
    if o.id is null or o.status <> 'Given' then raise exception 'Choose the original notice.'; end if;
    for x in select * from jsonb_array_elements(items) loop
      n := (x->>'n')::int;
      if n is null or o.items->n is null then raise exception 'That cost is not on the original notice.'; end if;
      select coalesce((select (z->>'expected')::date from public.future_notices v, jsonb_array_elements(v.items) z where v.original_id = orig and v.status = 'Given' and (z->>'n')::int = n order by v.given_at desc limit 1), (o.items->n->>'expected')::date) into cur;
      if issued > cur then raise exception 'The expected date for "%" was %. A revised notice had to be given on or before it.', o.items->n->>'item', to_char(cur, 'FMDD FMMonth YYYY'); end if;
      if nullif(x->>'expected', '') is null or (x->>'expected')::date <= cur then raise exception 'The new date for "%" must be later than %.', o.items->n->>'item', to_char(cur, 'FMDD FMMonth YYYY'); end if;
      out_ := out_ || jsonb_build_array(jsonb_build_object('n', n, 'item', o.items->n->>'item', 'was', cur, 'expected', x->>'expected')); k := k + 1;
    end loop;
    sh := o.shares;
  end if;
  r := public.next_ref('FD', bl.org_id, 'future_notices');
  insert into public.future_notices (org_id, building_id, ref, original_id, issued_on, items, shares, reason, extra) values (bl.org_id, b, r, orig, issued, out_, sh, left(trim(why), 2000), nullif(left(trim(coalesce(extra, '')), 2000), ''));
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (bl.org_id, b, 'future_notices', b, 'insert', auth.uid(), null, jsonb_build_object('summary', format('%s %s given, %s cost%s', case when orig is null then 'Future demand notice' else 'Revised future demand notice' end, r, jsonb_array_length(out_), case when jsonb_array_length(out_) = 1 then '' else 's' end)));
  return r;
end $$;
revoke execute on function public.future_notice_put(uuid, jsonb, text, text, date, uuid, date) from public, anon, authenticated;
create or replace function public.future_notice_give(b uuid, items jsonb, why text, extra text, issued date, orig uuid default null) returns text language sql security definer set search_path = public as $$
  select public.future_notice_put(b, items, why, extra, issued, orig, current_date) $$;
grant execute on function public.future_notice_give(uuid, jsonb, text, text, date, uuid) to authenticated;

/* A notice recorded by mistake and never sent. It stays on record. */
create or replace function public.future_notice_void(id_ uuid, why text) returns void language plpgsql security definer set search_path = public as $$
declare r public.future_notices;
begin
  select * into r from public.future_notices where id = id_ for update;
  if r.id is null or not public.can_edit_building(r.building_id) then raise exception 'Only staff on this building can do this.'; end if;
  if r.status <> 'Given' then raise exception 'That notice is already void.'; end if;
  if coalesce(trim(why), '') = '' then raise exception 'Say why it was never sent.'; end if;
  if exists (select 1 from public.future_notices where original_id = id_ and status = 'Given') then raise exception 'A revised notice was given for this one.'; end if;
  update public.future_notices set status = 'Void', void_reason = left(trim(why), 300) where id = id_;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (r.org_id, r.building_id, 'future_notices', r.building_id, 'update', auth.uid(), null, jsonb_build_object('summary', format('Future demand notice %s marked void: %s', r.ref, trim(why))));
end $$;
grant execute on function public.future_notice_void(uuid, text) to authenticated;

-- An auditor may read both tables and write to neither.
do $$ declare t text; begin
  foreach t in array array['building_forms', 'future_notices'] loop
    execute format('drop policy if exists auditor_closed on public.%I', t);
    execute format('drop trigger if exists auditor_no_write on public.%I', t);
    execute format('create trigger auditor_no_write before insert or update or delete on public.%I for each statement execute function public.auditor_no_write()', t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t); end if;
  end loop;
end $$;

/* Urgent alerts. A future demand notice whose date is close goes to the CEO and the building's manager at 60 days and at
   14 days. From 1 September 2027 the CEO is told, once a week, how many buildings are not set up for November. */
create or replace function public.forms_remind(o uuid, day date) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r record; p record; m text; cnt int; b1 uuid;
begin
  for r in
    select f.building_id, f.ref, bl.name, bl.lead_id, i.x->>'item' item,
      coalesce((select (z.y->>'expected')::date from public.future_notices v, jsonb_array_elements(v.items) z(y)
                where v.original_id = f.id and v.status = 'Given' and (z.y->>'n')::int = i.k - 1 order by v.given_at desc limit 1), (i.x->>'expected')::date) due
    from public.future_notices f join public.buildings bl on bl.id = f.building_id, jsonb_array_elements(f.items) with ordinality i(x, k)
    where f.org_id = o and f.original_id is null and f.status = 'Given'
  loop
    continue when r.due < day or r.due > day + 60;
    m := format('%s, %s: demand "%s" by %s, or give a revised notice by then. After that date it cannot be recovered. Ignore this if it has been demanded.%s',
      r.ref, r.name, left(r.item, 80), to_char(r.due, 'FMDD FMMonth YYYY'), case when r.due <= day + 14 then ' Under 15 days left.' else '' end);
    for p in select id from public.profiles where org_id = o and coalesce(active, true) and (role = 'ceo' or id = r.lead_id) loop
      if not exists (select 1 from public.notifications x where x.to_id = p.id and x.body = m) then
        insert into public.notifications (org_id, to_id, body, urgent, link) values (o, p.id, m, true, '/buildings/' || r.building_id || '?tab=accounts&spot=forms'); n := n + 1;
      end if;
    end loop;
  end loop;
  if day >= date '2027-09-01' then
    select count(*), (array_agg(bl.id order by bl.name))[1] into cnt, b1 from public.buildings bl
    where bl.org_id = o and exists (select 1 from public.units u where u.building_id = bl.id and coalesce(u.use, 'Residential') = 'Residential')
      and (select count(distinct f.kind) from public.building_forms f where f.building_id = bl.id and f.kind in ('setup', 'categories', 'admin')) < 3
      and not exists (select 1 from public.building_forms f where f.building_id = bl.id and f.kind = 'setup' and f.data->>'type' = 'Social landlord');
    if cnt > 0 then
      m := format('%s building%s still need%s setting up for the service charge forms the law requires from 1 November 2027: landlord, budget categories and administration charges.', cnt, case when cnt = 1 then '' else 's' end, case when cnt = 1 then 's' else '' end);
      for p in select id from public.profiles where org_id = o and coalesce(active, true) and role = 'ceo' loop
        if not exists (select 1 from public.notifications x where x.to_id = p.id and x.body like '%setting up for the service charge forms%' and (x.read_at is null or x.created_at > now() - interval '7 days')) then
          insert into public.notifications (org_id, to_id, body, urgent, link) values (o, p.id, m, true, '/buildings/' || b1 || '?tab=accounts&spot=forms'); n := n + 1;
        end if;
      end loop;
    end if;
  end if;
  return n;
end $$;
revoke execute on function public.forms_remind(uuid, date) from public, anon, authenticated;

create or replace function public.setup_check() returns int language plpgsql security definer set search_path = public as $$
declare o uuid; n int := 0; p record; msg constant text := 'Action needed before any demand can be issued: enter the Summary of tenants'' rights and obligations. Tap to do it now.';
begin
  if not public.is_staff() then return 0; end if;
  select org_id into o from public.profiles where id = auth.uid();
  n := public.forms_remind(o, current_date);
  if coalesce(trim((select demand_summary from public.organisations where id = o)), '') <> '' then return n; end if;
  for p in select id from public.profiles where org_id = o and role = 'ceo' and coalesce(active, true) loop
    if not exists (select 1 from public.notifications x where x.to_id = p.id and x.link = '/settings?sec=demands' and x.read_at is null) then
      insert into public.notifications (org_id, to_id, body, urgent, link) values (o, p.id, msg, true, '/settings?sec=demands'); n := n + 1;
    end if;
  end loop;
  return n;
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

-- V23: one set up for every company. Company details, the approval limit and the letterhead are settings, not code; buildings,
-- flats and their figures come in from one workbook; the platform works out from the data what is still missing. Safe to run again.
alter table public.organisations add column if not exists settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object');

-- The first company keeps what was in the code until now.
update public.organisations set settings = jsonb_build_object('short', 'JFM', 'trading', 'JFM Block Management', 'legal', 'JFM Block Management Ltd', 'number', '16012074',
  'address', E'Middlesex House\n130 College Road\nHarrow\nHA1 1BQ', 'tel', '0203 865 7789', 'email', 'info@jfm-management.co.uk', 'web', 'www.jfm-management.co.uk',
  'invoices', 'invoices@jfm-management.co.uk', 'ref', 'JFM', 'limit', 5000, 'logo', 'jfm-logo.jpg')
where name = 'JFM Management' and settings = '{}'::jsonb;

/* What everyone signed in may know about the company: it is printed on their letters. */
create or replace function public.company_info() returns jsonb language sql stable security definer set search_path = public as $$
  select settings || jsonb_build_object('name', name) from public.organisations where id = public.my_org() $$;
grant execute on function public.company_info() to authenticated;

create or replace function public.company_save(d jsonb) returns void language plpgsql security definer set search_path = public as $$
declare o uuid := public.my_org(); k text; s jsonb; lim numeric; was jsonb; ch text;
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can change the company details.'; end if;
  for k in select jsonb_object_keys(d) loop
    if k not in ('short', 'trading', 'legal', 'number', 'address', 'tel', 'email', 'web', 'invoices', 'ref', 'limit', 'logo') then raise exception 'Unknown detail: %', k; end if;
  end loop;
  select settings into was from public.organisations where id = o for update; s := was || d;
  foreach k in array array['short', 'trading', 'legal', 'address', 'email'] loop
    if coalesce(trim(s->>k), '') = '' then raise exception 'Fill in the %.', case k when 'short' then 'short name' when 'trading' then 'trading name' when 'legal' then 'legal name' else k end; end if;
  end loop;
  if length(s->>'short') > 20 then raise exception 'The short name can be up to 20 letters.'; end if;
  if coalesce(s->>'ref', '') !~ '^[A-Z0-9]{2,6}$' then raise exception 'The payment reference must start with 2 to 6 capital letters or numbers.'; end if;
  begin lim := (s->>'limit')::numeric; exception when others then lim := null; end;
  if lim is null or lim < 0 or lim > 1000000 then raise exception 'Enter the approval limit in pounds.'; end if;
  if length(coalesce(s->>'logo', '')) > 400000 then raise exception 'The logo is too large. Use one under 300 KB.'; end if;
  if coalesce(s->>'logo', '') !~ '^(|data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+|jfm-logo\.jpg)$' then raise exception 'The logo must be a PNG or JPG picture.'; end if;
  if s->>'ref' is distinct from was->>'ref' and was ? 'ref' and exists (select 1 from public.bank_tx where org_id = o and unit_id is not null) then
    raise exception 'Leaseholders already pay with the reference %, so it cannot change.', was->>'ref'; end if;
  update public.organisations set settings = s, name = s->>'trading' where id = o;
  select string_agg(x, ', ' order by x) into ch from jsonb_object_keys(d) x where d->x is distinct from was->x;
  if ch is not null then
    insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
    values (o, null, 'organisations', o, 'update', auth.uid(), null, jsonb_build_object('summary', 'Company details changed: ' || ch || case when d ? 'limit' and d->'limit' is distinct from was->'limit' then format('. Approval limit now £%s', to_char(lim, 'FM999,999,990')) else '' end));
  end if;
end $$;
grant execute on function public.company_save(jsonb) to authenticated;

/* The amount above which the CEO or a senior manager decides. Each company sets its own. */
create or replace function public.approval_limit() returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(settings->>'limit', '')::numeric from public.organisations where id = public.my_org()), 5000) $$;

/* Messages written with the first company's name go out with this company's own. */
create or replace function public.company_words() returns trigger language plpgsql security definer set search_path = public as $$
declare s text;
begin
  if new.body ~ '\mJFM\M' then
    select nullif(settings->>'short', '') into s from public.organisations where id = new.org_id;
    if s is null then select name into s from public.organisations where id = new.org_id; end if;
    if s <> 'JFM' then new.body := regexp_replace(new.body, '\mJFM\M', replace(s, '\', '\\'), 'g'); end if;
  end if;
  return new;
end $$;
drop trigger if exists aa_company_words on public.notifications;
create trigger aa_company_words before insert on public.notifications for each row execute function public.company_words();

/* Every building starts with the same compliance register. Dates are left empty, so each one shows until it is filled in. */
create or replace function public.standard_compliance() returns text[] language sql immutable as $$
  select array['Fire risk assessment','Fire door inspection','Fire alarm service','Emergency lighting test','Lift inspection (LOLER)','Electrical inspection (EICR)','Legionella risk assessment','Asbestos survey','Buildings insurance','Health and safety risk assessment'] $$;

/* Buildings and flats from the company's workbook. New ones are added. On ones already here only the blanks are filled in:
   nothing recorded is ever overwritten. Opening balances are taken for new flats and new bank accounts only, and go into the ledger. */
create or replace function public.setup_import(data jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid := public.my_org(); r jsonb; bid uuid; cid uuid; nb int := 0; nu int := 0; fb int := 0; fu int := 0; bl public.buildings; un public.units; mo int; det jsonb; touched uuid[] := '{}'; x uuid; bal numeric; isnew boolean; nr int := 0; lead uuid;
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can add buildings.'; end if;
  if jsonb_typeof(data->'buildings') is distinct from 'array' or jsonb_typeof(data->'flats') is distinct from 'array' then raise exception 'The workbook could not be read.'; end if;
  if jsonb_array_length(data->'buildings') > 500 or jsonb_array_length(data->'flats') > 20000 then raise exception 'Too many rows for one upload.'; end if;
  for r in select * from jsonb_array_elements(data->'buildings') loop
    if coalesce(trim(r->>'name'), '') = '' then raise exception 'Every building needs a name.'; end if;
    mo := nullif(r->>'ye_month', '')::int; if mo is not null and mo not between 1 and 12 then raise exception '%: the year end month must be 1 to 12.', r->>'name'; end if;
    cid := null;
    if coalesce(trim(r->>'client'), '') <> '' then
      select id into cid from public.clients where org_id = o and lower(name) = lower(trim(r->>'client')) limit 1;
      if cid is null then insert into public.clients (org_id, name, kind) values (o, trim(r->>'client'), nullif(trim(r->>'client_kind'), '')) returning id into cid; end if;
    end if;
    lead := null; if coalesce(trim(r->>'lead'), '') <> '' then
      select id into lead from public.profiles where org_id = o and coalesce(active, true) and role::text not in ('leaseholder', 'tenant', 'contractor') and coalesce(finance, '') <> 'auditor'
        and lower(trim(r->>'lead')) in (lower(full_name), lower(short_name), lower(coalesce(email, ''))) order by created_at limit 1;
      if lead is null then raise exception '%: no colleague called "%". Add them on the Team page first, or leave the manager empty.', r->>'name', r->>'lead'; end if; end if;
    select * into bl from public.buildings where org_id = o and lower(name) = lower(trim(r->>'name'));
    if bl.id is null then
      insert into public.buildings (org_id, client_id, name, address, units_count, lead_id, inbox_email, landlord_name, landlord_address, notices_address, site)
      values (o, cid, trim(r->>'name'), nullif(trim(r->>'address'), ''), 0, lead, nullif(trim(r->>'inbox'), ''), nullif(trim(r->>'landlord_name'), ''), nullif(trim(r->>'landlord_address'), ''), nullif(trim(r->>'notices_address'), ''),
              case when coalesce(trim(r->>'address'), '') = '' then '{}'::jsonb else jsonb_build_object('address', trim(r->>'address')) end) returning id into bid;
      if mo is not null then update public.buildings set ye_month = mo, year_end = to_char(make_date(2001, mo, 1) + interval '1 month - 1 day', 'FMDD FMMonth') where id = bid; end if;
      insert into public.compliance (org_id, building_id, item) select o, bid, i from unnest(public.standard_compliance()) i on conflict do nothing;
      nb := nb + 1;
    else
      bid := bl.id;
      update public.buildings set client_id = coalesce(client_id, cid), address = coalesce(nullif(trim(address), ''), nullif(trim(r->>'address'), '')), lead_id = coalesce(lead_id, lead), inbox_email = coalesce(nullif(trim(inbox_email), ''), nullif(trim(r->>'inbox'), '')),
        landlord_name = coalesce(nullif(trim(landlord_name), ''), nullif(trim(r->>'landlord_name'), '')), landlord_address = coalesce(nullif(trim(landlord_address), ''), nullif(trim(r->>'landlord_address'), '')), notices_address = coalesce(nullif(trim(notices_address), ''), nullif(trim(r->>'notices_address'), '')),
        site = case when coalesce(trim(site->>'address'), '') = '' and coalesce(trim(r->>'address'), '') <> '' then site || jsonb_build_object('address', trim(r->>'address')) else site end
      where id = bid; fb := fb + 1;
    end if;
    if coalesce(trim(r->>'account_no'), '') <> '' and not exists (select 1 from public.bank_accounts where building_id = bid) then
      insert into public.bank_accounts (building_id, org_id, bank, account_name, sort_code, account_no, opening_balance, opening_date)
      values (bid, o, nullif(trim(r->>'bank'), ''), nullif(trim(r->>'account_name'), ''), trim(r->>'sort_code'), trim(r->>'account_no'), round(coalesce(nullif(r->>'bank_balance', '')::numeric, 0), 2), current_date);
    end if;
    if r->>'social' in ('Social landlord', 'Not a social landlord') or r->>'hrb' in ('Yes', 'No') then
      insert into public.building_forms (org_id, building_id, kind, key, data, updated_by) values (o, bid, 'setup', '', jsonb_strip_nulls(jsonb_build_object('type', nullif(r->>'social', ''), 'hrb', nullif(r->>'hrb', ''))), auth.uid())
      on conflict (building_id, kind, key) do update set data = excluded.data || public.building_forms.data;
    end if;
    touched := touched || bid;
  end loop;
  for r in select * from jsonb_array_elements(data->'flats') loop
    if coalesce(trim(r->>'unit'), '') = '' then raise exception 'Every flat needs a number or name.'; end if;
    select id into bid from public.buildings where org_id = o and lower(name) = lower(trim(r->>'building'));
    if bid is null then raise exception 'Flat %: there is no building called "%".', r->>'unit', r->>'building'; end if;
    det := jsonb_strip_nulls(jsonb_build_object('lh_email', nullif(trim(r->>'lh_email'), ''), 'lh_phone', nullif(trim(r->>'lh_phone'), ''), 'lh_addr', nullif(trim(r->>'lh_addr'), ''), 't_email', nullif(trim(r->>'t_email'), ''), 't_phone', nullif(trim(r->>'t_phone'), '')));
    select * into un from public.units where building_id = bid and lower(unit) = lower(trim(r->>'unit')); isnew := un.id is null;
    if isnew then
      bal := round(coalesce(nullif(r->>'balance', '')::numeric, 0), 2);
      insert into public.units (org_id, building_id, unit, unit_code, use, leaseholder, tenant, balance, lease_start, lease_term, ground_rent, details)
      values (o, bid, trim(r->>'unit'), nullif(trim(r->>'unit_code'), ''), case when lower(coalesce(r->>'use', '')) like 'comm%' then 'Commercial' else 'Residential' end, nullif(trim(r->>'leaseholder'), ''), nullif(trim(r->>'tenant'), ''), bal,
              nullif(r->>'lease_start', '')::date, nullif(r->>'lease_term', '')::int, nullif(r->>'ground_rent', '')::numeric, det);
      nu := nu + 1; if bal <> 0 then nr := nr + 1; end if;
    else
      update public.units set leaseholder = coalesce(nullif(trim(leaseholder), ''), nullif(trim(r->>'leaseholder'), '')), tenant = coalesce(nullif(trim(tenant), ''), nullif(trim(r->>'tenant'), '')),
        lease_start = coalesce(lease_start, nullif(r->>'lease_start', '')::date), lease_term = coalesce(lease_term, nullif(r->>'lease_term', '')::int), ground_rent = coalesce(ground_rent, nullif(r->>'ground_rent', '')::numeric), details = det || details where id = un.id; fu := fu + 1;
    end if;
    if not bid = any(touched) then touched := touched || bid; end if;
  end loop;
  foreach x in array touched loop
    update public.buildings set units_count = (select count(*) from public.units where building_id = x) where id = x and units_count is distinct from (select count(*) from public.units where building_id = x);
    perform public.ledger_bring_in(x, 'Opening balance brought in');
  end loop;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, null, 'organisations', o, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Set up workbook: %s buildings and %s flats added, %s opening balances', nb, nu, nr)));
  return jsonb_build_object('buildings', nb, 'flats', nu, 'buildings_updated', fb, 'flats_updated', fu, 'balances', nr);
end $$;
grant execute on function public.setup_import(jsonb) to authenticated;

/* Copy the answers that are the same everywhere from one building to others: landlord type, budget categories and administration
   charges. Never the higher-risk answer, which is about the building itself. Buildings with their own answer keep it. */
create or replace function public.setup_copy(src uuid, dst uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare x uuid; o uuid := public.my_org(); n int := 0; c jsonb; a jsonb; t text; bl record; did boolean; k int;
begin
  if not public.can_edit_building(src) then raise exception 'Only staff on this building can do this.'; end if;
  select data into c from public.building_forms where building_id = src and kind = 'categories' and key = '';
  select data into a from public.building_forms where building_id = src and kind = 'admin' and key = '';
  select data->>'type' into t from public.building_forms where building_id = src and kind = 'setup' and key = '';
  if c is null and a is null and t is null then raise exception 'Save this building''s set up first.'; end if;
  foreach x in array dst loop
    continue when x = src; if not public.can_edit_building(x) then raise exception 'You cannot change one of those buildings.'; end if;
    select * into bl from public.buildings where id = x; did := false;
    if t is not null then insert into public.building_forms (org_id, building_id, kind, key, data, updated_by) values (o, x, 'setup', '', jsonb_build_object('type', t), auth.uid())
      on conflict (building_id, kind, key) do update set data = excluded.data || public.building_forms.data where not public.building_forms.data ? 'type'; get diagnostics k = row_count; did := did or k > 0; end if;
    if c is not null then insert into public.building_forms (org_id, building_id, kind, key, data, updated_by) values (o, x, 'categories', '', c, auth.uid()) on conflict (building_id, kind, key) do nothing; get diagnostics k = row_count; did := did or k > 0; end if;
    if a is not null then insert into public.building_forms (org_id, building_id, kind, key, data, updated_by)
      values (o, x, 'admin', '', a || jsonb_build_object('landlord', coalesce(bl.landlord_name, ''), 'building', concat_ws(', ', bl.name, nullif(bl.address, ''))), auth.uid()) on conflict (building_id, kind, key) do nothing; get diagnostics k = row_count; did := did or k > 0; end if;
    if did then n := n + 1;
      insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
      values (o, x, 'building_forms', x, 'update', auth.uid(), null, jsonb_build_object('summary', 'Official forms set up copied from ' || (select name from public.buildings where id = src))); end if;
  end loop;
  return n;
end $$;
grant execute on function public.setup_copy(uuid, uuid[]) to authenticated;

/* What is done and what is missing, worked out from the data. true = done. */
create or replace function public.setup_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o uuid := public.my_org(); s jsonb; org public.organisations; B jsonb;
begin
  if not public.is_staff() or public.is_auditor() then return null; end if;
  select * into org from public.organisations where id = o; s := org.settings;
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'steps', jsonb_build_object(
      'address', coalesce(trim(b.address), trim(b.site->>'address'), '') <> '',
      'lead', b.lead_id is not null,
      'flats', coalesce(u.n, 0) > 0 and u.nameless = 0,
      'landlord', coalesce(trim(b.landlord_name), '') <> '' and coalesce(trim(b.landlord_address), '') <> '',
      'bank', exists (select 1 from public.bank_accounts a where a.building_id = b.id and coalesce(trim(a.account_no), '') <> '' and coalesce(trim(a.sort_code), '') <> ''),
      'budget', exists (select 1 from public.budget_lines l where l.building_id = b.id and l.year_end = public.year_end_m(current_date, b.ye_month) and l.budget > 0),
      'shares', not exists (select 1 from public.schedules sc where sc.building_id = b.id and exists (select 1 from public.budget_lines l where l.schedule_id = sc.id and l.budget > 0)
                  and not exists (select 1 from public.apportionments a where a.schedule_id = sc.id and a.method in ('Fixed', 'Equal'))
                  and abs(coalesce((select sum(a.pct) from public.apportionments a where a.schedule_id = sc.id), 0) - 100) > 0.01),
      'compliance', exists (select 1 from public.compliance c where c.building_id = b.id) and not exists (select 1 from public.compliance c where c.building_id = b.id and c.due is null),
      'residents', b.resident_info <> '{}'::jsonb,
      'forms', coalesce(f.social, false) or (coalesce(f.n, 0) = 3 and coalesce(f.hrb, false))
    ), 'flats', coalesce(u.n, 0), 'emails', coalesce(u.em, 0)) order by b.name), '[]') into B
  from public.buildings b
  left join lateral (select count(*) n, count(*) filter (where coalesce(trim(x.leaseholder), '') = '') nameless, count(*) filter (where coalesce(trim(x.details->>'lh_email'), '') <> '') em from public.units x where x.building_id = b.id) u on true
  left join lateral (select count(distinct kind) filter (where kind in ('setup', 'categories', 'admin')) n, bool_or(kind = 'setup' and data->>'type' = 'Social landlord') social, bool_or(kind = 'setup' and data ? 'hrb') hrb from public.building_forms x where x.building_id = b.id) f on true
  where b.org_id = o;
  return jsonb_build_object('company', jsonb_build_object(
      'details', coalesce(s->>'legal', '') <> '' and coalesce(s->>'address', '') <> '' and coalesce(s->>'email', '') <> '' and coalesce(s->>'tel', '') <> '',
      'logo', coalesce(s->>'logo', '') <> '',
      'summary', coalesce(trim(org.demand_summary), '') <> '',
      'ground_rent', coalesce(trim(org.ground_rent_notes), '') <> '' or not exists (select 1 from public.units where org_id = o and coalesce(ground_rent, 0) > 0),
      'privacy', exists (select 1 from public.privacy_notice p where p.org_id = o and not p.draft),
      'ceo', exists (select 1 from public.profiles p where p.org_id = o and p.role = 'ceo' and coalesce(p.active, true)),
      'alerts', exists (select 1 from public.push_config where coalesce(fn_url, '') <> ''),
      'buildings', jsonb_array_length(B) > 0), 'buildings', B);
end $$;
grant execute on function public.setup_status() to authenticated;

/* A new company's first people. Run once from its set up file, never from the app: their sign ins are made in Supabase first. */
create or replace function public.company_first(org_name text, short text, people jsonb) returns text language plpgsql security definer set search_path = public as $$
declare o uuid; p jsonb; u uuid; made int := 0;
begin
  select id into o from public.organisations limit 1;
  if o is null then insert into public.organisations (name, settings) values (org_name, jsonb_build_object('short', short, 'trading', org_name, 'ref', left(upper(regexp_replace(short, '[^A-Za-z0-9]', '', 'g')), 6), 'limit', 5000)) returning id into o; end if;
  for p in select * from jsonb_array_elements(people) loop
    select id into u from auth.users where lower(email) = lower(p->>'email');
    if u is null then raise exception 'No sign in yet for %. In Supabase: Authentication, Users, Add user, then run this again.', p->>'email'; end if;
    insert into public.profiles (id, org_id, full_name, short_name, role, title, email) values (u, o, p->>'name', split_part(p->>'name', ' ', 1), (p->>'role')::public.app_role, p->>'title', lower(p->>'email')) on conflict (id) do nothing; made := made + 1;
  end loop;
  return format('%s is ready with %s people.', org_name, made);
end $$;
revoke execute on function public.company_first(text, text, jsonb) from public, anon, authenticated;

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
