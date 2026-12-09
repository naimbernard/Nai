-- JFM Property Platform V14 alpha 3: people, leaseholder record, mail merge letters.
-- units.details (from the core schema) holds contact details, who lives there, fire help and emergency contact.

create table if not exists public.letters (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  kind text not null check (kind in ('leaseholder','tenant')),
  to_name text not null,
  address text,
  subject text not null check (length(subject) between 1 and 200),
  body text not null,
  template text,
  batch uuid,
  emailed boolean not null default false,
  date date not null default current_date,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists letters_unit_idx on public.letters (unit_id, date desc);
create index if not exists letters_building_idx on public.letters (building_id, date desc);

alter table public.letters enable row level security;
drop trigger if exists fill_org on public.letters;
create trigger fill_org before insert on public.letters for each row execute function public.fill_org();
drop trigger if exists log_activity on public.letters;
create trigger log_activity after insert or update or delete on public.letters for each row execute function public.log_activity();

-- Staff on the building see and write every letter. A resident sees only letters addressed to them:
-- the leaseholder of the flat for leaseholder letters, the tenant of the flat for tenant letters.
drop policy if exists letters_read on public.letters;
create policy letters_read on public.letters for select to authenticated using (
  (public.is_staff() and public.can_see_building(building_id))
  or (unit_id = (select unit_id from public.profiles where id = auth.uid()) and kind::text = public.my_role()::text));
drop policy if exists letters_write on public.letters;
create policy letters_write on public.letters for all to authenticated
  using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());

-- Letters that mention money can never go to a tenant.
create or replace function public.no_money_to_tenants() returns trigger language plpgsql as $$
begin
  if new.kind = 'tenant' and (new.subject || ' ' || new.body) ~* '(£|\mservice charge\M|\mbalance\M|\marrears\M|\minvoice\M|\mpayment\M|\mbudget\M)' then
    raise exception 'Tenants cannot be sent letters about money.';
  end if;
  return new;
end $$;
drop trigger if exists no_money on public.letters;
create trigger no_money before insert or update on public.letters for each row execute function public.no_money_to_tenants();

grant select, insert, update, delete on public.letters to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.letters; exception when duplicate_object then null; end;
  end if;
end $$;
