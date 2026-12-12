-- JFM V14.7: adds Jordan Hale, Account Manager, on Saffron Square and Spline Place, for the View as switch.
-- Run once in Supabase: SQL Editor, New query, paste, Run (choose "Run without RLS" if asked). Safe to run again.
-- Sign in: jordan, password jfm2026 (the demo password; change it before real data goes in).
begin;
do $$
declare p record; uid uuid; u_id uuid; b_id uuid;
  ORG constant uuid := '00000000-0000-0000-0000-00000000a001';
  SAFFRON constant uuid := '00000000-0000-0000-0000-0000000b0000';
begin
  for p in select * from (values
    ('jordan@jfm.example', 'Jordan Hale', 'Jordan', 'staff', 'Account Manager', null::text, false)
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
select 'Account manager added' as result;
