-- JFM V14 setup, part 47 of 52. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 47 of 52 done
begin;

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

-- ===== 20261231000048_company_setup.sql =====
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

commit;
select 'Part 47 of 52 done' as result;
-- END OF PART 47 OF 52
