-- JFM Property Platform V14 alpha 11: accounts upload with versions, leaseholders seeing what their money pays for, Direct Debit interest.

create table if not exists public.accounts_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  n integer not null,
  year_end date not null,
  figs jsonb not null,               -- { reserve, budget: [{ heading, budget, actual }] }
  changes text[] not null default '{}',
  file_name text, file_path text,
  restored_from integer,
  by_id uuid references public.profiles (id),
  at timestamptz not null default now(),
  unique (building_id, n)
);
alter table public.accounts_versions enable row level security;
drop policy if exists accver_read on public.accounts_versions;
create policy accver_read on public.accounts_versions for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
grant select on public.accounts_versions to authenticated;

/* Applies new budget figures for this year in one step, keeping a version of each. Version 1 is the figures before the first upload.
   Leaseholder balances are not changed here: they only move through payments and the client account. */
create or replace function public.apply_accounts(b uuid, new_figs jsonb, change_list text[], file_name text default null, file_path text default null, restored_from integer default null)
returns integer language plpgsql security definer set search_path = public as $$
declare ye date := public.year_end_for(b, current_date); n_ integer; cur jsonb; h jsonb; o uuid := (select org_id from public.buildings where id = b);
begin
  if not public.can_edit_building(b) then raise exception 'You are not on this building.'; end if;
  select jsonb_build_object('reserve', (select reserve from public.buildings where id = b),
    'budget', coalesce(jsonb_agg(jsonb_build_object('id', id, 'heading', heading, 'budget', budget, 'actual', actual) order by heading), '[]'::jsonb))
    into cur from public.budget_lines where building_id = b and year_end = ye;
  if not exists (select 1 from public.accounts_versions where building_id = b) then
    insert into public.accounts_versions (org_id, building_id, n, year_end, figs, changes, by_id) values (o, b, 1, ye, cur, '{}', null);
  end if;
  for h in select * from jsonb_array_elements(new_figs->'budget') loop
    if (h->>'budget')::numeric < 0 or (h->>'actual')::numeric < 0 then raise exception 'Budget and actual must be 0 or more.'; end if;
    update public.budget_lines set budget = (h->>'budget')::numeric, actual = (h->>'actual')::numeric
     where building_id = b and year_end = ye and (case when h ? 'id' then id = (h->>'id')::uuid else heading = h->>'heading' end);
    if not found then raise exception '"%" is not a budget heading for this building.', h->>'heading'; end if;
  end loop;
  if new_figs ? 'reserve' then
    if (new_figs->>'reserve')::numeric < 0 then raise exception 'The reserve fund must be 0 or more.'; end if;
    update public.buildings set reserve = (new_figs->>'reserve')::numeric where id = b;
  end if;
  select coalesce(max(n), 0) + 1 into n_ from public.accounts_versions where building_id = b;
  insert into public.accounts_versions (org_id, building_id, n, year_end, figs, changes, file_name, file_path, restored_from, by_id)
  values (o, b, n_, ye, new_figs, change_list, file_name, file_path, restored_from, auth.uid());
  return n_;
end $$;
grant execute on function public.apply_accounts(uuid, jsonb, text[], text, text, integer) to authenticated;

-- accounts files kept alongside each version (skipped where there is no storage, as in the local test database)
do $do$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public) values ('v14-accounts-files', 'v14-accounts-files', false) on conflict do nothing;
    drop policy if exists accfiles_read on storage.objects;
    create policy accfiles_read on storage.objects for select to authenticated using (bucket_id = 'v14-accounts-files' and public.can_edit_building(((storage.foldername(name))[2])::uuid));
    drop policy if exists accfiles_write on storage.objects;
    create policy accfiles_write on storage.objects for insert to authenticated with check (bucket_id = 'v14-accounts-files' and (storage.foldername(name))[1] = public.my_org()::text and public.can_edit_building(((storage.foldername(name))[2])::uuid));
  end if;
end $do$;

/* Leaseholders see the approved invoices behind their service charge: supplier, heading, what for, amount and date only.
   Nothing awaiting a decision, no approver, no reasons. */
drop function if exists public.building_spend(uuid);
create or replace function public.building_spend(b uuid)
returns table (heading text, supplier text, description text, amount numeric, date date)
language sql stable security definer set search_path = public as $$
  select i.heading, i.supplier, i.description, i.amount, i.date from public.invoices i
   where i.building_id = b and i.status in ('Approved','Paid') and i.date > public.year_end_of(current_date) - interval '1 year'
     and public.my_role() = 'leaseholder' and public.can_see_building(b)
   order by i.date desc $$;
grant execute on function public.building_spend(uuid) to authenticated;

-- Direct Debit interest: a leaseholder can say they would like Direct Debit; staff count how many asked.
alter table public.units add column if not exists wants_dd timestamptz;
create or replace function public.want_direct_debit(yes boolean default true) returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'leaseholder' then raise exception 'Only leaseholders can ask for Direct Debit.'; end if;
  update public.units set wants_dd = case when yes then now() else null end where id = (select unit_id from public.profiles where id = auth.uid());
end $$;
grant execute on function public.want_direct_debit(boolean) to authenticated;

do $do$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.accounts_versions; exception when duplicate_object then null; end;
  end if;
end $do$;
