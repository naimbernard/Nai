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
