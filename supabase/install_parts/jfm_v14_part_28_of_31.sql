-- JFM V14 setup, part 28 of 31. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 28 of 31 done
begin;

create or replace function public.poll_create(b uuid, q text, more text, opts text[], aud text, closes date) returns public.polls
language plpgsql security definer set search_path = public as $$
declare p public.polls; o text[]; bname text;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can add a poll.'; end if;
  select array_agg(x) into o from (select trim(x) x from unnest(opts) x where trim(x) <> '') s;
  if coalesce(array_length(o, 1), 0) < 2 or array_length(o, 1) > 6 then raise exception 'Give between 2 and 6 answers.'; end if;
  if (select count(distinct lower(x)) from unnest(o) x) <> array_length(o, 1) then raise exception 'Each answer must be different.'; end if;
  if exists (select 1 from unnest(o) x where length(x) > 80) then raise exception 'Keep each answer under 80 characters.'; end if;
  if length(trim(coalesce(q, ''))) < 5 then raise exception 'Write the question.'; end if;
  if closes is null or closes < current_date then raise exception 'Choose a closing date, today or later.'; end if;
  if closes > current_date + 90 then raise exception 'A poll can run for up to 90 days.'; end if;
  if coalesce(aud, '') not in ('All residents','Leaseholders') then raise exception 'Choose who can vote.'; end if;
  if aud = 'All residents' and public.mentions_money(q || ' ' || coalesce(more, '') || ' ' || array_to_string(o, ' ')) then
    raise exception 'Polls for all residents cannot mention money, because tenants see them. Choose Leaseholders only.';
  end if;
  insert into public.polls (org_id, building_id, question, details, options, audience, closes_on)
  values ((select org_id from public.buildings where id = b), b, trim(q), nullif(trim(coalesce(more, '')), ''), to_jsonb(o), aud, closes) returning * into p;
  select name into bname from public.buildings where id = b;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select org_id, id, 'New poll at ' || bname || ': ' || p.question || ' Vote by ' || to_char(closes, 'DD Mon YYYY') || '.', false, '/buildings/' || b || '?tab=board'
    from public.profiles where building_id = b and (role::text = 'leaseholder' or (aud = 'All residents' and role::text = 'tenant'));
  return p;
end $$;

create or replace function public.poll_vote(p uuid, pick int) returns void language plpgsql security definer set search_path = public as $$
declare pl public.polls; me record;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into pl from public.polls where id = p;
  if pl.id is null or me.building_id is distinct from pl.building_id or me.role::text not in ('leaseholder','tenant')
     or (pl.audience = 'Leaseholders' and me.role::text <> 'leaseholder') then raise exception 'This poll is not open to you.'; end if;
  if pl.status <> 'Open' or pl.closes_on < current_date then raise exception 'This poll has closed.'; end if;
  if pick is null or pick < 0 or pick >= jsonb_array_length(pl.options) then raise exception 'Choose one of the answers.'; end if;
  insert into public.poll_votes (poll_id, profile_id, unit_id, choice) values (p, me.id, me.unit_id, pick)
  on conflict (poll_id, profile_id) do update set choice = excluded.choice, voted_at = now();
end $$;

create or replace function public.poll_close(p uuid) returns void language plpgsql security definer set search_path = public as $$
declare pl public.polls;
begin
  select * into pl from public.polls where id = p;
  if pl.id is null or not public.can_edit_building(pl.building_id) then raise exception 'Only staff on this building can close a poll.'; end if;
  if pl.status = 'Closed' then return; end if;
  update public.polls set status = 'Closed', closed_at = now() where id = p;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select distinct pl.org_id, v.profile_id, 'The poll "' || pl.question || '" has closed. See the results on the notice board.', false, '/buildings/' || pl.building_id || '?tab=board'
    from public.poll_votes v where v.poll_id = p;
end $$;

/* The building's polls with results: staff always see counts and turnout; residents see results once they have voted or the poll has closed. */
create or replace function public.poll_list(b uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare me record; st boolean;
begin
  select * into me from public.profiles where id = auth.uid();
  st := public.is_staff() and public.can_see_building(b);
  if not st and me.building_id is distinct from b then return '[]'::jsonb; end if;
  update public.polls set status = 'Closed', closed_at = coalesce(closed_at, now()) where building_id = b and status = 'Open' and closes_on < current_date;
  return coalesce((select jsonb_agg(x order by (x->>'open')::boolean desc, x->>'created_at' desc) from (
    select jsonb_build_object('id', p.id, 'question', p.question, 'details', p.details, 'options', p.options, 'audience', p.audience,
      'closes_on', p.closes_on, 'status', p.status, 'open', p.status = 'Open', 'created_at', p.created_at,
      'by', (select short_name from public.profiles where id = p.created_by),
      'mine', (select choice from public.poll_votes where poll_id = p.id and profile_id = auth.uid()),
      'votes', (select count(*) from public.poll_votes where poll_id = p.id),
      'eligible', (select count(*) from public.profiles where building_id = p.building_id and (role::text = 'leaseholder' or (p.audience = 'All residents' and role::text = 'tenant'))),
      'counts', case when st or p.status = 'Closed' or exists (select 1 from public.poll_votes where poll_id = p.id and profile_id = auth.uid())
        then (select jsonb_agg((select count(*) from public.poll_votes v where v.poll_id = p.id and v.choice = i) order by i) from generate_series(0, jsonb_array_length(p.options) - 1) i)
        else null end) x
    from public.polls p where p.building_id = b
      and (st or p.audience = 'All residents' or me.role::text = 'leaseholder')) s), '[]'::jsonb);
end $$;

grant execute on function public.poll_create(uuid, text, text, text[], text, date), public.poll_vote(uuid, int), public.poll_close(uuid), public.poll_list(uuid) to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.resident_reports; exception when others then null; end;
  begin alter publication supabase_realtime add table public.polls; exception when others then null; end;
end $$;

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
select 'Part 28 of 31 done' as result;
-- END OF PART 28 OF 31
