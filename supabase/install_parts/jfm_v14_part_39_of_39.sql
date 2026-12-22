-- JFM V14 setup, part 39 of 39. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 39 of 39 done
begin;

alter table public.invoices enable trigger user;

alter table public.purchase_orders enable trigger user;

-- V14.1: buildings insurance policies, held as contracts with the insurer and linked to the renewal in compliance (fictional)
insert into public.contractors (org_id, name, trade, email, phone, insurance_expiry) values
 ('00000000-0000-0000-0000-00000000a001','Aviva Insurance','Insurance','commercial@aviva.example','0800 015 1498', null)
on conflict do nothing;

insert into public.contracts (org_id, building_id, contractor_id, service, ref, heading, start_date, end_date, renewal, notice_days, annual_value, contact_name, contact_phone, contact_email, notes)
select b.org_id, b.id, k.id, 'Buildings insurance policy', 'AV-' || (480100 + (right(b.id::text,1))::int * 731)::text, 'Insurance',
       coalesce(cp.due, current_date + 120) - 365, coalesce(cp.due, current_date + 120), 'Fixed term', 60, round(b.units_count * 310 * (1 + (right(b.id::text,1))::int * 0.03)),
       'Hollis Broking, Sam Carter', '020 7946 0190', 'renewals@hollisbroking.example', 'Placed through Hollis Broking. Reinstatement value checked at last renewal.'
from public.buildings b join public.contractors k on k.org_id = b.org_id and k.name = 'Aviva Insurance'
left join public.compliance cp on cp.building_id = b.id and cp.item = 'Buildings insurance renewal'
where b.org_id = '00000000-0000-0000-0000-00000000a001' and not exists (select 1 from public.contracts x where x.building_id = b.id and x.service = 'Buildings insurance policy');

update public.compliance cp set contract_id = ct.id from public.contracts ct
where ct.building_id = cp.building_id and cp.item = 'Buildings insurance renewal' and ct.service = 'Buildings insurance policy' and cp.contract_id is null;

-- V14.1: a few invoices waiting for a decision, so Approvals has work in it (fictional)
alter table public.invoices disable trigger user;

with b as (select id, org_id, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     a(k, supplier, heading, descr, amount, days, big) as (values
  (0, 'Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, December', 1200, 3, false),
  (1, 'ClearFlow Drainage', 'Repairs and maintenance', 'Gully clearance after the storm', 465, 2, false),
  (2, 'Northway Lifts', 'Lifts', 'Lift car door replacement, both doors', 7850, 4, true))
insert into public.invoices (org_id, building_id, supplier, contractor_id, heading, description, amount, date, status, approver_id, inv_no, created_at)
select b.org_id, b.id, a.supplier, k.id, a.heading, a.descr, a.amount + b.i * 20, current_date - a.days, 'Awaiting approval',
       case when a.big then (select id from public.profiles where role = 'ceo' and org_id = b.org_id limit 1) end,
       upper(left(regexp_replace(a.supplier, '[^A-Za-z]', '', 'g'), 3)) || '-' || (3100 + b.i * 41 + a.k * 7)::text, now() - make_interval(days => a.days)
from b cross join a left join public.contractors k on k.name = a.supplier and k.org_id = b.org_id
where (not a.big or b.i = 0) and not exists (select 1 from public.invoices x where x.building_id = b.id and x.description = a.descr);

alter table public.invoices enable trigger user;

-- V14.3: contractor records: contact, cover, health and safety, certificates and workers (all fictional)
update public.contractors c set
  details = jsonb_build_object('contact', d.contact, 'address', d.addr, 'areas', d.areas,
    'ins', jsonb_build_object('insurer', d.insurer, 'policy', d.policy, 'pl_cover', d.pl, 'pl_expiry', c.insurance_expiry, 'el_cover', 10000000, 'el_expiry', current_date + d.el),
    'hs', jsonb_build_object('policy_date', current_date - 150, 'rams', true, 'method', true, 'training', 'CSCS cards for all site staff', 'audit', current_date - 80, 'accidents', 'None in the last 12 months'),
    'certs', d.certs),
  workers = d.workers
from (values
  ('Northway Lifts', 'Ravi Shah', 'Unit 4, Brent Trade Park, London NW10 7QA', 'North and West London, Hertfordshire', 'Aviva', 'PL 40210', 10000000, 90,
    '[{"name":"LEIA member","number":"LEIA 2231"},{"name":"CHAS accreditation","number":"CHAS 88123"}]'::jsonb,
    '[{"name":"Ravi Shah","role":"Lead engineer","phone":"07700 900101","card":"CSCS 4410221"},{"name":"Jon Pike","role":"Lift engineer","phone":"07700 900102","card":"CSCS 4410998"}]'::jsonb),
  ('Sentinel Fire', 'Mia Clarke', '22 Station Approach, Harrow HA1 2RT', 'All London boroughs', 'Hiscox', 'PL 40247', 5000000, 150,
    '[{"name":"BAFE SP203-1","number":"BAFE 55120"},{"name":"SafeContractor","number":"SC 77812"}]'::jsonb,
    '[{"name":"Mia Clarke","role":"Fire engineer","phone":"07700 900201","card":"CSCS 5520110"}]'::jsonb),
  ('ClearFlow Drainage', 'Tom Price', '9 Riverside Works, Enfield EN3 7PP', 'London and the Home Counties', 'AXA', 'PL 40284', 10000000, 210,
    '[{"name":"Constructionline Gold","number":"CL 66091"}]'::jsonb,
    '[{"name":"Tom Price","role":"Drainage engineer","phone":"07700 900301","card":"CSCS 6631002"}]'::jsonb),
  ('Brightside Cleaning', 'Grace Owusu', '41 High Street, Wembley HA9 8DQ', 'Harrow, Brent, Barnet, Ealing', 'Zurich', 'PL 40321', 5000000, 270,
    '[{"name":"CHAS accreditation","number":"CHAS 90217"}]'::jsonb,
    '[{"name":"Grace Owusu","role":"Supervisor","phone":"07700 900401","card":""},{"name":"Ana Silva","role":"Cleaner","phone":"07700 900402","card":""}]'::jsonb),
  ('Secure Access Ltd', 'Dan Hughes', '3 Mercury Park, Watford WD18 8PH', 'North London and Hertfordshire', 'QBE', 'PL 40358', 10000000, 330,
    '[{"name":"NSI Gold","number":"NSI 4471"}]'::jsonb,
    '[{"name":"Dan Hughes","role":"Security engineer","phone":"07700 900501","card":"CSCS 7712003"}]'::jsonb)
) d(name, contact, addr, areas, insurer, policy, pl, el, certs, workers)
where c.name = d.name and c.details = '{}'::jsonb;

-- V14.4: one schedule per building to start with, every current line on it, and an equal share for every flat (fictional)
insert into public.schedules (org_id, building_id, no, name)
select b.org_id, b.id, 1, 'Building' from public.buildings b
where not exists (select 1 from public.schedules s where s.building_id = b.id);

update public.budget_lines l set schedule_id = s.id
  from public.schedules s where s.building_id = l.building_id and s.no = 1 and l.schedule_id is null and l.year_end = public.year_end_of(current_date);

insert into public.apportionments (org_id, building_id, unit_id, schedule_id, pct)
select u.org_id, u.building_id, u.id, s.id, round(100.0 / count(*) over (partition by u.building_id), 6)
  from public.units u join public.schedules s on s.building_id = u.building_id and s.no = 1
on conflict do nothing;

-- ===== demo sign ins =====
-- ===== Demo sign ins (no service role key needed) =====
-- kadri, dana, alex, jordan, naim, marc sign in with just their name; residents with their email; contractors as northway, sentinel or brightside. Password: jfm2026
do $$
declare p record; uid uuid; u_id uuid; b_id uuid;
  ORG constant uuid := '00000000-0000-0000-0000-00000000a001';
  SAFFRON constant uuid := '00000000-0000-0000-0000-0000000b0000';
begin
  for p in select * from (values
    ('dana@jfm.example', 'Dana Whitfield', 'Dana', 'ceo', 'CEO', null::text, false),
    ('alex@jfm.example', 'Alex Morgan', 'Alex', 'senior', 'Senior Manager', null, false),
    ('kadri@jfm.example', 'Kadri Tamm', 'Kadri', 'kcm', 'Key Client Manager', null, true),
    ('jordan@jfm.example', 'Jordan Hale', 'Jordan', 'staff', 'Account Manager', null, false),
    ('naim@jfm.example', 'Naim', 'Naim', 'admin', 'Master Admin', null, false),
    ('marc@jfm.example', 'Marc', 'Marc', 'admin', 'Master Admin', null, false),
    ('flat42.patel@jfm.example', 'Priya Patel', 'Priya', 'leaseholder', 'Leaseholder', '42', false),
    ('flat18.reed@jfm.example', 'Sam Reed', 'Sam', 'tenant', 'Tenant', '18', false),
    ('northway@jfm.example', 'Ravi Shah', 'Ravi', 'contractor', 'Contractor, Northway Lifts', 'Northway Lifts', false),
    ('sentinel@jfm.example', 'Mia Clarke', 'Mia', 'contractor', 'Contractor, Sentinel Fire', 'Sentinel Fire', false),
    ('brightside@jfm.example', 'Grace Owusu', 'Grace', 'contractor', 'Contractor, Brightside Cleaning', 'Brightside Cleaning', false)
  ) v(email, full_name, short_name, role, title, flat, lead) loop
    select id into uid from auth.users where email = p.email;
    if uid is null then
      uid := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
      values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', p.email, extensions.crypt('jfm2026', extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', p.email, 'email_verified', true), 'email', now(), now(), now());
    end if;
    u_id := null; b_id := null;
    if p.role = 'contractor' then
      insert into public.profiles (id, org_id, full_name, short_name, role, title, email, contractor_id)
      values (uid, ORG, p.full_name, p.short_name, 'contractor', p.title, p.email, (select id from public.contractors where org_id = ORG and name = p.flat))
      on conflict (id) do update set role = excluded.role, title = excluded.title, contractor_id = excluded.contractor_id, email = excluded.email;
      continue;
    end if;
    if p.flat is not null then select id into u_id from public.units where building_id = SAFFRON and unit = p.flat; b_id := SAFFRON; end if;
    insert into public.profiles (id, org_id, full_name, short_name, role, title, unit_id, building_id)
    values (uid, ORG, p.full_name, p.short_name, p.role::public.app_role, p.title, u_id, b_id)
    on conflict (id) do update set full_name = excluded.full_name, short_name = excluded.short_name, role = excluded.role, title = excluded.title, unit_id = excluded.unit_id, building_id = excluded.building_id;
    if p.email = 'jordan@jfm.example' then
      insert into public.building_staff (building_id, profile_id)
      select id, uid from public.buildings where org_id = ORG and name in ('Saffron Square', 'Spline Place') on conflict do nothing;
    end if;
    if p.lead then update public.buildings set lead_id = uid where org_id = ORG and name in ('Saffron Square', 'Spline Place', 'Beta Road'); end if;
  end loop;
end $$;

commit;
select 'Part 39 of 39 done' as result;
-- END OF PART 39 OF 39
