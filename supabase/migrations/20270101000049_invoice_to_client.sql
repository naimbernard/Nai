-- V23.2: a works order is always invoiced to the building's client. Nobody types it, and it is the same however the order is
-- raised (by hand, from a quote, or after the invoice came in). A building with no client linked yet uses its own name.
create or replace function public.po_invoice_to() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.invoice_to is not null and new.building_id = old.building_id then new.invoice_to := old.invoice_to; return new; end if;   -- what an order said when it was raised stays
  select left(coalesce(nullif(trim(c.name), ''), b.name), 120) into new.invoice_to from public.buildings b left join public.clients c on c.id = b.client_id where b.id = new.building_id;
  return new;
end $$;
drop trigger if exists ab_po_invoice_to on public.purchase_orders;
create trigger ab_po_invoice_to before insert or update of invoice_to, building_id on public.purchase_orders for each row execute function public.po_invoice_to();
-- Orders raised from a quote or after the invoice left it empty.
update public.purchase_orders set invoice_to = null where invoice_to is null;

-- Who may run each function, set again now that there are new ones.
do $$ declare f record; auth_ boolean; srv boolean; has_srv boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  for f in select p.oid, p.oid::regprocedure sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and pg_has_role(current_user, p.proowner, 'usage')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    auth_ := has_function_privilege('authenticated', f.oid, 'execute');
    srv := has_srv and has_function_privilege('service_role', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.sig);
    if auth_ then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if srv then execute format('grant execute on function %s to service_role', f.sig); end if;
    if f.proname = 'privacy_public' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;
