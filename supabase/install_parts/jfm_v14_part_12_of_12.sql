-- JFM V14 setup, part 12 of 12. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 12 of 12 done
begin;

with b as (select id, org_id, name, (right(id::text,1))::int as i from public.buildings where org_id = '00000000-0000-0000-0000-00000000a001'),
     v(k, supplier, heading, descr, amount, days, po_scope) as (values
  (0, 'Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, October', 1200, 62, null),
  (1, 'Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, November', 1200, 32, null),
  (2, 'Brightside Cleaning', 'Cleaning and grounds', 'Window cleaning, common parts', 380, 18, null),
  (3, 'Northway Lifts', 'Lifts', 'Quarterly lift service', 1050, 70, null),
  (4, 'Northway Lifts', 'Lifts', 'Works order: landing door operator', 1450, 80, 'Replace lift landing door operator, 3rd floor'),
  (5, 'ClearFlow Drainage', 'Repairs and maintenance', 'Works order: drain clear and CCTV survey', 980, 45, 'Clear and CCTV survey of the main drain run'),
  (6, 'Secure Access Ltd', 'Repairs and maintenance', 'Door entry fault, fob reader replaced', 420, 25, null),
  (7, 'Sentinel Fire', 'Fire and safety', 'Six monthly fire alarm service', 640, 50, null),
  (8, 'Sentinel Fire', 'Fire and safety', 'Works order: emergency lighting units', 1260, 26, 'Replace 6 emergency lighting units in stairwell B'),
  (9, 'British Gas Business', 'Utilities', 'Landlord supply electricity, quarter', 2310, 40, null),
  (10, 'Thames Water', 'Utilities', 'Communal water supply', 690, 55, null),
  (11, 'Aviva Insurance', 'Insurance', 'Buildings insurance, first instalment', 4800, 120, null),
  (12, 'JFM Management', 'Management fee', 'Management fee, quarter 2', 2025, 70, null),
  (13, 'JFM Management', 'Management fee', 'Management fee, quarter 3', 2025, 8, null))
insert into public.invoices (org_id, building_id, supplier, contractor_id, po_id, heading, description, amount, date, status, decided_at, paid_on, inv_no, created_at)
select b.org_id, b.id, v.supplier, k.id, po.id, v.heading, v.descr, coalesce(po.amount, v.amount + b.i * 15), current_date - v.days, 'Paid', now() - make_interval(days => v.days - 2), current_date - v.days + 10,
       upper(left(regexp_replace(v.supplier, '[^A-Za-z]', '', 'g'), 3)) || '-' || (2600 + b.i * 97 + v.k * 13)::text, now() - make_interval(days => v.days)
from b cross join v
left join public.contractors k on k.name = v.supplier and k.org_id = b.org_id
left join public.purchase_orders po on po.building_id = b.id and po.scope = v.po_scope
where not exists (select 1 from public.invoices x where x.building_id = b.id and x.description = v.descr);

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

-- ===== demo sign ins =====
-- ===== Demo sign ins (no service role key needed) =====
-- kadri, dana, alex, naim, marc sign in with just their name; residents with their email. Password: jfm2026
do $$
declare p record; uid uuid; u_id uuid; b_id uuid;
  ORG constant uuid := '00000000-0000-0000-0000-00000000a001';
  SAFFRON constant uuid := '00000000-0000-0000-0000-0000000b0000';
begin
  for p in select * from (values
    ('dana@jfm.example', 'Dana Whitfield', 'Dana', 'ceo', 'CEO', null::text, false),
    ('alex@jfm.example', 'Alex Morgan', 'Alex', 'senior', 'Senior Manager', null, false),
    ('kadri@jfm.example', 'Kadri Tamm', 'Kadri', 'kcm', 'Key Client Manager', null, true),
    ('naim@jfm.example', 'Naim', 'Naim', 'admin', 'Master Admin', null, false),
    ('marc@jfm.example', 'Marc', 'Marc', 'admin', 'Master Admin', null, false),
    ('flat42.patel@jfm.example', 'Priya Patel', 'Priya', 'leaseholder', 'Leaseholder', '42', false),
    ('flat18.reed@jfm.example', 'Sam Reed', 'Sam', 'tenant', 'Tenant', '18', false)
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
    if p.flat is not null then select id into u_id from public.units where building_id = SAFFRON and unit = p.flat; b_id := SAFFRON; end if;
    insert into public.profiles (id, org_id, full_name, short_name, role, title, unit_id, building_id)
    values (uid, ORG, p.full_name, p.short_name, p.role::public.app_role, p.title, u_id, b_id)
    on conflict (id) do update set full_name = excluded.full_name, short_name = excluded.short_name, role = excluded.role, title = excluded.title, unit_id = excluded.unit_id, building_id = excluded.building_id;
    if p.lead then update public.buildings set lead_id = uid where org_id = ORG and name in ('Saffron Square', 'Spline Place', 'Beta Road'); end if;
  end loop;
end $$;

commit;
select 'Part 12 of 12 done' as result;
-- END OF PART 12 OF 12
