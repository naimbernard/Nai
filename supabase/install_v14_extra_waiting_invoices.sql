-- Optional, only if you ran install_v14.sql before 19:45 on 9 Dec 2026: adds a few demo invoices waiting for approval.
begin;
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
commit;
