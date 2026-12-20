-- JFM V14 setup, part 31 of 34. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 31 of 34 done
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

-- ===== seed.sql =====
-- Demo data, the same fictional buildings and figures as V13. People are created by scripts/demo-users.mjs.
insert into public.organisations (id, name) values ('00000000-0000-0000-0000-00000000a001', 'JFM Management') on conflict do nothing;

insert into public.clients (id, org_id, name, kind) values
 ('00000000-0000-0000-0000-0000000c0001','00000000-0000-0000-0000-00000000a001','Saffron Square RMC Ltd','Residents management company'),
 ('00000000-0000-0000-0000-0000000c0002','00000000-0000-0000-0000-00000000a001','Northfield Estates','Freeholder'),
 ('00000000-0000-0000-0000-0000000c0003','00000000-0000-0000-0000-00000000a001','Garrick Housing Association','Housing association')
on conflict do nothing;

with names(i, name, client) as (values
 (0,'Saffron Square','00000000-0000-0000-0000-0000000c0001'),(1,'Spline Place','00000000-0000-0000-0000-0000000c0002'),
 (2,'Beta Road','00000000-0000-0000-0000-0000000c0002'),(3,'Blue Lion Place','00000000-0000-0000-0000-0000000c0002'),
 (4,'Horton Kirby','00000000-0000-0000-0000-0000000c0002'),(5,'Garrick Hendon','00000000-0000-0000-0000-0000000c0003'),
 (6,'Glen Eagle Heights','00000000-0000-0000-0000-0000000c0003'),(7,'Hamilton Court','00000000-0000-0000-0000-0000000c0003'),
 (8,'Park View Estate','00000000-0000-0000-0000-0000000c0003'))
insert into public.buildings (id, org_id, client_id, name, units_count, reserve, inbox_email)
select ('00000000-0000-0000-0000-0000000b000' || i)::uuid, '00000000-0000-0000-0000-00000000a001', client::uuid, name,
       24 + ((i*13+3) % 5) * 8, (24 + ((i*13+3) % 5) * 8) * (900 + i*60),
       lower(replace(name,' ','')) || '@jfm.example'
from names on conflict do nothing;

-- flats
with sur(k, s) as (select ordinality - 1, s from unnest(array['Hughes','Okafor','Lindqvist','Barros','Nowak','Adeyemi','Castell','Whitlock','Rahman','Fenwick','Marlow','Osei','Draper','Kovacs','Ibarra','Thorne','Mensah','Radley','Suzuki','Pell']) with ordinality s),
     b as (select id, units_count, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001')
insert into public.units (org_id, building_id, unit, leaseholder, tenant, balance, lease_start, lease_term, ground_rent)
select '00000000-0000-0000-0000-00000000a001', b.id, n::text,
       (select s from sur where k = (n*7 + b.i*3) % 20),
       case when (n + b.i) % 4 = 0 then (select s from sur where k = (n*3 + b.i + 5) % 20) end,
       case when (n*5 + b.i) % 11 = 0 then 300 + ((n*97 + b.i*41) % 14) * 85 else 0 end,
       make_date(1985 + ((n*7 + b.i) % 35), 1 + ((n + b.i) % 12), 1),
       (array[99,125,999,99])[1 + ((n + b.i) % 4)],
       (array[250,100,0,350])[1 + ((n + b.i) % 4)]
from b, generate_series(1, b.units_count) n
on conflict do nothing;

update public.units set leaseholder = 'Patel', tenant = null, balance = 612
 where building_id = '00000000-0000-0000-0000-0000000b0000' and unit = '42';

update public.units set leaseholder = 'Okafor', tenant = 'Reed', balance = 0
 where building_id = '00000000-0000-0000-0000-0000000b0000' and unit = '18';

-- service charge budget for the year ending 31 March 2027
with heads(k, head, p) as (values (0,'Cleaning and grounds',.16),(1,'Repairs and maintenance',.22),(2,'Lifts',.09),(3,'Utilities',.14),(4,'Insurance',.18),(5,'Fire and safety',.08),(6,'Management fee',.13)),
     b as (select id, units_count, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001')
insert into public.budget_lines (org_id, building_id, year_end, heading, budget, actual)
select '00000000-0000-0000-0000-00000000a001', b.id, date '2027-03-31', heads.head,
       round(b.units_count*(2100+b.i*90)*heads.p/100)*100,
       round(round(b.units_count*(2100+b.i*90)*heads.p/100)*100 * (.6 + ((b.i + heads.k*3) % 6)*.1) / 10) * 10
from b, heads on conflict do nothing;

commit;
select 'Part 31 of 34 done' as result;
-- END OF PART 31 OF 34
