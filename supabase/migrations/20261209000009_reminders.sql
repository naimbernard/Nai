-- JFM Property Platform V14 alpha 13: reminders on personal tasks.

alter table public.tasks add column if not exists remind timestamptz, add column if not exists reminded boolean not null default false;

-- A new reminder time fires once more.
create or replace function public.remind_reset() returns trigger language plpgsql as $$
begin
  if new.remind is distinct from old.remind then new.reminded := false; end if;
  return new;
end $$;
drop trigger if exists remind_reset on public.tasks;
create trigger remind_reset before update of remind on public.tasks for each row execute function public.remind_reset();

/* Sends each due reminder once, to the bell of the person whose task it is. Run every minute by pg_cron where it is available. */
create or replace function public.task_reminders() returns integer language plpgsql security definer set search_path = public as $$
declare t record; n integer := 0;
begin
  for t in select * from public.tasks where remind is not null and not reminded and remind <= now() and stage < 4 loop
    insert into public.notifications (org_id, to_id, body, task_id)
    values (t.org_id, coalesce(t.owner_id, t.created_by), 'Reminder: ' || t.title || coalesce(', due ' || to_char(t.due, 'FMDD Mon YYYY'), ''), t.id);
    update public.tasks set reminded = true where id = t.id; n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.task_reminders() from public, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('jfm-task-reminders', '* * * * *', 'select public.task_reminders()');
  end if;
end $$;

-- Legal matters: Section 20 consultations, arrears recovery, insurance claims, lease queries, disputes. Staff only.
create table if not exists public.legal_matters (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  type text not null check (type in ('Section 20','Arrears recovery','Insurance claim','Lease query','Dispute')),
  title text not null check (length(title) between 1 and 140),
  stage smallint not null default 0 check (stage between 0 and 3),
  next_action date,
  note text,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists legal_building_idx on public.legal_matters (building_id);
do $$ begin
  alter table public.legal_matters enable row level security;
  drop trigger if exists fill_org on public.legal_matters;
  create trigger fill_org before insert on public.legal_matters for each row execute function public.fill_org();
  drop trigger if exists log_activity on public.legal_matters;
  create trigger log_activity after insert or update or delete on public.legal_matters for each row execute function public.log_activity();
end $$;
drop policy if exists legal_read on public.legal_matters;
create policy legal_read on public.legal_matters for select to authenticated using (public.is_staff() and public.can_see_building(building_id));
drop policy if exists legal_write on public.legal_matters;
create policy legal_write on public.legal_matters for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());
grant select, insert, update, delete on public.legal_matters to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.legal_matters; exception when duplicate_object then null; end;
  end if;
end $$;

-- A resident's report keeps who sent it (sent_by), so they can be told when it is being handled.
create or replace function public.email_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.dir = 'out' then
    if exists (select 1 from jsonb_array_elements(new.rcpts) r where r->>'kind' = 'tenant') and public.mentions_money(new.subject || ' ' || new.body) then
      raise exception 'This email mentions money and has tenants on it. Send it to leaseholders only.';
    end if;
    if tg_op = 'INSERT' then new.sent_by := auth.uid(); end if;
  end if;
  if tg_op = 'INSERT' and new.dir = 'in' and auth.uid() is not null and not public.is_staff() then
    if new.building_id is distinct from (select building_id from public.profiles where id = auth.uid()) then raise exception 'You can only write to your own building.'; end if;
    new.from_name := (select full_name from public.profiles where id = auth.uid()); new.status := 'Received'; new.owner_id := null; new.sent_by := auth.uid();
  end if;
  return new;
end $$;
