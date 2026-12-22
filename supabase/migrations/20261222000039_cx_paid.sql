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
