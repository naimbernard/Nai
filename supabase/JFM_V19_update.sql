-- JFM V19 update: run once in Supabase (SQL Editor, New query, paste, Run; choose "Run without RLS" if asked).
-- For a database on V18.1. RMC accounts (resident management companies) with access set by the CEO per building,
-- and calendar events shared with residents, leaseholders or chosen blocks, including accepted contractor jobs. Safe to run again.
begin;
/* V19: Resident Management Company (RMC) accounts.
   On request, the CEO (or a master admin) gives a building's RMC its own account(s): directors or the company
   secretary. They see more of their building than a leaseholder, within limits the CEO sets per building, and
   interact with jobs: comment on works and request new ones.

   What an RMC account can be given (per building, CEO only):
     works          works in progress and recently completed (title, stage, due, public description)
     works_comment  a conversation with the team on each work
     works_request  ask for a new job (lands in Reports (BR), marked as from the RMC)
     compliance     compliance register, insurance and site inspection results
     budget         this year's budget against spend, by heading
     reports        maintenance reported by residents, anonymised (no names or flats)
     invoices       supplier invoices on the building (supplier, heading, amount, status)
     arrears        the total owed by leaseholders (never who owes what)
   Never: residents' personal details, individual balances, staff notes, bank details, or other buildings.

   An RMC account is a resident-type profile (role leaseholder) with no flat, linked in rmc_members. It does not vote
   in residents' polls and is not counted as a resident. If a director is also a leaseholder, they keep a separate
   resident login for their flat. */

create table if not exists public.rmc_access (
  building_id uuid primary key references public.buildings (id) on delete cascade,
  org_id uuid not null references public.organisations (id),
  company text not null default '' check (length(company) <= 120),
  perms jsonb not null default '{"works":true,"works_comment":true,"works_request":true,"compliance":true,"budget":true,"reports":true,"invoices":false,"arrears":false}'::jsonb,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
create table if not exists public.rmc_members (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  position text not null default 'Director' check (length(position) between 2 and 60),
  active boolean not null default true,
  added_by uuid references public.profiles (id),
  added_at timestamptz not null default now()
);
create table if not exists public.rmc_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  author_id uuid not null references public.profiles (id) default auth.uid(),
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
alter table public.rmc_access enable row level security;
alter table public.rmc_members enable row level security;
alter table public.rmc_comments enable row level security;
revoke all on public.rmc_access, public.rmc_members, public.rmc_comments from anon, authenticated;

create or replace function public.is_ceo_level() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role::text in ('ceo','admin') from public.profiles where id = auth.uid()), false) $$;
/* The building of the signed in RMC account, if any. */
create or replace function public.my_rmc() returns uuid language sql stable security definer set search_path = public as $$
  select m.building_id from public.rmc_members m where m.profile_id = auth.uid() and m.active $$;
create or replace function public.rmc_can(p text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (a.perms->>p)::boolean from public.rmc_access a where a.building_id = public.my_rmc()), false) $$;

/* An RMC account is not a resident: no polls. */
create or replace function public.poll_vote(p uuid, pick int) returns void language plpgsql security definer set search_path = public as $$
declare pl public.polls; me record;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into pl from public.polls where id = p;
  if pl.id is null or me.building_id is distinct from pl.building_id or me.role::text not in ('leaseholder','tenant') or me.unit_id is null
     or (pl.audience = 'Leaseholders' and me.role::text <> 'leaseholder') then raise exception 'This poll is not open to you.'; end if;
  if pl.status <> 'Open' or pl.closes_on < current_date then raise exception 'This poll has closed.'; end if;
  if pick is null or pick < 0 or pick >= jsonb_array_length(pl.options) then raise exception 'Choose one of the answers.'; end if;
  insert into public.poll_votes (poll_id, profile_id, unit_id, choice) values (p, me.id, me.unit_id, pick)
  on conflict (poll_id, profile_id) do update set choice = excluded.choice, voted_at = now();
end $$;

/* ---------- CEO: settings and accounts ---------- */
create or replace function public.rmc_settings(b uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_staff() and public.can_see_building(b)) then return null; end if;
  return jsonb_build_object(
    'company', (select company from public.rmc_access where building_id = b),
    'perms', coalesce((select perms from public.rmc_access where building_id = b), '{"works":true,"works_comment":true,"works_request":true,"compliance":true,"budget":true,"reports":true,"invoices":false,"arrears":false}'::jsonb),
    'set_up', exists (select 1 from public.rmc_access where building_id = b),
    'can_edit', public.is_ceo_level() and public.can_see_building(b),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email, 'position', m.position, 'active', m.active, 'added_at', m.added_at) order by p.full_name)
       from public.rmc_members m join public.profiles p on p.id = m.profile_id where m.building_id = b), '[]'::jsonb));
end $$;

create or replace function public.rmc_set_access(b uuid, co text, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare k text; clean jsonb := '{}'::jsonb; bname text;
begin
  if not (public.is_ceo_level() and public.can_see_building(b)) then raise exception 'Only the CEO can set RMC access.'; end if;
  foreach k in array array['works','works_comment','works_request','compliance','budget','reports','invoices','arrears'] loop
    clean := clean || jsonb_build_object(k, coalesce((p->>k)::boolean, false));
  end loop;
  if not (clean->>'works')::boolean then clean := clean || '{"works_comment":false}'::jsonb; end if;
  insert into public.rmc_access (building_id, org_id, company, perms, updated_by, updated_at)
  values (b, (select org_id from public.buildings where id = b), trim(coalesce(co, '')), clean, auth.uid(), now())
  on conflict (building_id) do update set company = excluded.company, perms = excluded.perms, updated_by = excluded.updated_by, updated_at = now();
  select name into bname from public.buildings where id = b;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, after)
  values ((select org_id from public.buildings where id = b), b, 'rmc_access', b, 'update', auth.uid(), jsonb_build_object('summary', 'RMC access for ' || bname || ' set', 'perms', clean));
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select p2.org_id, p2.id, 'JFM updated what your RMC account can see for ' || bname || '.', false, '/rmc'
    from public.rmc_members m join public.profiles p2 on p2.id = m.profile_id where m.building_id = b and m.active;
end $$;

/* Called once the sign in exists (the invite-employee function creates it, CEO only). */
create or replace function public.rmc_member_add(pid uuid, b uuid, pos text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_ceo_level() and public.can_see_building(b)) then raise exception 'Only the CEO can add an RMC account.'; end if;
  if exists (select 1 from public.profiles where id = pid and (role::text <> 'leaseholder' or unit_id is not null)) then raise exception 'That sign in is not an RMC account.'; end if;
  update public.profiles set building_id = b where id = pid;
  insert into public.rmc_members (profile_id, building_id, position, added_by) values (pid, b, coalesce(nullif(trim(pos), ''), 'Director'), auth.uid())
  on conflict (profile_id) do update set building_id = excluded.building_id, position = excluded.position, active = true;
  insert into public.rmc_access (building_id, org_id) values (b, (select org_id from public.buildings where id = b)) on conflict (building_id) do nothing;
end $$;

create or replace function public.rmc_member_active(pid uuid, on_ boolean) returns void language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  select building_id into b from public.rmc_members where profile_id = pid;
  if b is null or not (public.is_ceo_level() and public.can_see_building(b)) then raise exception 'Only the CEO can change RMC accounts.'; end if;
  update public.rmc_members set active = on_ where profile_id = pid;
end $$;

/* ---------- The RMC portal ---------- */
create or replace function public.rmc_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b uuid; a public.rmc_access; bl public.buildings; ye date; r jsonb; me record;
begin
  b := public.my_rmc(); if b is null then return null; end if;
  select * into a from public.rmc_access where building_id = b;
  select * into bl from public.buildings where id = b;
  select p.*, m.position into me from public.profiles p join public.rmc_members m on m.profile_id = p.id where p.id = auth.uid();
  r := jsonb_build_object('building', jsonb_build_object('id', bl.id, 'name', bl.name, 'address', coalesce(nullif(bl.address, ''), bl.site->>'address', ''), 'units', bl.units_count),
    'company', a.company, 'position', me.position, 'perms', a.perms,
    'manager', (select jsonb_build_object('name', full_name, 'title', title, 'phone', phone, 'email', email) from public.profiles where id = bl.lead_id));
  if (a.perms->>'works')::boolean then
    r := r || jsonb_build_object('works', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'ref', t.ref, 'title', t.title, 'category', t.category, 'priority', t.priority,
        'stage', t.stage, 'due', t.due, 'description', t.description, 'updated_at', t.updated_at,
        'comments', (select count(*) from public.rmc_comments c where c.task_id = t.id)) order by t.stage = 4, t.due nulls last)
      from public.tasks t where t.building_id = b and (t.stage < 4 or t.updated_at > now() - interval '30 days')), '[]'::jsonb));
  end if;
  if (a.perms->>'compliance')::boolean then
    r := r || jsonb_build_object('compliance', coalesce((select jsonb_agg(jsonb_build_object('item', c.item, 'due', c.due, 'last_done', c.last_done,
        'status', case when c.due is null then 'Missing' when c.due < current_date then 'Overdue' when c.due < current_date + 30 then 'Due soon' else 'OK' end) order by c.due nulls first)
      from public.compliance c where c.building_id = b), '[]'::jsonb),
      'inspections', coalesce((select jsonb_agg(x order by x->>'completed_at' desc) from (select jsonb_build_object('completed_at', i.completed_at,
        'issues', (select count(*) from jsonb_each(coalesce(i.items, '{}'::jsonb)) e where e.value->>'st' = 'issue'),
        'checks', (select count(*) from jsonb_each(coalesce(i.items, '{}'::jsonb)))) x
        from public.inspections i where i.building_id = b and i.status = 'Completed' order by i.completed_at desc limit 6) s), '[]'::jsonb));
  end if;
  if (a.perms->>'budget')::boolean then
    ye := public.year_end_for(b, current_date);
    r := r || jsonb_build_object('budget', jsonb_build_object('year_end', ye, 'lines', coalesce((select jsonb_agg(jsonb_build_object('heading', l.heading, 'budget', l.budget, 'spent', l.actual) order by l.heading)
      from public.budget_lines l where l.building_id = b and l.year_end = ye), '[]'::jsonb), 'reserve', bl.reserve));
  end if;
  if (a.perms->>'reports')::boolean then
    r := r || jsonb_build_object('reports', coalesce((select jsonb_agg(jsonb_build_object('ref', x.ref, 'category', x.category, 'location', x.location, 'subject', x.subject,
        'urgency', x.urgency, 'status', x.status, 'created_at', x.created_at, 'from_rmc', x.raised_by = auth.uid() or x.raised_by in (select profile_id from public.rmc_members where building_id = b)) order by x.created_at desc)
      from public.resident_reports x where x.building_id = b and (x.status not in ('Resolved','Closed') or x.updated_at > now() - interval '60 days')), '[]'::jsonb));
  end if;
  if (a.perms->>'invoices')::boolean then
    r := r || jsonb_build_object('invoices', coalesce((select jsonb_agg(jsonb_build_object('date', i.date, 'supplier', i.supplier, 'heading', i.heading, 'amount', i.amount, 'status', i.status, 'paid_on', i.paid_on) order by i.date desc)
      from public.invoices i where i.building_id = b and i.date > current_date - 365), '[]'::jsonb));
  end if;
  if (a.perms->>'arrears')::boolean then
    r := r || jsonb_build_object('arrears', jsonb_build_object('total', coalesce((select sum(balance) from public.units where building_id = b and balance > 0), 0),
      'flats', (select count(*) from public.units where building_id = b and balance > 0)));
  end if;
  if (a.perms->>'works_request')::boolean then
    r := r || jsonb_build_object('my_requests', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'ref', x.ref, 'subject', x.subject, 'status', x.status, 'response', x.response, 'created_at', x.created_at) order by x.created_at desc)
      from public.resident_reports x where x.raised_by = auth.uid()), '[]'::jsonb));
  end if;
  return r;
end $$;

/* The RMC's conversation on a work: RMC accounts of the building (if allowed) and staff on the building. */
create or replace function public.rmc_thread(t uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tk public.tasks;
begin
  select * into tk from public.tasks where id = t;
  if tk.id is null then return '[]'::jsonb; end if;
  if not ((public.is_staff() and public.can_see_building(tk.building_id)) or (public.my_rmc() = tk.building_id and public.rmc_can('works'))) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'at', c.created_at, 'mine', c.author_id = auth.uid(),
      'staff', exists (select 1 from public.profiles x where x.id = c.author_id and x.role::text not in ('leaseholder','tenant','contractor')),
      'who', coalesce(p.short_name, 'JFM') || coalesce(' (' || coalesce((select position from public.rmc_members where profile_id = p.id) || ', RMC', p.title) || ')', '')) order by c.created_at)
    from public.rmc_comments c join public.profiles p on p.id = c.author_id where c.task_id = t), '[]'::jsonb);
end $$;

create or replace function public.rmc_comment_add(t uuid, msg text) returns void language plpgsql security definer set search_path = public as $$
declare tk public.tasks; me record; co text;
begin
  select * into tk from public.tasks where id = t;
  select * into me from public.profiles where id = auth.uid();
  if tk.id is null then raise exception 'Work not found.'; end if;
  if length(trim(coalesce(msg, ''))) = 0 then raise exception 'Write a comment.'; end if;
  if length(msg) > 1000 then raise exception 'Keep a comment under 1000 characters.'; end if;
  if public.my_rmc() = tk.building_id then
    if not (public.rmc_can('works') and public.rmc_can('works_comment')) then raise exception 'Comments on works are not part of your RMC access. Contact your property manager.'; end if;
    insert into public.rmc_comments (task_id, body) values (t, trim(msg));
    select coalesce(nullif(company, ''), 'The RMC') into co from public.rmc_access where building_id = tk.building_id;
    insert into public.notifications (org_id, to_id, body, urgent, task_id)
    select distinct p.org_id, p.id, me.full_name || ' (' || co || ') commented on "' || tk.title || '": ' || left(trim(msg), 120), false, t
      from public.profiles p where p.id in (tk.owner_id, (select lead_id from public.buildings where id = tk.building_id)) or p.id in (select profile_id from public.building_staff where building_id = tk.building_id);
  elsif public.is_staff() and public.can_edit_building(tk.building_id) then
    insert into public.rmc_comments (task_id, body) values (t, trim(msg));
    insert into public.notifications (org_id, to_id, body, urgent, link)
    select p.org_id, p.id, 'JFM replied on "' || tk.title || '": ' || left(trim(msg), 120), false, '/rmc'
      from public.rmc_members m join public.profiles p on p.id = m.profile_id where m.building_id = tk.building_id and m.active;
  else raise exception 'You cannot comment on this work.'; end if;
end $$;

/* An RMC request for a new job goes through Reports (BR) like a resident's, but only with works_request. */
create or replace function public.rmc_request_check() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.my_rmc() is not null and not public.rmc_can('works_request') then raise exception 'Requesting jobs is not part of your RMC access. Contact your property manager.'; end if;
  return new;
end $$;
drop trigger if exists rmc_request_check on public.resident_reports;
create trigger rmc_request_check before insert on public.resident_reports for each row execute function public.rmc_request_check();

/* Staff see who is in the building's RMC on the reports and works screens. */
create or replace function public.rmc_names(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_staff() and public.can_see_building(b) then coalesce((select jsonb_object_agg(m.profile_id, m.position) from public.rmc_members m where m.building_id = b), '{}'::jsonb) else '{}'::jsonb end $$;

grant execute on function public.rmc_settings(uuid), public.rmc_set_access(uuid, text, jsonb), public.rmc_member_add(uuid, uuid, text), public.rmc_member_active(uuid, boolean),
  public.rmc_portal(), public.rmc_thread(uuid), public.rmc_comment_add(uuid, text), public.rmc_names(uuid), public.my_rmc() to authenticated;
revoke execute on function public.rmc_can(text), public.is_ceo_level() from public, anon;
grant execute on function public.rmc_can(text), public.is_ceo_level() to authenticated;

/* V19: share calendar events with residents.
   A building's calendar event (key date or planned maintenance) can now run over a period (for example a section 20
   consultation, 30 days), carry a note for residents, and be shared with: all residents, or leaseholders only, of the
   whole building or chosen blocks (the building's service charge schedules). Staff only stays the default.
   Residents get a Calendar tab with the events shared with them, plus the due dates of works they can see. */

alter table public.key_dates add column if not exists ends date;
alter table public.key_dates add column if not exists details text check (details is null or length(details) <= 500);
alter table public.key_dates add column if not exists audience text not null default 'Staff';
alter table public.key_dates add column if not exists blocks uuid[];          -- schedules; null = the whole building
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

commit;
