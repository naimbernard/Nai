-- JFM V14 setup, part 31 of 36. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 31 of 36 done
begin;

/* Staff see who is in the building's RMC on the reports and works screens. */
create or replace function public.rmc_names(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_staff() and public.can_see_building(b) then coalesce((select jsonb_object_agg(m.profile_id, m.position) from public.rmc_members m where m.building_id = b), '{}'::jsonb) else '{}'::jsonb end $$;

grant execute on function public.rmc_settings(uuid), public.rmc_set_access(uuid, text, jsonb), public.rmc_member_add(uuid, uuid, text), public.rmc_member_active(uuid, boolean),
  public.rmc_portal(), public.rmc_thread(uuid), public.rmc_comment_add(uuid, text), public.rmc_names(uuid), public.my_rmc() to authenticated;

revoke execute on function public.rmc_can(text), public.is_ceo_level() from public, anon;

grant execute on function public.rmc_can(text), public.is_ceo_level() to authenticated;

-- ===== 20261220000031_calendar_share.sql =====
/* V19: share calendar events with residents.
   A building's calendar event (key date or planned maintenance) can now run over a period (for example a section 20
   consultation, 30 days), carry a note for residents, and be shared with: all residents, or leaseholders only, of the
   whole building or chosen blocks (the building's service charge schedules). Staff only stays the default.
   Residents get a Calendar tab with the events shared with them, plus the due dates of works they can see. */

alter table public.key_dates add column if not exists ends date;

alter table public.key_dates add column if not exists details text check (details is null or length(details) <= 500);

alter table public.key_dates add column if not exists audience text not null default 'Staff';

alter table public.key_dates add column if not exists blocks uuid[];

-- schedules; null = the whole building
/* A contractor job's booked date, put on the calendar by the manager once the job is accepted. */
alter table public.key_dates add column if not exists po_id uuid references public.purchase_orders (id) on delete set null;

create unique index if not exists key_dates_po on public.key_dates (po_id) where po_id is not null;

alter table public.key_dates drop constraint if exists key_dates_kind_check;

alter table public.key_dates add constraint key_dates_kind_check check (kind in ('Key date','Planned maintenance','Section 20 consultation','Works','Access needed','Meeting','Other'));

alter table public.key_dates drop constraint if exists key_dates_audience_check;

alter table public.key_dates add constraint key_dates_audience_check check (audience in ('Staff','All residents','Leaseholders'));

alter table public.key_dates drop constraint if exists key_dates_ends_check;

alter table public.key_dates add constraint key_dates_ends_check check (ends is null or ends >= date);

alter table public.key_dates alter column what type text;

alter table public.key_dates drop constraint if exists key_dates_what_check;

alter table public.key_dates add constraint key_dates_what_check check (length(what) between 1 and 120);

/* The rules for a shared event: tenants see it only if it says nothing about money, blocks must be this building's. */
create or replace function public.key_date_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.audience = 'All residents' and public.mentions_money(new.what || ' ' || coalesce(new.details, '')) then
    raise exception 'Events for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  if new.blocks is not null then
    if cardinality(new.blocks) = 0 then new.blocks := null;
    elsif exists (select 1 from unnest(new.blocks) x where not exists (select 1 from public.schedules s where s.id = x and s.building_id = new.building_id)) then
      raise exception 'Choose blocks from this building.';
    end if;
  end if;
  if new.audience = 'Staff' then new.blocks := null; end if;
  if new.po_id is not null and not exists (select 1 from public.purchase_orders o where o.id = new.po_id and o.building_id = new.building_id
       and o.status in ('Issued','Invoiced') and coalesce(o.cx_status, 'New') not in ('New','Declined')) then
    raise exception 'Only a job the contractor has accepted can be put on the calendar.';
  end if;
  return new;
end $$;

drop trigger if exists key_date_rules on public.key_dates;

create trigger key_date_rules before insert or update on public.key_dates for each row execute function public.key_date_rules();

/* Tell the residents an event is shared with, once, when it is first shared. */
create or replace function public.key_date_tell() returns trigger language plpgsql security definer set search_path = public as $$
declare bname text;
begin
  if new.audience <> 'Staff' and (tg_op = 'INSERT' or old.audience = 'Staff') then
    select name into bname from public.buildings where id = new.building_id;
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'New on the ' || bname || ' calendar: ' || new.what || ', ' || to_char(new.date, 'DD Mon YYYY') || coalesce(' to ' || to_char(new.ends, 'DD Mon YYYY'), '') || '.', false,
           '/buildings/' || new.building_id || '?tab=calendar'
      from public.profiles p
     where p.building_id = new.building_id and p.unit_id is not null
       and (p.role::text = 'leaseholder' or (new.audience = 'All residents' and p.role::text = 'tenant'))
       and (new.blocks is null or exists (select 1 from public.apportionments a where a.unit_id = p.unit_id and a.schedule_id = any (new.blocks)));
  end if;
  return new;
end $$;

drop trigger if exists key_date_tell on public.key_dates;

create trigger key_date_tell after insert or update on public.key_dates for each row execute function public.key_date_tell();

/* A resident's calendar: shared events for them, and the due dates of works they can see. */
create or replace function public.resident_calendar(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me record;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.building_id is distinct from b or me.role::text not in ('leaseholder','tenant') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'date') from (
    select jsonb_build_object('id', k.id, 'kind', k.kind, 'title', k.what, 'details', k.details, 'date', k.date, 'ends', k.ends, 'every', k.every,
      'blocks', (select string_agg(s.name, ', ' order by s.no) from public.schedules s where s.id = any (k.blocks))) x
      from public.key_dates k
     where k.building_id = b and k.audience <> 'Staff'
       and (k.audience = 'All residents' or me.role::text = 'leaseholder')
       and (k.blocks is null or (me.unit_id is not null and exists (select 1 from public.apportionments a where a.unit_id = me.unit_id and a.schedule_id = any (k.blocks)))
            or exists (select 1 from public.rmc_members m where m.profile_id = me.id and m.building_id = b and m.active))
       and coalesce(k.ends, k.date) >= current_date - 60
    union all
    select jsonb_build_object('id', w->>'id', 'kind', 'Works', 'title', w->>'title', 'details', w->>'description', 'date', w->>'due', 'ends', null, 'every', null, 'blocks', null, 'work', true)
      from jsonb_array_elements(public.resident_works(b)) w where w->>'due' is not null and (w->>'stage')::int < 4
  ) s), '[]'::jsonb);
end $$;

grant execute on function public.resident_calendar(uuid) to authenticated;

-- ===== 20261220000032_blocks.sql =====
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

commit;
select 'Part 31 of 36 done' as result;
-- END OF PART 31 OF 36
