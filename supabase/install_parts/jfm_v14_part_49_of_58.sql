-- JFM V14 setup, part 49 of 58. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 49 of 58 done
begin;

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

-- ===== 20270101000049_invoice_to_client.sql =====
-- V23.2: a works order is always invoiced to the building's client. Nobody types it, and it is the same however the order is
-- raised (by hand, from a quote, or after the invoice came in). A building with no client linked yet uses its own name.
create or replace function public.po_invoice_to() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.invoice_to is not null and new.building_id = old.building_id then new.invoice_to := old.invoice_to; return new; end if;   -- what an order said when it was raised stays
  select left(coalesce(nullif(trim(c.name), ''), b.name), 120) into new.invoice_to from public.buildings b left join public.clients c on c.id = b.client_id where b.id = new.building_id;
  return new;
end $$;

drop trigger if exists ab_po_invoice_to on public.purchase_orders;

create trigger ab_po_invoice_to before insert or update of invoice_to, building_id on public.purchase_orders for each row execute function public.po_invoice_to();

-- Orders raised from a quote or after the invoice left it empty.
update public.purchase_orders set invoice_to = null where invoice_to is null;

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

-- ===== 20270101000050_notifications_open.sql =====
-- V23.3: tapping a notification always opens the exact thing it is about.
-- Worked out in one place as each notification is saved, from the references in its words, and applied to the ones already sent.
create index if not exists po_org_ref_idx on public.purchase_orders (org_id, ref);

create index if not exists invoices_org_no_idx on public.invoices (org_id, lower(trim(inv_no)));

commit;
select 'Part 49 of 58 done' as result;
-- END OF PART 49 OF 58
