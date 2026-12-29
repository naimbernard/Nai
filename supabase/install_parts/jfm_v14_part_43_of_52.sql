-- JFM V14 setup, part 43 of 52. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 43 of 52 done
begin;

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

grant select on public.adjustments to authenticated;

-- written only by the functions below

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

commit;
select 'Part 43 of 52 done' as result;
-- END OF PART 43 OF 52
