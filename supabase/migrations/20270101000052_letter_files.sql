-- V23.7: attachments sent with a letter, and with its email.
alter table public.letters add column if not exists files jsonb not null default '[]'::jsonb;   -- [{name, path, size, type}]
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
