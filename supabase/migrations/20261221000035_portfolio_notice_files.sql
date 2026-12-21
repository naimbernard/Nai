/* V19.7: everyone working at the company can open every building, and notices can carry attachments.

   1. Whole portfolio for staff. Until now a key client manager or account manager saw only the buildings they lead or
      are put on. Now every member of staff can open, and work on, every building in their company, in case they are
      asked to cover it. Who leads a building, and who is told about it, are unchanged. Approving over the limit is
      unchanged (CEO and senior managers). Residents still see only their own building; contractors see none.
   2. Notice attachments. Staff can attach up to 5 files to a notice (a PDF, a photo, a letter). Residents who can see
      the notice can open them. Leaseholders and tenants cannot attach anything to the notice board. */

/* ---------- 1. Every building, for everyone working ---------- */
create or replace function public.can_see_building(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.buildings bl on bl.id = b and bl.org_id = p.org_id
    where p.id = auth.uid() and (
      p.role::text not in ('leaseholder', 'tenant', 'contractor')
      or (p.role::text in ('leaseholder', 'tenant') and p.building_id = b)))
$$;

/* ---------- 2. Notice attachments ---------- */
alter table public.notices add column if not exists files jsonb not null default '[]'::jsonb;   -- [{name, path, size, type}]

create or replace function public.notice_files_check() returns trigger language plpgsql as $$
begin
  if jsonb_typeof(new.files) <> 'array' then raise exception 'Attachments must be a list.'; end if;
  if jsonb_array_length(new.files) > 5 then raise exception 'Up to 5 attachments on a notice.'; end if;
  if jsonb_array_length(new.files) > 0 and not public.is_staff() then raise exception 'Only the building team can attach files to the notice board.'; end if;
  if exists (select 1 from jsonb_array_elements(new.files) x where coalesce(x->>'path', '') not like new.building_id::text || '/%' or coalesce(x->>'name', '') = '') then
    raise exception 'Attachments must be uploaded to this building.'; end if;
  return new;
end $$;
drop trigger if exists notice_files_check on public.notices;
create trigger notice_files_check before insert or update of files on public.notices for each row execute function public.notice_files_check();

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('v19-notice-files', 'v19-notice-files', false) on conflict (id) do nothing;
    execute $p$drop policy if exists nf_up on storage.objects$p$;
    execute $p$create policy nf_up on storage.objects for insert to authenticated with check (bucket_id = 'v19-notice-files' and public.is_staff() and public.can_edit_building(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$drop policy if exists nf_read on storage.objects$p$;
    execute $p$create policy nf_read on storage.objects for select to authenticated using (bucket_id = 'v19-notice-files' and (
      (public.is_staff() and public.can_see_building(((storage.foldername(name))[1])::uuid))
      or exists (select 1 from public.notices n where n.files @> jsonb_build_array(jsonb_build_object('path', name)))))$p$;
  end if;
end $$;
