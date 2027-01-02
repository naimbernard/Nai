-- JFM V14 setup, part 53 of 59. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 53 of 59 done
begin;

create or replace function public.quote_list(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('by', (select short_name from public.profiles where id = r.created_by),
           'po_ref', (select ref from public.purchase_orders where id = r.po_id),
           'old', (select jsonb_build_object('service', k.service, 'who', kc.name, 'contractor_id', k.contractor_id, 'end_date', k.end_date, 'annual_value', k.annual_value, 'notice_days', k.notice_days) from public.contracts k join public.contractors kc on kc.id = k.contractor_id where k.id = r.contract_id),
           'chosen_by_name', (select short_name from public.profiles where id = r.chosen_by),
           'quotes', (select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('contractor', c.name, 'trade', c.trade, 'insurance_expiry', c.insurance_expiry) order by q.amount nulls last, c.name), '[]'::jsonb)
                        from public.quotes q join public.contractors c on c.id = q.contractor_id where q.request_id = r.id)) order by r.created_at desc), '[]'::jsonb)
    from public.quote_requests r where r.building_id = b and public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(b) and not public.is_auditor() $$;

create or replace function public.cx_quotes() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('ref', r.ref, 'title', r.title, 'scope', r.scope, 'due_by', r.due_by, 'needed_by', r.needed_by, 'req_status', r.status, 'kind', r.kind, 'terms', r.terms,
           'b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''), 'by', (select full_name from public.profiles where id = r.created_by)) order by r.created_at desc), '[]'::jsonb)
    from public.quotes q join public.quote_requests r on r.id = q.request_id join public.buildings b on b.id = r.building_id
   where q.contractor_id = public.my_contractor() $$;

revoke execute on function public.contract_quote_accept(uuid) from public, anon, authenticated;

-- only through quote_accept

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

-- ===== 20270101000052_letter_files.sql =====
-- V23.7: attachments sent with a letter, and with its email.
alter table public.letters add column if not exists files jsonb not null default '[]'::jsonb;

-- [{name, path, size, type}]
alter table public.emails add column if not exists files jsonb not null default '[]'::jsonb;

create or replace function public.letter_files_check() returns trigger language plpgsql set search_path = public as $$
begin
  if jsonb_typeof(new.files) <> 'array' then raise exception 'Attachments must be a list.'; end if;
  if jsonb_array_length(new.files) = 0 then return new; end if;
  if jsonb_array_length(new.files) > 5 then raise exception 'Up to 5 attachments.'; end if;
  if not public.is_staff() then raise exception 'Only the building team can attach files.'; end if;
  if new.building_id is null or exists (select 1 from jsonb_array_elements(new.files) x where coalesce(x->>'path', '') not like new.building_id::text || '/%' or coalesce(x->>'name', '') = '') then
    raise exception 'Attachments must be uploaded to this building.'; end if;
  return new;
end $$;

drop trigger if exists letter_files_check on public.letters;

create trigger letter_files_check before insert or update of files on public.letters for each row execute function public.letter_files_check();

drop trigger if exists letter_files_check on public.emails;

create trigger letter_files_check before insert or update of files on public.emails for each row execute function public.letter_files_check();

-- A private store. Staff who can edit the building add files; the person a letter is addressed to can open what came with it.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit) values ('v23-letter-files', 'v23-letter-files', false, 10485760) on conflict (id) do nothing;
    execute $p$drop policy if exists lf_up on storage.objects$p$;
    execute $p$create policy lf_up on storage.objects for insert to authenticated with check (bucket_id = 'v23-letter-files' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$drop policy if exists lf_read on storage.objects$p$;
    execute $p$create policy lf_read on storage.objects for select to authenticated using (bucket_id = 'v23-letter-files' and (
      (public.is_staff() and public.can_see_building(((storage.foldername(name))[1])::uuid))
      or exists (select 1 from public.letters l where l.files @> jsonb_build_array(jsonb_build_object('path', name)))))$p$;
  end if;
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

-- ===== 20270101000053_price_back.sql =====
-- V23.10: a contractor can send a works order back with the price they think is fair, and a comment. JFM agrees it or says why not.
alter table public.purchase_orders add column if not exists cx_offer jsonb;

-- {amount, lines, note, at, by, was, status: Waiting | Agreed | Declined | Withdrawn, reply, replied_at, replied_by}

create or replace function public.cx_offer(po uuid, amt numeric, items jsonb, msg text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.purchase_orders := public.cx_my_order(po); cn text; tot numeric; again boolean;
begin
  if coalesce(o.cx_status, 'New') not in ('New', 'Accepted', 'Scheduled') then raise exception 'This job has started. Message JFM about the price instead.'; end if;
  tot := coalesce(public.quote_lines_ok(coalesce(items, '[]'::jsonb)), round(amt, 2));
  if coalesce(tot, 0) <= 0 then raise exception 'Enter your price.'; end if;
  if tot = o.amount then raise exception 'That is the same as the order. Accept the job instead.'; end if;
  if length(trim(coalesce(msg, ''))) < 3 then raise exception 'Add a comment saying why, so JFM can decide.'; end if;
  again := o.cx_offer->>'status' = 'Waiting'; select name into cn from public.contractors where id = o.contractor_id;
  perform set_config('jfm.offer', o.id::text, true);
  update public.purchase_orders set cx_offer = jsonb_build_object('amount', tot, 'lines', coalesce(items, '[]'::jsonb), 'note', left(trim(msg), 500), 'at', now(), 'by', public.cx_who(), 'was', o.amount, 'status', 'Waiting'),
    cx_updates = public.cx_step(o, 'New price sent', format('%s + VAT instead of %s: %s', to_char(tot, 'FM£999,999,990.00'), to_char(o.amount, 'FM£999,999,990.00'), trim(msg)), coalesce(o.cx_pct, 0)) where id = o.id returning * into o;
  perform set_config('jfm.offer', '', true);
  perform public.cx_tell(o.building_id, o.raised_by, format('%s %s works order %s: %s + VAT instead of %s. "%s"', cn, case when again then 'changed their price for' else 'sent back a price for' end, o.ref, to_char(tot, 'FM£999,999,990.00'), to_char(o.amount, 'FM£999,999,990.00'), left(trim(msg), 120)),
    false, '/buildings/' || o.building_id || '?tab=accounts&spot=' || o.id);
  return to_jsonb(o);
end $$;

commit;
select 'Part 53 of 59 done' as result;
-- END OF PART 53 OF 59
