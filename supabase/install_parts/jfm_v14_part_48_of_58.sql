-- JFM V14 setup, part 48 of 58. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 48 of 58 done
begin;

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

commit;
select 'Part 48 of 58 done' as result;
-- END OF PART 48 OF 58
