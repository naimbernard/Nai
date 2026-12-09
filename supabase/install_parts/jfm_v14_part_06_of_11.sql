-- JFM V14 setup, part 6 of 11. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 6 of 11 done
begin;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.bank_accounts, public.bank_tx, public.manual_payments, public.reconciliations; exception when duplicate_object then null; end;
  end if;
end $$;

-- ===== 20261209000005_team.sql =====
-- JFM Property Platform V14 alpha 6: team management, task assignment between colleagues, notifications, clients.

alter table public.profiles add column if not exists active boolean not null default true;

alter table public.profiles add column if not exists email text;

alter table public.clients add column if not exists notes text;

-- The CEO and senior managers already manage the team through profiles_update_self (core). Extra rules below.

-- Nobody makes themselves or anyone else a master admin unless they already are one, and nobody changes their own role.
create or replace function public.protect_roles() returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role then
    if old.id = auth.uid() then raise exception 'You cannot change your own role.'; end if;
    if (new.role = 'admin' or old.role = 'admin') and public.my_role() <> 'admin' then raise exception 'Only a master admin can change a master admin.'; end if;
    if new.role in ('leaseholder','tenant') <> (old.role in ('leaseholder','tenant')) then raise exception 'Staff and residents cannot be swapped.'; end if;
  end if;
  if new.sees_all is distinct from old.sees_all and not public.is_top() then raise exception 'Only the CEO or a senior manager can change who sees every building.'; end if;
  return new;
end $$;

drop trigger if exists protect_roles on public.profiles;

create trigger protect_roles before update on public.profiles for each row execute function public.protect_roles();

-- Task assignment lives on tasks.assign:
--   { status: Sent | Accepted | Declined | Escalated, from, to, note, at, seen_at, reason, new_due, escalated_to }
-- Who may move it on is checked here, so the rules hold whatever app is used.
create or replace function public.assign_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare a jsonb := new.assign; o jsonb := old.assign; st text; ost text; me uuid := auth.uid(); target public.profiles;
begin
  if a is not distinct from o or a is null then return new; end if;
  st := a->>'status'; ost := o->>'status';
  if st = 'Sent' and (ost is distinct from 'Sent' or (a->>'to') is distinct from (o->>'to')) then
    if not (public.can_edit_building(new.building_id) or public.is_top() or (o->>'to')::uuid = me) then raise exception 'You cannot assign this work.'; end if;
    select * into target from public.profiles where id = (a->>'to')::uuid;
    if target.id is null or target.role in ('leaseholder','tenant') or not target.active then raise exception 'Choose a colleague.'; end if;
    if target.away then raise exception '% is away. Send it to their cover instead.', target.short_name; end if;
    if target.id = me then raise exception 'You cannot assign work to yourself. Make yourself responsible instead.'; end if;
    if ost = 'Escalated' and coalesce(trim(a->>'note'), '') = '' then raise exception 'Write a note when you choose who takes it.'; end if;
    new.assign := a || jsonb_build_object('from', me, 'at', now(), 'seen_at', null);
  elsif st in ('Accepted','Declined') and ost = 'Sent' then
    if (o->>'to')::uuid is distinct from me then raise exception 'Only the person it was sent to can answer.'; end if;
    if st = 'Declined' and coalesce(trim(a->>'reason'), '') = '' then raise exception 'Say why you are declining.'; end if;
    new.assign := a || jsonb_build_object('answered_at', now());
    if st = 'Accepted' then new.owner_id := me; end if;
  elsif st = 'Escalated' then
    if (o->>'from')::uuid is distinct from me and not public.is_top() then raise exception 'Only the sender can send this to a manager.'; end if;
    new.assign := a || jsonb_build_object('escalated_at', now());
  elsif st = 'Taken back' then
    if (o->>'from')::uuid is distinct from me and not public.is_top() then raise exception 'Only the sender can take this back.'; end if;
    new.owner_id := me;
  elsif st = 'Handed back' and ost = 'Accepted' then
    if (o->>'to')::uuid is distinct from me then raise exception 'Only the person doing the work can hand it back.'; end if;
    if coalesce(trim(a->>'reason'), '') = '' then raise exception 'Say why you are handing it back.'; end if;
    new.owner_id := (o->>'from')::uuid;
  elsif st = ost and (a->>'seen_at') is not null and (o->>'seen_at') is null then
    null; -- marking a pop up as seen
  elsif st = ost and (a->>'new_due_ok') is not null then
    if (o->>'from')::uuid is distinct from me then raise exception 'Only the sender can agree a new date.'; end if;
    if (a->>'new_due_ok')::boolean then new.due := (o->>'new_due')::date; end if;
  else
    raise exception 'That change to the assignment is not allowed.';
  end if;
  return new;
end $$;

drop trigger if exists assign_rules on public.tasks;

create trigger assign_rules before update on public.tasks for each row execute function public.assign_rules();

grant select, update on public.profiles to authenticated;

-- ===== 20261209000006_comms.sql =====
-- JFM Property Platform V14 alpha 7: building and personal inboxes, notices, residents reporting issues, personal settings.

alter table public.profiles add column if not exists prefs jsonb not null default '{}'::jsonb;

-- theme, reduce motion, phone alerts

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

commit;
select 'Part 6 of 11 done' as result;
-- END OF PART 6 OF 11
