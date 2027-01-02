-- JFM V14 setup, part 37 of 59. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 37 of 59 done
begin;

create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) - 'details' || jsonb_build_object('details', coalesce(x.details, '{}'::jsonb) - 'warned') from public.contractors x where x.id = c),
    'me', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'short_name', p.short_name, 'email', p.email, 'phone', p.phone) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''),
        'b_site', case when o.status = 'Issued' and coalesce(o.cx_status, 'New') <> 'Declined' then jsonb_strip_nulls(jsonb_build_object('access', (select bp.site->>'access' from public.building_private bp where bp.building_id = b.id), 'parking', b.site->>'parking', 'contacts', b.site->>'contacts', 'notes', b.site->>'notes')) end,
        'issued_by', (select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'email', p.email) from public.profiles p where p.id = coalesce(o.decided_by, o.raised_by)))
        order by o.created_at desc)
       from public.purchase_orders o join public.buildings b on b.id = o.building_id where o.contractor_id = c and (o.cx_sent is not null or o.status in ('Issued','Invoiced'))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'po_id', v.po_id, 'inv_no', v.inv_no, 'amount', v.amount, 'date', v.date, 'status', v.status, 'reason', v.reason,
        'decided_at', v.decided_at, 'paid_on', v.paid_on, 'cx_received_on', v.cx_received_on, 'file_name', v.file_name, 'created_at', v.created_at) order by v.created_at desc)
       from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 40) n), '[]'::jsonb),
    'alerts', exists (select 1 from public.push_subscriptions where profile_id = auth.uid()));
end $$;

-- ===== 20261222000040_budget_alerts.sql =====
-- JFM V20.2: approving an invoice tells the building team what it did to the budget.
-- One line per approval: the amount added to each heading and how much of its budget is now used.
-- Passing 80% of a heading's budget is flagged in that line. Going over 100% sends an urgent alert,
-- which also reaches the CEO and senior managers. Safe to run again.

create or replace function public.add_invoice_to_budget(v public.invoices) returns void language plpgsql security definer set search_path = public as $$
declare p record; lid uuid; l public.budget_lines; before_ numeric; pct int; bname text; parts text[] := '{}'; overs text[] := '{}'; ye date;
  m text := 'FM£999,999,990.00';
begin
  ye := public.year_end_for(v.building_id, v.date);
  for p in select x.heading, x.schedule, sum(x.amount) amount from public.invoice_parts(v) x group by x.heading, x.schedule loop
    lid := public.budget_line_for(v.building_id, ye, p.heading, p.schedule);
    if lid is null then
      parts := parts || format('%s on %s (no budget line for it this year)', to_char(p.amount, m), p.heading);
      continue;
    end if;
    update public.budget_lines set actual = actual + p.amount where id = lid returning * into l;
    before_ := l.actual - p.amount;
    if l.budget > 0 then
      pct := round(l.actual / l.budget * 100);
      parts := parts || format('%s added to %s: %s of %s used (%s%%)%s', to_char(p.amount, m), p.heading,
        to_char(l.actual, m), to_char(l.budget, m), pct,
        case when before_ < l.budget * 0.8 and l.actual >= l.budget * 0.8 and l.actual <= l.budget then '. Now over 80% of its budget' else '' end);
      if before_ <= l.budget and l.actual > l.budget then
        overs := overs || format('%s is %s over budget (%s%% of %s)', p.heading, to_char(l.actual - l.budget, m), pct, to_char(l.budget, m));
      end if;
    else
      parts := parts || format('%s added to %s: %s spent, no budget set for this heading', to_char(p.amount, m), p.heading, to_char(l.actual, m));
    end if;
  end loop;
  select name into bname from public.buildings where id = v.building_id;
  if array_length(parts, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Invoice %s (%s) approved at %s. %s.', coalesce(v.inv_no, 'without a number'),
      coalesce(v.supplier, 'supplier'), bname, array_to_string(parts, '; ')), false, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
  if array_length(overs, 1) > 0 then
    perform public.building_team_tell(v.building_id, format('Over budget at %s: %s, after invoice %s.', bname, array_to_string(overs, '; '),
      coalesce(v.inv_no, 'without a number')), true, '/buildings/' || v.building_id || '?tab=accounts');
  end if;
end $$;

-- ===== 20261222000041_polls_leaseholders.sql =====
-- JFM V20.3: only leaseholders take part in polls. Tenants do not see polls, are not told about them and cannot vote.
-- Every poll, old and new, is for leaseholders only. Safe to run again.

update public.polls set audience = 'Leaseholders' where audience is distinct from 'Leaseholders';

alter table public.polls alter column audience set default 'Leaseholders';

create or replace function public.polls_leaseholders() returns trigger language plpgsql as $$
begin new.audience := 'Leaseholders'; return new; end $$;

drop trigger if exists polls_leaseholders on public.polls;

create trigger polls_leaseholders before insert or update on public.polls for each row execute function public.polls_leaseholders();

/* Same as before, except the audience is always leaseholders, so tenants are never told about a poll. */
create or replace function public.poll_create(b uuid, q text, more text, opts text[], aud text, closes date) returns public.polls
language plpgsql security definer set search_path = public as $$
declare p public.polls; o text[]; bname text;
begin
  aud := 'Leaseholders';
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can add a poll.'; end if;
  select array_agg(x) into o from (select trim(x) x from unnest(opts) x where trim(x) <> '') s;
  if coalesce(array_length(o, 1), 0) < 2 or array_length(o, 1) > 6 then raise exception 'Give between 2 and 6 answers.'; end if;
  if (select count(distinct lower(x)) from unnest(o) x) <> array_length(o, 1) then raise exception 'Each answer must be different.'; end if;
  if exists (select 1 from unnest(o) x where length(x) > 80) then raise exception 'Keep each answer under 80 characters.'; end if;
  if length(trim(coalesce(q, ''))) < 5 then raise exception 'Write the question.'; end if;
  if closes is null or closes < current_date then raise exception 'Choose a closing date, today or later.'; end if;
  if closes > current_date + 90 then raise exception 'A poll can run for up to 90 days.'; end if;
  insert into public.polls (org_id, building_id, question, details, options, audience, closes_on)
  values ((select org_id from public.buildings where id = b), b, trim(q), nullif(trim(coalesce(more, '')), ''), to_jsonb(o), aud, closes) returning * into p;
  select name into bname from public.buildings where id = b;
  insert into public.notifications (org_id, to_id, body, urgent, link)
  select org_id, id, 'New poll at ' || bname || ': ' || p.question || ' Vote by ' || to_char(closes, 'DD Mon YYYY') || '.', false, '/buildings/' || b || '?tab=board'
    from public.profiles where building_id = b and role::text = 'leaseholder' and unit_id is not null;
  return p;
end $$;

-- ===== 20261223000042_live_everywhere.sql =====
-- JFM V20.4: every table a screen shows sends live changes, so nobody needs to refresh.
-- Row level security still decides who receives each change. Safe to run again.
do $$
declare t text;
begin
  foreach t in array array['budget_lines','profiles','clients','complaints','contracts','legal_matters','detail_requests','demands','cx_msgs',
    'task_files','schedules','apportionments','building_private','commercial_leases','rmc_comments','rmc_access','rmc_members',
    'work_flats','work_comments','poll_votes','year_end_accounts','privacy_notice','accounts_versions','letters','quotes','quote_requests','resident_reports','polls','blocks'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ===== 20261227000043_push_health.sql =====
-- JFM V20.10: alerts that arrive with the screen off, and proof that they do.
-- Each device records its last delivery and last failure, anyone can send themselves a test alert that takes the same
-- route as a real one, and master admins see whether alerts are set up and which are failing. Safe to run again.
alter table public.push_subscriptions add column if not exists last_ok_at timestamptz;

alter table public.push_subscriptions add column if not exists last_error text;

alter table public.push_subscriptions add column if not exists last_error_at timestamptz;

alter table public.push_subscriptions add column if not exists tested_at timestamptz;

/* The one route from the database to the send-push function. Allows 15 seconds, so a function that is waking up still answers. */
create or replace function public.push_call(payload jsonb) returns bigint language plpgsql security definer set search_path = public as $$
declare c public.push_config; r bigint;
begin
  select * into c from public.push_config where id = 1;
  if c.fn_url is null then return null; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 15000)' into r
    using c.fn_url, payload, jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret);
  return r;
end $$;

revoke all on function public.push_call(jsonb) from public, anon, authenticated;

/* After a notification is written. Never blocks the notification itself. */
create or replace function public.push_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.to_id)
     and not exists (select 1 from public.profiles where id = new.to_id and role::text = 'contractor' and coalesce(email, '') like '%@%') then return new; end if;
  begin perform public.push_call(jsonb_build_object('notification_id', new.id)); exception when others then null; end;
  return new;
end $$;

commit;
select 'Part 37 of 59 done' as result;
-- END OF PART 37 OF 59
