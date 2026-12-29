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
