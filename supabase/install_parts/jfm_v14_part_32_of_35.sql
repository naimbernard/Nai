-- JFM V14 setup, part 32 of 35. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 32 of 35 done
begin;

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

-- ===== 20261221000033_quote_visits.sql =====
/* V19.4: contractors can visit before quoting, and say how long the job takes.
   On a quote request a contractor can either send a price (with when they can start and how long it takes), or say
   they need to see it first and propose a date and time to visit. JFM is told and can confirm the visit (which can
   go on the building calendar). Once they have been, they send the price as usual. */

alter table public.quotes add column if not exists duration text check (duration is null or length(duration) <= 60);

alter table public.quotes add column if not exists visit_at timestamptz;

alter table public.quotes add column if not exists visit_note text check (visit_note is null or length(visit_note) <= 500);

alter table public.quotes add column if not exists visit_ok boolean not null default false;

drop function if exists public.cx_quote_submit(uuid, numeric, jsonb, text, date, date, text, text);

create or replace function public.cx_quote_submit(q uuid, amt numeric, items jsonb, msg text, valid date, start_on date, fname text, fpath text, takes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; tot numeric; cn text; again boolean;
begin
  select * into x from public.quotes where id = q and contractor_id = public.my_contractor() for update;
  if x.id is null then raise exception 'Quote request not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id;
  if r.status <> 'Open' then raise exception 'This quote request is closed.'; end if;
  if x.status not in ('Invited', 'Submitted', 'Declined') then raise exception 'JFM has already decided on this quote.'; end if;
  tot := public.quote_lines_ok(coalesce(items, '[]'::jsonb));
  tot := coalesce(tot, round(amt, 2));
  if coalesce(tot, 0) <= 0 then raise exception 'Enter your price.'; end if;
  if valid is not null and valid < current_date then raise exception 'The quote cannot already have expired.'; end if;
  if fpath is not null and split_part(fpath, '/', 1) <> public.my_contractor()::text then raise exception 'Upload the quote first.'; end if;
  again := x.status = 'Submitted';
  update public.quotes set status = 'Submitted', amount = tot, lines = coalesce(items, '[]'::jsonb), note = nullif(left(trim(coalesce(msg, '')), 1000), ''), valid_until = valid, start_by = start_on, duration = nullif(left(trim(coalesce(takes, '')), 60), ''),
    file_name = coalesce(nullif(trim(fname), ''), file_name), file_path = coalesce(fpath, file_path), reason = null, submitted_at = now() where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s %s a quote for %s (%s): %s + VAT%s%s', cn, case when again then 'sent a new' else 'sent' end, r.title, r.ref, to_char(tot, 'FM£999,999,990.00'), coalesce(', can start ' || to_char(start_on, 'DD Mon'), ''), coalesce(', takes ' || nullif(trim(takes), ''), '')), false, '/buildings/' || r.building_id);
  return to_jsonb(x);
end $$;

/* The contractor needs to see it first: propose a date and time to visit. */
create or replace function public.cx_quote_visit(q uuid, at_ timestamptz, msg text) returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.quotes; r public.quote_requests; cn text;
begin
  select * into x from public.quotes where id = q and contractor_id = public.my_contractor() for update;
  if x.id is null then raise exception 'Quote request not found.'; end if;
  select * into r from public.quote_requests where id = x.request_id;
  if r.status <> 'Open' or x.status not in ('Invited','Submitted') then raise exception 'This quote request is closed.'; end if;
  if at_ is null or at_ < now() then raise exception 'Choose a date and time in the future.'; end if;
  if at_ > now() + interval '120 days' then raise exception 'Choose a visit within the next 4 months.'; end if;
  update public.quotes set visit_at = at_, visit_note = nullif(left(trim(coalesce(msg, '')), 500), ''), visit_ok = false where id = q returning * into x;
  select name into cn from public.contractors where id = x.contractor_id;
  perform public.cx_tell(r.building_id, r.created_by, format('%s needs to see %s (%s) before quoting. Proposed visit: %s%s', cn, r.title, r.ref,
    to_char(at_ at time zone 'Europe/London', 'Dy DD Mon, HH24:MI'), coalesce('. ' || nullif(trim(msg), ''), '')), false, '/buildings/' || r.building_id || '?tab=quotes');
  return to_jsonb(x);
end $$;

commit;
select 'Part 32 of 35 done' as result;
-- END OF PART 32 OF 35
