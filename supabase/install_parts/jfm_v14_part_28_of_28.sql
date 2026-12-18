-- JFM V14 setup, part 28 of 28. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 28 of 28 done
begin;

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
select 'Part 28 of 28 done' as result;
-- END OF PART 28 OF 28
