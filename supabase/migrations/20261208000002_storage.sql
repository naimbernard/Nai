-- Private store for task files (quotes, photos, certificates). Path: <org_id>/<task_id>/<file>
insert into storage.buckets (id, name, public, file_size_limit)
values ('task-files', 'task-files', false, 10485760)
on conflict (id) do nothing;

drop policy if exists task_files_read on storage.objects;
create policy task_files_read on storage.objects for select to authenticated using (
  bucket_id = 'task-files'
  and exists (select 1 from public.tasks t where t.id::text = (storage.foldername(name))[2]));

drop policy if exists task_files_write on storage.objects;
create policy task_files_write on storage.objects for insert to authenticated with check (
  bucket_id = 'task-files' and public.is_staff()
  and (storage.foldername(name))[1] = public.my_org()::text
  and exists (select 1 from public.tasks t where t.id::text = (storage.foldername(name))[2]));

drop policy if exists task_files_delete on storage.objects;
create policy task_files_delete on storage.objects for delete to authenticated using (
  bucket_id = 'task-files' and public.is_staff()
  and exists (select 1 from public.tasks t where t.id::text = (storage.foldername(name))[2]));
