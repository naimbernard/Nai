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

-- ===== 20261222000039_cx_paid.sql =====
-- JFM V20.1: contractors tell JFM, in one tap, that an invoice has been paid.
-- An approved invoice is marked paid on the date they give and JFM's accounts are told.
-- An invoice still waiting for approval is noted as paid by the contractor, and JFM is told to approve it.

alter table public.invoices add column if not exists cx_received_on date;

alter table public.invoices add column if not exists cx_received_at timestamptz;

create or replace function public.cx_paid(inv uuid, d date) returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_contractor(); v public.invoices; cn text; o public.purchase_orders;
begin
  if c is null then raise exception 'Only contractor accounts can do this.'; end if;
  select * into v from public.invoices where id = inv and contractor_id = c and from_contractor for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v.status = 'Paid' then raise exception 'This invoice is already marked as paid.'; end if;
  if v.status = 'Rejected' then raise exception 'This invoice was not approved. Message JFM if you were paid for it.'; end if;
  if v.cx_received_on is not null then raise exception 'You have already told JFM this invoice is paid.'; end if;
  d := coalesce(d, current_date);
  if d > current_date then raise exception 'The paid date cannot be in the future.'; end if;
  if d < v.date then raise exception 'The paid date cannot be before the invoice date.'; end if;
  select name into cn from public.contractors where id = c;
  select * into o from public.purchase_orders where id = v.po_id;
  if v.status = 'Approved' then
    update public.invoices set cx_received_on = d, cx_received_at = now(), status = 'Paid', paid_on = d where id = inv returning * into v;
    perform public.cx_tell(v.building_id, o.raised_by, format('%s confirmed invoice %s (%s + VAT) was paid on %s. It is now marked as paid.',
      cn, v.inv_no, to_char(v.amount, 'FM£999,999,990.00'), to_char(d, 'FMDD FMMonth YYYY')), false, '/approvals');
  else
    update public.invoices set cx_received_on = d, cx_received_at = now() where id = inv returning * into v;
    perform public.cx_tell(v.building_id, o.raised_by, format('%s says invoice %s (%s + VAT) was paid on %s, but it is still waiting for approval. Approve it, then mark it as paid.',
      cn, v.inv_no, to_char(v.amount, 'FM£999,999,990.00'), to_char(d, 'FMDD FMMonth YYYY')), true, '/approvals');
  end if;
  return jsonb_build_object('id', v.id, 'status', v.status, 'paid_on', v.paid_on, 'cx_received_on', v.cx_received_on);
end $$;

revoke execute on function public.cx_paid(uuid, date) from public, anon;

grant execute on function public.cx_paid(uuid, date) to authenticated;

/* The contractor is not told about a payment they reported themselves. */
create or replace function public.cx_invoice_news() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.from_contractor and new.contractor_id is not null and new.status is distinct from old.status
     and not (new.status = 'Paid' and new.cx_received_at is not null and old.cx_received_at is null) then
    perform public.cx_tell_con(new.contractor_id, case new.status
      when 'Approved' then format('Invoice %s for %s + VAT was approved. Payment follows.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'))
      when 'Rejected' then format('Invoice %s was not approved: %s. Message JFM if you have questions.', new.inv_no, coalesce(new.reason, 'no reason given'))
      when 'Paid' then format('Invoice %s for %s + VAT was paid%s.', new.inv_no, to_char(new.amount, 'FM£999,999,990.00'), case when new.paid_on is not null then ' on ' || to_char(new.paid_on, 'FMDD FMMonth YYYY') else '' end)
      else format('Invoice %s is now: %s.', new.inv_no, new.status) end, new.status = 'Rejected');
  end if;
  return new;
end $$;

commit;
select 'Part 36 of 39 done' as result;
-- END OF PART 36 OF 39
