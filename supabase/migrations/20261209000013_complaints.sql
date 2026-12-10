-- V14.2: complaints. Residents raise them from their building's notice board and follow their progress;
-- only the JFM team moves them on. Every step is kept, with who and when, for the resident to see.

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  raised_by uuid not null references public.profiles (id) default auth.uid(),
  category text not null default 'Other' check (category in ('Repairs','Cleaning','Noise','Security','Parking','Bins and rubbish','Lifts','Staff or service','Other')),
  subject text not null check (length(trim(subject)) between 3 and 120),
  details text not null check (length(trim(details)) between 3 and 2000),
  status text not null default 'Received' check (status in ('Received','Acknowledged','In progress','Resolved','Closed')),
  response text check (response is null or length(response) <= 1000),
  task_id uuid references public.tasks (id) on delete set null,
  history jsonb not null default '[]'::jsonb,   -- [{at, status, note, by}] shown to the resident
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists complaints_building_idx on public.complaints (building_id, created_at desc);

alter table public.complaints enable row level security;
-- Residents see their own; staff on the building see all of that building's.
drop policy if exists complaints_read on public.complaints;
create policy complaints_read on public.complaints for select to authenticated using (
  org_id = public.my_org() and (raised_by = auth.uid() or (public.is_staff() and public.can_see_building(building_id))));
-- Residents raise them for their own building only.
drop policy if exists complaints_raise on public.complaints;
create policy complaints_raise on public.complaints for insert to authenticated with check (
  raised_by = auth.uid() and building_id = (select building_id from public.profiles where id = auth.uid()));
-- Only staff on the building move them on.
drop policy if exists complaints_staff on public.complaints;
create policy complaints_staff on public.complaints for update to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id));
grant select, insert, update on public.complaints to authenticated;

create or replace function public.complaint_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare me record; lead uuid; who text;
begin
  select * into me from public.profiles where id = auth.uid();
  who := coalesce(me.short_name || coalesce(' (' || me.title || ')', ''), 'JFM');
  if tg_op = 'INSERT' then
    new.org_id := coalesce(new.org_id, me.org_id); new.unit_id := coalesce(new.unit_id, me.unit_id);
    new.status := 'Received'; new.response := null; new.task_id := null;
    new.history := jsonb_build_array(jsonb_build_object('at', now(), 'status', 'Received', 'note', 'Complaint received', 'by', coalesce(me.short_name, 'Resident')));
    new.created_at := now(); new.updated_at := now();
    select lead_id into lead from public.buildings where id = new.building_id;
    if lead is not null then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, lead, 'New complaint at ' || (select name from public.buildings where id = new.building_id) || ': ' || new.subject, false);
    end if;
    return new;
  end if;
  -- Residents cannot change a complaint after raising it; staff cannot change what the resident wrote.
  if new.subject <> old.subject or new.details <> old.details or new.raised_by <> old.raised_by or new.building_id <> old.building_id then
    raise exception 'What the resident wrote cannot be changed.';
  end if;
  if new.status in ('Resolved','Closed') and new.status <> old.status and coalesce(trim(new.response), '') = '' then
    raise exception 'Say what was done before marking it %.', lower(new.status);
  end if;
  if new.status is distinct from old.status or new.response is distinct from old.response or new.task_id is distinct from old.task_id then
    new.history := old.history || jsonb_build_array(jsonb_build_object('at', now(), 'status', new.status,
      'note', coalesce(nullif(trim(new.response), ''), case when new.task_id is distinct from old.task_id and new.task_id is not null then 'Linked to a work' else 'Status changed' end), 'by', who));
    new.updated_at := now();
    if new.raised_by <> auth.uid() then
      insert into public.notifications (org_id, to_id, body, urgent) values (new.org_id, new.raised_by, 'Your complaint "' || new.subject || '" is now ' || lower(new.status) || coalesce(': ' || nullif(trim(new.response), ''), ''), false);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists complaint_rules on public.complaints;
create trigger complaint_rules before insert or update on public.complaints for each row execute function public.complaint_rules();
drop trigger if exists log_activity on public.complaints;
create trigger log_activity after insert or update or delete on public.complaints for each row execute function public.log_activity();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.complaints; exception when duplicate_object then null; end;
  end if;
end $$;
