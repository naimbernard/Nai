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
