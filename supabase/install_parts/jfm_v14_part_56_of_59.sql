-- JFM V14 setup, part 56 of 59. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 56 of 59 done
begin;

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

-- ===== 20270102000055_documents_and_spend.sql =====
-- JFM V23.12: Documents keep the file itself, and a new budget never loses spend.

/* ---------- Documents ---------- */
alter table public.documents add column if not exists size_bytes bigint;

create or replace function public.document_file_check() returns trigger language plpgsql set search_path = public as $$
begin
  if new.storage_path is null then
    if tg_op = 'UPDATE' and old.storage_path is not null then raise exception 'The file of a document cannot be taken off. Remove the document instead.'; end if;
    return new; end if;
  if tg_op = 'UPDATE' and old.storage_path is not null and new.storage_path is distinct from old.storage_path then raise exception 'This document already has its file. Add the new one as its own document.'; end if;
  if new.storage_path not like new.building_id::text || '/%' then raise exception 'The file must be uploaded to this building.'; end if;
  return new;
end $$;

drop trigger if exists document_file_check on public.documents;

create trigger document_file_check before insert or update of storage_path, building_id on public.documents for each row execute function public.document_file_check();

create index if not exists documents_path_idx on public.documents (storage_path) where storage_path is not null;

-- A private store. Whoever may see the document may open its file, and nobody else.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit) values ('v23-documents', 'v23-documents', false, 26214400) on conflict (id) do nothing;
    execute $p$drop policy if exists doc_up on storage.objects$p$;
    execute $p$create policy doc_up on storage.objects for insert to authenticated with check (bucket_id = 'v23-documents' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$drop policy if exists doc_read on storage.objects$p$;
    execute $p$create policy doc_read on storage.objects for select to authenticated using (bucket_id = 'v23-documents' and (
      (public.is_staff() and public.can_see_building(((storage.foldername(name))[1])::uuid)) or exists (select 1 from public.documents d where d.storage_path = storage.objects.name)))$p$;
    execute $p$drop policy if exists doc_del on storage.objects$p$;
    execute $p$create policy doc_del on storage.objects for delete to authenticated using (bucket_id = 'v23-documents' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

/* ---------- A new budget keeps every pound already spent ----------
   Spend follows its heading: the same schedule number and name (capitals and spaces do not matter), or the same name from before the building had schedules.
   A heading that is not in the new budget but has spend, or an order or invoice still waiting, stays as its own line with no budget, and its schedule keeps
   its flats' shares, so the year end can still share it out. */
create or replace function public.import_budget(b uuid, ye date, sched jsonb, lines jsonb, apps jsonb, new_units jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s jsonb; sid uuid; l jsonb; a jsonb; uid uuid; n_l int := 0; n_a int := 0; n_u int := 0; o uuid; keep jsonb; norm jsonb; named jsonb := '{}'; kept jsonb := '[]';
  no_ text; h text; nk text; ek text; x jsonb; r record; before_ numeric; after_ numeric; cur boolean;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can change its budget.'; end if;
  select org_id into o from public.buildings where id = b;
  if jsonb_array_length(coalesce(sched, '[]')) = 0 then raise exception 'The upload has no schedules.'; end if;
  if jsonb_array_length(coalesce(sched, '[]')) > 200 then raise exception 'A building can have 200 schedules at most.'; end if;
  cur := ye = public.year_end_for(b, current_date);

  for a in select * from jsonb_array_elements(coalesce(new_units, '[]')) loop
    insert into public.units (org_id, building_id, unit, unit_code, unit_type, area_sqft)
    values (o, b, left(coalesce(nullif(trim(a->>'unit'), ''), a->>'unit_code'), 80), a->>'unit_code', left(a->>'unit_type', 60), nullif(a->>'area_sqft', '')::numeric);
    n_u := n_u + 1;
  end loop;

  -- every line of that year as it is now, by schedule number and heading
  select coalesce(jsonb_object_agg(t.k, t.j), '{}'), coalesce(jsonb_object_agg(t.n, t.k), '{}'), coalesce(sum(t.actual), 0) into keep, norm, before_ from (
    select coalesce(sc.no::text, '0') || '|' || l2.heading k, coalesce(sc.no::text, '0') || '|' || lower(regexp_replace(trim(l2.heading), '\s+', ' ', 'g')) n, l2.actual,
           jsonb_build_object('sid', l2.schedule_id, 'no', sc.no, 'h', l2.heading, 'a', l2.actual, 'b', l2.brought, 'code', l2.code, 'grp', l2.grp, 'res', coalesce(l2.reserve, false)) j
      from public.budget_lines l2 left join public.schedules sc on sc.id = l2.schedule_id where l2.building_id = b and l2.year_end = ye) t;
  delete from public.budget_lines where building_id = b and year_end = ye;

  for s in select * from jsonb_array_elements(sched) loop
    insert into public.schedules (org_id, building_id, no, name) values (o, b, (s->>'no')::int, left(trim(s->>'name'), 80))
    on conflict (building_id, no) do update set name = excluded.name;
  end loop;

  for l in select * from jsonb_array_elements(coalesce(lines, '[]')) loop
    no_ := l->>'no'; h := left(trim(l->>'heading'), 120); nk := lower(regexp_replace(h, '\s+', ' ', 'g'));
    if not exists (select 1 from jsonb_array_elements(sched) z where (z->>'no')::int = no_::int) then raise exception 'Budget line "%" is for schedule %, which is not in the upload.', l->>'heading', no_; end if;
    select id into sid from public.schedules where building_id = b and no = no_::int;
    x := null;
    if named ? (no_ || '|' || nk) then h := named->>(no_ || '|' || nk);
    else
      ek := case when keep ? (no_ || '|' || h) then no_ || '|' || h when keep ? (norm->>(no_ || '|' || nk)) then norm->>(no_ || '|' || nk)
                 when keep ? ('0|' || h) then '0|' || h when keep ? (norm->>('0|' || nk)) then norm->>('0|' || nk) end;
      if ek is not null then x := keep->ek; h := x->>'h'; keep := keep - ek; end if;
      named := named || jsonb_build_object(no_ || '|' || nk, h);
    end if;
    insert into public.budget_lines (org_id, building_id, year_end, schedule_id, heading, code, grp, budget, actual, brought, reserve)
    values (o, b, ye, sid, h, nullif(left(trim(coalesce(l->>'code', '')), 20), ''), nullif(left(trim(coalesce(l->>'grp', '')), 60), ''),
            round(coalesce((l->>'budget')::numeric, 0), 2), coalesce((x->>'a')::numeric, 0), coalesce((x->>'b')::numeric, 0), coalesce((l->>'reserve')::boolean, false))
    on conflict (building_id, year_end, coalesce(schedule_id, '00000000-0000-0000-0000-000000000000'::uuid), heading)
    do update set budget = public.budget_lines.budget + excluded.budget;
    n_l := n_l + 1;
  end loop;

  -- what is left was not in the upload
  for r in select value v from jsonb_each(keep) order by key loop
    h := r.v->>'h';
    if (r.v->>'a')::numeric <> 0 or coalesce((r.v->>'b')::numeric, 0) <> 0
       or (cur and not exists (select 1 from public.budget_lines z where z.building_id = b and z.year_end = ye and z.heading = h)
           and (exists (select 1 from public.purchase_orders p where p.building_id = b and p.heading = h and p.status in ('Awaiting approval', 'Issued'))
             or exists (select 1 from public.invoices i where i.building_id = b and i.status = 'Awaiting approval' and (i.heading = h or i.splits @> jsonb_build_array(jsonb_build_object('heading', h)))))) then
      insert into public.budget_lines (org_id, building_id, year_end, schedule_id, heading, code, grp, budget, actual, brought, reserve)
      values (o, b, ye, (r.v->>'sid')::uuid, h, r.v->>'code', r.v->>'grp', 0, (r.v->>'a')::numeric, coalesce((r.v->>'b')::numeric, 0), (r.v->>'res')::boolean);
      kept := kept || jsonb_build_array(jsonb_build_object('no', r.v->'no', 'heading', h, 'spent', (r.v->>'a')::numeric));
    end if;
  end loop;
  select coalesce(sum(actual), 0) into after_ from public.budget_lines where building_id = b and year_end = ye;
  if after_ <> before_ then raise exception 'The spend would have changed from % to %, so nothing was saved.', before_, after_; end if;

  -- shares come from the upload, except for a schedule kept only because money was spent on it
  delete from public.apportionments ap using public.schedules sc where sc.id = ap.schedule_id and ap.building_id = b
     and (exists (select 1 from jsonb_array_elements(sched) z where (z->>'no')::int = sc.no) or not exists (select 1 from public.budget_lines z where z.schedule_id = sc.id and z.year_end = ye));
  delete from public.schedules where building_id = b and no not in (select (z->>'no')::int from jsonb_array_elements(sched) z)
    and not exists (select 1 from public.budget_lines l3 where l3.schedule_id = schedules.id);

  for a in select * from jsonb_array_elements(coalesce(apps, '[]')) loop
    select id into uid from public.units where org_id = o and building_id = b and lower(unit_code) = lower(a->>'unit_code');
    if uid is null then raise exception 'Unit code % is not a flat in this building.', a->>'unit_code'; end if;
    select id into sid from public.schedules where building_id = b and no = (a->>'no')::int;
    if sid is null then raise exception 'Schedule % is not in the upload.', a->>'no'; end if;
    insert into public.apportionments (org_id, building_id, unit_id, schedule_id, pct) values (o, b, uid, sid, (a->>'pct')::numeric)
    on conflict (unit_id, schedule_id) do update set pct = excluded.pct;
    n_a := n_a + 1;
  end loop;

  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'budget_lines', null, 'IMPORT', auth.uid(), null, jsonb_build_object('summary',
    format('Budget and apportionments set up for the year ending %s: %s schedules, %s budget lines, %s flat shares%s%s', to_char(ye, 'FMDD Mon YYYY'), jsonb_array_length(sched), n_l, n_a,
      case when n_u > 0 then format(', %s flats added', n_u) else '' end,
      case when jsonb_array_length(kept) > 0 then format(', %s kept with no budget: %s', jsonb_array_length(kept), (select string_agg(z->>'heading', ', ') from jsonb_array_elements(kept) z)) else '' end)));
  return jsonb_build_object('schedules', jsonb_array_length(sched), 'lines', n_l, 'apportionments', n_a, 'units', n_u, 'kept', kept);
end $$;

commit;
select 'Part 56 of 59 done' as result;
-- END OF PART 56 OF 59
