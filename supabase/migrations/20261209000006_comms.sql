-- JFM Property Platform V14 alpha 7: building and personal inboxes, notices, residents reporting issues, personal settings.

alter table public.profiles add column if not exists prefs jsonb not null default '{}'::jsonb;  -- theme, reduce motion, phone alerts

create table if not exists public.emails (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid references public.buildings (id) on delete cascade,   -- building inbox
  owner_id uuid references public.profiles (id) on delete cascade,       -- personal inbox
  dir text not null check (dir in ('in','out')),
  from_name text, from_email text,
  to_text text,
  rcpts jsonb not null default '[]'::jsonb,                               -- [{ name, email, kind: leaseholder | tenant | other, unit }]
  subject text not null default '(no subject)',
  body text not null default '',
  status text not null default 'Received' check (status in ('Received','Draft','Queued','Sent','Failed')),
  sent_by uuid references public.profiles (id),
  read_at timestamptz,
  task_ids uuid[] not null default '{}',
  reply_to uuid references public.emails (id),
  created_at timestamptz not null default now(),
  check ((building_id is null) <> (owner_id is null))
);
create index if not exists emails_building_idx on public.emails (building_id, created_at desc);
create index if not exists emails_owner_idx on public.emails (owner_id, created_at desc);

create table if not exists public.notices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  body text not null,
  audience text not null default 'All residents' check (audience in ('All residents','Leaseholders')),
  pinned boolean not null default false,
  ends date,
  emailed boolean not null default false,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.notice_reads (
  notice_id uuid not null references public.notices (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  read_at timestamptz not null default now(),
  primary key (notice_id, profile_id)
);

/* Money never goes to tenants: an email with a tenant on it, or a notice for all residents, cannot mention money. */
create or replace function public.mentions_money(t text) returns boolean language sql immutable as $$
  select t ~* '(£|\mservice charge\M|\mbalance\M|\marrears\M|\minvoice\M|\mpayment\M|\mbudget\M)' $$;
create or replace function public.email_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.dir = 'out' then
    if exists (select 1 from jsonb_array_elements(new.rcpts) r where r->>'kind' = 'tenant') and public.mentions_money(new.subject || ' ' || new.body) then
      raise exception 'This email mentions money and has tenants on it. Send it to leaseholders only.';
    end if;
    if tg_op = 'INSERT' then new.sent_by := auth.uid(); end if;
  end if;
  if tg_op = 'INSERT' and new.dir = 'in' and auth.uid() is not null and not public.is_staff() then
    -- a resident reporting an issue: always to their own building's inbox, from themselves
    if new.building_id is distinct from (select building_id from public.profiles where id = auth.uid()) then raise exception 'You can only write to your own building.'; end if;
    new.from_name := (select full_name from public.profiles where id = auth.uid()); new.status := 'Received'; new.owner_id := null;
  end if;
  return new;
end $$;
drop trigger if exists email_rules on public.emails;
create trigger email_rules before insert or update on public.emails for each row execute function public.email_rules();

create or replace function public.notice_rules() returns trigger language plpgsql as $$
begin
  if new.audience = 'All residents' and public.mentions_money(new.title || ' ' || new.body) then
    raise exception 'Notices for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  return new;
end $$;
drop trigger if exists notice_rules on public.notices;
create trigger notice_rules before insert or update on public.notices for each row execute function public.notice_rules();

do $$ declare t text; begin
  foreach t in array array['emails','notices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists fill_org on public.%I', t);
    execute format('create trigger fill_org before insert on public.%I for each row execute function public.fill_org()', t);
    execute format('drop trigger if exists log_activity on public.%I', t);
    execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
  end loop;
end $$;
alter table public.notice_reads enable row level security;

drop policy if exists emails_read on public.emails;
create policy emails_read on public.emails for select to authenticated using (
  (building_id is not null and public.is_staff() and public.can_see_building(building_id)) or owner_id = auth.uid());
drop policy if exists emails_write on public.emails;
create policy emails_write on public.emails for all to authenticated
  using ((building_id is not null and public.can_edit_building(building_id)) or owner_id = auth.uid())
  with check (org_id = public.my_org() and ((building_id is not null and public.can_edit_building(building_id)) or owner_id = auth.uid()));
drop policy if exists emails_report on public.emails;
create policy emails_report on public.emails for insert to authenticated with check (
  not public.is_staff() and dir = 'in' and org_id = public.my_org() and building_id = (select building_id from public.profiles where id = auth.uid()));

drop policy if exists notices_read on public.notices;
create policy notices_read on public.notices for select to authenticated using (
  public.can_see_building(building_id) and (public.is_staff()
    or ((ends is null or ends >= current_date) and (audience = 'All residents' or public.my_role() = 'leaseholder'))));
drop policy if exists notices_write on public.notices;
create policy notices_write on public.notices for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());

drop policy if exists reads_own on public.notice_reads;
create policy reads_own on public.notice_reads for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
drop policy if exists reads_staff on public.notice_reads;
create policy reads_staff on public.notice_reads for select to authenticated using (
  public.is_staff() and exists (select 1 from public.notices n where n.id = notice_id and public.can_see_building(n.building_id)));

grant select, insert, update, delete on public.emails, public.notices, public.notice_reads to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.emails, public.notices, public.notice_reads; exception when duplicate_object then null; end;
  end if;
end $$;
