-- JFM V14 setup, part 36 of 39. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 36 of 39 done
begin;

create or replace function public.privacy_default() returns text language sql immutable as $notice_fn$ select $notice$DRAFT: JFM must check this notice with its data protection lead before real residents use the platform.

How JFM Management uses your information

Who we are
JFM Management manages your building on behalf of the landlord or the resident management company. We use this platform to run the building: repairs, notices, service charges and safety.

What we hold about you
Your name, flat, phone, email and correspondence address; who lives in the flat; your emergency contact; whether you need a Personal Emergency Evacuation Plan (PEEP) and what help you need; for leaseholders, your service charge and ground rent account, demands, payments and letters; repairs and maintenance issues you raise, with any photos; your votes in polls; and a record of what you do on the platform.

Why we use it
To manage the building under your lease or tenancy; to meet our legal duties (for example service charge law and fire safety); to keep you and others safe in an emergency; and to run the building well. We hold PEEP information so the fire service and the building team can help you leave safely; we only use it for that.

Who sees it
The JFM team. The landlord or resident management company, only what they need (never your personal details or your own balance unless the law requires it). Contractors see your flat and contact details only when they need access for a repair. Our accountants and auditors, and lawyers if there is a dispute. We never sell your information.

How long we keep it
While you live in or own the flat, and then for as long as the law requires for accounts and records (usually 6 years after the end of the service charge year, 15 years for building safety records).

Your rights
You can ask for a copy of what we hold, ask us to correct it (you can change your own details under My details), and in some cases ask us to delete it or stop using it. You can complain to the Information Commissioner's Office (ico.org.uk).

Contractors
If you work for a contractor, we hold your name, company, phone, email, insurance, certificates and site cards, the jobs you do and the photos and invoices you send, to manage the work and keep the buildings safe.

Contact
Email your building team, or JFM Management's data protection lead.$notice$::text $notice_fn$;

insert into public.privacy_notice (org_id, body) select id, public.privacy_default() from public.organisations on conflict (org_id) do nothing;

/* Every new company starts with the draft. */
create or replace function public.privacy_for_new_org() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.privacy_notice (org_id, body) values (new.id, public.privacy_default()) on conflict (org_id) do nothing; return null; end $$;

drop trigger if exists privacy_for_new_org on public.organisations;

create trigger privacy_for_new_org after insert on public.organisations for each row execute function public.privacy_for_new_org();

/* The notice, its version, and whether the signed in person has accepted this version. */
create or replace function public.privacy_get() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('body', n.body, 'version', n.version, 'draft', n.draft, 'at', n.updated_at,
    'by', (select full_name from public.profiles where id = n.updated_by),
    'accepted', coalesce(p.privacy_version, 0) >= n.version, 'accepted_at', p.privacy_at, 'staff', public.is_staff(),
    'count', case when public.is_ceo_level() then (select jsonb_build_object('accepted', count(*) filter (where q.privacy_version >= n.version), 'all', count(*)) from public.profiles q where q.org_id = n.org_id) end)
  from public.profiles p join public.privacy_notice n on n.org_id = p.org_id where p.id = auth.uid() $$;

grant execute on function public.privacy_get() to authenticated;

create or replace function public.privacy_accept(v integer) returns void language plpgsql security definer set search_path = public as $$
begin
  if v <> (select version from public.privacy_notice where org_id = public.my_org()) then raise exception 'The notice has changed. Read the new version.'; end if;
  update public.profiles set privacy_version = v, privacy_at = now() where id = auth.uid();
end $$;

grant execute on function public.privacy_accept(integer) to authenticated;

/* The CEO or a master admin changes the notice. A real change asks everyone to read and accept it again. */
create or replace function public.privacy_set(txt text, ask_again boolean, final boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_ceo_level() then raise exception 'Only the CEO or a master admin can change the privacy notice.'; end if;
  if length(coalesce(trim(txt), '')) < 50 then raise exception 'The notice is too short.'; end if;
  update public.privacy_notice set body = trim(txt), version = version + case when ask_again then 1 else 0 end, draft = not final, updated_by = auth.uid(), updated_at = now()
   where org_id = public.my_org();
end $$;

grant execute on function public.privacy_set(text, boolean, boolean) to authenticated;

/* Anyone, signed in or not, can read the notice from the sign in page. One company for now. */
create or replace function public.privacy_public() returns text language sql stable security definer set search_path = public as $$
  select body from public.privacy_notice order by updated_at limit 1 $$;

grant execute on function public.privacy_public() to anon, authenticated;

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
select 'Part 36 of 39 done' as result;
-- END OF PART 36 OF 39
