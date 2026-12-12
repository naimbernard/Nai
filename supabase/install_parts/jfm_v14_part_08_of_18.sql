-- JFM V14 setup, part 8 of 18. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 8 of 18 done
begin;

do $do$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.accounts_versions; exception when duplicate_object then null; end;
  end if;
end $do$;

-- ===== 20261209000009_reminders.sql =====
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

-- ===== 20261209000010_live_ledger.sql =====
-- V14 alpha 15: the platform is now the task manager (instead of Asana) and the finance system (instead of Blockman).
-- Every change to accounts and works is sealed into a tamper evident ledger, confirmed back live to the person who
-- made it, and stamped with the exact date and time from the database clock.

-- 1. Seal: each activity entry carries a hash of the previous entry for the same company plus its own content.
--    Changing or removing any past entry breaks every hash after it, which verify_ledger() reports.
alter table public.activity add column if not exists seq bigint;

alter table public.activity add column if not exists hash text;

create index if not exists activity_org_seq_idx on public.activity (org_id, seq desc);

create index if not exists activity_actor_idx on public.activity (actor_id, at desc);

create or replace function public.ledger_hash(prev text, a public.activity) returns text
language sql immutable as $$
  select encode(sha256(convert_to(concat_ws('|', coalesce(prev, 'start'), a.seq::text, a.org_id::text, coalesce(a.building_id::text, ''),
    a.table_name, coalesce(a.row_id::text, ''), a.action, coalesce(a.actor_id::text, ''),
    to_char(a.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), coalesce(a.before::text, ''), coalesce(a.after::text, '')), 'UTF8')), 'hex')
$$;

create or replace function public.seal_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare last record;
begin
  perform pg_advisory_xact_lock(hashtext('ledger:' || new.org_id::text));
  select seq, hash into last from public.activity where org_id = new.org_id and seq is not null order by seq desc limit 1;
  new.at := clock_timestamp();
  new.seq := coalesce(last.seq, 0) + 1;
  new.hash := public.ledger_hash(last.hash, new);
  return new;
end $$;

drop trigger if exists seal_activity on public.activity;

create trigger seal_activity before insert on public.activity for each row execute function public.seal_activity();

-- Nothing, not even the database owner by accident, may rewrite or remove the record.
create or replace function public.ledger_locked() returns trigger language plpgsql as $$
begin raise exception 'The change record cannot be edited or deleted.'; end $$;

drop trigger if exists ledger_locked on public.activity;

create trigger ledger_locked before update or delete on public.activity for each row execute function public.ledger_locked();

-- Seal any entries written before this migration, oldest first.
do $$ declare r public.activity; prev text; n bigint; o uuid; begin
  alter table public.activity disable trigger ledger_locked;
  for r in select * from public.activity where seq is null order by org_id, at, id loop
    if o is distinct from r.org_id then o := r.org_id; prev := null; n := 0; end if;
    n := n + 1; r.seq := n;
    update public.activity set seq = n, hash = public.ledger_hash(prev, r) where id = r.id;
    prev := public.ledger_hash(prev, r);
  end loop;
  alter table public.activity enable trigger ledger_locked;
end $$;

-- Checks the whole chain for your company. Top level only.
create or replace function public.verify_ledger() returns table (entries bigint, intact boolean, broken_at bigint, last_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare r public.activity; prev text; n bigint := 0; bad bigint; expect bigint := 1; lst timestamptz;
begin
  if not public.is_top() then raise exception 'Only the CEO and senior managers can check the change record.'; end if;
  for r in select * from public.activity where org_id = public.my_org() order by seq loop
    n := n + 1; lst := r.at;
    if bad is null and (r.seq <> expect or r.hash is distinct from public.ledger_hash(prev, r)) then bad := r.seq; end if;
    prev := r.hash; expect := r.seq + 1;
  end loop;
  return query select n, bad is null, bad, lst;
end $$;

-- 2. More finance records are logged: published accounts versions.
drop trigger if exists log_activity on public.accounts_versions;

create trigger log_activity after insert or update or delete on public.accounts_versions for each row execute function public.log_activity();

-- 3. Who can read the record. You always see your own changes (so they can be confirmed back to you);
--    building changes go to staff on that building and top level; personal tasks stay private to their author.
drop policy if exists activity_read on public.activity;

create policy activity_read on public.activity for select to authenticated using (
  org_id = public.my_org() and (
    actor_id = auth.uid()
    or (public.is_staff() and building_id is not null and (public.is_top() or public.can_see_building(building_id)))
    or (public.is_top() and building_id is null and table_name not in ('tasks','task_steps','task_notes','task_files'))));

-- 4. Live: the record itself is streamed, so the person who saved sees the database confirm it.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.activity; exception when duplicate_object then null; end;
  end if;
end $$;

-- ===== 20261209000011_contracts.sql =====
-- V14.1: invoice numbers on every invoice, and live contracts for each building, linked to compliance.

-- 1. The supplier's own invoice number. The same number from the same supplier on the same building is refused,
--    so an invoice can never be entered (and paid) twice.
alter table public.invoices add column if not exists inv_no text check (inv_no is null or length(inv_no) between 1 and 40);

create unique index if not exists invoices_no_once on public.invoices (building_id, lower(coalesce(contractor_id::text, supplier)), lower(inv_no)) where inv_no is not null;

commit;
select 'Part 8 of 18 done' as result;
-- END OF PART 8 OF 18
