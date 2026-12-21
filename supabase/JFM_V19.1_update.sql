-- JFM V19.1 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V19. Blocks per building, separate from schedules; calendar events, notices and shared works for chosen
-- blocks. Any V19 calendar event shared by schedule goes back to staff only. Safe to run again.
begin;
/* V19.1: blocks, set up per building, separate from service charge schedules.
   A lease may allow only one schedule while the development has five blocks. Each building now has its own list of
   blocks and every flat can be put in one. Calendar events, notice board posts and works shared with residents can be
   limited to chosen blocks, so only the residents of those blocks see them and are told, whoever pays for it. */

create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists blocks_name on public.blocks (building_id, lower(name));
alter table public.units add column if not exists block_id uuid references public.blocks (id) on delete set null;
create index if not exists units_block_idx on public.units (block_id);

alter table public.blocks enable row level security;
drop trigger if exists fill_org on public.blocks;
create trigger fill_org before insert on public.blocks for each row execute function public.fill_org();
drop trigger if exists log_activity on public.blocks;
create trigger log_activity after insert or update or delete on public.blocks for each row execute function public.log_activity();
drop policy if exists blocks_read on public.blocks;
create policy blocks_read on public.blocks for select to authenticated using (public.can_see_building(building_id));
drop policy if exists blocks_write on public.blocks;
create policy blocks_write on public.blocks for all to authenticated using (public.can_edit_building(building_id)) with check (public.can_edit_building(building_id) and org_id = public.my_org());
grant select, insert, update, delete on public.blocks to authenticated;

/* Staff put flats in a block (or take them out with blk null). */
create or replace function public.assign_block(b uuid, flats uuid[], blk uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int; bn text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can set blocks.'; end if;
  if blk is not null and not exists (select 1 from public.blocks where id = blk and building_id = b) then raise exception 'That block is not in this building.'; end if;
  update public.units set block_id = blk where building_id = b and id = any (flats);
  get diagnostics n = row_count;
  select name into bn from public.blocks where id = blk;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, after)
  values ((select org_id from public.buildings where id = b), b, 'blocks', coalesce(blk, b), 'update', auth.uid(), jsonb_build_object('summary', n || ' flat' || case when n = 1 then '' else 's' end || case when blk is null then ' taken out of their block' else ' put in ' || bn end));
  return n;
end $$;
grant execute on function public.assign_block(uuid, uuid[], uuid) to authenticated;

create or replace function public.my_block() returns uuid language sql stable security definer set search_path = public as $$
  select u.block_id from public.profiles p join public.units u on u.id = p.unit_id where p.id = auth.uid() $$;
grant execute on function public.my_block() to authenticated;

create or replace function public.blocks_ok(b uuid, ids uuid[]) returns boolean language sql stable security definer set search_path = public as $$
  select ids is null or not exists (select 1 from unnest(ids) x where not exists (select 1 from public.blocks k where k.id = x and k.building_id = b)) $$;

/* ---------- Calendar events now use blocks ---------- */
/* Events shared by schedule in V19 are taken back to staff only, so nobody sees what they should not. */
update public.key_dates set audience = 'Staff', blocks = null where blocks is not null and not public.blocks_ok(building_id, blocks);

create or replace function public.key_date_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.audience = 'All residents' and public.mentions_money(new.what || ' ' || coalesce(new.details, '')) then
    raise exception 'Events for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  if new.blocks is not null and cardinality(new.blocks) = 0 then new.blocks := null; end if;
  if not public.blocks_ok(new.building_id, new.blocks) then raise exception 'Choose blocks from this building.'; end if;
  if new.audience = 'Staff' then new.blocks := null; end if;
  if new.po_id is not null and not exists (select 1 from public.purchase_orders o where o.id = new.po_id and o.building_id = new.building_id
       and o.status in ('Issued','Invoiced') and coalesce(o.cx_status, 'New') not in ('New','Declined')) then
    raise exception 'Only a job the contractor has accepted can be put on the calendar.';
  end if;
  return new;
end $$;

create or replace function public.key_date_tell() returns trigger language plpgsql security definer set search_path = public as $$
declare bname text;
begin
  if new.audience <> 'Staff' and (tg_op = 'INSERT' or old.audience = 'Staff') then
    select name into bname from public.buildings where id = new.building_id;
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'New on the ' || bname || ' calendar: ' || new.what || ', ' || to_char(new.date, 'DD Mon YYYY') || coalesce(' to ' || to_char(new.ends, 'DD Mon YYYY'), '') || '.', false,
           '/buildings/' || new.building_id || '?tab=calendar'
      from public.profiles p join public.units u on u.id = p.unit_id
     where p.building_id = new.building_id
       and (p.role::text = 'leaseholder' or (new.audience = 'All residents' and p.role::text = 'tenant'))
       and (new.blocks is null or u.block_id = any (new.blocks));
  end if;
  return new;
end $$;

create or replace function public.resident_calendar(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me record; blk uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.building_id is distinct from b or me.role::text not in ('leaseholder','tenant') then return '[]'::jsonb; end if;
  select block_id into blk from public.units where id = me.unit_id;
  return coalesce((select jsonb_agg(x order by x->>'date') from (
    select jsonb_build_object('id', k.id, 'kind', k.kind, 'title', k.what, 'details', k.details, 'date', k.date, 'ends', k.ends, 'every', k.every,
      'blocks', (select string_agg(bl.name, ', ' order by bl.sort, bl.name) from public.blocks bl where bl.id = any (k.blocks))) x
      from public.key_dates k
     where k.building_id = b and k.audience <> 'Staff'
       and (k.audience = 'All residents' or me.role::text = 'leaseholder')
       and (k.blocks is null or blk = any (k.blocks) or exists (select 1 from public.rmc_members m where m.profile_id = me.id and m.building_id = b and m.active))
       and coalesce(k.ends, k.date) >= current_date - 60
    union all
    select jsonb_build_object('id', w->>'id', 'kind', 'Works', 'title', w->>'title', 'details', w->>'description', 'date', w->>'due', 'ends', null, 'every', null, 'blocks', null, 'work', true)
      from jsonb_array_elements(public.resident_works(b)) w where w->>'due' is not null and (w->>'stage')::int < 4
  ) s), '[]'::jsonb);
end $$;

/* ---------- Notices for chosen blocks ---------- */
alter table public.notices add column if not exists blocks uuid[];
drop policy if exists notices_read on public.notices;
create policy notices_read on public.notices for select to authenticated using (
  public.can_see_building(building_id) and (public.is_staff()
    or ((ends is null or ends >= current_date) and (audience = 'All residents' or public.my_role() = 'leaseholder')
        and (blocks is null or public.my_block() = any (blocks) or public.my_rmc() = building_id))));
create or replace function public.notice_blocks_check() returns trigger language plpgsql as $$
begin
  if new.blocks is not null and cardinality(new.blocks) = 0 then new.blocks := null; end if;
  if not public.blocks_ok(new.building_id, new.blocks) then raise exception 'Choose blocks from this building.'; end if;
  return new;
end $$;
drop trigger if exists notice_blocks_check on public.notices;
create trigger notice_blocks_check before insert or update on public.notices for each row execute function public.notice_blocks_check();

/* ---------- Works shared with residents of chosen blocks ---------- */
alter table public.tasks add column if not exists blocks uuid[];
create or replace function public.task_blocks_check() returns trigger language plpgsql as $$
begin
  if new.blocks is not null and cardinality(new.blocks) = 0 then new.blocks := null; end if;
  if new.building_id is null then new.blocks := null; end if;
  if not public.blocks_ok(new.building_id, new.blocks) then raise exception 'Choose blocks from this building.'; end if;
  return new;
end $$;
drop trigger if exists task_blocks_check on public.tasks;
create trigger task_blocks_check before insert or update on public.tasks for each row execute function public.task_blocks_check();

create or replace function public.resident_works(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'org_id', t.org_id, 'building_id', t.building_id, 'ref', t.ref, 'title', t.title, 'category', t.category,
    'priority', t.priority, 'stage', t.stage, 'due', t.due, 'visibility', t.visibility, 'description', t.description, 'created_at', t.created_at, 'updated_at', t.updated_at,
    'owner_id', null, 'internal_note', null, 'assign', null, 'repeat', null,
    'my_flat', wf.unit_id is not null, 'can_comment', coalesce(wf.can_comment, false)) order by t.due nulls last), '[]'::jsonb)
  from public.tasks t
  join public.profiles me on me.id = auth.uid() and me.building_id = t.building_id and me.role::text in ('leaseholder','tenant')
  left join public.units mu on mu.id = me.unit_id
  left join public.work_flats wf on wf.task_id = t.id and wf.unit_id = me.unit_id
  where t.building_id = b and ((t.visibility = 'Residents' and (t.blocks is null or mu.block_id = any (t.blocks) or me.unit_id is null)) or wf.unit_id is not null) $$;

do $$ begin
  begin alter publication supabase_realtime add table public.blocks; exception when others then null; end;
end $$;

commit;
