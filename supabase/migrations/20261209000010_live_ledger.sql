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
