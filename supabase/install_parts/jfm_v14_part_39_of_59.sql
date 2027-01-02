-- JFM V14 setup, part 39 of 59. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 39 of 59 done
begin;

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

commit;
select 'Part 39 of 59 done' as result;
-- END OF PART 39 OF 59
