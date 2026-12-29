-- JFM V14 setup, part 41 of 44. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 41 of 44 done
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

-- ===== seed.sql =====
-- Demo data, the same fictional buildings and figures as V13. People are created by scripts/demo-users.mjs.
insert into public.organisations (id, name) values ('00000000-0000-0000-0000-00000000a001', 'JFM Management') on conflict do nothing;

insert into public.clients (id, org_id, name, kind) values
 ('00000000-0000-0000-0000-0000000c0001','00000000-0000-0000-0000-00000000a001','Saffron Square RMC Ltd','Residents management company'),
 ('00000000-0000-0000-0000-0000000c0002','00000000-0000-0000-0000-00000000a001','Northfield Estates','Freeholder'),
 ('00000000-0000-0000-0000-0000000c0003','00000000-0000-0000-0000-00000000a001','Garrick Housing Association','Housing association')
on conflict do nothing;

with names(i, name, client) as (values
 (0,'Saffron Square','00000000-0000-0000-0000-0000000c0001'),(1,'Spline Place','00000000-0000-0000-0000-0000000c0002'),
 (2,'Beta Road','00000000-0000-0000-0000-0000000c0002'),(3,'Blue Lion Place','00000000-0000-0000-0000-0000000c0002'),
 (4,'Horton Kirby','00000000-0000-0000-0000-0000000c0002'),(5,'Garrick Hendon','00000000-0000-0000-0000-0000000c0003'),
 (6,'Glen Eagle Heights','00000000-0000-0000-0000-0000000c0003'),(7,'Hamilton Court','00000000-0000-0000-0000-0000000c0003'),
 (8,'Park View Estate','00000000-0000-0000-0000-0000000c0003'))
insert into public.buildings (id, org_id, client_id, name, units_count, reserve, inbox_email)
select ('00000000-0000-0000-0000-0000000b000' || i)::uuid, '00000000-0000-0000-0000-00000000a001', client::uuid, name,
       24 + ((i*13+3) % 5) * 8, (24 + ((i*13+3) % 5) * 8) * (900 + i*60),
       lower(replace(name,' ','')) || '@jfm.example'
from names on conflict do nothing;

-- flats
with sur(k, s) as (select ordinality - 1, s from unnest(array['Hughes','Okafor','Lindqvist','Barros','Nowak','Adeyemi','Castell','Whitlock','Rahman','Fenwick','Marlow','Osei','Draper','Kovacs','Ibarra','Thorne','Mensah','Radley','Suzuki','Pell']) with ordinality s),
     b as (select id, units_count, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001')
insert into public.units (org_id, building_id, unit, leaseholder, tenant, balance, lease_start, lease_term, ground_rent)
select '00000000-0000-0000-0000-00000000a001', b.id, n::text,
       (select s from sur where k = (n*7 + b.i*3) % 20),
       case when (n + b.i) % 4 = 0 then (select s from sur where k = (n*3 + b.i + 5) % 20) end,
       case when (n*5 + b.i) % 11 = 0 then 300 + ((n*97 + b.i*41) % 14) * 85 else 0 end,
       make_date(1985 + ((n*7 + b.i) % 35), 1 + ((n + b.i) % 12), 1),
       (array[99,125,999,99])[1 + ((n + b.i) % 4)],
       (array[250,100,0,350])[1 + ((n + b.i) % 4)]
from b, generate_series(1, b.units_count) n
on conflict do nothing;

update public.units set leaseholder = 'Patel', tenant = null, balance = 612
 where building_id = '00000000-0000-0000-0000-0000000b0000' and unit = '42';

update public.units set leaseholder = 'Okafor', tenant = 'Reed', balance = 0
 where building_id = '00000000-0000-0000-0000-0000000b0000' and unit = '18';

-- service charge budget for the year ending 31 March 2027
with heads(k, head, p) as (values (0,'Cleaning and grounds',.16),(1,'Repairs and maintenance',.22),(2,'Lifts',.09),(3,'Utilities',.14),(4,'Insurance',.18),(5,'Fire and safety',.08),(6,'Management fee',.13)),
     b as (select id, units_count, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001')
insert into public.budget_lines (org_id, building_id, year_end, heading, budget, actual)
select '00000000-0000-0000-0000-00000000a001', b.id, date '2027-03-31', heads.head,
       round(b.units_count*(2100+b.i*90)*heads.p/100)*100,
       round(round(b.units_count*(2100+b.i*90)*heads.p/100)*100 * (.6 + ((b.i + heads.k*3) % 6)*.1) / 10) * 10
from b, heads on conflict do nothing;

commit;
select 'Part 41 of 44 done' as result;
-- END OF PART 41 OF 44
