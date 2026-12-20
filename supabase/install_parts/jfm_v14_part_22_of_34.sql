-- JFM V14 setup, part 22 of 34. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 22 of 34 done
begin;

/* A manual journal (accruals, prepayments, corrections). CEO, senior manager or master admin. The bank and the
   leaseholder debtors cannot be journalled: they follow the statement and the flats' accounts. */
create or replace function public.ledger_journal_post(b uuid, d date, memo text, lines jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; o uuid; x jsonb; tot numeric := 0;
begin
  if not (public.my_role() in ('ceo', 'senior', 'admin') and public.can_see_building(b)) then raise exception 'Only the CEO, a senior manager or a master admin can post a journal.'; end if;
  if coalesce(trim(memo), '') = '' then raise exception 'Say what the journal is for.'; end if;
  if d > current_date then raise exception 'A journal cannot be dated in the future.'; end if;
  if jsonb_array_length(coalesce(lines, '[]')) < 2 then raise exception 'A journal needs at least two lines.'; end if;
  for x in select * from jsonb_array_elements(lines) loop
    if x->>'account' in ('1000', '1100') then raise exception 'The bank and leaseholder debtors follow the statement and the flats'' accounts, so they cannot be journalled.'; end if;
    if x->>'account' not in ('1050','1060','2000','2200','2900','3000','3100','4000','4100','4200','4210','4300','4900','5000','5900') then raise exception 'Unknown account %.', x->>'account'; end if;
    if x->>'account' = '5000' and coalesce(trim(x->>'heading'), '') = '' then raise exception 'Give the budget heading for expenditure.'; end if;
    tot := tot + abs(coalesce((x->>'amount')::numeric, 0));
  end loop;
  e := public.ledger_post(b, d, 'Journal: ' || trim(memo), 'journal', null, null, (select jsonb_agg(j.v - 'unit_id') from jsonb_array_elements(lines) j(v)));
  select org_id into o from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_entries', e, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Journal posted, £%s: %s', to_char(tot / 2, 'FM999,999,990.00'), trim(memo))));
  return e;
end $$;

grant execute on function public.ledger_journal_post(uuid, date, text, jsonb) to authenticated;

/* Closes a service charge year: moves each fund's income and expenditure for the year into its fund brought forward,
   so the reserve and the other funds carry forward. Nothing can then be posted on or before that date. */
create or replace function public.ledger_close_year(b uuid, ye date) returns jsonb language plpgsql security definer set search_path = public as $$
declare last date; lines jsonb; e uuid; o uuid; res jsonb;
begin
  if not (public.my_role() in ('ceo', 'senior', 'admin') and public.can_see_building(b)) then raise exception 'Only the CEO, a senior manager or a master admin can close a year.'; end if;
  if ye > current_date then raise exception 'That year has not ended yet.'; end if;
  select max(year_end) into last from public.ledger_periods where building_id = b;
  if last is not null and ye <= last then raise exception 'The ledger is already closed to %.', to_char(last, 'FMDD FMMonth YYYY'); end if;
  perform public.ledger_bring_in(b, 'Adjustment to agree with the flat''s balance');
  with t as (select l.account, l.fund, l.heading, sum(l.amount) s from public.ledger_lines l join public.ledger_entries e on e.id = l.entry_id
              where l.building_id = b and e.date <= ye and (last is null or e.date > last) and l.account in ('3100','4000','4100','4200','4210','4300','4900','5000','5900')
              group by 1, 2, 3 having sum(l.amount) <> 0)
  select (select coalesce(jsonb_agg(jsonb_build_object('account', account, 'fund', fund, 'heading', heading, 'amount', -s)), '[]') from t)
      || (select coalesce(jsonb_agg(jsonb_build_object('account', '3000', 'fund', fund, 'amount', s)), '[]') from (select fund, sum(s) s from t group by 1) f),
         (select coalesce(jsonb_object_agg(fund, -s), '{}') from (select fund, sum(s) s from t group by 1) f)
    into lines, res;
  e := public.ledger_post(b, ye, format('Year end %s: income and expenditure carried to each fund', to_char(ye, 'FMDD FMMonth YYYY')), 'close', b, null, lines);
  select org_id into o from public.buildings where id = b;
  insert into public.ledger_periods (building_id, org_id, year_end, entry_id) values (b, o, ye, e);
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'ledger_periods', b, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Ledger closed to %s', to_char(ye, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('surplus', res, 'carried', (select coalesce(jsonb_object_agg(fund, -s), '{}') from (select fund, sum(amount) s from public.ledger_lines where building_id = b and account in ('3000','3100','4000','4100','4200','4210','4300','4900','5000','5900') group by 1) x));
end $$;

grant execute on function public.ledger_close_year(uuid, date) to authenticated;

/* Brings the ledger in line after anything changed a flat's balance outside it. CEO, senior manager or master admin. */
create or replace function public.ledger_align(b uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int; o uuid;
begin
  if not (public.my_role() in ('ceo', 'senior', 'admin') and public.can_see_building(b)) then raise exception 'Only the CEO, a senior manager or a master admin can do this.'; end if;
  n := public.ledger_bring_in(b, 'Adjustment to agree with the flat''s balance');
  select org_id into o from public.buildings where id = b;
  if n > 0 then
    insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
    values (o, b, 'ledger_entries', b, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Ledger brought in line with %s flat balance%s', n, case when n = 1 then '' else 's' end)));
  end if;
  return n;
end $$;

grant execute on function public.ledger_align(uuid) to authenticated;

-- Ground rent ------------------------------------------------------------------------------------------------------
create or replace function public.gr_amount(rent numeric, pfrom date, pto date) returns numeric language sql immutable as $$
  select round(rent * case when pto = (pfrom + interval '1 year')::date - 1 then 1
                           when extract(day from age(pto + 1, pfrom)) = 0 then (extract(year from age(pto + 1, pfrom)) * 12 + extract(month from age(pto + 1, pfrom))) / 12
                           else (pto - pfrom + 1)::numeric / 365 end, 2) $$;

/* Ground rent for a period, per flat with a ground rent in its lease. Flats already demanded for the period are marked done. */
create or replace function public.ground_rent_preview(b uuid, pfrom date, pto date)
returns table (unit_id uuid, unit text, unit_code text, leaseholder text, ground_rent numeric, amount numeric, done boolean)
language sql stable security definer set search_path = public as $$
  select u.id, u.unit, u.unit_code, u.leaseholder, u.ground_rent, public.gr_amount(u.ground_rent, pfrom, pto),
         exists (select 1 from public.demands d where d.unit_id = u.id and d.kind = 'Ground rent' and d.period = to_char(pfrom, 'YYYY-MM-DD') || ' to ' || to_char(pto, 'YYYY-MM-DD') and d.status = 'Issued')
    from public.units u
   where u.building_id = b and coalesce(u.ground_rent, 0) > 0 and u.use = 'Residential' and public.is_staff() and public.can_see_building(b) and pto >= pfrom
   order by u.unit_code nulls last, u.unit $$;

grant execute on function public.ground_rent_preview(uuid, date, date) to authenticated;

/* Issues the ground rent notices for a period. The law: the notice is in the prescribed form, gives the landlord's name
   and address, and the date due is not less than 30 nor more than 60 days after the notice (s166). */
create or replace function public.issue_ground_rent(b uuid, pfrom date, pto date, issued date, due date) returns jsonb language plpgsql security definer set search_path = public as $$
declare bl record; p record; n int := 0; tot numeric := 0; code text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can issue ground rent notices.'; end if;
  select * into bl from public.buildings where id = b;
  if coalesce(trim(bl.landlord_name), '') = '' or coalesce(trim(bl.landlord_address), '') = '' then raise exception 'Add the landlord''s name and address for this building first.'; end if;
  if coalesce(trim((select ground_rent_notes from public.organisations where id = bl.org_id)), '') = '' then
    raise exception 'Enter the notes for ground rent notices in Settings first. The notice must be in the prescribed form.'; end if;
  if pto < pfrom or pto > (pfrom + interval '1 year')::date - 1 then raise exception 'The period must end after it starts, and be a year or less.'; end if;
  if due < issued + 30 or due > issued + 60 then raise exception 'The date due must be between 30 and 60 days after the notice (section 166).'; end if;
  code := coalesce(bl.code, upper(left(regexp_replace(bl.name, '[^A-Za-z]', '', 'g'), 3)));
  for p in select * from public.ground_rent_preview(b, pfrom, pto) x where not x.done and x.amount > 0 loop
    insert into public.demands (org_id, building_id, unit_id, ref, kind, year_end, period, issue_date, due_date, lines, amount)
    values (bl.org_id, b, p.unit_id, format('%s/GR/%s/%s', code, to_char(pfrom, 'YYMMDD'), coalesce(p.unit_code, p.unit)), 'Ground rent', pto,
            to_char(pfrom, 'YYYY-MM-DD') || ' to ' || to_char(pto, 'YYYY-MM-DD'), issued, due,
            jsonb_build_array(jsonb_build_object('no', 1, 'name', format('Ground rent, %s to %s', to_char(pfrom, 'FMDD FMMonth YYYY'), to_char(pto, 'FMDD FMMonth YYYY')), 'amount', p.amount)), p.amount);
    n := n + 1; tot := tot + p.amount;
  end loop;
  if n = 0 then raise exception 'Nothing to issue: no flat with a ground rent is left to demand for that period.'; end if;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (bl.org_id, b, 'demands', b, 'insert', auth.uid(), null,
          jsonb_build_object('summary', format('Issued %s ground rent notice%s, %s to %s, £%s in total, due %s', n, case when n = 1 then '' else 's' end,
            to_char(pfrom, 'FMDD FMMonth YYYY'), to_char(pto, 'FMDD FMMonth YYYY'), to_char(tot, 'FM999,999,990.00'), to_char(due, 'FMDD FMMonth YYYY'))));
  return jsonb_build_object('issued', n, 'total', tot);
end $$;

grant execute on function public.issue_ground_rent(uuid, date, date, date, date) to authenticated;

/* The company's notes for ground rent notices, pasted exactly as prescribed. CEO, senior manager or master admin. */
create or replace function public.set_ground_rent_notes(t text) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; old text;
begin
  if public.my_role() not in ('ceo', 'senior', 'admin') then raise exception 'Only the CEO, a senior manager or a master admin can change the ground rent notes.'; end if;
  select org_id into o from public.profiles where id = auth.uid();
  if length(coalesce(trim(t), '')) < 100 then raise exception 'Paste the full notes for the notice; that looks too short.'; end if;
  select ground_rent_notes into old from public.organisations where id = o;
  update public.organisations set ground_rent_notes = trim(t), ground_rent_notes_by = auth.uid(), ground_rent_notes_at = now() where id = o;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, null, 'organisations', o, 'update', auth.uid(), jsonb_build_object('ground_rent_notes', old),
          jsonb_build_object('ground_rent_notes', trim(t), 'summary', 'Notes for ground rent notices updated'));
end $$;

grant execute on function public.set_ground_rent_notes(text) to authenticated;

commit;
select 'Part 22 of 34 done' as result;
-- END OF PART 22 OF 34
