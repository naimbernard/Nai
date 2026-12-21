-- JFM V14 setup, part 25 of 37. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.
-- When it works, the result shows: Part 25 of 37 done
begin;

/* The contractor's own account in one read: now with each open job's access details and the invoices' progress. */
create or replace function public.cx_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_contractor();
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  return jsonb_build_object(
    'c', (select to_jsonb(x) - 'details' || jsonb_build_object('details', coalesce(x.details, '{}'::jsonb) - 'warned') from public.contractors x where x.id = c),
    'me', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'short_name', p.short_name, 'email', p.email, 'phone', p.phone) from public.profiles p where p.id = auth.uid()),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object('b_name', b.name, 'b_addr', coalesce(b.site->>'address', b.address, ''),
        'b_site', case when o.status = 'Issued' and coalesce(o.cx_status, 'New') <> 'Declined' then jsonb_strip_nulls(jsonb_build_object('access', b.site->>'access', 'parking', b.site->>'parking', 'contacts', b.site->>'contacts', 'notes', b.site->>'notes')) end,
        'issued_by', (select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'email', p.email) from public.profiles p where p.id = coalesce(o.decided_by, o.raised_by)))
        order by o.created_at desc)
       from public.purchase_orders o join public.buildings b on b.id = o.building_id where o.contractor_id = c and (o.cx_sent is not null or o.status in ('Issued','Invoiced'))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'po_id', v.po_id, 'inv_no', v.inv_no, 'amount', v.amount, 'date', v.date, 'status', v.status, 'reason', v.reason,
        'decided_at', v.decided_at, 'paid_on', v.paid_on, 'file_name', v.file_name, 'created_at', v.created_at) order by v.created_at desc)
       from public.invoices v where v.contractor_id = c and v.from_contractor), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(m) order by m.at) from public.cx_msgs m where m.contractor_id = c), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select * from public.notifications where to_id = auth.uid() order by created_at desc limit 40) n), '[]'::jsonb),
    'alerts', exists (select 1 from public.push_subscriptions where profile_id = auth.uid()));
end $$;

/* Alerts when the app is closed now go to contractors by email as well (send-push sends it when email is connected). */
create or replace function public.push_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare c public.push_config;
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = new.to_id)
     and not exists (select 1 from public.profiles where id = new.to_id and role::text = 'contractor' and coalesce(email, '') like '%@%') then return new; end if;
  select * into c from public.push_config where id = 1; if c.fn_url is null then return new; end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using c.fn_url, jsonb_build_object('notification_id', new.id), jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret);
  exception when others then null;
  end;
  return new;
end $$;

grant execute on function public.cx_progress(uuid, text, text, int), public.cx_decline(uuid, text), public.cx_book(uuid, timestamptz, text), public.cx_add_file(uuid, text, text, text),
  public.cx_done(uuid, text, text), public.cx_invoice(uuid, text, date, numeric, text, text, text), public.cx_compliance(jsonb, jsonb, jsonb), public.cx_reassign(uuid, uuid),
  public.cx_checks(), public.cx_portal() to authenticated;

-- Every morning where the database runs scheduled jobs; otherwise when staff or contractors open the app.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('jfm-contractor-checks') where exists (select 1 from cron.job where jobname = 'jfm-contractor-checks');
    perform cron.schedule('jfm-contractor-checks', '10 7 * * *', 'select public.cx_checks()');
  end if;
exception when others then null; end $$;

-- ===== 20261219000027_quotes.sql =====
-- JFM Property Platform V17.1: quote requests, as Re-Leased does them.
-- Staff ask several contractors to quote for a job, with a date the quotes are due. Each contractor sees the request in
-- their account (with an alert), and sends a price with its items, a note, how long it is valid and the quote as a PDF,
-- or declines. Staff compare the quotes side by side and accept one: it becomes a works order straight away (over
-- £5,000 it goes for approval as usual), the others are told they were not chosen. A request can also be cancelled.

create sequence if not exists public.quote_request_no start 1001;

create table if not exists public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  building_id uuid not null references public.buildings (id) on delete cascade,
  ref text not null,
  title text not null check (length(title) between 3 and 140),
  scope text not null check (length(scope) between 3 and 2000),
  heading text not null default 'Repairs and maintenance',
  schedule text,
  task_id uuid references public.tasks (id) on delete set null,
  needed_by date,
  due_by date not null,
  status text not null default 'Open' check (status in ('Open', 'Awarded', 'Cancelled')),
  reason text,
  po_id uuid references public.purchase_orders (id),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists quote_requests_b on public.quote_requests (building_id, created_at desc);

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations (id),
  request_id uuid not null references public.quote_requests (id) on delete cascade,
  contractor_id uuid not null references public.contractors (id),
  status text not null default 'Invited' check (status in ('Invited', 'Submitted', 'Declined', 'Accepted', 'Not chosen')),
  amount numeric(12,2),
  lines jsonb not null default '[]'::jsonb,
  note text,
  valid_until date,
  start_by date,
  file_name text,
  file_path text,
  reason text,
  invited_at timestamptz not null default now(),
  submitted_at timestamptz,
  decided_at timestamptz,
  unique (request_id, contractor_id)
);

create index if not exists quotes_c on public.quotes (contractor_id);

-- Visibility through helpers, so the two tables' rules never look at each other directly.
create or replace function public.quote_req_staff(req uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.my_role()::text <> 'contractor' and public.is_staff() and exists (select 1 from public.quote_requests r where r.id = req and public.can_see_building(r.building_id)) $$;

create or replace function public.quote_req_mine(req uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.quotes q where q.request_id = req and q.contractor_id = public.my_contractor()) $$;

alter table public.quote_requests enable row level security;

alter table public.quotes enable row level security;

drop policy if exists quote_requests_read on public.quote_requests;

create policy quote_requests_read on public.quote_requests for select to authenticated
  using ((public.my_role()::text <> 'contractor' and public.is_staff() and public.can_see_building(building_id)) or public.quote_req_mine(id));

drop policy if exists quotes_read on public.quotes;

create policy quotes_read on public.quotes for select to authenticated
  using (contractor_id = public.my_contractor() or public.quote_req_staff(request_id));

grant select on public.quote_requests, public.quotes to authenticated;

-- Written only through the functions below.

create or replace function public.quote_lines_ok(lines jsonb) returns numeric language plpgsql immutable as $$
declare bad int; total numeric;
begin
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) = 0 then return null; end if;
  select count(*) into bad from jsonb_array_elements(lines) l where coalesce(trim(l->>'d'), '') = '' or coalesce((l->>'qty')::numeric, 0) <= 0 or coalesce((l->>'price')::numeric, -1) < 0;
  if bad > 0 then raise exception 'Every line needs a description, a quantity above 0 and a price.'; end if;
  select round(sum((l->>'qty')::numeric * (l->>'price')::numeric), 2) into total from jsonb_array_elements(lines) l;
  return total;
end $$;

/* Staff ask contractors to quote. */
create or replace function public.quote_request_create(b uuid, title text, scope text, heading text, sched text, needed date, due date, cons uuid[], task uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.quote_requests; o uuid; c uuid; n int := 0; bn text; nm text; ins date;
begin
  if not public.can_edit_building(b) then raise exception 'Only staff on this building can ask for quotes.'; end if;
  if length(coalesce(trim(title), '')) < 3 then raise exception 'Give the job a short title.'; end if;
  if length(coalesce(trim(scope), '')) < 3 then raise exception 'Describe the work to be quoted.'; end if;
  if due is null or due < current_date then raise exception 'Choose the date quotes are due, today or later.'; end if;
  if needed is not null and needed < due then raise exception 'The job cannot be needed before the quotes are due.'; end if;
  if coalesce(array_length(cons, 1), 0) = 0 then raise exception 'Choose at least one contractor to ask.'; end if;
  select org_id, name into o, bn from public.buildings where id = b;
  insert into public.quote_requests (org_id, building_id, ref, title, scope, heading, schedule, task_id, needed_by, due_by)
  values (o, b, 'Q' || nextval('public.quote_request_no'), trim(title), trim(scope), coalesce(nullif(trim(heading), ''), 'Repairs and maintenance'), nullif(trim(coalesce(sched, '')), ''), task, needed, due)
  returning * into r;
  foreach c in array cons loop
    select name, insurance_expiry into nm, ins from public.contractors where id = c and org_id = o;
    if nm is null then raise exception 'Contractor not found.'; end if;
    if ins is not null and ins < current_date then raise exception '%''s insurance expired on %. Choose another contractor or update it first.', nm, to_char(ins, 'FMDD FMMonth YYYY'); end if;
    insert into public.quotes (org_id, request_id, contractor_id) values (o, r.id, c) on conflict do nothing;
    perform public.cx_tell_con(c, format('Quote request %s at %s: %s. Quotes due by %s.', r.ref, bn, r.title, to_char(due, 'FMDD FMMonth YYYY')), false);
    n := n + 1;
  end loop;
  insert into public.activity (org_id, building_id, table_name, row_id, action, actor_id, before, after)
  values (o, b, 'quote_requests', r.id, 'insert', auth.uid(), null, jsonb_build_object('summary', format('Asked %s contractor%s to quote for %s (%s), due %s', n, case when n = 1 then '' else 's' end, r.title, r.ref, to_char(due, 'FMDD FMMonth YYYY'))));
  return to_jsonb(r);
end $$;

commit;
select 'Part 25 of 37 done' as result;
-- END OF PART 25 OF 37
