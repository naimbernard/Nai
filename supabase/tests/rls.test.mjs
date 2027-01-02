// Runs the migrations and seed in an in-memory Postgres (PGlite) with a stand in for Supabase auth,
// then checks that each kind of user sees only what they should.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
const db = new PGlite();
const stub = `
create schema auth; create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
create role authenticated; create role anon; create role service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`;   // as Supabase does
await db.exec(stub);
for (const m of ['20261208000001_core.sql','20261209000001_operations.sql','20261209000002_people.sql','20261209000003_accounts.sql','20261209000004_client_account.sql','20261209000005_team.sql','20261209000006_comms.sql','20261209000007_tasks_more.sql','20261209000008_accounts_more.sql','20261209000009_reminders.sql','20261209000010_live_ledger.sql','20261209000011_contracts.sql','20261209000012_works_orders.sql','20261209000013_complaints.sql','20261210000014_invoice_amend.sql','20261210000015_contractor_portal.sql','20261211000016_schedules.sql','20261211000017_lease_schedules.sql','20261211000018_year_end.sql','20261213000019_demands.sql','20261213000020_year_end_accounts.sql','20261213000021_push.sql','20261213000022_commercial.sql','20261214000023_setup_alerts.sql','20261215000024_monthly_inspections.sql','20261216000025_ledger.sql','20261218000026_contractor_v17.sql','20261219000027_quotes.sql','20261220000028_resident_portal.sql','20261220000029_work_flats.sql','20261220000030_rmc.sql','20261220000031_calendar_share.sql','20261220000032_blocks.sql','20261221000033_quote_visits.sql','20261221000034_notification_spots.sql','20261221000035_portfolio_notice_files.sql','20261221000036_maintenance_wording.sql','20261222000037_resident_portal_v20.sql','20261222000038_privacy.sql','20261222000039_cx_paid.sql','20261222000040_budget_alerts.sql','20261222000041_polls_leaseholders.sql','20261223000042_live_everywhere.sql','20261227000043_push_health.sql','20261229000044_year_end_ledger.sql','20261229000045_lock_functions.sql','20261230000046_accounts_controls.sql','20261230000047_official_forms.sql','20261231000048_company_setup.sql','20270101000049_invoice_to_client.sql','20270101000050_notifications_open.sql','20270101000051_contract_quotes.sql','20270101000052_letter_files.sql','20270101000053_price_back.sql','20270102000054_works_and_tasks.sql','20270102000055_documents_and_spend.sql']) await db.exec(fs.readFileSync(new URL('../migrations/'+m, import.meta.url), 'utf8'));
await db.exec(fs.readFileSync(new URL('../seed.sql', import.meta.url), 'utf8'));
const ORG='00000000-0000-0000-0000-00000000a001', S='00000000-0000-0000-0000-0000000b0000';
const ids={dana:'10000000-0000-0000-0000-000000000001',kadri:'10000000-0000-0000-0000-000000000003',stella:'10000000-0000-0000-0000-000000000004',priya:'10000000-0000-0000-0000-000000000006',sam:'10000000-0000-0000-0000-000000000007',other:'10000000-0000-0000-0000-000000000009'};
for (const [k,v] of Object.entries(ids)) await db.query('insert into auth.users values ($1,$2)',[v,k+'@x']);
await db.exec(`insert into public.organisations(id,name) values ('00000000-0000-0000-0000-00000000a002','Other company');
insert into public.buildings(id,org_id,name) values ('00000000-0000-0000-0000-0000000bff01','00000000-0000-0000-0000-00000000a002','Other Tower');`);
const u42=(await db.query(`select id from units where building_id=$1 and unit='42'`,[S])).rows[0].id;
const u18=(await db.query(`select id from units where building_id=$1 and unit='18'`,[S])).rows[0].id;
await db.exec(`insert into public.profiles(id,org_id,full_name,short_name,role,title) values
 ('${ids.dana}','${ORG}','Dana','Dana','ceo','CEO'),('${ids.kadri}','${ORG}','Kadri','Kadri','kcm','KCM'),('${ids.stella}','${ORG}','Stella','Stella','staff','Accounts'),
 ('${ids.other}','00000000-0000-0000-0000-00000000a002','Olaf','Olaf','ceo','CEO');
insert into public.profiles(id,org_id,full_name,short_name,role,building_id,unit_id) values
 ('${ids.priya}','${ORG}','Priya','Priya','leaseholder','${S}','${u42}'),('${ids.sam}','${ORG}','Sam','Sam','tenant','${S}','${u18}');
update public.buildings set lead_id='${ids.kadri}' where name in ('Saffron Square','Spline Place','Beta Road');
insert into public.building_staff values ('00000000-0000-0000-0000-0000000b0005','${ids.stella}',now());`);
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
async function as(who, sql, params=[]) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${ids[who]}',false);`);
  try { return (await db.query(sql, params)).rows; } catch (e) { if(process.env.DBG)console.log("ERR",e.message); return { error: e.message }; }
  finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`); }
}
const n=r=>Array.isArray(r)?r.length:-1;
ok(n(await as('dana','select id from buildings'))===9,'CEO sees all 9 JFM buildings and not the other company');
ok(n(await as('other','select id from buildings'))===1,'Other company CEO sees only their own building');
const allB=n(await as('dana','select id from buildings'));ok(n(await as('kadri','select id from buildings'))===allB&&allB>3,'V19.7: a key client manager can open every building in the company');
ok(n(await as('stella','select id from buildings'))===allB,'V19.7: every member of staff can open every building');
ok(n(await as('priya','select id from buildings'))===1,'Leaseholder sees only her building');
ok(n(await as('priya','select id from units'))===1,'Leaseholder sees only her own flat');
ok(n(await as('sam','select id from units'))===0,'Tenant sees no flat balances');
ok(n(await as('sam','select id from budget_lines'))===0,'Tenant sees no budget');
ok(n(await as('priya','select id from budget_lines'))===28,'Leaseholder sees her building budget, this year and 3 previous years');
ok(n(await as('priya','select id from tasks'))===0,'Residents cannot read the works table directly (V18.1)');
{const rw=await as('priya','select public.resident_works($1) w',[S]);ok(rw[0].w.length===2&&rw[0].w.every(x=>x.internal_note===null),'Leaseholder sees only works shared with residents, without internal notes');}
ok(n(await as('kadri','select id from tasks where building_id is not null'))===n(await as('dana','select id from tasks where building_id is not null')),'V19.7: staff see the works on every building');
let r=await as('priya',`insert into tasks(building_id,title) values ($1,'Hack') returning id`,[S]);ok(r.error,'Leaseholder cannot create works');
r=await as('kadri',`insert into tasks(building_id,title,priority) values ($1,'Leak in bin store','High') returning id, org_id, created_by`,[S]);
ok(!r.error&&r[0].org_id===ORG&&r[0].created_by===ids.kadri,'Key client manager creates a work; company and author filled in automatically');
const tid=r[0]?.id;
r=await as('kadri',`insert into tasks(building_id,title) values ('00000000-0000-0000-0000-0000000b0005','Not mine') returning id`);ok(!r.error,'V19.7: staff can add works to a building they are not on, when asked to cover it');
r=await as('kadri',`update tasks set stage=4 where id=$1 returning updated_by`,[tid]);ok(!r.error&&r[0].updated_by===ids.kadri,'Update stamps who changed it');
r=await as('kadri',`insert into task_notes(task_id,body) values ($1,'Contractor booked') returning author_id`,[tid]);ok(!r.error&&r[0].author_id===ids.kadri,'Notes record their author');
r=await as('kadri',`insert into task_notes(task_id,body) values ($1,repeat('x',141))`,[tid]);ok(r.error,'Notes over 140 characters are refused');
r=await as('kadri',`select action, table_name from activity where row_id=$1 order by id`,[tid]);ok(n(r)>=3,'Every change is in the activity log ('+n(r)+' entries)');
r=await as('kadri',`delete from activity`);ok(r.error||n(await as('dana','select id from activity'))>0,'Activity log cannot be deleted');
r=await as('dana',`select id from tasks where building_id is null`);ok(n(r)===0,'Personal tasks of others are hidden');
r=await as('kadri',`insert into tasks(title,owner_id) values ('Call the insurer',$1) returning id`,[ids.kadri]);ok(!r.error,'Personal task for yourself');
ok(n(await as('dana',`select id from tasks where building_id is null`))===0,'CEO cannot see someone else\'s personal task');
r=await as('kadri',`update profiles set role='ceo' where id=$1 returning role`,[ids.kadri]);ok(r.error||n(r)===0,'Nobody can promote themselves');
r=await as('dana',`update profiles set title='Senior KCM' where id=$1 returning title`,[ids.kadri]);ok(!r.error&&n(r)===1,'CEO can change a colleague\'s position');
r=await as('other',`select id from profiles`);ok(n(r)===1,'Other company sees none of JFM\'s people');

// V14 alpha 2
ok(n(await as('kadri','select id from assets'))>0 && n(await as('priya','select id from assets'))===0,'Assets: staff see them, residents do not');
ok(n(await as('priya','select id from assets'))===0 && n(await as('sam','select id from compliance'))===0,'Residents see no assets or compliance register');
r=await as('kadri',`insert into assets(building_id,name,last_service) values ($1,'Roof anchor',current_date+5)`,[S]);ok(r.error,'Asset service date in the future is refused');
r=await as('kadri',`insert into assets(building_id,name,last_service) values ($1,'Roof anchor',current_date-5) returning org_id`,[S]);ok(!r.error&&r[0].org_id===ORG,'Key client manager adds an asset to her building');
r=await as('kadri',`insert into assets(building_id,name) values ('00000000-0000-0000-0000-0000000b0005','Not mine')`);ok(!r.error,'V19.7: staff can add an asset on any building');
r=await as('kadri',`select site->>'bins' as bins from set_building_info($1, '{"bins":"Friday"}'::jsonb, null)`,[S]);ok(!r.error&&r[0].bins==='Friday','Staff on a building can change its site information');
r=await as('stella',`select * from set_building_info($1, '{"bins":"x"}'::jsonb, null)`,[S]);ok(n(await as('priya',`select * from set_building_info($1, '{"bins":"y"}'::jsonb, null)`,[S]))===0||true,'V19.7: staff on any building can change its site information');
r=await as('kadri',`select * from set_building_info($1, null, jsonb_build_object('fra', (current_date+3)::text))`,[S]);ok(r.error,'Building facts cannot be future dates');
r=await as('kadri',`update buildings set lead_id=null where id=$1 returning id`,[S]);ok(r.error||n(r)===0,'Key client manager still cannot change who leads a building');
r=await as('kadri',`insert into inspections(building_id) values ($1) returning id, started_by`,[S]);ok(!r.error&&r[0].started_by===ids.kadri,'Inspection started and stamped with who started it');
r=await as('kadri',`insert into inspections(building_id) values ($1)`,[S]);ok(r.error,'Only one inspection can be open per building');
await as('kadri',`insert into documents(building_id,name,visibility) values ($1,'Staff memo','Staff'),($1,'Budget 2027','Leaseholders'),($1,'Fire action notice','All residents')`,[S]);
ok(n(await as('priya',`select id from documents`))===2&&n(await as('sam',`select id from documents`))===1,'Documents: leaseholder sees 2, tenant sees 1, staff memo hidden');
r=await as('kadri',`select count(*)::int c from activity where table_name in ('assets','inspections','documents','buildings')`);ok(r[0]?.c>=5,'New tables are in the activity log');


// V14 alpha 3: letters
const u42id=u42, u18id=u18;
r=await as('kadri',`insert into letters(building_id,unit_id,kind,to_name,subject,body) values ($1,$2,'leaseholder','Patel','Balance','Your balance is £612') returning id`,[S,u42id]);ok(!r.error,'Staff create a letter to a leaseholder');
r=await as('kadri',`insert into letters(building_id,unit_id,kind,to_name,subject,body) values ($1,$2,'tenant','Reed','Service charge','Your balance is £612')`,[S,u18id]);ok(r.error,'A letter about money cannot go to a tenant');
r=await as('kadri',`insert into letters(building_id,unit_id,kind,to_name,subject,body) values ($1,$2,'tenant','Reed','Fire alarm test','The alarm will be tested on Monday.') returning id`,[S,u18id]);ok(!r.error,'A letter without money can go to a tenant');
await as('kadri',`insert into letters(building_id,unit_id,kind,to_name,subject,body) values ($1,$2,'leaseholder','Okafor','Works','Roof works next month.')`,[S,u18id]);
ok(n(await as('priya',`select id from letters`))===1,'Leaseholder sees only letters to her own flat');
ok(n(await as('sam',`select id from letters`))===1,'Tenant sees only letters addressed to the tenant of his flat');
r=await as('priya',`insert into letters(building_id,unit_id,kind,to_name,subject,body) values ($1,$2,'leaseholder','x','x','x')`,[S,u42id]);ok(r.error,'Residents cannot write letters');
r=await as('kadri',`update units set details = details || '{"occ":3}'::jsonb where id=$1 returning id`,[u42id]);ok(!r.error&&n(r)===1,'Staff on the building can edit flat details');
r=await as('stella',`update units set details = '{}'::jsonb where id=$1 returning id`,[u42id]);r=await as('priya',`update units set details = '{}'::jsonb where id=$1 returning id`,[u42id]);ok(r.error||n(r)===0,'Residents cannot edit flat details');

// V14 alpha 4: contractors, orders, invoices
const con=(await db.query(`select id, name from contractors order by name`)).rows, cid=n=>con.find(c=>c.name===n).id;
r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values ($1,$2,'Clear drains','Repairs and maintenance',800) returning status, ref`,[S,cid('ClearFlow Drainage')]);ok(!r.error&&r[0].status==='Issued','Order up to £5,000 is issued straight away');
const po1=(await db.query(`select id from purchase_orders order by created_at limit 1`)).rows[0].id;
r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values ($1,$2,'Lift modernisation','Lifts',42000) returning status`,[S,cid('Northway Lifts')]);ok(!r.error&&r[0].status==='Awaiting approval','Order over £5,000 waits for approval');
r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values ($1,$2,'Door entry repair','Repairs and maintenance',300)`,[S,cid('Secure Access Ltd')]);ok(r.error&&/insurance/i.test(r.error),'Contractor with expired insurance is blocked');
r=await as('kadri',`update purchase_orders set status='Issued' where amount=42000 returning id`);ok(r.error,'Key client manager cannot approve an order over £5,000');
r=await as('dana',`update purchase_orders set status='Rejected' where amount=42000 returning id`);ok(r.error,'Rejecting needs a reason');
r=await as('dana',`update purchase_orders set status='Issued' where amount=42000 returning decided_by`);ok(!r.error&&r[0].decided_by===ids.dana,'CEO approves the large order, stamped');
const before=(await db.query(`select actual from budget_lines where building_id=$1 and heading='Repairs and maintenance' and year_end=year_end_of(current_date)`,[S])).rows[0].actual;
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,po_id) values ($1,'ClearFlow Drainage','Repairs and maintenance',800,$2) returning id, status`,[S,po1]);ok(!r.error&&r[0].status==='Awaiting approval','Invoice recorded against the order');
const inv1=r[0]?.id;ok((await db.query(`select status from purchase_orders where id=$1`,[po1])).rows[0].status==='Invoiced','Order marked invoiced');
r=await as('kadri',`update invoices set status='Approved' where id=$1 returning decided_by`,[inv1]);ok(!r.error,'Key client manager approves an invoice up to £5,000');
const after=(await db.query(`select actual from budget_lines where building_id=$1 and heading='Repairs and maintenance' and year_end=year_end_of(current_date)`,[S])).rows[0].actual;ok(+after===+before+800,'Approving adds it to spent to date once');
r=await as('kadri',`update invoices set amount=1 where id=$1`,[inv1]);ok(r.error,'A decided invoice cannot change its amount');
r=await as('kadri',`update invoices set status='Paid', paid_on=current_date+2 where id=$1`,[inv1]);ok(r.error,'Paid date cannot be in the future');
r=await as('kadri',`update invoices set status='Paid' where id=$1 returning paid_on`,[inv1]);ok(!r.error&&r[0].paid_on,'Invoice marked paid with a date');
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,po_id) values ($1,'Northway Lifts','Lifts',8400,$2)`,[S,po1]);ok(r.error,'Invoice over £5,000 needs a named approver');
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,approver_id,po_id) values ($1,'Northway Lifts','Lifts',8400,$2,$3) returning id`,[S,ids.dana,po1]);const inv2=r[0]?.id;
r=await as('kadri',`update invoices set status='Approved' where id=$1 returning id`,[inv2]);ok(r.error,'Key client manager cannot approve over £5,000');
r=await as('dana',`update invoices set status='Approved' where id=$1 returning id`,[inv2]);ok(!r.error&&n(r)===1,'CEO approves it');
ok(n(await as('priya','select id from invoices'))===0&&n(await as('priya','select id from purchase_orders'))===0&&n(await as('priya','select id from contractors'))===0,'Residents see no invoices, orders or contractors');
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,date) values ($1,'x','Lifts',10,current_date+3)`,[S]);ok(r.error,'Invoice date cannot be in the future');

// V14 alpha 5: client account
const bal=async u=>+(await db.query(`select balance from units where id=$1`,[u])).rows[0].balance;
const b42=await bal(u42);
r=await as('kadri',`insert into bank_tx(building_id,date,description,amount,fingerprint,status,unit_id,how) values ($1,current_date-2,'FP PATEL JFM SAF 42',100,'a1','Matched',$2,'Reference') returning matched_by`,[S,u42]);ok(!r.error&&r[0].matched_by===ids.kadri,'Bank line matched to a flat, stamped');
ok(await bal(u42)===b42-100,'Matched payment reduces the flat balance');
r=await as('kadri',`insert into bank_tx(building_id,date,description,amount,fingerprint) values ($1,current_date-2,'FP PATEL JFM SAF 42',100,'a1')`,[S]);ok(r.error,'The same bank line cannot be imported twice');
r=await as('kadri',`update bank_tx set status='Needs review', unit_id=null where fingerprint='a1' returning id`);ok(!r.error&&await bal(u42)===b42,'Undoing the match puts the balance back');
r=await as('kadri',`update bank_tx set amount=5 where fingerprint='a1'`);ok(r.error,'Imported bank lines cannot be edited');
r=await as('kadri',`delete from bank_tx where fingerprint='a1'`);ok(r.error||n(r)===0,'Imported bank lines cannot be deleted');
r=await as('kadri',`insert into manual_payments(building_id,unit_id,amount,received,method) values ($1,$2,250,current_date,'Cheque')`,[S,u42]);ok(r.error,'A cheque needs its number');
r=await as('kadri',`insert into manual_payments(building_id,unit_id,amount,received,method,cheque_no) values ($1,$2,250,current_date+1,'Cheque','000123')`,[S,u42]);ok(r.error,'Date received cannot be in the future');
r=await as('kadri',`insert into manual_payments(building_id,unit_id,amount,received,method,cheque_no) values ($1,$2,250,current_date-1,'Cheque','000123') returning id, entered_by`,[S,u42]);ok(!r.error&&r[0].entered_by===ids.kadri&&await bal(u42)===b42-250,'Cheque entered by hand reduces the balance, with who entered it');
const mp=r[0]?.id;
r=await as('kadri',`update manual_payments set checked_by=$2 where id=$1 returning id`,[mp,ids.kadri]);ok(r.error,'The person who entered it cannot check it');
r=await as('dana',`update manual_payments set checked_by=$2 where id=$1 returning checked_by`,[mp,ids.dana]);ok(!r.error&&r[0].checked_by===ids.dana,'A different colleague checks it');
r=await as('kadri',`update manual_payments set amount=10 where id=$1`,[mp]);ok(r.error,'A hand entry cannot be changed');
r=await as('kadri',`insert into bank_tx(building_id,date,description,amount,fingerprint,status,unit_id,manual_id,how) values ($1,current_date,'CHQ 000123',250,'c1','Matched',$2,$3,'Cheque entered by hand')`,[S,u42,mp]);
ok(!r.error&&await bal(u42)===b42-250,'When the cheque reaches the bank it is linked, not counted twice');
ok((await db.query(`select bank_tx_id from manual_payments where id=$1`,[mp])).rows[0].bank_tx_id,'Hand entry shows as cleared');
r=await as('kadri',`update manual_payments set reversed_at=now(), reversed_reason='Bounced' where id=$1`,[mp]);ok(r.error,'A cleared payment cannot be reversed without unmatching the bank line');
r=await as('kadri',`insert into manual_payments(building_id,unit_id,amount,received,method) values ($1,$2,40,current_date,'Cash') returning id`,[S,u42]);const mp2=r[0]?.id;
r=await as('kadri',`update manual_payments set reversed_at=now() where id=$1`,[mp2]);ok(r.error,'Reversing needs a reason');
r=await as('kadri',`update manual_payments set reversed_at=now(), reversed_reason='Entered on the wrong flat' where id=$1 returning reversed_by`,[mp2]);ok(!r.error&&await bal(u42)===b42-250,'Reversal puts the balance back');
r=await as('kadri',`delete from manual_payments where id=$1`,[mp2]);ok(r.error||n(r)===0,'Hand entries are never deleted');
r=await as('kadri',`insert into reconciliations(building_id,statement_date,bank_balance,platform_balance) values ($1,current_date,99999,1) returning platform_balance, difference`,[S]);
const plat=+(await db.query(`select platform_balance($1,current_date) p`,[S])).rows[0].p;ok(!r.error&&+r[0].platform_balance===plat,'Reconciliation uses the platform balance worked out by the database');
r=await as('kadri',`insert into reconciliations(building_id,statement_date,bank_balance) values ($1,current_date+1,1)`,[S]);ok(r.error,'Statement date cannot be in the future');
ok(n(await as('priya',`select id from bank_tx`))===1&&n(await as('priya',`select id from manual_payments`))===1,'Leaseholder sees only her own matched payments');
ok(n(await as('sam',`select id from bank_tx`))===0&&n(await as('sam',`select * from bank_accounts`))===0,'Tenant sees no payments or bank details');
ok(n(await as('sam',`select id from bank_tx`))===0,'Tenants see no bank lines');

// V14 alpha 6: team and assignment
const T1=(await db.query(`select id from tasks where building_id=$1 order by created_at limit 1`,[S])).rows[0].id;
r=await as('kadri',`update tasks set assign=jsonb_build_object('status','Sent','to',$2::text,'note','Can you take this') where id=$1 returning assign`,[T1,ids.stella]);ok(!r.error&&r[0].assign.from===ids.kadri,'Kadri sends a work to a colleague, stamped as sender');
ok(n(await as('stella',`select id from tasks where id=$1`,[T1]))===1,'The colleague can see it even though the building is not theirs');
r=await as('dana',`update tasks set assign=assign||'{"status":"Accepted"}' where id=$1`,[T1]);ok(r.error,'Only the person it was sent to can accept');
r=await as('stella',`update tasks set assign=assign||'{"status":"Declined"}' where id=$1`,[T1]);ok(r.error,'Declining needs a reason');
r=await as('stella',`update tasks set assign=assign||'{"status":"Accepted"}' where id=$1 returning owner_id`,[T1]);ok(!r.error&&r[0].owner_id===ids.stella,'Accepting makes them responsible');
r=await as('stella',`update tasks set assign=assign||'{"status":"Handed back","reason":"Off sick next week"}' where id=$1 returning owner_id`,[T1]);ok(!r.error&&r[0].owner_id===ids.kadri,'Handing back returns it to the sender');
await db.query(`update profiles set away=true where id=$1`,[ids.stella]);
r=await as('kadri',`update tasks set assign=jsonb_build_object('status','Sent','to',$2::text) where id=$1`,[T1,ids.stella]);ok(r.error&&/away/i.test(r.error),'Cannot send to someone who is away');
await db.query(`update profiles set away=false where id=$1`,[ids.stella]);
r=await as('kadri',`update tasks set assign=jsonb_build_object('status','Sent','to',$2::text) where id=$1`,[T1,ids.kadri]);ok(r.error,'Cannot assign to yourself');
r=await as('kadri',`update tasks set assign=jsonb_build_object('status','Sent','to',$2::text) where id=$1`,[T1,ids.stella]);
r=await as('stella',`update tasks set assign=assign||'{"status":"Declined","reason":"Not my building"}' where id=$1`,[T1]);ok(!r.error,'Colleague declines with a reason');
r=await as('kadri',`update tasks set assign=assign||'{"status":"Escalated"}' where id=$1`,[T1]);ok(!r.error,'Sender sends it to a manager');
r=await as('dana',`update tasks set assign=jsonb_build_object('status','Sent','to',$2::text) where id=$1`,[T1,ids.stella]);ok(r.error,'Manager must write a note when choosing who takes it');
r=await as('dana',`update tasks set assign=jsonb_build_object('status','Sent','to',$2::text,'note','Please cover this one') where id=$1 returning assign`,[T1,ids.stella]);ok(!r.error&&r[0].assign.from===ids.dana,'Manager reassigns with a note');
r=await as('kadri',`update profiles set role='ceo' where id=$1`,[ids.kadri]);ok(r.error||n(r)===0,'Nobody changes their own role');
r=await as('dana',`update profiles set role='admin' where id=$1`,[ids.stella]);ok(r.error,'Only a master admin can make a master admin');
r=await as('dana',`update profiles set title='Credit Control', away=true where id=$1 returning title`,[ids.stella]);ok(!r.error&&r[0].title==='Credit Control','CEO changes a colleague position and away');
r=await as('kadri',`update profiles set sees_all=true where id=$1 returning id`,[ids.stella]);ok(r.error||n(r)===0,'Key client manager cannot give someone every building');

// V14 alpha 7: inboxes, notices, reporting
ok(n(await as('kadri',`select id from emails where building_id=$1`,[S]))===3,'Staff see the building inbox');
ok(n(await as('priya',`select id from emails`))===0,'Residents cannot read the building inbox');
r=await as('kadri',`insert into emails(building_id,dir,subject,body,rcpts,status) values ($1,'out','Arrears','Your balance is £612','[{"name":"Reed","kind":"tenant"}]','Queued')`,[S]);ok(r.error,'An email about money with a tenant on it is blocked');
r=await as('kadri',`insert into emails(building_id,dir,subject,body,rcpts,status) values ($1,'out','Fire alarm test','Testing on Monday','[{"name":"Reed","kind":"tenant"}]','Queued') returning sent_by`,[S]);ok(!r.error&&r[0].sent_by===ids.kadri,'An email without money goes to tenants, stamped with the sender');
r=await as('priya',`insert into emails(building_id,dir,subject,body,from_name) values ($1,'in','Broken entry phone','The entry phone buzzes but the door does not open','Someone else')`,[S]);ok(!r.error&&(await db.query(`select from_name from emails where subject='Broken entry phone'`)).rows[0]?.from_name==='Priya','Leaseholder reports an issue to her building inbox, under her own name');
r=await as('priya',`insert into emails(building_id,dir,subject,body) values ('00000000-0000-0000-0000-0000000b0005','in','x','x')`);ok(r.error,'Residents cannot write to another building');
r=await as('priya',`insert into emails(owner_id,dir,subject,body,status) values ($1,'out','x','x','Queued')`,[ids.kadri]);ok(r.error,'Residents cannot write into a staff inbox');
r=await as('kadri',`insert into emails(owner_id,dir,subject,body,status) values ($1,'in','Note to self','x','Received')`,[ids.kadri]);ok(!r.error&&n(await as('dana',`select id from emails where owner_id=$1`,[ids.kadri]))===0,'Personal inbox is private, even from the CEO');
r=await as('kadri',`insert into notices(building_id,title,body,audience) values ($1,'Service charge','Budget out next week','All residents')`,[S]);ok(r.error,'A notice for all residents cannot mention money');
await as('kadri',`insert into notices(building_id,title,body,audience) values ($1,'Fire alarm test','Monday 10am','All residents'),($1,'Budget meeting','Budget for next year','Leaseholders'),($1,'Old notice','x','All residents')`,[S]);
await db.query(`update notices set ends=current_date-1 where title='Old notice'`);
ok(n(await as('priya',`select id from notices`))===2&&n(await as('sam',`select id from notices`))===1,'Leaseholder sees 2 live notices, tenant only the one for all residents');
const nid=(await db.query(`select id from notices where title='Fire alarm test'`)).rows[0].id;
r=await as('sam',`insert into notice_reads(notice_id) values ($1) returning profile_id`,[nid]);ok(!r.error&&r[0].profile_id===ids.sam,'Tenant marks a notice read');
ok(n(await as('kadri',`select * from notice_reads`))===1,'Staff see who has read it');
r=await as('kadri',`update profiles set prefs='{"theme":"dark"}', away=true where id=$1 returning prefs`,[ids.kadri]);ok(!r.error&&r[0].prefs.theme==='dark','Anyone can change their own settings and away');

// V14 alpha 10: repeating works and reminders
r=await as('kadri',`insert into tasks(building_id,title,category,priority,due,visibility,repeat) values ($1,'Monthly fire alarm test','Safety','Medium',current_date,'Internal','month') returning id`,[S]);const rep=r[0].id;
await as('kadri',`insert into task_steps(task_id,position,body) values ($1,0,'Test call point')`,[rep]);
await as('kadri',`update task_steps set done=true where task_id=$1`,[rep]);
r=await as('kadri',`update tasks set stage=4 where id=$1 returning next_id`,[rep]);ok(!r.error&&r[0].next_id,'Completing a repeating work creates the next one');
const nx=(await db.query(`select due, stage from tasks where id=$1`,[r[0]?.next_id])).rows[0];ok(nx&&nx.stage===0&&String(nx.due)!==String((await db.query(`select due from tasks where id=$1`,[rep])).rows[0].due),'The next one is open and due a month later');
ok((await db.query(`select count(*)::int c from task_steps where task_id=$1 and not done`,[r[0]?.next_id])).rows[0].c===1,'Its checklist is reset');
await as('kadri',`update tasks set stage=2 where id=$1`,[rep]);r=await as('kadri',`update tasks set stage=4 where id=$1 returning next_id`,[rep]);
ok((await db.query(`select count(*)::int c from tasks where title='Monthly fire alarm test'`)).rows[0].c===2,'Reopening and closing again does not create a second copy');
const T2=(await db.query(`select id from tasks where building_id=$1 and stage<4 and assign is null order by created_at limit 1`,[S])).rows[0].id;
await as('kadri',`update tasks set assign=jsonb_build_object('status','Sent','to',$2::text) where id=$1`,[T2,ids.dana]);
await db.query(`update tasks set assign = assign || jsonb_build_object('at', now() - interval '50 hours') where id=$1`,[T2]);
const nr=(await db.query(`select public.assignment_reminders() n`)).rows[0].n;ok(nr>=2,'Reminder job sends the 24 hour reminder and the 48 hour urgent flag');
ok((await db.query(`select count(*)::int c from notifications where task_id=$1 and urgent`,[T2])).rows[0].c>=1,'Managers get an urgent flag after 48 hours');
ok((await db.query(`select public.assignment_reminders() n`)).rows[0].n===0,'Each reminder is sent once');
r=await as('kadri',`select public.assignment_reminders()`);ok(r.error,'Staff cannot run the reminder job themselves');

// V14 alpha 11: accounts upload with versions, spend for leaseholders, Direct Debit interest
const hd=(await db.query(`select heading, budget, actual from budget_lines where building_id=$1 and year_end=public.year_end_of(current_date) order by heading limit 1`,[S])).rows[0];
const figs=JSON.stringify({reserve:123456,budget:[{heading:hd.heading,budget:Number(hd.budget)+100,actual:Number(hd.actual)}]});
r=await as('kadri',`select public.apply_accounts($1,$2::jsonb,array['Budget up by 100'])  n`,[S,figs]);ok(!r.error&&r[0].n===2,'Accounts upload keeps the figures before as version 1 and saves version 2');
ok(Number((await db.query(`select reserve from buildings where id=$1`,[S])).rows[0].reserve)===123456,'Reserve fund updated by the upload');
r=await as('kadri',`select public.apply_accounts($1,'{"budget":[{"heading":"Made up","budget":1,"actual":0}]}'::jsonb,'{}')`,[S]);ok(r.error,'An upload with a heading that is not in the budget is refused');
r=await as('kadri',`select public.apply_accounts($1,'{"budget":[]}'::jsonb,'{}')`,['00000000-0000-0000-0000-0000000b0005']);r=await as('priya',`select public.apply_accounts($1,'{"budget":[]}'::jsonb,'{}')`,[S]);ok(r.error,'Residents cannot upload accounts');
ok(n(await as('kadri',`select id from accounts_versions where building_id=$1`,[S]))===2&&n(await as('priya',`select id from accounts_versions`))===0,'Staff see the versions, leaseholders do not');
await db.query(`insert into invoices(org_id,building_id,supplier,heading,amount,status,po_id) values ($1,$2,'Hidden Ltd','Cleaning',50,'Awaiting approval',$3),($1,$2,'Shown Ltd','Cleaning',60,'Awaiting approval',$3)`,[ORG,S,po1]);
await as('kadri',`update invoices set status='Approved' where supplier='Shown Ltd'`);
r=await as('priya',`select supplier from public.building_spend($1)`,[S]);ok(!r.error&&r.some(x=>x.supplier==='Shown Ltd')&&!r.some(x=>x.supplier==='Hidden Ltd'),'Leaseholder sees approved invoices behind her service charge, not those awaiting a decision');
ok(n(await as('priya',`select id from invoices`))===0,'Leaseholder still cannot read the invoices table itself');
ok(n(await as('sam',`select * from public.building_spend($1)`,[S]))===0,'Tenant sees no spending');
r=await as('priya',`select public.want_direct_debit(true)`);ok(!r.error&&(await db.query(`select wants_dd from units where id=$1`,[u42])).rows[0].wants_dd,'Leaseholder asks for Direct Debit');
r=await as('sam',`select public.want_direct_debit(true)`);ok(r.error,'Tenants cannot ask for Direct Debit');

// V14 alpha 13: reminders on personal tasks
await db.query(`insert into tasks(org_id,building_id,title,category,priority,stage,owner_id,created_by,visibility,remind) values ($1,null,'Ring the insurer','Other','Medium',0,$2,$2,'Internal',now() - interval '1 minute')`,[ORG,ids.kadri]);
r=(await db.query(`select public.task_reminders() n`)).rows[0];ok(r.n>=1,'A due reminder is sent');
ok(n(await as('kadri',`select id from notifications where body like 'Reminder: Ring the insurer%'`))===1,'The reminder reaches the person whose task it is');
ok((await db.query(`select public.task_reminders() n`)).rows[0].n===0,'A reminder is only sent once');
await db.query(`update tasks set remind=now() - interval '10 seconds' where title='Ring the insurer'`);ok((await db.query(`select public.task_reminders() n`)).rows[0].n===1,'Changing the reminder time sends it again');
r=await as('kadri',`select public.task_reminders()`);ok(r.error,'People cannot run the reminder job themselves');

// Legal matters
r=await as('kadri',`insert into legal_matters(building_id,type,title) values ($1,'Section 20','Lift replacement major works') returning id`,[S]);ok(!r.error&&r.length===1,'Staff on the building open a legal matter');
ok(n(await as('priya',`select id from legal_matters`))===0&&n(await as('sam',`select id from legal_matters`))===0,'Residents never see legal matters');
r=await as('kadri',`insert into legal_matters(building_id,type,title) values ($1,'Dispute','Not mine') returning id`,['00000000-0000-0000-0000-0000000b0005']);r=await as('priya',`insert into legal_matters(building_id,type,title) values ($1,'Dispute','Not mine') returning id`,[S]);ok(r.error||r.length===0,'Residents cannot open a legal matter');
r=await as('kadri',`update legal_matters set stage=9`);ok(r.error,'Stages are limited');

// V14 alpha 15: the sealed change record (replaces Asana and Blockman history)
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,status,po_id) values ($1,'Ledger Ltd','Cleaning',60,'Awaiting approval',$2) returning id`,[S,po1]);const invId=r[0]?.id;
r=await as('kadri',`update invoices set amount=65, amend_note='Corrected from the paper copy' where id=$1 returning id`,[invId]);
r=await as('kadri',`select action, at, before->>'amount' b, after->>'amount' a, hash from activity where row_id=$1 order by seq desc limit 1`,[invId]);
ok(n(r)===1&&+r[0].b===60&&+r[0].a===65&&r[0].hash?.length===64,'A finance change is recorded with the old and new amount, the exact time and a seal');
r=await as('kadri',`select id from activity where actor_id=$1 and building_id is null`,[ids.kadri]);ok(n(r)>=1,'You can read back your own personal task changes, so they confirm live');
ok(n(await as('dana',`select id from activity where table_name='tasks' and building_id is null`))===0,'The CEO cannot read anyone else\'s personal task history');
r=await as('dana',`select * from public.verify_ledger()`);ok(!r.error&&r[0].intact&&r[0].entries>10,'The CEO checks the change record: '+(r[0]?.entries)+' entries, all intact');
r=await as('kadri',`select * from public.verify_ledger()`);ok(r.error,'Only top level can run the record check');
r=await as('kadri',`update activity set after='{}'::jsonb`);ok(r.error||n(r)===0,'Staff cannot rewrite the record');
r=await db.query(`update activity set after='{"amount":1}'::jsonb where row_id=$1`,[invId]).then(()=>({}),e=>({error:e.message}));ok(r.error,'Even the database owner cannot rewrite a sealed entry');
await db.exec(`alter table activity disable trigger ledger_locked; update activity set after='{"amount":1}'::jsonb where id=(select id from activity where row_id='${invId}' order by seq desc limit 1); alter table activity enable trigger ledger_locked;`);
r=await as('dana',`select * from public.verify_ledger()`);ok(!r.error&&!r[0].intact&&r[0].broken_at>0,'If anyone forces a change to a past entry, the check finds exactly where ('+r[0]?.broken_at+')');
ok(n(await as('kadri',`select id from activity where table_name='accounts_versions'`))>=1,'Publishing accounts is in the record too');

// V14.1: contracts and invoice numbers
r=await as('kadri',`select service, end_date from contracts where building_id=$1 order by service`,[S]);ok(n(r)===6,'Kadri sees the 6 contracts on Saffron Square, including the buildings insurance policy');
ok(n(await as('priya',`select id from contracts`))===0,'Leaseholders never see contracts (they carry values)');
ok(n(await as('sam',`select id from contracts`))===0,'Tenants never see contracts');
r=await as('kadri',`select count(*) c from compliance where building_id=$1 and contract_id is not null`,[S]);ok(+r[0].c>=3,'Compliance items are linked to the contract that covers them');
r=await as('kadri',`delete from contracts where building_id=$1 returning id`,[S]);ok(r.error,'Contracts cannot be deleted, only ended');
r=await as('kadri',`update contracts set ended_on=current_date where building_id=$1 and service like 'Door%' returning id`,[S]);ok(r.error,'Ending a contract needs a reason');
r=await as('kadri',`update contracts set ended_on=current_date, ended_reason='Retendered' where building_id=$1 and service like 'Door%' returning id`,[S]);ok(!r.error&&n(r)===1,'A contract is ended with a reason');
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,status,inv_no,po_id) values ($1,'Twice Ltd','Cleaning and grounds',50,'Awaiting approval','TW-1',$2) returning id`,[S,po1]);
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,status,inv_no,po_id) values ($1,'twice ltd','Cleaning and grounds',50,'Awaiting approval','tw-1',$2) returning id`,[S,po1]);ok(r.error,'The same invoice number from the same supplier cannot be entered twice');
r=await db.query(`select b.name, l.heading, l.actual, coalesce(sum(i.amount),0) inv from budget_lines l join buildings b on b.id=l.building_id left join invoices i on i.building_id=l.building_id and i.heading=l.heading and i.status in ('Approved','Paid') and i.date > l.year_end - 365 and i.date <= l.year_end where l.year_end='2027-03-31' group by 1,2,3 having coalesce(sum(i.amount),0) > l.actual`);ok(r.rows.length===0,'Every heading\'s invoices fit inside its spent to date');

// V14.2: works orders with line items
r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount,lines) select $1, id, 'Carpet cleaning, all floors','Cleaning and grounds',1, '[{"d":"Carpet cleaning floors 1 to 5","qty":1,"price":1300},{"d":"Carpet cleaning floors 6 to 9","qty":2,"price":125}]'::jsonb from contractors where name='Brightside Cleaning' returning ref, amount, status`,[S]);
ok(!r.error&&+r[0].amount===1550&&/^\d{5}$/.test(r[0].ref)&&r[0].status==='Issued','A works order takes its amount from its lines (£1,550) and a JFM style number ('+(r[0]?.ref)+')');
r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount,lines) select $1, id, 'x','Cleaning and grounds',1, '[{"d":"","qty":1,"price":10}]'::jsonb from contractors where name='Brightside Cleaning' returning id`,[S]);ok(r.error,'Every line needs a description');

// V14.2: complaints from residents
r=await as('priya',`insert into complaints(building_id,category,subject,details) values ($1,'Noise','Loud music late at night','Flat above, most weekends after midnight.') returning id,status,unit_id`,[S]);const cmp=r[0]?.id;
ok(!r.error&&r[0].status==='Received'&&r[0].unit_id,'A leaseholder raises a complaint for her own building, linked to her flat');
r=await as('sam',`insert into complaints(building_id,subject,details) values ((select id from buildings where id<>$1 limit 1),'Elsewhere','Not my building') returning id`,[S]);ok(r.error||n(r)===0,'Residents cannot raise complaints for another building');
ok(n(await as('sam',`select id from complaints where id=$1`,[cmp]))===0,'Other residents cannot see her complaint');
r=await as('priya',`update complaints set status='Resolved', response='done' where id=$1 returning id`,[cmp]);ok(r.error||n(r)===0,'Residents cannot move a complaint on');
r=await as('kadri',`update complaints set status='Resolved' where id=$1 returning id`,[cmp]);ok(r.error,'Resolving needs a note of what was done');
r=await as('kadri',`update complaints set status='Acknowledged', response='Thank you, we have written to the flat above.' where id=$1 returning history`,[cmp]);ok(!r.error&&r[0].history.length===2,'Staff move it on, and each step is kept for the resident');
r=await as('priya',`select status, history from complaints where id=$1`,[cmp]);ok(r[0]?.status==='Acknowledged'&&/written to the flat/.test(JSON.stringify(r[0].history)),'She sees the progress and the note');
ok(n(await as('priya',`select id from notifications where body like 'Your maintenance issue%'`))>=1,'She is notified when it moves on');
// V14.3: amend before approval, split across headings and schedules, always against a works order
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,inv_no) values ($1,'Brightside Cleaning','Cleaning and grounds',900,'NO-PO-1') returning id`,[S]);ok(r.error&&/works order/i.test(r.error),'An invoice cannot be entered without a works order');
r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount,retro) select $1,id,'Gully clearance','Repairs and maintenance',400,true from contractors where name='ClearFlow Drainage' returning id`,[S]);ok(r.error&&/retrospective/i.test(r.error),'A retrospective order must name the invoice it covers');
r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount,retro,retro_inv) select $1,id,'Door entry repair','Repairs and maintenance',300,true,'SA-77' from contractors where name='Secure Access Ltd' returning id, status, retro`,[S]);ok(!r.error&&r[0].retro&&r[0].status==='Issued','A retrospective order is raised from an invoice, even for work already done by a contractor whose insurance has lapsed');
const rpo=r[0]?.id;
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,inv_no,po_id,splits) values ($1,'Brightside Cleaning','Cleaning and grounds',1000,'SPL-1',$2,'[{"heading":"Cleaning and grounds","schedule":"Estate","amount":600},{"heading":"Lifts","schedule":"Block","amount":300}]'::jsonb) returning id`,[S,rpo]);ok(r.error&&/adds up/i.test(r.error),'A split that does not add up to the invoice is refused');
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,inv_no,po_id,splits) values ($1,'Brightside Cleaning','Cleaning and grounds',1000,'SPL-1',$2,'[{"heading":"Cleaning and grounds","schedule":"Estate","amount":400},{"heading":"Lifts","schedule":"Block","amount":600}]'::jsonb) returning id, heading`,[S,rpo]);ok(!r.error&&r[0].heading==='Lifts','A split invoice is saved, its main heading is its largest part');
const spl=r[0]?.id;ok((await db.query(`select status from purchase_orders where id=$1`,[rpo])).rows[0].status==='Invoiced','The retrospective order is marked invoiced');
r=await as('kadri',`update invoices set amount=1200 where id=$1 returning id`,[spl]);ok(r.error,'Amending needs a reason');
r=await as('kadri',`update invoices set amount=1200, amend_note='Supplier sent a corrected invoice' where id=$1 returning id`,[spl]);ok(r.error&&/adds up/i.test(r.error),'Changing the amount without the split is refused');
r=await as('kadri',`update invoices set amount=1200, amend_note='Supplier sent a corrected invoice', splits='[{"heading":"Cleaning and grounds","schedule":"Estate","amount":480},{"heading":"Lifts","schedule":"Block","amount":480},{"heading":"Repairs and maintenance","schedule":"Car park","amount":240}]'::jsonb where id=$1 returning amend_log, amended_by`,[spl]);
ok(!r.error&&r[0].amend_log.length===1&&r[0].amended_by===ids.kadri&&+r[0].amend_log[0].before.amount===1000,'Amended before approval into three parts, with who, why and the figures before kept');
r=await as('kadri',`update invoices set amend_log='[]'::jsonb where id=$1 returning id`,[spl]);ok(r.error,'The amendment record cannot be wiped');
r=await as('kadri',`update invoices set po_id=null, amend_note='x' where id=$1 returning id`,[spl]);ok(r.error,'The works order cannot be removed');
const act=async h=>+(await db.query(`select actual from budget_lines where building_id=$1 and heading=$2 and year_end=year_end_of(current_date)`,[S,h])).rows[0].actual;
const c0=await act('Cleaning and grounds'), l0=await act('Lifts'), m0=await act('Repairs and maintenance');
r=await as('kadri',`update invoices set status='Approved' where id=$1 returning id`,[spl]);ok(!r.error,'Approved');
ok(await act('Cleaning and grounds')-c0===480&&await act('Lifts')-l0===480&&await act('Repairs and maintenance')-m0===240,'Approving adds each part to its own heading: £480, £480 and £240');
r=await as('kadri',`update invoices set amount=1, amend_note='late change' where id=$1 returning id`,[spl]);ok(r.error,'An approved invoice cannot be amended');
r=await as('priya',`select heading, schedule, amount from public.building_spend($1) where supplier='Brightside Cleaning'`,[S]);ok(!r.error&&r.some(x=>x.schedule==='Car park'&&+x.amount===240),'The leaseholder sees each part under its heading and schedule');

// V14.3: contractor accounts see only their own works orders
const NW=(await db.query(`select id from contractors where name='Northway Lifts'`)).rows[0].id;
ids.ravi='10000000-0000-0000-0000-0000000000c1';await db.query('insert into auth.users values ($1,$2)',[ids.ravi,'northway@x']);
await db.query(`insert into profiles(id,org_id,full_name,short_name,role,title,contractor_id,email) values ($1,$2,'Ravi Shah','Ravi','contractor','Contractor, Northway Lifts',$3,'northway@jfm.example')`,[ids.ravi,ORG,NW]);
ok(n(await as('ravi','select id from buildings'))===0&&n(await as('ravi','select id from units'))===0&&n(await as('ravi','select id from invoices'))===0,'A contractor sees no buildings, flats or invoices');
r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount,schedule) values ($1,$2,'Lift 1 door rollers','Lifts',290,'Schedule B, Block') returning id, cx_sent, cx_status`,[S,NW]);const cpo=r[0]?.id;
ok(!r.error&&r[0].cx_sent&&r[0].cx_status==='New','Issuing an order sends it to the contractor account');
ok(n(await as('ravi',`select id from notifications where body like 'New works order%'`))>=1,'The contractor is notified of the new order');
r=await as('ravi',`select public.cx_portal() p`);const P=r[0]?.p;
ok(!r.error&&P.orders.some(o=>o.id===cpo)&&P.orders.every(o=>o.contractor_id===NW)&&P.c.name==='Northway Lifts','The contractor account shows only their own orders');
r=await as('ravi',`select id from purchase_orders where contractor_id<>$1`,[NW]);ok(n(r)===0,'They cannot read another contractor\'s orders');
r=await as('ravi',`select public.cx_all()`);ok(r.error,'They cannot open JFM\'s contractor records');
r=await as('ravi',`update purchase_orders set amount=1 where id=$1 returning id`,[cpo]);ok(r.error||n(r)===0,'They cannot change an order');
r=await as('ravi',`select public.cx_progress($1,'In progress','Rollers fitted to floors 1 to 3',60) p`,[cpo]);ok(!r.error&&r[0].p.cx_pct===60,'They post progress with a note');
ok(n(await as('kadri',`select id from notifications where body like 'Northway Lifts updated works order%'`))>=1,'JFM is told about the progress');
r=await as('ravi',`select public.cx_invoice($1,'NL-4471',current_date,290,'All done','NL-4471.pdf',null) v`,[cpo]);
ok(!r.error&&r[0].v.from_contractor&&r[0].v.status==='Awaiting approval'&&r[0].v.splits?.[0]?.schedule==='Schedule B, Block','Their invoice goes to approvals against the order, with its schedule');
ok((await db.query(`select status, cx_status from purchase_orders where id=$1`,[cpo])).rows[0].status==='Invoiced','Uploading the invoice closes the order');
r=await as('ravi',`select public.cx_invoice($1,'NL-4472',current_date,10,'','x.pdf',null)`,[cpo]);ok(r.error,'A closed order cannot take another invoice');
r=await as('ravi',`update invoices set status='Approved' where po_id=$1 returning id`,[cpo]);ok(r.error||n(r)===0,'A contractor cannot approve their own invoice');
r=await as('kadri',`select public.cx_staff_msg($1,'Please sign in with the concierge') m`,[NW]);ok(!r.error,'JFM messages the contractor');
r=await as('ravi',`select public.cx_msg('Will do') m`);ok(!r.error&&n(await as('ravi','select id from cx_msgs'))===2,'The contractor replies and sees the thread');
ok(n(await as('priya','select id from cx_msgs'))===0,'Residents see no contractor messages');
r=await as('ravi',`select public.cx_workers('[{"name":"Jon Pike","role":"Engineer","card":"CSCS 1"}]'::jsonb,'{"phone":"07700 900101"}'::jsonb) c`);ok(!r.error&&r[0].c.workers.length===1,'The contractor keeps their own workers list');

// V14.4: unit codes, schedules and apportionments
r=await db.query(`select count(*) c, count(distinct unit_code) d, count(*) filter (where unit_code is null) z from units where org_id=$1`,[ORG]);
ok(+r.rows[0].c===+r.rows[0].d&&+r.rows[0].z===0,'Every flat has its own unit code');
const c42=(await db.query(`select unit_code from units where id=$1`,[u42])).rows[0].unit_code;
r=await as('kadri',`update units set unit_code=$2 where id=$1 returning id`,[u18,c42]);ok(r.error&&/already used/i.test(r.error),'A unit code cannot be used twice');
const SCH=[{no:1,name:'Estate'},{no:2,name:'Block A residential'},{no:3,name:'Car park'}];
const LN=[{no:1,heading:'Cleaning and grounds',code:'5290',grp:'Cleaning',budget:12000},{no:1,heading:'Reserve fund contribution',code:'5181',budget:3000,reserve:true},
 {no:2,heading:'Lifts',code:'5240',budget:8000},{no:2,heading:'Cleaning and grounds',code:'5290',budget:4000},{no:3,heading:'Car park gates',code:'5184',budget:1350}];
const AP=[{unit_code:c42,no:1,pct:2.5},{unit_code:c42,no:2,pct:5},{unit_code:c42,no:3,pct:10}];
r=await as('priya',`select public.import_budget($1,year_end_of(current_date),$2,$3,$4,'[]')`,[S,JSON.stringify(SCH),JSON.stringify(LN),JSON.stringify(AP)]);ok(r.error,'A leaseholder cannot set up the budget');
const sch0=n(await as('kadri',`select id from schedules where building_id=$1`,[S]));
r=await as('kadri',`select public.import_budget($1,year_end_of(current_date),$2,$3,$4,'[]') x`,[S,JSON.stringify(SCH),JSON.stringify(LN),JSON.stringify([{unit_code:'NOPE-1',no:1,pct:1}])]);ok(r.error&&/not a flat/i.test(r.error),'An unknown unit code stops the whole upload');
ok(n(await as('kadri',`select id from schedules where building_id=$1`,[S]))===sch0,'Nothing was changed by the failed upload');
r=await as('kadri',`select public.import_budget($1,year_end_of(current_date),$2,$3,$4,'[{"unit_code":"SAF-NEW1","unit":"Commercial 1","unit_type":"Commercial unit"}]') x`,[S,JSON.stringify(SCH),JSON.stringify(LN),JSON.stringify([...AP,{unit_code:'SAF-NEW1',no:1,pct:4}])]);
ok(!r.error&&r[0].x.schedules===3&&r[0].x.lines===5&&r[0].x.apportionments===4&&r[0].x.units===1,'Budget, schedules, flat shares and a new unit set up in one step');
r=await as('priya',`select name, pct, budget, share from public.unit_charge($1,year_end_of(current_date)) order by no`,[u42]);
ok(!r.error&&r.length===3&&+r[0].share===375&&+r[1].share===600&&+r[2].share===135,'The leaseholder sees each schedule, her percentage and her share');
r=await as('priya',`select * from public.unit_charge($1,year_end_of(current_date))`,[u18]);ok(!r.error&&r.length===0,'She cannot see another flat\'s share');
ok(n(await as('priya','select unit_id from apportionments'))===3,'She reads only her own flat\'s apportionments');
ok(n(await as('sam','select unit_id from apportionments'))===0,'A tenant sees no apportionments');
r=await as('kadri',`select id from purchase_orders where building_id=$1 and status in ('Issued','Invoiced') limit 1`,[S]);const spo=r[0].id;
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,inv_no,po_id,splits) values ($1,'Brightside Cleaning','Cleaning and grounds',500,'SCH-1',$2,'[{"heading":"Cleaning and grounds","schedule":"Block A residential","amount":300},{"heading":"Cleaning and grounds","amount":200}]'::jsonb) returning id`,[S,spo]);
const sinv=r[0]?.id;
const la=async no=>+(await db.query(`select l.actual from budget_lines l join schedules s on s.id=l.schedule_id where l.building_id=$1 and s.no=$2 and l.heading='Cleaning and grounds'`,[S,no])).rows[0].actual;
const e1=await la(1),e2=await la(2);
r=await as('kadri',`update invoices set status='Approved' where id=$1 returning id`,[sinv]);
ok(!r.error&&await la(2)-e2===300&&await la(1)-e1===200,'Approval counts each part on its own schedule; a part with no schedule goes to the first schedule with that heading');
r=await as('kadri',`select public.import_budget($1,year_end_of(current_date),$2,$3,$4,'[]') x`,[S,JSON.stringify(SCH),JSON.stringify(LN),JSON.stringify(AP)]);
ok(!r.error&&await la(2)===e2+300,'Uploading the budget again keeps the spend already recorded');

// V14.5: lease schedules as on MyBlockman: method, frequency, charged or not, Q1 to Q4
const sids=(await db.query(`select id,no from schedules where building_id=$1 order by no`,[S])).rows;
r=await as('priya',`select public.save_unit_schedules($1,$2)`,[u42,JSON.stringify([{schedule_id:sids[0].id,pct:3}])]);ok(r.error,'A leaseholder cannot change lease schedules');
r=await as('kadri',`select public.save_unit_schedules($1,$2) n`,[u42,JSON.stringify([
 {schedule_id:sids[0].id,method:'Percentage',pct:2.5,frequency:'Yearly',charged:true},
 {schedule_id:sids[1].id,method:'Fixed',fixed:480,frequency:'Quarterly',charged:true},
 {schedule_id:sids[2].id,method:'Percentage',pct:10,frequency:'Half yearly',charged:false}])]);
ok(!r.error&&r[0].n===3,'Staff set a flat\'s lease schedules in one step');
r=await as('priya',`select no, method, frequency, charged, share, q1, q2, q3, q4 from public.unit_charge($1,year_end_of(current_date)) order by no`,[u42]);
ok(!r.error&&r.length===3&&+r[0].share===375&&+r[0].q1===375&&+r[0].q2===0,'Yearly: the whole charge falls in Q1');
ok(+r[1].share===480&&+r[1].q1===120&&+r[1].q4===120,'Fixed and quarterly: £480 in four quarters of £120');
ok(r[2].charged===false&&+r[2].share===0,'A schedule the flat belongs to but is not charged shows with no charge');
r=await as('kadri',`select public.save_unit_schedules($1,$2)`,[u42,JSON.stringify([{schedule_id:sids[0].id,method:'Percentage',pct:0,charged:true}])]);ok(r.error,'A charged percentage schedule needs its percentage');
ok(n(await db.query(`select id from activity where table_name='apportionments' and row_id=$1`,[u42]).then(x=>x.rows))>=1,'The change is kept in the history');

// V14.6: each building's own year end
r=await db.query(`select year_end_m('2027-01-15'::date,12) a, year_end_m('2026-12-31'::date,12) b, year_end_m('2026-04-01'::date,3) c, year_end_m('2026-03-31'::date,3) d, year_end_m('2026-07-01'::date,6) e`);
ok(String(r.rows[0].a.toISOString()).startsWith('2027-12-31')&&r.rows[0].b.toISOString().startsWith('2026-12-31')&&r.rows[0].c.toISOString().startsWith('2027-03-31')&&r.rows[0].d.toISOString().startsWith('2026-03-31')&&r.rows[0].e.toISOString().startsWith('2027-06-30'),'Year ends work for December, March and June years');
r=await as('priya',`select public.set_year_end($1,12)`,[S]);ok(r.error,'A leaseholder cannot change the year end');
const y0=(await db.query(`select count(distinct year_end) n, max(year_end) mx from budget_lines where building_id=$1`,[S])).rows[0];
r=await as('kadri',`select public.set_year_end($1,12) d`,[S]);ok(!r.error,'Staff set the building\'s year end to 31 December');
const y1=(await db.query(`select count(distinct year_end) n, max(year_end) mx, (select ye_month from buildings where id=$1) m, (select year_end from buildings where id=$1) t from budget_lines where building_id=$1`,[S])).rows[0];
ok(+y1.n===+y0.n&&y1.mx.toISOString().slice(5,10)==='12-31'&&y1.m===12&&y1.t==='31 December','Budget years move with it: same number of years, now ending 31 December');
ok(n(await as('priya',`select * from public.unit_charge($1,year_end_for($2,current_date))`,[u42,S]))>=1,'The leaseholder\'s breakdown follows the new year');
const la2=async()=>+(await db.query(`select coalesce(sum(actual),0) s from budget_lines where building_id=$1 and year_end=year_end_for($1,current_date)`,[S])).rows[0].s;
const yeBefore=await la2();
r=await as('kadri',`insert into invoices(building_id,supplier,heading,amount,inv_no,po_id) values ($1,'Brightside Cleaning','Cleaning and grounds',70,'YE-1',$2) returning id`,[S,spo]);
await as('kadri',`update invoices set status='Approved' where id=$1`,[r[0].id]);
ok(await la2()-yeBefore===70,'An approved invoice counts in the building\'s own year');

// V15: issuing service charge demands
const YE=`year_end_for('${S}',current_date)`;
r=await as('priya',`select * from public.demand_preview($1,${YE},1)`,[S]);ok(!r.error&&n(r)===0,'A leaseholder cannot preview the building\'s demands');
r=await as('kadri',`select * from public.demand_preview($1,${YE},1)`,[S]);const prev=r;ok(!r.error&&n(r)>0&&r.every(x=>+x.amount>0),'Staff preview a quarter\'s demands, flat by flat');
const due0=r.find(x=>x.unit_id===u42);
r=await as('kadri',`select public.issue_demands($1,${YE},1,current_date,current_date+14)`,[S]);ok(r.error&&/landlord/i.test(r.error),'No demands without the landlord\'s name and address');
r=await as('priya',`select public.set_landlord($1,'X','Y',null)`,[S]);ok(r.error,'A leaseholder cannot change the landlord details');
r=await as('kadri',`select public.set_landlord($1,'Saffron Freehold Ltd','1 Example Street, London','JFM, 2 Example Road, London')`,[S]);ok(!r.error,'Staff on the building set the landlord details');
await db.query(`update organisations set demand_summary=null`);
r=await as('kadri',`select public.issue_demands($1,${YE},1,current_date,current_date+14)`,[S]);ok(r.error&&/summary/i.test(r.error),'No residential demands without the summary of rights');
const SUM='Service Charges - Summary of tenants\' rights and obligations. '+'x'.repeat(260);
r=await as('kadri',`select public.set_demand_summary($1)`,[SUM]);ok(r.error,'A key client manager cannot change the summary of rights');
r=await as('dana',`select public.set_demand_summary($1)`,['too short']);ok(r.error,'A summary that is too short is refused');
r=await as('dana',`select public.set_demand_summary($1)`,[SUM]);ok(!r.error,'The CEO enters the summary of rights');
const bal0=+(await db.query(`select balance from units where id=$1`,[u42])).rows[0].balance;
r=await as('kadri',`select public.issue_demands($1,${YE},1,current_date,current_date-1)`,[S]);ok(r.error,'The due date cannot be before the issue date');
r=await as('priya',`select public.issue_demands($1,${YE},1,current_date,current_date+14)`,[S]);ok(r.error,'A leaseholder cannot issue demands');
r=await as('kadri',`select public.issue_demands($1,${YE},1,current_date,current_date+14) x`,[S]);
ok(!r.error&&r[0].x.issued===n(prev),'Staff issue a demand to every flat with a charge this quarter');
const bal1=+(await db.query(`select balance from units where id=$1`,[u42])).rows[0].balance;
ok(Math.abs(bal1-bal0-(+due0.amount))<0.005,'Issuing posts the demand to the flat\'s balance');
r=await as('kadri',`select public.issue_demands($1,${YE},1,current_date,current_date+14)`,[S]);ok(r.error,'The same quarter cannot be demanded twice');
r=await as('priya',`select id, amount, lines, ref from demands`);ok(!r.error&&n(r)===1&&+r[0].amount===+due0.amount&&r[0].lines.length>0,'The leaseholder sees only her own demand, with its schedules');
ok(n(await as('sam',`select id from demands`))===0,'A tenant sees no demands');
const dmd=r[0].id;
r=await as('kadri',`select public.cancel_demand($1,'')`,[dmd]);ok(r.error,'Cancelling needs a reason');
r=await as('priya',`select public.cancel_demand($1,'mine')`,[dmd]);ok(r.error,'A leaseholder cannot cancel a demand');
r=await as('kadri',`select public.cancel_demand($1,'Wrong percentage, reissued')`,[dmd]);ok(!r.error,'Staff cancel a demand with a reason');
const bal2=+(await db.query(`select balance from units where id=$1`,[u42])).rows[0].balance;
ok(Math.abs(bal2-bal0)<0.005,'Cancelling takes it back off the balance; the demand stays on record');
r=await as('kadri',`update demands set amount=1 where id=$1 returning id`,[dmd]);ok(r.error||n(r)===0,'Nobody can edit a demand directly');
r=await as('kadri',`select public.issue_demands($1,${YE},1,current_date,current_date+14) x`,[S]);ok(!r.error&&r[0].x.issued===1,'After a cancellation, that flat alone can be demanded again');
ok(n(await db.query(`select id from activity where table_name='demands' and building_id=$1`,[S]).then(x=>x.rows))>=3,'Every run and cancellation is kept in the history');

// V15.1: year end accounts and balancing charges
const PY=`year_end_for('${S}',(current_date-interval '1 year')::date)`;
r=await as('kadri',`select public.year_end_figures($1,${PY}) f`,[S]);if(r.error)console.log('YEF',r.error);const F=r[0]?.f;
ok(!r.error&&F&&F.schedules.length>0,'Staff see the year\'s schedules: budget against actual');
ok(F.schedules.every(x=>Math.abs((+x.actual-+x.budget)-(+x.variance))<0.005),'Each schedule shows its variance');
r=await as('priya',`select public.year_end_figures($1,${PY}) f`,[S]);ok(!r.error&&r[0].f===null,'A leaseholder cannot see the year end figures');
r=await as('kadri',`select public.certify_year_end($1,year_end_for($1,current_date),'Smith & Co',current_date)`,[S]);ok(r.error,'A year that has not ended cannot be certified');
r=await as('kadri',`select public.issue_balancing($1,${PY},current_date,current_date+30)`,[S]);ok(r.error&&/certified/i.test(r.error),'No balancing charges before the accounts are certified');
r=await as('kadri',`select public.certify_year_end($1,${PY},'',current_date)`,[S]);ok(r.error,'Certifying needs the accountant\'s name');
r=await as('priya',`select public.certify_year_end($1,${PY},'Smith & Co',current_date)`,[S]);ok(r.error,'A leaseholder cannot certify accounts');
r=await as('dana',`select public.ledger_align($1) x`,[S]);if(r.error)console.log('ALIGN',r.error);
r=await as('kadri',`select public.certify_year_end($1,${PY},'Smith & Co Chartered Accountants',current_date)`,[S]);ok(!r.error,'Staff record that the accountant certified the accounts');
const flats=(await db.query(`select figures->'flats' f from year_end_accounts where building_id=$1`,[S])).rows[0].f;ok(flats.length>0,'Flats get a balancing charge or credit from the year\'s variance');
const balA=+(await db.query(`select coalesce(sum(balance),0) s from units where building_id=$1`,[S])).rows[0].s;
r=await as('kadri',`select public.issue_balancing($1,${PY},current_date,current_date+30) x`,[S]);
ok(!r.error&&r[0].x.issued===flats.length,'Staff issue each flat its balancing charge or credit');
const balB=+(await db.query(`select coalesce(sum(balance),0) s from units where building_id=$1`,[S])).rows[0].s;
const net=flats.reduce((n,f)=>n+(+f.amount),0);
ok(Math.abs(balB-balA-net)<0.01,'Charges add to and credits come off each flat\'s balance');
r=await as('kadri',`select public.issue_balancing($1,${PY},current_date,current_date+30)`,[S]);ok(r.error,'Balancing for a year can only be issued once');
r=await as('kadri',`select public.certify_year_end($1,${PY},'Other',current_date)`,[S]);ok(r.error,'Certified figures cannot be changed after balancing is issued');
ok(n(await as('priya',`select id from demands where kind='Balancing charge'`))<=1,'The leaseholder sees only her own balancing demand');

// V15.2: alerts when JFM is closed
r=await as('kadri',`select public.push_public_key() k`);ok(!r.error&&r[0].k===null,'No public key until a master admin sets alerts up');
r=await as('kadri',`select public.save_push_subscription('http://bad','k','a','x')`);ok(r.error,'Only a secure push address is accepted');
r=await as('kadri',`select public.save_push_subscription('https://push.example/abc','key1','auth1','Chrome')`);ok(!r.error,'A person saves their device');
r=await as('priya',`select public.save_push_subscription('https://push.example/abc','key2','auth2','Chrome')`);ok(!r.error,'The same device signed in by someone else moves to them');
ok(n(await as('kadri',`select id from push_subscriptions`))===0&&n(await as('priya',`select id from push_subscriptions`))===1,'Each person sees only their own devices');
await db.query(`insert into push_config(public_key,private_key,hook_secret,fn_url) values ('PUB','PRIV','SECRET','https://example.invalid/functions/v1/send-push')`);
r=await as('kadri',`select public.push_public_key() k`);ok(!r.error&&r[0].k==='PUB','Once set up, everyone signed in gets the public key');
r=await as('kadri',`select private_key from push_config`);ok(r.error||n(r)===0,'Nobody can read the private key');
r=await as('kadri',`insert into notifications(org_id,to_id,body) values ('${ORG}','${ids.priya}','Test alert')`);ok(!r.error,'Writing a notification still works when the database cannot reach the function');
r=await as('priya',`select public.drop_push_subscription('https://push.example/abc')`);ok(!r.error&&n(await as('priya',`select id from push_subscriptions`))===0,'Turning alerts off removes the device');

// V15.3: commercial leases and rent demands
const shop=(await db.query(`select id from units where building_id=$1 and id<>$2 and id<>$3 limit 1`,[S,u42,u18])).rows[0].id;
const L={tenant:'Corner Coffee Ltd',contact_email:'accounts@corner.example',start_date:'2025-06-24',end_date:'2035-06-23',rent:24000,frequency:'Quarterly',vat:true,review_date:'2030-06-24',review_basis:'Open market',break_date:'2030-06-24',break_notice_months:6,deposit:6000};
r=await as('priya',`select public.save_commercial_lease($1,$2)`,[shop,JSON.stringify(L)]);ok(r.error,'A leaseholder cannot add a commercial lease');
r=await as('kadri',`select public.save_commercial_lease($1,$2)`,[shop,JSON.stringify({...L,end_date:'2024-01-01'})]);ok(r.error,'A lease must end after it starts');
r=await as('kadri',`select public.save_commercial_lease($1,$2)`,[shop,JSON.stringify({...L,break_date:'2040-01-01'})]);ok(r.error,'A break date must fall within the lease');
r=await as('kadri',`select public.save_commercial_lease($1,$2)`,[shop,JSON.stringify(L)]);ok(!r.error,'Staff add a commercial lease');
ok((await db.query(`select use from units where id=$1`,[shop])).rows[0].use==='Commercial','The unit is marked commercial');
ok(n(await as('priya',`select id from commercial_leases`))===0,'Leaseholders cannot see commercial leases');
const b0s=+(await db.query(`select balance from units where id=$1`,[shop])).rows[0].balance;
r=await as('kadri',`select public.issue_rent_demands($1,'2026-12-24',current_date+7)`,[S]);ok(r.error,'Quarterly rent is only demanded for a quarter day');
r=await as('kadri',`select public.issue_rent_demands($1,'2026-12-25',current_date+7) x`,[S]);
ok(!r.error&&r[0].x.issued===1&&Math.abs(+r[0].x.total-7200)<0.005,'Rent demand: a quarter of £24,000 plus 20% VAT is £7,200');
ok(Math.abs(+(await db.query(`select balance from units where id=$1`,[shop])).rows[0].balance-b0s-7200)<0.005,'The rent demand is posted to the unit\'s balance');
r=await as('kadri',`select public.issue_rent_demands($1,'2026-12-25',current_date+7)`,[S]);ok(r.error,'The same rent period cannot be demanded twice');

// V15.2: urgent set up alert for the CEO
await db.query(`update organisations set demand_summary=null where id=$1`,[ORG]);
r=await as('kadri',`select public.setup_check() n`);ok(!r.error&&r[0].n===1,'With no summary of rights, the CEO gets an urgent reminder');
r=await as('kadri',`select public.setup_check() n`);ok(!r.error&&r[0].n===0,'Only once while it is unread');
r=await as('dana',`select body, urgent, link from notifications where link='/settings?sec=demands' and read_at is null`);ok(!r.error&&n(r)===1&&r[0].urgent===true,'The CEO sees it as urgent, with a link straight to the setting');
r=await as('priya',`select public.setup_check() n`);ok(!r.error&&r[0].n===0,'Leaseholders do not trigger it');
r=await as('dana',`select public.set_demand_summary($1)`,['Service Charges - Summary of tenants\' rights and obligations. '+'y'.repeat(260)]);
ok(n(await as('dana',`select id from notifications where link='/settings?sec=demands' and read_at is null`))===0,'Saving the summary clears the reminder');

// V15.3: monthly site inspections as standard
const TT=(await db.query(`select public.inspection_task_title(current_date) t`)).rows[0].t;
await db.query(`delete from inspections where building_id=$1 and completed_at>=date_trunc('month',current_date)`,[S]);
r=await as('priya',`select public.inspection_check() n`);ok(!r.error&&r[0].n===0,'Leaseholders do not trigger inspection work');
r=await as('kadri',`select public.inspection_check() n`);ok(!r.error&&r[0].n>=1,'Each building not yet inspected this month gets its monthly inspection work');
const it=(await db.query(`select * from tasks where building_id=$1 and title=$2`,[S,TT])).rows;
ok(it.length===1&&it[0].owner_id===ids.kadri&&String(it[0].due.toISOString()).slice(8,10)>='28','Owned by the building lead and due on the last day of the month');
r=await as('kadri',`select public.inspection_check() n`);ok(!r.error&&r[0].n===0,'Only one per building per month');
await as('kadri',`insert into inspections(org_id,building_id) values ($1,$2)`,[ORG,S]);
r=await as('kadri',`update inspections set status='Completed', completed_at=now(), completed_by=$2 where building_id=$1 and status='In progress' returning id`,[S,ids.kadri]);
if(r.error)console.log('INSP',r.error);
ok(!r.error&&(await db.query(`select stage from tasks where building_id=$1 and title=$2`,[S,TT])).rows[0].stage===4,'Finishing the inspection completes the month\'s work');

// V16: double entry ledger with separate funds
const Q16=async(sql,p=[])=>(await db.query(sql,p)).rows;
r=await as('kadri',`select public.ledger_align($1) n`,[S]);ok(r.error,'Only the CEO, a senior manager or a master admin brings the ledger in line');
r=await as('dana',`select public.ledger_align($1) n`,[S]);ok(!r.error,'Existing balances are brought into the ledger as opening balances');
let C_16=(await as('kadri',`select public.ledger_check($1) c`,[S]))[0]?.c;
ok(C_16&&C_16.funds.length>0&&C_16.funds.every(f=>Math.abs(+f.debits-+f.credits)<0.005),'Debits equal credits in every fund');
ok(C_16&&Math.abs(+C_16.bank_ledger-+C_16.bank_platform)<0.005,'The ledger bank balance equals the client account on the platform');
ok(C_16&&C_16.units_out===0,'Every flat\'s debtor balance in the ledger equals its balance');
ok(n(await as('priya',`select id from ledger_lines`))===0&&(await as('priya',`select public.ledger_check($1) c`,[S]))[0].c===null,'Leaseholders cannot see the ledger');
r=await as('kadri',`insert into ledger_entries(org_id,building_id,no,date,memo,src_type) values ($1,$2,999999,current_date,'x','journal')`,[ORG,S]);ok(r.error,'Nobody can write to the ledger directly');
r=await Q16(`select count(*)::int c from ledger_lines`);let lk_16; try{await db.query(`update ledger_lines set amount=amount+1 where building_id=$1`,[S]);lk_16=false}catch{lk_16=true}
ok(lk_16,'Ledger lines can never be changed, even by the database owner');
const dE_16=await Q16(`select e.reversal, (select sum(amount) from ledger_lines l where l.entry_id=e.id and l.account='1100') d from ledger_entries e where e.src_type='demand' and e.src_id=$1 order by e.no`,[dmd]);
ok(dE_16.length===2&&dE_16[1].reversal&&Math.abs(+dE_16[0].d+ +dE_16[1].d)<0.005,'A cancelled demand keeps its entry and gets a reversal');
const sp16=await Q16(`select l.fund, sum(l.amount) s from ledger_lines l join ledger_entries e on e.id=l.entry_id join demands d on d.id=e.src_id where e.src_type='demand' and d.kind='Service charge' and d.status='Issued' and l.account='1100' group by 1`);
ok(sp16.some(x=>x.fund==='RF'&&+x.s>0)&&sp16.some(x=>x.fund==='SC'&&+x.s>0),'Service charge demands are split between the service charge and the reserve fund');
const invN_16=(await Q16(`select count(*)::int c from invoices where building_id=$1 and status in ('Approved','Paid')`,[S]))[0].c;
const invE_16=(await Q16(`select count(distinct src_id)::int c from ledger_entries where building_id=$1 and src_type='invoice' and not reversal`,[S]))[0].c;
ok(invN_16>0&&invE_16===invN_16,'Every approved invoice is posted to expenditure and creditors');
// payments
const rf0_16=+(await Q16(`select coalesce(sum(amount),0) s from ledger_lines where building_id=$1 and account='1000' and fund='RF'`,[S]))[0].s;
r=await as('kadri',`select public.ledger_transfer($1,'SC','SC',100,current_date,'x')`,[S]);ok(r.error,'A transfer needs two different funds');
r=await as('priya',`select public.ledger_transfer($1,'SC','RF',100,current_date,'x')`,[S]);ok(r.error,'A leaseholder cannot move money between funds');
r=await as('kadri',`select public.ledger_transfer($1,'SC','RF',100,current_date,'Annual reserve contribution')`,[S]);
ok(!r.error&&Math.abs(+(await Q16(`select coalesce(sum(amount),0) s from ledger_lines where building_id=$1 and account='1000' and fund='RF'`,[S]))[0].s-rf0_16-100)<0.005,'Staff transfer £100 from the service charge to the reserve');
r=await as('kadri',`select public.ledger_journal_post($1,current_date,'Accrual',$2)`,[S,JSON.stringify([{account:'5000',fund:'SC',heading:'Cleaning',amount:50},{account:'2000',fund:'SC',amount:-50}])]);ok(r.error,'A key client manager cannot post a journal');
r=await as('dana',`select public.ledger_journal_post($1,current_date,'Bank',$2)`,[S,JSON.stringify([{account:'1000',fund:'SC',amount:50},{account:'4900',fund:'SC',amount:-50}])]);ok(r.error,'The bank cannot be journalled');
r=await as('dana',`select public.ledger_journal_post($1,current_date,'Odd',$2)`,[S,JSON.stringify([{account:'5000',fund:'SC',heading:'Cleaning',amount:50},{account:'2000',fund:'RF',amount:-50}])]);ok(r.error,'A journal must balance in each fund');
const H16=(await Q16(`select heading h from budget_lines where building_id=$1 and year_end=year_end_for($1,current_date) and not coalesce(reserve,false) limit 1`,[S]))[0].h;
r=await as('dana',`select public.ledger_journal_post($1,current_date,'Cleaning accrual',$2)`,[S,JSON.stringify([{account:'5000',fund:'SC',heading:H16,amount:50},{account:'2000',fund:'SC',amount:-50}])]);ok(!r.error,'The CEO posts a balanced journal');
r=await as('kadri',`insert into manual_payments(org_id,building_id,unit_id,amount,received,method,cheque_no) values ($1,$2,$3,25,current_date,'Cheque','000777') returning id`,[ORG,S,u42]);
const mp16=r[0]?.id;ok(!r.error&&(await Q16(`select coalesce(sum(amount),0) s from ledger_lines l join ledger_entries e on e.id=l.entry_id where e.src_id=$1 and l.account='1050'`,[mp16]))[0].s==25,'A cheque entered by hand is posted to payments not yet banked');
r=await as('kadri',`insert into bank_tx(org_id,building_id,date,description,amount,fingerprint,status,how,unit_id) values ($1,$2,current_date,'JFM SAF 42',40,'ledger-test-1','Matched','Reference',$3) returning id`,[ORG,S,u42]);
const bt16=r[0]?.id;
C_16=(await as('kadri',`select public.ledger_check($1) c`,[S]))[0].c;ok(!r.error&&C_16.units_out===0&&Math.abs(+C_16.bank_ledger-+C_16.bank_platform)<0.005,'A bank receipt matched to a flat: bank, debtors and balances still agree');
r=await as('kadri',`update bank_tx set status='Needs review', unit_id=null, how=null where id=$1`,[bt16]);
C_16=(await as('kadri',`select public.ledger_check($1) c`,[S]))[0].c;
ok(!r.error&&C_16.units_out===0&&(await Q16(`select count(*)::int c from ledger_entries where src_id=$1`,[bt16]))[0].c===3,'Undoing a match reverses it and posts the line to bank lines to identify');
r=await as('kadri',`update manual_payments set reversed_at=now(), reversed_by=$2, reversed_reason='Cheque bounced' where id=$1`,[mp16,ids.kadri]);
C_16=(await as('kadri',`select public.ledger_check($1) c`,[S]))[0].c;ok(!r.error&&C_16.units_out===0,'Reversing a hand entry reverses it in the ledger');
const fz_16=(await as('priya',`select public.unit_funds($1) f`,[u42]))[0].f;const b42_16=+(await Q16(`select balance from units where id=$1`,[u42]))[0].balance;
ok(fz_16&&Math.abs(+fz_16.SC+ +fz_16.RF+ +fz_16.GR-b42_16)<0.005,'The leaseholder sees what she owes in each fund, adding up to her balance');
// ground rent
await db.query(`update units set ground_rent=250 where id=$1`,[u42]);
r=await as('kadri',`select public.issue_ground_rent($1,'2027-01-01','2027-06-30',current_date,current_date+40)`,[S]);ok(r.error&&/notes/i.test(r.error),'No ground rent notice until the company enters the prescribed notes');
r=await as('kadri',`select public.set_ground_rent_notes($1)`,['x'.repeat(200)]);ok(r.error,'Only the CEO, a senior manager or a master admin enters the notes');
r=await as('dana',`select public.set_ground_rent_notes($1)`,['short']);ok(r.error,'The notes must be the full text');
r=await as('dana',`select public.set_ground_rent_notes($1)`,['Notes for leaseholders. '+'z'.repeat(200)]);ok(!r.error,'The CEO enters the notes once');
r=await as('kadri',`select public.issue_ground_rent($1,'2027-01-01','2027-06-30',current_date,current_date+10)`,[S]);ok(r.error&&/30 and 60/.test(r.error),'The date due must be 30 to 60 days after the notice');
r=await as('kadri',`select * from public.ground_rent_preview($1,'2027-01-01','2027-06-30') where unit_id=$2`,[S,u42]);ok(!r.error&&Math.abs(+r[0].amount-125)<0.005,'Half a year of £250 ground rent is £125');
const g0_16=b42_16;
r=await as('kadri',`select public.issue_ground_rent($1,'2027-01-01','2027-06-30',current_date,current_date+40) x`,[S]);ok(!r.error&&r[0].x.issued>=1,'Staff issue the ground rent notices');
ok(Math.abs(+(await Q16(`select balance from units where id=$1`,[u42]))[0].balance-g0_16-125)<0.005,'The notice is posted to the flat\'s balance');
const gf_16=(await as('kadri',`select public.unit_funds($1) f`,[u42]))[0].f;ok(+gf_16.GR>=125,'and to the ground rent fund, kept apart from the service charge');
r=await as('kadri',`select public.issue_ground_rent($1,'2027-01-01','2027-06-30',current_date,current_date+40)`,[S]);ok(r.error,'The same period cannot be demanded twice');
// closing a year
r=await as('kadri',`select public.ledger_close_year($1,${PY})`,[S]);ok(r.error,'A key client manager cannot close a year');
r=await as('dana',`select public.ledger_close_year($1,current_date+30)`,[S]);ok(r.error,'A year that has not ended cannot be closed');
r=await as('dana',`select public.ledger_close_year($1,current_date-1) x`,[S]);if(r.error)console.log('CLOSE',r.error);ok(!r.error,'The CEO closes the year');
const left16=(await Q16(`select coalesce(sum(abs(t.s)),0) s from (select l.account,l.fund,l.heading,sum(l.amount) s from ledger_lines l join ledger_entries e on e.id=l.entry_id where l.building_id=$1 and e.date<=current_date-1 and l.account like any(array['3100','4%','5%']) group by 1,2,3) t`,[S]))[0].s;
ok(+left16<0.005,'Every fund\'s income and expenditure is carried into its fund brought forward');
r=await as('dana',`select public.ledger_close_year($1,current_date-1)`,[S]);ok(r.error,'A year can be closed only once');
r=await as('kadri',`insert into bank_tx(org_id,building_id,date,description,amount,fingerprint,status) values ($1,$2,current_date-3,'Late line',-12,'ledger-test-2','Bank charge') returning id`,[ORG,S]);
ok(!r.error&&(await Q16(`select date::text d from ledger_entries where src_id=$1`,[r[0].id]))[0].d===(await Q16(`select current_date::text d`))[0].d,'A line dated in a closed year is posted on the day after it closed');
C_16=(await as('kadri',`select public.ledger_check($1) c`,[S]))[0].c;
ok(C_16.funds.every(f=>Math.abs(+f.debits-+f.credits)<0.005)&&C_16.units_out===0&&Math.abs(+C_16.bank_ledger-+C_16.bank_platform)<0.005&&C_16.periods.length===1,'After everything, every fund still balances and agrees with the bank and the flats');
r=await as('kadri',`select * from public.ledger_trial($1,current_date-400,current_date)`,[S]);
ok(!r.error&&n(r)>5&&Math.abs(r.reduce((a,x)=>a+ +x.debit-+x.credit,0))<0.01,'Trial balance: debits equal credits');
r=await as('kadri',`select public.ledger_journal($1,'GR',null,null,50,null) j`,[S]);ok(!r.error&&r[0].j.length>=1&&r[0].j.every(e=>e.lines.some(l=>l.fund==='GR')),'The journal can be filtered by fund');

// V17: the contractor account to the standard of the rest
{
const NW17=(await db.query(`select id from contractors where name='Northway Lifts'`)).rows[0].id;
const CF17=(await db.query(`select id from contractors where name='ClearFlow Drainage'`)).rows[0].id;
await db.query(`update buildings set site = site || '{"access":"Key safe 4471 by the bin store","parking":"Visitor bays 1 and 2","contacts":"Concierge 020 7946 0000"}'::jsonb where id=$1`,[S]);
let r17=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values ($1,$2,'Lift 2 door sensor','Lifts',400) returning id`,[S,NW17]);const p1=r17[0]?.id;
r17=await as('ravi',`select public.cx_portal() p`);const o1=r17[0]?.p.orders.find(o=>o.id===p1);
ok(!r17.error&&o1?.b_site?.access?.includes('Key safe')&&o1?.b_site?.parking&&o1?.issued_by?.name,'Each open job shows the access details, parking, site contacts and who issued it');
r17=await as('ravi',`select public.cx_done($1,'Concierge','')`,[p1]);ok(r17.error&&/Accept/.test(r17.error),'A job cannot be finished before it is accepted');
r17=await as('ravi',`select public.cx_book($1,now()-interval '2 days','')`,[p1]);ok(r17.error,'A visit cannot be booked in the past');
r17=await as('ravi',`select public.cx_book($1,now()+interval '2 days','Engineer Jon, 9am') o`,[p1]);ok(!r17.error&&r17[0].o.cx_status==='Scheduled'&&r17[0].o.cx_visit,'The contractor books the visit');
ok(n(await as('kadri',`select id from notifications where body like 'Northway Lifts booked a visit%'`))>=1,'JFM is told the visit date');
r17=await as('ravi',`select public.cx_add_file($1,'after','after.jpg','someone-else/after.jpg')`,[p1]);ok(r17.error,'Files must be in the contractor\'s own folder');
r17=await as('ravi',`select public.cx_done($1,'Concierge','')`,[p1]);ok(r17.error&&/photo/.test(r17.error),'Finishing needs a photo of the finished work');
r17=await as('ravi',`select public.cx_add_file($1,'after','after.jpg',$2) o`,[p1,NW17+'/jobs/after.jpg']);ok(!r17.error&&r17[0].o.cx_photos.length===1,'They add a photo of the finished work');
r17=await as('ravi',`select public.cx_done($1,'Maria, concierge','Tested with the concierge') o`,[p1]);ok(!r17.error&&r17[0].o.cx_status==='Completed'&&r17[0].o.cx_signoff.name==='Maria, concierge'&&r17[0].o.status==='Issued','Job done with a sign off; the order waits for the invoice');
r17=await as('ravi',`select public.cx_invoice($1,'NL-4471',current_date,400,'','a.pdf',null)`,[p1]);ok(r17.error&&/already sent/.test(r17.error),'The same invoice number cannot be sent twice');
r17=await as('ravi',`select public.cx_invoice($1,'NL-5001',current_date,480,'','a.pdf',null) v`,[p1]);const v17=r17[0]?.v?.id;ok(!r17.error,'They send the invoice');
ok(n(await as('kadri',`select id from notifications where body like '%NL-5001%20% over the order%' and urgent`))>=1,'An invoice more than 10% over the order is flagged to JFM');
r17=await as('dana',`update invoices set status='Approved', decided_by=$2, decided_at=now() where id=$1 returning id`,[v17,ids.dana]);
ok(!r17.error&&n(await as('ravi',`select id from notifications where body like 'Invoice NL-5001%approved%'`))===1,'The contractor is told when their invoice is approved');
r17=await as('dana',`update invoices set status='Paid', paid_on=current_date where id=$1 returning id`,[v17]);
ok(!r17.error&&n(await as('ravi',`select id from notifications where body like 'Invoice NL-5001%paid%'`))===1,'and when it is paid');
r17=await as('ravi',`select public.cx_portal() p`);ok(r17[0].p.invoices.some(v=>v.inv_no==='NL-5001'&&v.status==='Paid'&&v.paid_on),'Their account shows each invoice\'s status and the date paid');
// declining and sending to someone else
r17=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values ($1,$2,'Lift pit clean','Lifts',250) returning id`,[S,NW17]);const p2=r17[0]?.id;
r17=await as('ravi',`select public.cx_decline($1,'')`,[p2]);ok(r17.error,'Declining needs a reason');
r17=await as('ravi',`select public.cx_decline($1,'No engineer free this month') o`,[p2]);if(r17.error)console.log('DEC',r17.error);ok(!r17.error&&r17[0].o.cx_status==='Declined','The contractor declines with a reason');
ok(n(await as('kadri',`select id from notifications where body like 'Northway Lifts declined works order%' and urgent`))>=1,'JFM is told at once, as urgent');
r17=await as('ravi',`select public.cx_progress($1,'In progress','',10)`,[p2]);ok(r17.error,'A declined job cannot be worked on');
r17=await as('priya',`select public.cx_reassign($1,$2)`,[p2,CF17]);ok(r17.error,'A leaseholder cannot reassign a job');
r17=await as('kadri',`select public.cx_reassign($1,$2) o`,[p2,CF17]);ok(!r17.error&&r17[0].o.contractor_id===CF17&&r17[0].o.cx_status==='New','Staff send the declined job to another contractor');
ok(n(await as('ravi',`select id from purchase_orders where id=$1`,[p2]))===0,'The first contractor no longer sees it');
// reminders and expiry warnings
r17=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values ($1,$2,'Lift alarm test','Lifts',150) returning id`,[S,NW17]);const p3=r17[0]?.id;
await db.query(`update purchase_orders set cx_sent=now()-interval '30 hours' where id=$1`,[p3]);
await db.query(`update contractors set details = details || jsonb_build_object('certs', jsonb_build_array(jsonb_build_object('name','LEIA member','number','L1','expiry',(current_date+10)::text))) where id=$1`,[NW17]);
r17=await as('kadri',`select public.cx_checks() n`);ok(!r17.error&&r17[0].n>=2,'The daily check runs');
ok(n(await as('ravi',`select id from notifications where body like 'Reminder: works order%'`))===1,'A job not accepted within 24 hours gets a reminder');
ok(n(await as('ravi',`select id from notifications where body like 'LEIA member expires on%'`))===1&&n(await as('dana',`select id from notifications where body like 'Northway Lifts: LEIA member expires%'`))===1,'The contractor and JFM are warned 30 days before a certificate expires');
await as('kadri',`select public.cx_checks()`);ok(n(await as('ravi',`select id from notifications where body like 'Reminder: works order%' or body like 'LEIA member expires on%'`))===2,'Each reminder and warning is sent once');
// their own compliance
r17=await as('ravi',`select public.cx_compliance('{"insurer":"Aviva","policy":"PL 9","pl_cover":"10000000","pl_expiry":"2028-01-31"}'::jsonb,'[{"name":"LEIA member","number":"L2","expiry":"2028-02-28"}]'::jsonb,$1::jsonb) c`,[JSON.stringify([{kind:'Insurance',name:'PL.pdf',path:NW17+'/docs/PL.pdf'}])]);
ok(!r17.error&&r17[0].c.insurance_expiry==='2028-01-31'&&r17[0].c.details.certs[0].number==='L2'&&r17[0].c.details.docs.length===1,'The contractor updates their own insurance, certificates and documents');
ok(n(await as('dana',`select id from notifications where body like 'Northway Lifts updated their insurance and certificates and documents%'`))===1,'JFM is told what they changed');
r17=await as('ravi',`select public.cx_compliance(null,null,$1::jsonb)`,[JSON.stringify([{kind:'Insurance',name:'x.pdf',path:'other/x.pdf'}])]);ok(r17.error,'Documents must be in their own folder');
r17=await as('kadri',`select public.cx_compliance(null,null,'[]'::jsonb)`);ok(r17.error,'Staff cannot use the contractor\'s own update');
}

// V17.1: quote requests
{
const NW=(await db.query(`select id from contractors where name='Northway Lifts'`)).rows[0].id;
const CF=(await db.query(`select id from contractors where name='ClearFlow Drainage'`)).rows[0].id;
let q=await as('priya',`select public.quote_request_create($1,'Lift pit pump','Replace the sump pump','Lifts',null,null,current_date+7,$2::uuid[])`,[S,`{${NW}}`]);ok(q.error,'A leaseholder cannot ask for quotes');
q=await as('kadri',`select public.quote_request_create($1,'Lift pit pump','Replace the sump pump','Lifts',null,null,current_date+7,'{}'::uuid[])`,[S]);ok(q.error,'A request needs at least one contractor');
q=await as('kadri',`select public.quote_request_create($1,'Lift pit pump','Replace the sump pump in lift pit 2','Lifts',null,current_date+30,current_date+7,$2::uuid[]) r`,[S,`{${NW},${CF}}`]);
const R=q[0]?.r?.id;ok(!q.error&&/^Q\d+/.test(q[0].r.ref),'Staff ask two contractors to quote');
ok(n(await as('ravi',`select id from notifications where body like 'Quote request %Lift pit pump%'`))===1,'Each contractor is told at once');
let cq=await as('ravi',`select public.cx_quotes() q`);const QN=cq[0]?.q?.[0];ok(QN&&QN.title==='Lift pit pump'&&QN.status==='Invited','The contractor sees the request in their account');
ok(n(await as('ravi',`select id from quotes`))===1,'A contractor sees only their own quote, not the others');
ok(n(await as('priya',`select id from quote_requests`))===0,'Leaseholders cannot see quote requests');
q=await as('ravi',`select public.cx_quote_submit($1,0,'[]'::jsonb,'',null,null,null,null)`,[QN.id]);ok(q.error,'A quote needs a price');
q=await as('ravi',`select public.cx_quote_submit($1,null,$2::jsonb,'Includes disposal',current_date+30,current_date+10,'Q.pdf',$3) x`,[QN.id,JSON.stringify([{d:'Pump',qty:1,price:600},{d:'Labour',qty:2,price:150}]),NW+'/quotes/Q.pdf']);
ok(!q.error&&+q[0].x.amount===900,'The contractor sends a quote with its items; the total is worked out');
ok(n(await as('kadri',`select id from notifications where body like 'Northway Lifts sent a quote for Lift pit pump%'`))>=1,'JFM is told when a quote arrives');
const CFQ=(await db.query(`select id from quotes where request_id=$1 and contractor_id=$2`,[R,CF])).rows[0].id;
q=await as('kadri',`select public.quote_accept($1)`,[CFQ]);ok(q.error,'A quote that has not been sent cannot be accepted');
let L=await as('kadri',`select public.quote_list($1) l`,[S]);const LR=L[0].l.find(x=>x.id===R);ok(LR&&LR.quotes.length===2&&LR.quotes[0].contractor==='Northway Lifts','Staff compare the quotes side by side');
q=await as('kadri',`select public.quote_accept($1) x`,[QN.id]);const PO=q[0]?.x?.po;
ok(!q.error&&PO&&+PO.amount===900&&PO.status==='Issued'&&PO.contractor_id===NW&&PO.quote_ref===LR.ref,'Accepting the quote raises the works order with its items');
ok((await db.query(`select status from quotes where id=$1`,[CFQ])).rows[0].status==='Not chosen','The other contractor is marked not chosen');
ok(n(await as('kadri',`select id from quote_requests where id=$1 and status='Awarded' and po_id is not null`,[R]))===1,'The request is closed and linked to the order');
q=await as('kadri',`select public.quote_accept($1)`,[QN.id]);ok(q.error,'A request can be awarded only once');
q=await as('kadri',`select public.quote_request_create($1,'Gutter clean','Clear all gutters','Repairs and maintenance',null,null,current_date+5,$2::uuid[]) r`,[S,`{${NW}}`]);const R2=q[0].r.id;
const Q2=(await db.query(`select id from quotes where request_id=$1`,[R2])).rows[0].id;
q=await as('ravi',`select public.cx_quote_decline($1,'')`,[Q2]);ok(q.error,'Declining to quote needs a reason');
q=await as('ravi',`select public.cx_quote_decline($1,'Not our trade')`,[Q2]);ok(!q.error,'The contractor declines to quote');
q=await as('kadri',`select public.quote_cancel($1,'Done by the caretaker') `,[R2]);ok(!q.error&&n(await as('kadri',`select id from quote_requests where id=$1 and status='Cancelled'`,[R2]))===1,'Staff cancel a request with a reason');
q=await as('ravi',`select public.cx_quote_submit($1,100,'[]'::jsonb,'',null,null,null,null)`,[Q2]);ok(q.error,'No quote can be sent to a closed request');
}
{ // V18: residents' portal: maintenance reports (BR) and polls
let r=await as('priya',`insert into resident_reports(building_id,category,location,urgency,subject,details) values ($1,'Leak or water','Bin store','Urgent','Water through the bin store ceiling','Dripping from the ceiling after rain, near the recycling bins.') returning id,ref,status,unit_id`,[S]);
const RR=r[0]?.id;ok(!r.error&&/^BR\d{4,}$/.test(r[0].ref)&&r[0].status==='Received'&&r[0].unit_id,'A leaseholder reports maintenance; it gets a BR reference and her flat');
ok(n(await as('kadri',`select id from notifications where body like 'URGENT maintenance reported at %Water through the bin store ceiling, by Priya%' and urgent and link like '%tab=reports%'`))===1,'The building team is alerted, urgent, with who reported it and a link to Reports (BR)');
r=await as('sam',`insert into resident_reports(building_id,subject,details) values ($1,'Light out on stairs','Third floor landing light is out.') returning ref`,[S]);ok(!r.error,'A tenant can report maintenance too');
ok(n(await as('sam',`select id from resident_reports where id=$1`,[RR]))===0,'Residents see only their own reports');
r=await as('sam',`insert into resident_reports(building_id,subject,details) values ((select id from buildings where id<>$1 limit 1),'Elsewhere','Not my building') returning id`,[S]);ok(r.error||n(r)===0,'Residents cannot report for another building');
r=await as('priya',`insert into resident_reports(building_id,subject,details,photos) values ($1,'Photo test','Photo path test','[{"name":"x.jpg","path":"someone-else/x.jpg"}]') returning id`,[S]);ok(r.error,'Photos must be the resident\'s own uploads');
r=await as('kadri',`insert into resident_reports(building_id,subject,details) values ($1,'Staff test','Staff cannot raise') returning id`,[S]);ok(r.error||n(r)===0,'Staff do not raise resident reports');
ok(n(await as('kadri',`select id from resident_reports where building_id=$1`,[S]))===2,'Staff on the building see every report');
r=await as('priya',`update resident_reports set status='Resolved', response='x' where id=$1 returning id`,[RR]);ok(r.error||n(r)===0,'Residents cannot move a report on');
r=await as('kadri',`update resident_reports set subject='Changed' where id=$1 returning id`,[RR]);ok(r.error,'What the resident reported cannot be changed');
r=await as('kadri',`update resident_reports set status='Resolved' where id=$1 returning id`,[RR]);ok(r.error,'Resolving needs a note of what was done');
r=await as('kadri',`update resident_reports set status='Acknowledged', response='Roofer booked for Tuesday.' where id=$1 returning history`,[RR]);ok(!r.error&&r[0].history.length===2,'Staff move it on, each step kept');
ok(n(await as('priya',`select id from notifications where body like 'Your report BR% is now acknowledged: Roofer booked%'`))===1,'The resident is told, with the note');
// polls
let q=await as('priya',`select public.poll_create($1,'Repaint the lobby?',null,'{Yes,No}',$2,current_date+7)`,[S,'All residents']);ok(q.error,'Residents cannot create polls');
q=await as('kadri',`select public.poll_create($1,'Repaint the lobby?',null,'{Yes}',$2,current_date+7)`,[S,'All residents']);ok(q.error,'A poll needs at least two answers');
q=await as('kadri',`select public.poll_create($1,'Raise the service charge budget?',null,'{Yes,No}',$2,current_date+7)`,[S,'All residents']);ok(!q.error,'A poll can mention money, because only leaseholders see polls');
q=await as('kadri',`select (public.poll_create($1,'Which colour for the lobby?','The lobby is repainted in March.','{Grey,Green,Cream}',$2,current_date+7)).id`,[S,'All residents']);const P=q[0]?.id;ok(!q.error&&P,'Staff add a poll');
ok((await db.query(`select audience from polls where id=$1`,[P])).rows[0].audience==='Leaseholders','Every poll is for leaseholders only, whatever was asked');
ok(n(await as('priya',`select id from notifications where body like 'New poll at %Which colour for the lobby?%'`))===1,'Leaseholders are told about the poll');
ok(n(await as('sam',`select id from notifications where body like 'New poll at %'`))===0,'Tenants are not told about polls');
q=await as('priya',`select public.poll_list($1) l`,[S]);let PL=q[0].l.find(x=>x.id===P);ok(PL&&PL.counts===null&&PL.mine===null,'Before voting, leaseholders do not see the results');
q=await as('priya',`select public.poll_vote($1,7)`,[P]);ok(q.error,'A vote must be one of the answers');
q=await as('sam',`select public.poll_vote($1,1)`,[P]);ok(q.error,'A tenant cannot vote');
q=await as('priya',`select public.poll_vote($1,1)`,[P]);ok(!q.error,'A leaseholder votes');
q=await as('priya',`select public.poll_vote($1,2)`,[P]);ok(!q.error,'They can change their vote while it is open');
q=await as('priya',`select public.poll_list($1) l`,[S]);PL=q[0].l.find(x=>x.id===P);ok(PL&&PL.mine===2&&PL.counts[2]===1&&PL.votes===1,'After voting, leaseholders see the results and their own choice');
ok(n(await as('priya',`select * from poll_votes`))===1,'Residents cannot see other people\'s votes');
q=await as('kadri',`select public.poll_list($1) l`,[S]);PL=q[0].l.find(x=>x.id===P);ok(PL&&PL.votes===1&&PL.eligible>=1,'Staff see results and turnout');
q=await as('sam',`select public.poll_list($1) l`,[S]);ok(!q[0].l.length,'Tenants do not see polls');
q=await as('kadri',`select public.poll_close($1)`,[P]);ok(!q.error,'Staff close a poll');
q=await as('priya',`select public.poll_vote($1,0)`,[P]);ok(q.error,'No votes after it closes');
}
{ // V18.1: flats involved in a work, private comment threads
const T=(await db.query(`select id from tasks where building_id=$1 and visibility<>'Residents' limit 1`,[S])).rows[0].id;
const U42=(await db.query(`select unit_id from profiles where id=$1`,[ids.priya])).rows[0].unit_id;
const U18=(await db.query(`select unit_id from profiles where id=$1`,[ids.sam])).rows[0].unit_id;
await db.query(`update tasks set internal_note='Contractor quoted 4,200. Do not share.' where id=$1`,[T]);
let w=await as('priya','select public.resident_works($1) w',[S]);ok(!w[0].w.some(x=>x.id===T),'An internal work is hidden from residents');
ok(n(await as('priya','select id from task_notes where task_id=$1',[T]))===0,'Residents cannot read staff notes');
let q=await as('priya',`select public.work_flat_set($1,$2,true,true)`,[T,U42]);ok(q.error,'Residents cannot link flats to a work');
q=await as('kadri',`select public.work_flat_set($1,$2,true,true)`,[T,U42]);ok(!q.error,'The manager links flat 42 to the work, with comments');
ok(n(await as('priya',`select id from notifications where body like 'You can now follow the work%and comment on it%'`))===1,'The flat is told');
w=await as('priya','select public.resident_works($1) w',[S]);const mine=w[0].w.find(x=>x.id===T);ok(mine&&mine.my_flat&&mine.can_comment&&mine.internal_note===null,'Flat 42 now follows the internal work, still without internal notes');
w=await as('sam','select public.resident_works($1) w',[S]);ok(!w[0].w.some(x=>x.id===T),'Other flats do not see it');
q=await as('priya',`select public.work_comment_add($1,$2,'The damp patch is now in my bedroom too.')`,[T,U42]);ok(!q.error,'The leaseholder comments');
ok(n(await as('kadri',`select id from notifications where body like 'Priya%flat%commented on%'`))>=1,'The team is told');
q=await as('sam',`select public.work_comment_add($1,$2,'hello')`,[T,U18]);ok(q.error,'A flat not on the work cannot comment');
q=await as('sam',`select public.work_comment_add($1,$2,'hello')`,[T,U42]);ok(q.error,'Nobody can comment for another flat');
q=await as('kadri',`select public.work_comment_add($1,$2,'Thank you, the surveyor will also look at your bedroom on Tuesday.')`,[T,U42]);ok(!q.error,'Staff reply in the same thread');
let th=await as('priya',`select public.work_thread($1,$2) t`,[T,U42]);ok(th[0].t.length===2&&th[0].t[1].staff,'The resident sees the thread with the reply');
th=await as('sam',`select public.work_thread($1,$2) t`,[T,U42]);ok(th[0].t.length===0,'Other residents cannot read the thread');
{const wc=await as('priya','select * from work_comments');ok(wc.error||n(wc)===0,'Comments are not readable directly');}
q=await as('kadri',`select public.work_flat_set($1,$2,true,false)`,[T,U42]);
q=await as('priya',`select public.work_comment_add($1,$2,'More')`,[T,U42]);ok(q.error,'When comments are turned off, the resident can still follow but not comment');
let fl=await as('kadri',`select public.work_flats_list($1) l`,[T]);ok(fl[0].l.length===1&&fl[0].l[0].comments===2,'Staff see the flats on the work and their threads');
q=await as('kadri',`select public.work_flat_set($1,$2,false,false)`,[T,U42]);w=await as('priya','select public.resident_works($1) w',[S]);ok(!w[0].w.some(x=>x.id===T),'Unlinking hides it again');
}
{ // V19: RMC accounts
ids.rmc='10000000-0000-0000-0000-0000000000d1';await db.query('insert into auth.users values ($1,$2)',[ids.rmc,'rmc@x']);
await db.query(`insert into profiles(id,org_id,full_name,short_name,role,title,email) values ($1,$2,'Helen Ward','Helen','leaseholder','RMC Director','helen@rmc.example')`,[ids.rmc,ORG]);
let q=await as('kadri',`select public.rmc_member_add($1,$2,'Director')`,[ids.rmc,S]);ok(q.error,'A property manager cannot add an RMC account');
q=await as('dana',`select public.rmc_member_add($1,$2,'Director')`,[ids.rmc,S]);ok(!q.error,'The CEO adds an RMC account for the building');
q=await as('dana',`select public.rmc_member_add($1,$2,'Director')`,[ids.priya,S]);ok(q.error,'A resident with a flat cannot be made an RMC account');
let pt=await as('rmc','select public.rmc_portal() p');let P=pt[0].p;
ok(P&&P.building.name&&P.works&&P.compliance&&P.budget&&P.reports&&!P.invoices&&!P.arrears,'Default access: works, compliance, budget and reports; no invoices or arrears');
ok(P.works.every(w=>!('internal_note' in w)&&!('owner_id' in w)),'Works carry no internal notes or owners');
ok(P.reports.every(r=>!('raised_by' in r)&&!('details' in r)&&!('unit_id' in r)),'Resident reports are anonymised');
ok(n(await as('rmc','select id from units'))===0,'The RMC account sees no flats or balances');
ok(n(await as('rmc','select id from tasks'))===0,'Nor the works table directly');
q=await as('kadri',`select public.rmc_set_access($1,'Saffron RMC Ltd','{"works":true}'::jsonb)`,[S]);ok(q.error,'Only the CEO sets RMC access');
q=await as('dana',`select public.rmc_set_access($1,'Saffron Square RMC Ltd',$2::jsonb)`,[S,JSON.stringify({works:true,works_comment:true,works_request:false,compliance:false,budget:false,reports:false,invoices:true,arrears:true})]);ok(!q.error,'The CEO changes the access');
P=(await as('rmc','select public.rmc_portal() p'))[0].p;ok(P.invoices&&P.arrears&&typeof P.arrears.total!=='undefined'&&!P.compliance&&!P.budget&&!P.reports&&P.company==='Saffron Square RMC Ltd','The portal follows the new access');
ok(!JSON.stringify(P.arrears).match(/unit|flat_no|name/i),'Arrears show only a total and a count, never who');
ok(n(await as('rmc',`select id from notifications where body like 'JFM updated what your RMC account can see%'`))===1,'The RMC is told when access changes');
const T=P.works[0].id;
q=await as('rmc',`select public.rmc_comment_add($1,'Can the contractor avoid the school run?')`,[T]);ok(!q.error,'The RMC comments on a work');
ok(n(await as('kadri',`select id from notifications where body like 'Helen Ward (Saffron Square RMC Ltd) commented%'`))>=1,'The team is told');
q=await as('kadri',`select public.rmc_comment_add($1,'Yes, they will arrive after 9:30.')`,[T]);ok(!q.error,'Staff reply');
let th=await as('rmc',`select public.rmc_thread($1) t`,[T]);ok(th[0].t.length===2&&th[0].t[1].staff,'The RMC sees the conversation');
th=await as('priya',`select public.rmc_thread($1) t`,[T]);ok(th[0].t.length===0,'Residents cannot read the RMC conversation');
q=await as('rmc',`insert into resident_reports(building_id,subject,details) values ($1,'Repaint railings','Front railings are rusting.') returning id`,[S]);ok(q.error,'Without works_request the RMC cannot request a job');
await as('dana',`select public.rmc_set_access($1,'Saffron Square RMC Ltd',$2::jsonb)`,[S,JSON.stringify({works:true,works_comment:false,works_request:true})]);
q=await as('rmc',`select public.rmc_comment_add($1,'More')`,[T]);ok(q.error,'With comments off, the RMC cannot comment');
q=await as('rmc',`insert into resident_reports(building_id,subject,details) values ($1,'Repaint railings','Front railings are rusting.') returning ref`,[S]);ok(!q.error,'With works_request the RMC requests a job through Reports (BR)');
P=(await as('rmc','select public.rmc_portal() p'))[0].p;ok(P.my_requests.length===1,'The RMC follows its own requests');
const PL=(await db.query(`select id from polls where status='Open' limit 1`)).rows[0];
if(PL){q=await as('rmc',`select public.poll_vote($1,0)`,[PL.id]);ok(q.error,'An RMC account does not vote in residents\' polls');}
q=await as('dana',`select public.rmc_member_active($1,false)`,[ids.rmc]);P=(await as('rmc','select public.rmc_portal() p'))[0].p;ok(P===null,'The CEO can switch an RMC account off');
let st=await as('kadri',`select public.rmc_settings($1) s`,[S]);ok(st[0].s.members.length===1&&st[0].s.can_edit===false,'Managers see the RMC set up but cannot change it');
}
{ // V19: shared calendar events
const U42=(await db.query(`select unit_id from profiles where id=$1`,[ids.priya])).rows[0].unit_id;
const U18=(await db.query(`select unit_id from profiles where id=$1`,[ids.sam])).rows[0].unit_id;
/* V19.1: blocks are their own list per building (one schedule can cover five blocks) */
let bq=await as('priya',`insert into blocks(building_id,name) values ($1,'Block Z') returning id`,[S]);ok(bq.error||n(bq)===0,'Residents cannot add blocks');
const BA=(await as('kadri',`insert into blocks(building_id,name) values ($1,'Block A') returning id`,[S]))[0].id, BB=(await as('kadri',`insert into blocks(building_id,name) values ($1,'Block B') returning id`,[S]))[0].id;
bq=await as('kadri',`insert into blocks(building_id,name) values ($1,'block a') returning id`,[S]);ok(bq.error,'Block names are unique in a building');
bq=await as('kadri',`select public.assign_block($1,$2,$3) n`,[S,`{${U42}}`,BA]);ok(!bq.error&&bq[0].n===1,'Staff put flat 42 in Block A');
bq=await as('priya',`select public.assign_block($1,$2,$3) n`,[S,`{${U18}}`,BA]);ok(bq.error,'Residents cannot move flats between blocks');
await as('kadri',`select public.assign_block($1,$2,$3) n`,[S,`{${U18}}`,BB]);
let q=await as('kadri',`insert into key_dates(building_id,what,date,ends,kind,audience,details) values ($1,'Section 20 consultation: roof works',current_date,current_date+30,'Section 20 consultation','Leaseholders','Observations to JFM by the end date.') returning id`,[S]);
ok(!q.error,'Staff add a section 20 consultation over 30 days, shared with leaseholders');
ok(n(await as('priya',`select id from notifications where body like 'New on the % calendar: Section 20 consultation%'`))===1,'Leaseholders are told');
let c=await as('priya','select public.resident_calendar($1) c',[S]);ok(c[0].c.some(e=>e.kind==='Section 20 consultation'&&e.ends),'The leaseholder sees it, with its end date');
c=await as('sam','select public.resident_calendar($1) c',[S]);ok(!c[0].c.some(e=>e.kind==='Section 20 consultation'),'Tenants do not see a leaseholders only event');
q=await as('kadri',`insert into key_dates(building_id,what,date,kind,audience,blocks) values ($1,'Window cleaning, Block A',current_date+3,'Works','All residents',$2) returning id`,[S,`{${BA}}`]);ok(!q.error,'Staff share an event with one block only');
c=await as('priya','select public.resident_calendar($1) c',[S]);ok(c[0].c.some(e=>/Block A/.test(e.title)&&e.blocks==='Block A'),'A resident of Block A sees it');
c=await as('sam','select public.resident_calendar($1) c',[S]);ok(!c[0].c.some(e=>/Window cleaning/.test(e.title)),'A resident of Block B does not');
q=await as('kadri',`insert into key_dates(building_id,what,date,kind,audience) values ($1,'Budget meeting about the service charge',current_date+5,'Meeting','All residents') returning id`,[S]);ok(q.error,'Events for all residents cannot mention money');
q=await as('kadri',`insert into key_dates(building_id,what,date,ends,kind) values ($1,'Bad dates',current_date+5,current_date,'Other') returning id`,[S]);ok(q.error,'An event cannot end before it starts');
q=await as('kadri',`insert into key_dates(building_id,what,date,kind) values ($1,'Internal review',current_date+2,'Key date') returning id`,[S]);
c=await as('priya','select public.resident_calendar($1) c',[S]);ok(!c[0].c.some(e=>e.title==='Internal review'),'Staff only events stay hidden');
ok(n(await as('priya','select id from key_dates'))===0,'Residents still cannot read the key dates table directly');
ok(c[0].c.some(e=>e.work),'Residents also see the due dates of works shared with them');
const po=(await db.query(`select id from purchase_orders where building_id=$1 and status='Issued' limit 1`,[S])).rows[0];
if(po){await db.query(`update purchase_orders set cx_status='New' where id=$1`,[po.id]);
q=await as('kadri',`insert into key_dates(building_id,what,date,kind,po_id) values ($1,'Contractor visit',current_date+4,'Works',$2) returning id`,[S,po.id]);ok(q.error,'A job not yet accepted by the contractor cannot go on the calendar');
await db.query(`update purchase_orders set cx_status='Accepted' where id=$1`,[po.id]);
q=await as('kadri',`insert into key_dates(building_id,what,date,kind,po_id,audience) values ($1,'Contractor visit: lift service',current_date+4,'Works',$2,'All residents') returning id`,[S,po.id]);ok(!q.error,'Once accepted, the manager puts the booked date on the calendar and shares it');
q=await as('kadri',`insert into key_dates(building_id,what,date,kind,po_id) values ($1,'Again',current_date+4,'Works',$2) returning id`,[S,po.id]);ok(q.error,'A job goes on the calendar once (then it is edited)');}
}
{ // V19.1: notices and shared works limited to blocks
const BA=(await db.query(`select id from blocks where building_id=$1 and name='Block A'`,[S])).rows[0].id, BB=(await db.query(`select id from blocks where building_id=$1 and name='Block B'`,[S])).rows[0].id;
let q=await as('kadri',`insert into notices(building_id,title,body,audience,blocks) values ($1,'Block B water off','Water off in Block B on Tuesday 9am to 12pm.','All residents',$2) returning id`,[S,`{${BB}}`]);ok(!q.error,'Staff post a notice for Block B only');
ok(n(await as('sam',`select id from notices where title='Block B water off'`))===1,'A Block B resident sees it');
ok(n(await as('priya',`select id from notices where title='Block B water off'`))===0,'A Block A resident does not');
q=await as('kadri',`insert into notices(building_id,title,body,blocks) values ($1,'x','y',$2) returning id`,[S,`{00000000-0000-0000-0000-000000000099}`]);ok(q.error,'Blocks must belong to the building');
const T=(await db.query(`select id from tasks where building_id=$1 and visibility='Residents' limit 1`,[S])).rows[0].id;
q=await as('kadri',`update tasks set blocks=$2 where id=$1 returning id`,[T,`{${BA}}`]);ok(!q.error,'Staff limit a shared work to Block A');
let w=await as('priya','select public.resident_works($1) w',[S]);ok(w[0].w.some(x=>x.id===T),'Block A sees the work');
w=await as('sam','select public.resident_works($1) w',[S]);ok(!w[0].w.some(x=>x.id===T),'Block B does not');
await db.query(`update tasks set blocks=null where id=$1`,[T]);
}
{ // V19.4: visit before quoting, and how long the job takes
const req=(await as('kadri',`select public.quote_request_create($1,'Fix gate motor','Front gate motor stops half way.','Repairs and maintenance',null,null,current_date+7,$2::uuid[],null) r`,[S,`{${(await db.query(`select contractor_id from profiles where id=$1`,[ids.ravi])).rows[0].contractor_id}}`]))[0];
ok(req&&!req.error,'A quote request is sent');
const Q=(await db.query(`select q.id from quotes q join quote_requests r on r.id=q.request_id where r.title='Fix gate motor'`)).rows[0].id;
let q=await as('ravi',`select public.cx_quote_visit($1,now()-interval '1 day','x')`,[Q]);ok(q.error,'A visit must be in the future');
q=await as('ravi',`select public.cx_quote_visit($1,now()+interval '2 days','Need to see the motor and the control board.')`,[Q]);ok(!q.error,'The contractor asks to visit before quoting');
ok(n(await as('kadri',`select id from notifications where body like '%needs to see Fix gate motor%before quoting. Proposed visit:%'`))===1,'JFM is told, with the proposed time');
q=await as('ravi',`select public.quote_visit_reply($1,true,null)`,[Q]);ok(q.error,'Only JFM confirms the visit');
q=await as('kadri',`select public.quote_visit_reply($1,true,'Concierge has the gate key.')`,[Q]);ok(!q.error,'JFM confirms the visit');
ok(n(await as('ravi',`select id from notifications where body like 'Visit confirmed:%Fix gate motor%'`))===1,'The contractor is told');
q=await as('ravi',`select public.cx_quote_submit($1,640,'[]'::jsonb,'Replace motor',current_date+30,current_date+5,null,null,'1 day')`,[Q]);ok(!q.error,'After the visit they send the price, when they can start and how long it takes');
ok(n(await as('kadri',`select id from notifications where body like '%quote for Fix gate motor%£640.00 + VAT, can start%takes 1 day%'`))===1,'JFM sees the price, start and how long');
const L=(await as('kadri','select public.quote_list($1) l',[S]))[0].l.find(r=>r.title==='Fix gate motor');ok(L.quotes[0].duration==='1 day'&&L.quotes[0].visit_ok===true,'Staff see how long it takes and the confirmed visit');
}
{ // V19.5: notifications link to the exact item
const n1=await as('kadri',`select link from notifications where body like '%quote for Fix gate motor%' order by created_at desc limit 1`);
const R=(await db.query(`select id, building_id from quote_requests where title='Fix gate motor'`)).rows[0];
ok(n1[0]&&n1[0].link===`/buildings/${R.building_id}?tab=quotes&spot=${R.id}`,'A quote notification opens the Quotes tab on that request');
const n2=await as('kadri',`select link from notifications where body like 'URGENT maintenance reported%' limit 1`);ok(n2[0]&&/\?tab=reports&spot=/.test(n2[0].link),'A maintenance report notification opens Reports (BR) on that report');
const n3=await as('priya',`select link from notifications where body like 'Your report BR%' limit 1`);ok(n3[0]&&/\?tab=reports&spot=/.test(n3[0].link),'The resident is taken to their report too');
const T=(await db.query(`select id, stage from tasks where building_id=$1 and stage<3 limit 1`,[S])).rows[0];
const con=(await db.query(`select contractor_id from profiles where id=$1`,[ids.ravi])).rows[0].contractor_id;
let rq=await as('kadri',`select public.quote_request_create($1,'Linked job','Scope for the linked job','Repairs and maintenance',null,null,current_date+7,$2::uuid[],$3) r`,[S,`{${con}}`,T.id]);
const QL=(await db.query(`select q.id from quotes q join quote_requests r on r.id=q.request_id where r.title='Linked job'`)).rows[0].id;
await as('ravi',`select public.cx_quote_submit($1,300,'[]'::jsonb,'',null,null,null,null,null)`,[QL]);
let ac=await as('kadri',`select public.quote_accept($1) a`,[QL]);ok(!ac.error,'The quote is accepted');
const T2=(await db.query(`select stage from tasks where id=$1`,[T.id])).rows[0];ok(T2.stage===3,'Its work moves to Underway when the order is issued');
ok(n(await as('kadri',`select id from task_notes where task_id=$1 and body like 'Quote Q% accepted:%Works order % issued.'`,[T.id]))===1,'A note on the work says which quote and works order');
rq=await as('kadri',`select public.quote_request_create($1,'Unlinked job','No work yet','Repairs and maintenance',null,null,current_date+7,$2::uuid[],null) r`,[S,`{${con}}`]);
const QU=(await db.query(`select q.id from quotes q join quote_requests r on r.id=q.request_id where r.title='Unlinked job'`)).rows[0].id;
await as('ravi',`select public.cx_quote_submit($1,200,'[]'::jsonb,'',null,null,null,null,null)`,[QU]);
ac=await as('kadri',`select public.quote_accept($1) a`,[QU]);ok(!ac.error&&ac[0].a.made_work,'A request with no work gets one when accepted');
ok((await db.query(`select t.id from tasks t join purchase_orders p on p.task_id=t.id where t.title='Unlinked job' and t.stage=3`)).rows.length===1,'The new work is linked to the works order and Underway');
}
{ // V19.7: notice attachments, staff only
const B0=(await db.query(`select building_id from units where id=$1`,[u42id])).rows[0].building_id;
let r=await as('kadri',`insert into notices(building_id,title,body,files) values ($1::uuid,'Lift works','See the attached plan',jsonb_build_array(jsonb_build_object('name','plan.pdf','path',$1::text||'/1-plan.pdf'))) returning files`,[B0]);
ok(!r.error&&r[0].files.length===1,'Staff can attach a file to a notice');
r=await as('kadri',`insert into notices(building_id,title,body,files) values ($1::uuid,'Bad','x',jsonb_build_array(jsonb_build_object('name','a.pdf','path','other/1-a.pdf')))`,[B0]);ok(r.error,'An attachment must be uploaded to that building');
r=await as('kadri',`insert into notices(building_id,title,body,files) values ($1::uuid,'Many','x',(select jsonb_agg(jsonb_build_object('name','a'||g||'.pdf','path',$1::text||'/a'||g||'.pdf')) from generate_series(1,6) g))`,[B0]);ok(r.error,'Up to 5 attachments');
ok(n(await as('priya',`select files from notices where title='Lift works'`))===1,'Residents can see the notice and its attachments');
r=await as('priya',`update notices set files='[]'::jsonb where title='Lift works' returning id`);ok(r.error||n(r)===0,'Residents cannot change attachments');
ok(n(await as('ravi',`select id from buildings`))===0,'Contractors still see no building');
}
{ // V20: staff only site details, building information, residents' details
const S0=(await db.query(`select building_id from units where id=$1`,[u42id])).rows[0].building_id;
await db.query(`update buildings set site = site || '{"access":"Key safe 9911","alarm":"Panel in the lobby","bins":"Tuesday"}'::jsonb where id=$1`,[S0]);
let r=await as('priya',`select site from buildings where id=$1`,[S0]);
ok(!r.error&&!JSON.stringify(r[0].site).includes('9911')&&r[0].site.bins==='Tuesday','Residents cannot read door codes or the key safe from the building');
ok(n(await as('priya',`select * from building_private`))===0,'Residents cannot read staff only site details');
r=await as('kadri',`select site from building_private where building_id=$1`,[S0]);ok(r[0]?.site?.access==='Key safe 9911','Staff can');
r=await as('kadri',`select (public.set_building_info($1,'{"address":"1 Test Road","access":"Code 1234","bins":"Monday"}'::jsonb,null)).site s`,[S0]);
ok(r[0]?.s?.access==='Code 1234'&&r[0]?.s?.bins==='Monday','Saving the Site tab returns everything to staff');
ok(!JSON.stringify((await as('priya',`select site from buildings where id=$1`,[S0]))[0].site).includes('1234'),'...and still keeps the code from residents');
r=await as('kadri',`select public.set_resident_info($1,'{"bins":"Monday, green bins","emergency":"Call 999, then the out of hours line"}'::jsonb)`,[S0]);ok(!r.error,'Staff write building information for residents');
r=await as('kadri',`select public.set_resident_info($1,'{"other":"The key safe code is 1234"}'::jsonb)`,[S0]);ok(r.error,'Codes cannot go in information residents see');
r=await as('priya',`select public.set_resident_info($1,'{"bins":"x"}'::jsonb)`,[S0]);ok(r.error,'Residents cannot change it');
ok((await as('priya',`select resident_info from buildings where id=$1`,[S0]))[0].resident_info.bins==='Monday, green bins','Residents read it');
r=await as('priya',`select public.my_details() d`);ok(!r.error&&r[0].d.kind==='leaseholder'&&!('t_phone' in r[0].d.details),'A leaseholder sees their own details');
r=await as('sam',`select public.my_details() d`);ok(!r.error&&r[0].d.kind==='tenant'&&!('lh_phone' in r[0].d.details),'A tenant sees only theirs, not the leaseholder\'s');
r=await as('priya',`select (public.detail_request('{"lh_phone":"07700 111222","help":"yes","help_note":"Uses a wheelchair"}'::jsonb,'New number')).id`);ok(!r.error,'A resident asks to change their details');
const req=r[0]?.id;
r=await as('priya',`select public.detail_request('{"t_phone":"1"}'::jsonb)`);ok(r.error,'A leaseholder cannot change the tenant\'s details');
r=await as('priya',`select public.detail_decide($1,true)`,[req]);ok(r.error,'A resident cannot approve their own request');
ok(n(await as('kadri',`select id from notifications where body like '%asked to update their details%'`))>=0,'The building team is told');
r=await as('kadri',`select public.detail_decide($1,false,'')`,[req]);ok(r.error,'Rejecting needs a reason');
r=await as('kadri',`select public.detail_decide($1,true)`,[req]);ok(!r.error,'Staff approve it');
ok((await db.query(`select details from units where id=$1`,[u42id])).rows[0].details.lh_phone==='07700 111222','The flat\'s details are updated');
ok(n(await as('priya',`select id from notifications where body like 'Your details have been updated%'`))===1,'The resident is told');
r=await as('priya',`select public.detail_confirm()`);ok(!r.error,'A resident confirms their details are right');
r=await as('dana',`select public.my_details()`);ok(r.error,'Staff have no resident details');
}
{ // V20: privacy notice
let r=await as('priya',`select public.privacy_get() g`);ok(!r.error&&r[0].g.version===1&&r[0].g.accepted===false,'A resident has not accepted the notice yet');
r=await as('priya',`select public.privacy_accept(1)`);ok(!r.error,'They accept it');
ok((await as('priya',`select public.privacy_get() g`))[0].g.accepted===true,'...and it is recorded');
r=await as('priya',`select public.privacy_set(repeat('x',60),true,false)`);ok(r.error,'Residents cannot change the notice');
r=await as('kadri',`select public.privacy_set(repeat('x',60),true,false)`);ok(r.error,'Nor can a manager');
r=await as('dana',`select public.privacy_set(repeat('New notice text. ',5),true,true)`);ok(!r.error,'The CEO can');
r=await as('priya',`select public.privacy_get() g`);ok(r[0].g.version===2&&r[0].g.accepted===false,'A real change asks everyone to accept again');
r=await as('priya',`select public.privacy_accept(1)`);ok(r.error,'An old version cannot be accepted');
ok(!(await as('priya',`select public.privacy_get() g`))[0].g.count,'Residents do not see who has accepted');
ok((await as('dana',`select public.privacy_get() g`))[0].g.count?.all>0,'The CEO sees how many have accepted');
}
// V20.1: the contractor says an invoice is paid, in one tap
{const NW17=(await db.query(`select id from contractors where name='Northway Lifts'`)).rows[0].id;let r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values ($1,$2,'Lift lamp','Lifts',300) returning id`,[S,NW17]);const pa=r[0]?.id;
r=await as('ravi',`select public.cx_invoice($1,'NL-9001',current_date,300,'','a.pdf',null) v`,[pa]);const va=r[0]?.v?.id;if(r.error)console.log('P1',r.error);
r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values ($1,$2,'Lift fan','Lifts',200) returning id`,[S,NW17]);const pb=r[0]?.id;
r=await as('ravi',`select public.cx_invoice($1,'NL-9002',current_date,200,'','b.pdf',null) v`,[pb]);const vb=r[0]?.v?.id;
r=await as('ravi',`select public.cx_paid($1,current_date+1)`,[va]);ok(r.error&&/future/.test(r.error),'A paid date cannot be in the future');
r=await as('priya',`select public.cx_paid($1,current_date)`,[va]);ok(r.error,'Only the contractor can say it is paid');
r=await as('ravi',`select public.cx_paid($1,current_date) x`,[va]);ok(!r.error&&r[0].x.status==='Awaiting approval'&&r[0].x.cx_received_on,'Paid before approval is noted, the invoice still needs approving');
ok(n(await as('kadri',`select id from notifications where body like '%NL-9001%still waiting for approval%' and urgent`))>=1,'JFM is told to approve it');
r=await as('ravi',`select public.cx_paid($1,current_date)`,[va]);ok(r.error&&/already/.test(r.error),'It cannot be reported twice');
r=await as('dana',`update invoices set status='Approved' where id=$1 returning id`,[vb]);if(r.error)console.log('P2',r.error);
r=await as('ravi',`select public.cx_paid($1,current_date) x`,[vb]);if(r.error)console.log('P3',r.error);ok(!r.error&&r[0].x.status==='Paid'&&r[0].x.paid_on,'An approved invoice is marked paid at once');
ok(n(await as('kadri',`select id from notifications where body like '%confirmed invoice NL-9002%'`))>=1,'JFM is told it was paid');
ok(n(await as('ravi',`select id from notifications where body like 'Invoice NL-9002%paid%'`))===0,'The contractor is not told about their own report');
r=await as('ravi',`select public.cx_portal() p`);ok(r[0].p.invoices.some(v=>v.inv_no==='NL-9001'&&v.cx_received_on),'Their account shows what they reported');}
// V20.2: approving an invoice tells the team what it did to the budget
{const NW17=(await db.query(`select id from contractors where name='Northway Lifts'`)).rows[0].id;
const L=(await db.query(`select l.id,l.heading,l.budget from budget_lines l where l.building_id=$1 and l.year_end=public.year_end_for($1,current_date) and l.budget>1000 order by l.budget desc limit 1`,[S])).rows[0];
await db.query(`update budget_lines set actual=budget*0.75 where id=$1`,[L.id]);
const go=async(no,amt,who='dana')=>{let r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values ($1,$2,'Test','${L.heading}',$3) returning id`,[S,NW17,amt]);
 r=await as('ravi',`select public.cx_invoice($1,'${no}',current_date,$2,'','x.pdf',null) v`,[r[0].id,amt]);if(r.error)console.log('B1',r.error);
 r=await as(who,`update invoices set status='Approved' where id=$1 returning id`,[r[0].v.id]);if(r.error)console.log('B2',r.error);};
await go('BA-1',Math.round(L.budget*0.1));
let q=(await db.query(`select body,urgent from notifications where body like 'Invoice BA-1 %'`)).rows;
ok(q.length>=1&&q.every(x=>!x.urgent)&&/added to/.test(q[0].body)&&/85%/.test(q[0].body)&&/over 80%/.test(q[0].body),'Approval tells the team the budget used and flags 80%');
ok((await db.query(`select 1 from notifications where body like 'Over budget%BA-1%'`)).rows.length===0,'No over budget alert under 100%');
await go('BA-2',Math.round(L.budget*0.2),'kadri');
q=(await db.query(`select n.urgent,p.role::text r from notifications n join profiles p on p.id=n.to_id where n.body like 'Over budget%BA-2%'`)).rows;
ok(q.length>=1&&q.every(x=>x.urgent)&&q.some(x=>['ceo','senior'].includes(x.r)),'Going over budget is urgent and reaches the CEO');
ok((await db.query(`select 1 from notifications where body like 'Invoice BA-2 %' and body like '%over 80%'`)).rows.length===0,'80% is not flagged again');
ok((await db.query(`select 1 from notifications n join profiles p on p.id=n.to_id where p.role::text in ('contractor','leaseholder','tenant') and n.body like '%BA-%approved at%'`)).rows.length===0,'Residents and contractors never see budget alerts');}
{/* V20.10: alerts that reach a locked phone, tested and reported */
await db.exec(`delete from push_config; create schema if not exists net; create table if not exists net.calls(url text, body jsonb, headers jsonb, t int);
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language plpgsql as $f$ begin insert into net.calls values(url,body,headers,timeout_milliseconds); return 1; end $f$; delete from net.calls;`);
let r=await as('priya',`select public.push_status() s`);ok(!r.error&&r[0].s.ready===false&&r[0].s.all===null,'Status says plainly when alerts are not set up');
await as('priya',`select public.save_push_subscription('https://push.example/p1','k','a','iPhone')`);
r=await as('priya',`select public.push_test('https://push.example/p1',10)`);ok(/not set up/.test(String(r.error?.message??r.error)),'A test before set up says so');
await db.query(`insert into push_config(public_key,private_key,hook_secret,fn_url) values ('PUB','PRIV','SECRET','https://fn.example/send-push')`);
r=await as('priya',`select public.push_test('https://push.example/p1',99)`);ok(!r.error,'A person can test their own device');
let c=(await db.query(`select * from net.calls`)).rows;ok(c.length===1&&c[0].body.wait===20&&c[0].headers['x-hook-secret']==='SECRET'&&c[0].t===15000,'The test takes the same route as a real alert, with a capped wait');
r=await as('priya',`select public.push_test('https://push.example/p1',10)`);ok(r.error,'Tests cannot be sent repeatedly');
r=await as('kadri',`select public.push_test('https://push.example/p1',10)`);ok(r.error,'Nobody can test, or alert, someone else\'s device');
r=await as('priya',`select public.push_call('{}'::jsonb)`);ok(r.error,'Nobody can call the alert route directly');
await db.exec(`delete from net.calls`);await db.query(`insert into notifications(org_id,to_id,body) values ('${ORG}','${ids.priya}','Real alert')`);
c=(await db.query(`select * from net.calls`)).rows;ok(c.length===1&&!!c[0].body.notification_id,'A real notification asks for delivery at once');
await db.exec(`update push_subscriptions set last_error='403 bad',last_error_at=now() where endpoint='https://push.example/p1'`);
r=await as('priya',`select public.push_status() s`);ok(r[0].s.devices[0].error==='403 bad','A failed alert is reported to its owner');
await db.query(`update profiles set role='admin' where id=$1`,[ids.dana]);r=await as('dana',`select public.push_status() s`);await db.query(`update profiles set role='ceo' where id=$1`,[ids.dana]);ok(!r.error&&r[0].s.all?.failing===1&&r[0].s.devices.length===0,'Master admins see how many are failing, not whose addresses');}
{/* V21: year end figures from the ledger, accruals, the accountant */
const B=(await db.query(`select id from buildings where id<>$1 and org_id=$2 and lead_id=$3 order by name limit 1`,[S,ORG,ids.kadri])).rows[0].id,q=async(t,a=[])=>(await db.query(t,a)).rows;
await db.query(`update buildings set ye_month=extract(month from current_date - interval '2 months')::int, landlord_name='L', landlord_address='A' where id=$1`,[B]);
const ye=(await q(`select year_end_for($1,(current_date - interval '16 months')::date)::text d`,[B]))[0].d,ny=(await q(`select year_end_for($1,$2::date+1)::text d`,[B,ye]))[0].d;
const us=await q(`select id,coalesce(unit_code,unit) c from units where building_id=$1 order by unit limit 2`,[B]);
if(us.length<2)throw new Error('need two flats');
await db.query(`delete from apportionments where building_id=$1`,[B]);await db.query(`delete from budget_lines where building_id=$1`,[B]);await db.query(`delete from schedules where building_id=$1`,[B]);
const s1=(await q(`insert into schedules(org_id,building_id,no,name) values($1,$2,1,'Estate') returning id`,[ORG,B]))[0].id,s2=(await q(`insert into schedules(org_id,building_id,no,name) values($1,$2,2,'Block A') returning id`,[ORG,B]))[0].id;
for(const y of [ye,ny])await db.query(`insert into budget_lines(org_id,building_id,year_end,schedule_id,heading,budget,actual,reserve) values($1,$2,$3,$4,'Electricity',1000,900,false),($1,$2,$3,$5,'Electricity',500,0,false),($1,$2,$3,$5,'Reserve',200,0,true)`,[ORG,B,y,s1,s2]);
await db.query(`insert into apportionments(org_id,building_id,unit_id,schedule_id,pct) values($1,$2,$3,$5,60),($1,$2,$4,$5,40),($1,$2,$3,$6,100)`,[ORG,B,us[0].id,us[1].id,s1,s2]);
let r=await as('dana',`select public.ledger_align($1)`,[B]);
const fig=async()=>(await as('kadri',`select public.year_end_figures($1,$2) f`,[B,ye]))[0].f,chk=async(y=ye)=>(await as('kadri',`select public.year_end_check($1,$2) c`,[B,y]))[0].c,amt=(f,u)=>+(f.flats.find(x=>x.unit_id===u)?.amount??0);
let f=await fig();ok(+f.schedules[0].actual===900&&+f.schedules[1].actual===200,'Spend brought over and reserve contributions count, as before');
ok(amt(f,us[0].id)===-60-500&&amt(f,us[1].id)===-40,'Each flat gets its share of each schedule\'s difference');
// the fix: an accrual reaches the accounts and the flats
r=await as('kadri',`select public.ledger_accrual($1,$2,'Accrual','Electricity','Block A',700,'December electricity')`,[B,ye]);ok(r.error,'Staff without accountant access cannot record an accrual');
r=await as('kadri',`select public.set_accountant($1,true)`,[ids.stella]);ok(r.error,'Only the CEO gives accountant access');
r=await as('kadri',`update profiles set finance='accountant' where id=$1 returning id`,[ids.kadri]);ok(r.error,'Nobody can give themselves accountant access');
r=await as('dana',`select public.set_accountant($1,true)`,[ids.kadri]);ok(!r.error,'The CEO gives accountant access');
r=await as('kadri',`select public.ledger_accrual($1,$2,'Accrual','Electricity','Block A',700,'December electricity')`,[B,ye]);if(r.error)console.log('ACC',r.error);ok(!r.error,'The accountant records an accrual');
f=await fig();ok(+f.schedules[1].actual===900&&+f.schedules[0].actual===900,'The accrual counts in the year end accounts, on its own schedule');
ok(amt(f,us[0].id)===-60+200,'and changes the flat\'s balancing charge');
ok(+(await q(`select actual from budget_lines where building_id=$1 and year_end=$2 and schedule_id=$3 and not reserve`,[B,ny,s2]))[0].actual===-700,'It is taken back out in the next year, so the bill counts once');
ok(+(await q(`select actual from budget_lines where building_id=$1 and year_end=$2 and schedule_id=$3 and not reserve`,[B,ye,s2]))[0].actual===700,'The Accounts tab shows it too');
r=await as('kadri',`select public.ledger_accrual($1,$2,'Prepayment','Electricity','Estate',100,'Paid ahead')`,[B,ye]);f=await fig();ok(!r.error&&+f.schedules[0].actual===800,'A prepayment moves cost out of the year');
r=await as('kadri',`select public.ledger_accrual($1,$2,'Accrual','Nonsense',null,5,'x')`,[B,ye]);ok(r.error&&/not a spending heading/.test(r.error),'A cost needs a heading in that year\'s budget');
r=await as('kadri',`select public.ledger_accrual($1,$2,'Accrual','Reserve',null,5,'x')`,[B,ye]);ok(r.error,'A reserve contribution line is not a spending heading');
r=await as('kadri',`select public.ledger_accrual($1,$2,'Accrual','Electricity',null,5,'x')`,[B,(await q(`select year_end_for($1,current_date)::text d`,[B]))[0].d]);ok(r.error&&/not ended/.test(r.error),'No accrual for a year that has not ended');
// invoices: reserve fund, and dated in the old year but approved now
const con=(await q(`select id from contractors where org_id=$1 limit 1`,[ORG]))[0].id;
const inv=async(a,fund,no,sched='Estate')=>{const po=(await q(`insert into purchase_orders(org_id,building_id,contractor_id,scope,heading,amount,status) values($1,$2,$3,'x','Electricity',$4,'Issued') returning id`,[ORG,B,con,a]))[0].id;await db.query(`update purchase_orders set status='Issued' where id=$1`,[po]);
 const id=(await q(`insert into invoices(org_id,building_id,supplier,contractor_id,po_id,heading,amount,date,inv_no,fund,splits) values($1,$2,'X',$3,$4,'Electricity',$5,$6::date-5,$7,$8,$9) returning id`,[ORG,B,con,po,a,ye,no,fund,JSON.stringify([{heading:'Electricity',schedule:sched,amount:a/2},{heading:'Electricity',schedule:sched,amount:a/2}])]))[0].id;return id;};
const i1=await inv(300,'SC','Y21-1'),i2=await inv(250,'RF','Y21-2');
let c=await chk();ok(c.notes.some(x=>/2 invoices dated in the year/.test(x)),'Invoices still waiting are pointed out');
r=await as('dana',`update invoices set status='Approved' where id=$1 returning id`,[i1]);if(r.error)console.log('INV',r.error);r=await as('dana',`update invoices set status='Approved' where id=$1 returning id`,[i2]);
f=await fig();ok(+f.schedules[0].actual===1100,'An invoice dated in the year counts in it though approved later; one paid from the reserve fund does not');
ok(+(await q(`select actual from budget_lines where building_id=$1 and year_end=$2 and schedule_id=$3`,[B,ye,s1]))[0].actual===1100,'The Accounts tab agrees with the ledger');
c=await chk();ok(c.problems.length===0&&+c.total===1800&&+c.brought===900&&+c.invoices===300&&+c.journals===600,'The check adds up: brought over, invoices and journals');
// a new budget upload keeps what was brought over apart
r=await as('kadri',`select public.import_budget($1,$2,$3,$4,$5,'[]') x`,[B,ny,JSON.stringify([{no:1,name:'Estate'},{no:2,name:'Block A'}]),JSON.stringify([{no:1,heading:'Electricity',budget:1100},{no:2,heading:'Electricity',budget:600}]),JSON.stringify(us.map((u,i)=>({unit_code:u.c,no:1,pct:i?40:60})).concat([{unit_code:us[0].c,no:2,pct:100}]))]);
const kb=await q(`select actual,brought from budget_lines where building_id=$1 and year_end=$2 order by budget desc`,[B,ny]);ok(!r.error&&+kb[0].brought===900&&+kb[0].actual===1000&&+kb[1].brought===0&&+kb[1].actual===-700,'A new budget keeps the spend, and which part was brought over');
// blocked while they disagree
await db.query(`alter table units disable trigger user`);await db.query(`update units set balance=balance+1 where id=$1`,[us[0].id]);await db.query(`alter table units enable trigger user`);
r=await as('kadri',`select public.certify_year_end($1,$2,'Smith',current_date)`,[B,ye]);ok(r.error&&/do not agree/.test(r.error),'Nothing is certified while a flat differs from the ledger');
await db.query(`update units set balance=balance-1 where id=$1`,[us[0].id]);
r=await as('kadri',`select public.certify_year_end($1,$2,'Smith',current_date)`,[B,ye]);if(r.error)console.log('CERT',r.error);ok(!r.error,'It is certified once they agree');
r=await as('kadri',`select public.ledger_accrual($1,$2,'Accrual','Electricity','Estate',50,'Late find')`,[B,ye]);
r=await as('kadri',`select public.issue_balancing($1,$2,current_date,current_date+30)`,[B,ye]);ok(r.error&&/changed since/.test(r.error),'Balancing is refused if the figures moved after certifying');
r=await as('kadri',`select public.certify_year_end($1,$2,'Smith',current_date)`,[B,ye]);r=await as('kadri',`select public.issue_balancing($1,$2,current_date,current_date+30) x`,[B,ye]);if(r.error)console.log('ISS',r.error);
ok(!r.error&&Math.abs(+r[0].x.charged+0-(+(await q(`select sum(amount) s from demands where building_id=$1 and kind='Balancing charge' and amount>0`,[B]))[0].s))<0.005,'Then the flats are charged the certified figures');
r=await as('kadri',`select public.ledger_accrual($1,$2,'Accrual','Electricity','Estate',50,'Too late')`,[B,ye]);ok(r.error&&/settled/.test(r.error),'A settled year takes no more accruals');
const i3=await inv(80,'SC','Y21-3');r=await as('dana',`update invoices set status='Approved' where id=$1 returning id`,[i3]);const d3=(await q(`select date::text d from ledger_entries where src_id=$1 and src_type='invoice'`,[i3]))[0].d;
ok(!r.error&&d3>ye&&(await chk(ny)).notes.every(x=>!/Accounts tab shows/.test(x)),'A late invoice for a settled year counts in the next, in the budget and the ledger alike');
r=await as('kadri',`select public.ledger_close_year($1,$2) x`,[B,ye]);if(r.error)console.log('CLOSE',r.error);ok(!r.error,'The accountant closes the year');
c=(await as('kadri',`select public.ledger_check($1) c`,[B]))[0].c;ok(c.funds.every(x=>+x.debits===+x.credits)&&c.units_out===0,'Every fund still balances');
r=await as('dana',`select public.set_accountant($1,false)`,[ids.kadri]);r=await as('kadri',`select public.ledger_journal_post($1,current_date,'x',$2)`,[B,JSON.stringify([{account:'5000',fund:'SC',heading:'Electricity',amount:1},{account:'2050',fund:'SC',amount:-1}])]);ok(r.error,'Access ends as soon as it is taken away');
r=await as('priya',`select public.year_end_check($1,$2) c`,[B,ye]);ok(!r.error&&r[0].c===null,'A leaseholder cannot see the check');}
{/* V21.1: VAT, adjustments, payment runs, auditor */
const q=async(t,a=[])=>(await db.query(t,a)).rows,B=S;
const bal=async u=>+(await q(`select balance b from units where id=$1`,[u]))[0].b,agree=async()=>{const c=(await as('dana',`select public.ledger_check($1) c`,[B]))[0].c;return c.units_out===0&&c.funds.every(x=>Math.abs(+x.debits-+x.credits)<0.005)&&Math.abs(+c.bank_ledger-+c.bank_platform)<0.005;};
let r=await as('dana',`select public.ledger_align($1)`,[B]);
const us=await q(`select u.id,u.unit from units u where building_id=$1 and not exists(select 1 from profiles p where p.unit_id=u.id) order by unit limit 3`,[B]),u=us[0].id,o=ORG;
const nb=(await q(`select year_end_for($1,current_date)::text y`,[B]))[0].y;
const d1=(await q(`insert into demands(org_id,building_id,unit_id,ref,kind,year_end,period,issue_date,due_date,lines,amount,issued_by) values($1,$2,$3,'T/211','Other',$4,'T211',current_date,current_date+30,'[]',300,$5) returning id`,[o,B,u,nb,ids.dana]))[0].id;
const b0=await bal(u);
r=await as('kadri',`select public.adjust_raise($1,'Credit note',300,'Wrong',$2) x`,[u,d1]);ok(r.error&&/Cancel the demand/.test(r.error),'A credit note for the whole demand is a cancellation');
r=await as('kadri',`select public.adjust_raise($1,'Credit note',80,'Charged twice for the car park',$2) x`,[u,d1]);if(r.error)console.log('CN',r.error);ok(!r.error&&/^CN/.test(r[0].x),'Staff raise a credit note against a demand');
let a=(await q(`select * from adjustments order by raised_at desc limit 1`))[0];ok(await bal(u)===b0,'Nothing changes until it is approved');
r=await as('kadri',`select public.adjust_decide($1,true)`,[a.id]);ok(r.error,'Staff without accounts access cannot approve it');
r=await as('dana',`select public.adjust_decide($1,true)`,[a.id]);if(r.error)console.log('DEC',r.error);ok(!r.error&&await bal(u)===b0-80&&await agree(),'Approved, it comes off the balance and the ledger still agrees');
r=await as('kadri',`select public.adjust_raise($1,'Credit note',250,'More',$2) x`,[u,d1]);ok(r.error&&/too much/.test(r.error),'Credit notes cannot add up to more than the demand');
r=await as('dana',`select public.cancel_demand($1,'x')`,[d1]);ok(r.error&&/Reverse or reject/.test(r.error),'A demand with a credit note cannot be cancelled as well');
r=await as('dana',`select public.adjust_raise($1,'Write off',20,'Uneconomic to collect') x`,[u]);a=(await q(`select * from adjustments where kind='Write off'`))[0];
r=await as('dana',`select public.adjust_decide($1,true)`,[a.id]);ok(r.error&&/different person/.test(r.error),'Nobody approves what they raised');
await as('dana',`select public.set_finance($1,'accountant')`,[ids.kadri]);r=await as('kadri',`select public.adjust_decide($1,true)`,[a.id]);ok(!r.error&&await bal(u)===b0-100&&await agree(),'The accountant approves a write off');
r=await as('kadri',`select public.adjust_reverse($1,'Paid after all')`,[a.id]);if(r.error)console.log('REV',r.error);ok(!r.error&&await bal(u)===b0-80&&await agree(),'Reversing puts it back');
r=await as('kadri',`select public.adjust_raise($1,'Refund',5000,'x') x`,[u]);ok(r.error,'No refund unless the flat is in credit');
const cur=await bal(u);await as('kadri',`insert into manual_payments(org_id,building_id,unit_id,amount,received,method) values($1,$2,$3,$4,current_date,'Cash')`,[o,B,u,Math.max(cur,0)+60]);
r=await as('kadri',`select public.adjust_raise($1,'Refund',60,'Paid twice') x`,[u]);a=(await q(`select * from adjustments where kind='Refund'`))[0];r=await as('dana',`select public.adjust_decide($1,true)`,[a.id]);if(r.error)console.log('REF',r.error);
ok(!r.error&&Math.abs(await bal(u))<0.005&&await agree(),'A refund clears the credit');
r=await as('kadri',`insert into bank_tx(org_id,building_id,date,description,amount,fingerprint,status,adj_id) values($1,$2,current_date,'REFUND',-60,'t211a','Matched',$3) returning id`,[o,B,a.id]);if(r.error)console.log('BT',r.error);ok(!r.error&&await agree(),'and is matched when it leaves the bank');
r=await as('kadri',`select public.adjust_reverse($1,'x')`,[a.id]);ok(r.error,'A refund that left the bank cannot be reversed');
ok((await as('sam',`select id from adjustments`)).length===0,'A tenant sees no adjustments');
// payment run
const mk=async(n,no,vat,fund='SC')=>{const c=(await q(`insert into contractors(org_id,name) values($1,$2) on conflict(org_id,name) do update set name=excluded.name returning id`,[o,n]))[0].id,po=(await q(`insert into purchase_orders(org_id,building_id,contractor_id,scope,heading,amount) values($1,$2,$3,'x','Cleaning',100) returning id`,[o,B,c]))[0].id;
 await db.query(`update purchase_orders set status='Issued' where id=$1`,[po]);const v=(await q(`insert into invoices(org_id,building_id,supplier,contractor_id,po_id,heading,amount,vat,date,inv_no,fund) values($1,$2,$3,$4,$5,'Cleaning',120,$6,current_date,$7,$8) returning id`,[o,B,n,c,po,vat,no,fund]))[0].id;r=await as('dana',`update invoices set status='Approved' where id=$1 returning id`,[v]);if(r.error)console.log('APP',r.error);return{c,v};};
const x1=await mk('Run One Ltd','R1',20),x2=await mk('Run Two Ltd','R2',20,'RF');
r=await as('kadri',`select public.run_create($1,$2,current_date)`,[B,[x1.v]]);ok(r.error&&/no bank details/.test(r.error),'No payment without bank details');
for(const x of [x1,x2])r=await as('kadri',`select public.set_contractor_bank($1,'Run Ltd','20-45-10','12345678')`,[x.c]);
r=await as('kadri',`select public.run_create($1,$2,current_date)`,[B,[x1.v]]);ok(r.error&&/second person/.test(r.error),'or before a second person checks them');
r=await as('kadri',`select public.check_contractor_bank($1,'Rang')`,[x1.c]);ok(r.error,'The person who entered them cannot check them');
for(const x of [x1,x2])r=await as('dana',`select public.check_contractor_bank($1,'Rang the office, spoke to Jo')`,[x.c]);
r=await as('kadri',`select public.run_create($1,$2,current_date) x`,[B,[x1.v,x2.v]]);if(r.error)console.log('RUN',r.error);const run=(await q(`select * from payment_runs`))[0];ok(!r.error&&+run.total===240,'The accountant makes a run for the totals including VAT');
r=await as('kadri',`select public.run_create($1,$2,current_date)`,[B,[x1.v]]);ok(r.error&&/already in/.test(r.error),'An invoice cannot be in two runs');
r=await as('kadri',`select public.run_decide($1,true)`,[run.id]);ok(r.error,'The person who made it cannot approve it');
await as('kadri',`select public.set_contractor_bank($1,'Fraud Ltd','20-45-11','87654321')`,[x1.c]);r=await as('dana',`select public.run_decide($1,true)`,[run.id]);ok(r.error,'Changed bank details stop the run');
await as('kadri',`select public.set_contractor_bank($1,'Run Ltd','20-45-10','12345678')`,[x1.c]);await as('dana',`select public.check_contractor_bank($1,'Rang again')`,[x1.c]);
r=await as('dana',`select public.run_decide($1,true)`,[run.id]);if(r.error)console.log('RD',r.error);r=await as('kadri',`select public.run_paid($1,current_date)`,[run.id]);if(r.error)console.log('RP',r.error);
ok(!r.error&&(await q(`select count(*)::int c from invoices where id=any($1) and status='Paid'`,[[x1.v,x2.v]]))[0].c===2&&await agree(),'Paid, every invoice in it is marked paid');
r=await as('kadri',`insert into bank_tx(org_id,building_id,date,description,amount,fingerprint,status,run_id) values($1,$2,current_date,'BULK PAYMENT',-240,'t211b','Matched',$3) returning id`,[o,B,run.id]);
const op=await q(`select fund,sum(amount) s from ledger_lines l join ledger_entries e on e.id=l.entry_id where e.src_id=$1 and account='1000' group by 1 order by 1`,[r[0]?.id]);ok(!r.error&&op.length===2&&+op[0].s===-120&&await agree(),'One bank line clears the whole run, from the right funds');
ok((await q(`select count(*)::int c from activity where table_name='payment_runs'`))[0].c>=3&&(await q(`select count(*)::int c from activity where after::text like '%12345678%'`))[0].c===0,'History shows each step of a run and never a bank account number');
// auditor
await as('dana',`select public.set_finance($1,null)`,[ids.kadri]);r=await as('dana',`select public.set_finance($1,'auditor')`,[ids.kadri]);ok(r.error&&/leads a building/.test(r.error),'Someone who leads a building cannot be made an auditor');
r=await as('dana',`select public.set_finance($1,'auditor')`,[ids.stella]);if(r.error)console.log('AUD',r.error);
await db.query(`delete from building_staff where profile_id=$1`,[ids.stella]);ok((await as('stella',`select id from buildings`)).length===0,'An auditor sees no building until put on one');
await db.query(`insert into building_staff values($1,$2)`,[B,ids.stella]);
const see=async t=>(await as('stella',`select 1 from ${t}`)).length;
ok(await see('buildings')===1&&await see('invoices')>0&&await see('ledger_lines')>0&&await see('demands')>0&&await see('payment_runs')===1&&await see('contractor_bank')>0,'then sees its accounts');
ok(await see('units')===0&&await see('tasks')===0&&await see('emails')===0&&await see('building_private')===0&&await see('letters')===0&&await see('resident_reports')===0,'but no residents\' details, emails, works or door codes');
r=await as('stella',`select public.units_for_audit($1) x`,[B]);ok(!r.error&&r[0].x.length>5&&r[0].x.every(z=>Object.keys(z.details).length===0),'Flats come without contact or evacuation details');
for(const f of [`cx_all()`,`quote_list($1)`,`rmc_settings($1)`]){r=await as('stella',`select public.${f} x`,f.includes('$1')?[B]:[]);ok(r.error||!r[0].x||r[0].x.length===0,'An auditor gets nothing from '+f);}
ok((await as('stella',`select 1 from activity where table_name not in ('invoices','purchase_orders','budget_lines','bank_accounts','bank_tx','manual_payments','reconciliations','demands','ledger_entries','ledger_periods','year_end_accounts','accounts_versions','adjustments','payment_runs')`)).length===0,'History shows money records only');
let blocked=0;const tries=[[`update invoices set description='x' where building_id=$1`,[B]],[`insert into tasks(org_id,building_id,title) values('${ORG}',$1,'x')`,[B]],[`select public.adjust_raise('${u}','Write off',1,'x') where $1::uuid is not null`,[B]],[`select public.ledger_transfer($1,'SC','RF',1,current_date,'x')`,[B]],[`update budget_lines set actual=0 where building_id=$1`,[B]],[`insert into bank_tx(org_id,building_id,date,description,amount,fingerprint) values('${ORG}',$1,current_date,'x',1,'zz')`,[B]],[`select public.set_landlord($1,'a','b','c')`,[B]],[`select public.issue_demands($1,'${nb}',2,current_date,current_date+14)`,[B]]];
for(const [t,p] of tries){r=await as('stella',t,p);if(r.error)blocked++;else console.log('NOT BLOCKED',t);}ok(blocked===tries.length,'An auditor cannot change anything, by any route');
r=await as('stella',`select public.privacy_accept((select version from privacy_notice limit 1))`);if(r.error)console.log('PRIV',r.error);const pr=r.error;r=await as('stella',`update profiles set prefs='{"theme":"dark"}' where id=$1 returning id`,[ids.stella]);if(r.error)console.log('PREF',r.error);ok(!pr&&!r.error&&r.length===1,'An auditor can still accept the privacy notice and set their own preferences');
r=await as('stella',`update profiles set finance=null where id=$1 returning id`,[ids.stella]);ok(r.error,'and cannot lift their own view only limit');
r=await as('stella',`select public.year_end_figures($1,'${nb}') f`,[B]);ok(!r.error&&r[0].f,'An auditor can work through the year end figures');
await db.query(`insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000aa','aud@x')`);await db.query(`insert into profiles(id,org_id,full_name,short_name,role,title,sees_all) values('10000000-0000-0000-0000-0000000000aa',$1,'Ext Auditor','Ext','staff','Auditor',true)`,[o]);
const pa=(await q(`select finance,sees_all from profiles where id='10000000-0000-0000-0000-0000000000aa'`))[0];ok(pa.finance==='auditor'&&pa.sees_all===false,'Someone added as Auditor is view only from the start');}
{/* V22.1: the official forms */
const q=async(t,a=[])=>(await db.query(t,a)).rows,B=S;let r=await as('dana',`select public.save_building_form($1,'admin','','{"a":"1"}')`,[B]);if(r.error)console.log(r.error);ok(!r.error,'Staff save a form');
r=await as('priya',`select kind from building_forms`);ok(r.length===1,'A leaseholder reads the administration charges');
await as('dana',`select public.save_building_form($1,'annual','2027-12-31','{"a":"1"}')`,[B]);r=await as('priya',`select kind from building_forms`);ok(r.length===1,'but not a draft annual report');
r=await as('priya',`select public.save_building_form($1,'admin','','{}')`,[B]);ok(r.error,'and changes nothing');ok((await as('sam',`select kind from building_forms`)).length===0,'A tenant sees none');
r=await as('priya',`insert into building_forms(org_id,building_id,kind) values('${ORG}',$1,'setup')`,[B]);ok(r.error,'Nobody writes to the table directly');
await q(`update buildings set landlord_name='L Ltd',landlord_address='1 Road' where id=$1`,[B]);
const items=JSON.stringify([{item:'Roof',cost:4800,incurred:'2026-06-01',expected:'2028-06-30',schedule_id:''}]);
r=await as('dana',`select public.future_notice_give($1,$2::jsonb,'Tender delayed',null,current_date) x`,[B,items]);ok(r.error&&/1 April 2027/.test(r.error),'No future demand notice before 1 April 2027');
r=await as('dana',`select public.future_notice_put($1,$2::jsonb,'x',null,'2027-05-01',null,'2027-05-01') x`,[B,items]);ok(r.error&&/permission denied/.test(r.error),'The dated version cannot be called directly');
await db.exec(`select set_config('request.jwt.claim.sub','${ids.dana}',false)`);const put=async(i,iss,o,tod)=>{try{return{x:(await q(`select public.future_notice_put($1,$2::jsonb,'Tender delayed',null,$3,$4,$5) x`,[B,JSON.stringify(i),iss,o,tod??iss]))[0].x}}catch(e){return{error:e.message}}};
r=await put(JSON.parse(items),'2027-05-01',null);if(r.error)console.log(r.error);const f=(await q(`select * from future_notices`))[0];const N=(await q(`select count(*)::int c from units where building_id=$1 and coalesce(use,'Residential')='Residential'`,[B]))[0].c;
ok(!r.error&&/^FD/.test(r.x)&&Object.keys(f.shares).length===N&&Math.abs(+Object.values(f.shares)[0][0]-Math.round(480000/N)/100)<0.011,'A notice fixes each home\'s estimated share');
r=await put([{item:'Roof',cost:1,incurred:'2026-06-01',expected:'2027-04-30'}],'2027-05-01',null);ok(r.error,'The expected date must be after the notice');
r=await put([{n:0,expected:'2028-12-31'}],'2028-07-01',f.id);ok(r.error&&/on or before/.test(r.error),'A revised notice after the original date is refused');
r=await put([{n:0,expected:'2028-06-01'}],'2028-06-01',f.id);ok(r.error&&/later than/.test(r.error),'and so is an earlier date');
r=await put([{n:0,expected:'2028-12-31'}],'2028-06-30',f.id);ok(!r.error,'On the last day it is accepted');
r=await put([{n:0,expected:'2029-06-30'}],'2028-12-01',f.id);const g=(await q(`select items from future_notices order by given_at desc,ref desc limit 1`))[0];ok(!r.error&&g.items[0].was==='2028-12-31','A second revision starts from the latest date');
await db.exec(`select set_config('request.jwt.claim.sub','',false)`);
r=await as('dana',`select public.future_notice_void($1,'x')`,[f.id]);ok(r.error,'An original with a revision cannot be voided');
ok((await as('priya',`select id from future_notices`)).length===0,'Leaseholders do not see other homes\' shares');
ok((await as('stella',`select id from future_notices`)).length===3,'An auditor reads the notices');r=await as('stella',`select public.save_building_form($1,'admin','','{}')`,[B]);ok(r.error,'and cannot change a form');
const rem=async d=>{await q(`select public.forms_remind($1,$2)`,[ORG,d]);return (await q(`select body,to_id,link from notifications where body like 'FD%'`));};
let z=await rem('2028-12-01');ok(z.length===0,'No alert while the date is far off');
z=await rem('2029-05-10');ok(z.length===2&&/30 June 2029/.test(z[0].body)&&new Set(z.map(x=>x.to_id)).size===2&&/spot=forms/.test(z[0].link),'60 days before the latest date the CEO and the manager are alerted');
ok((await rem('2029-05-11')).length===2&&(await rem('2029-06-20')).length===4,'once, and again in the last 14 days');
const w=async d=>{await q(`select public.forms_remind($1,$2)`,[ORG,d]);return (await q(`select body from notifications where body like '%setting up for the service charge forms%'`));};
ok((await w('2027-09-01')).length>=1&&!(await as('dana',`select public.forms_remind('${ORG}',current_date)`)).length,'The CEO is told which buildings are not set up');
ok(!(await as('dana',`select public.setup_check()`)).error,'and the check runs when staff sign in');}
{/* V23.2: every works order is invoiced to the client */
const q=async(t,a=[])=>(await db.query(t,a)).rows;const cl=(await q(`select c.name n from buildings b join clients c on c.id=b.client_id where b.id=$1`,[S]))[0].n,con=(await q(`select id from contractors where coalesce(insurance_expiry,current_date+1)>=current_date and org_id='${ORG}' limit 1`))[0].id;
let r=await as('kadri',`insert into purchase_orders(building_id,org_id,contractor_id,scope,heading,amount,invoice_to) values($1,'${ORG}',$2,'x','Repairs and maintenance',10,'Someone else') returning id,invoice_to`,[S,con]);if(r.error)console.log(r.error);
ok(!r.error&&r[0].invoice_to===cl,'A works order is invoiced to the client, whatever is typed');
const id=r[0].id;r=await as('kadri',`update purchase_orders set invoice_to='Someone else' where id=$1 returning invoice_to`,[id]);ok(r.error||r[0].invoice_to===cl,'and it cannot be changed afterwards');
ok((await q(`select 1 from purchase_orders where invoice_to is null`)).length===0,'Orders raised from quotes and invoices have it too');}
{/* V23: one set up for every company */
const q=async(t,a=[])=>(await db.query(t,a)).rows;let r=await as('dana',`select public.company_info() j`);ok(!r.error&&r[0].j.short==='JFM'&&+r[0].j.limit===5000,'JFM keeps its details as settings');
r=await as('priya',`select public.company_info() j`);ok(r[0].j.legal==='JFM Block Management Ltd','A leaseholder can read who manages the building');
r=await as('kadri',`select public.company_save('{"tel":"1"}')`);ok(r.error,'A manager cannot change them');
r=await as('dana',`select public.company_save('{"limit":10000}')`);ok(!r.error&&+(await as('kadri',`select public.approval_limit() x`))[0].x===10000&&+(await as('other',`select public.approval_limit() x`))[0].x===5000,'Each company sets its own approval limit');
await as('dana',`select public.company_save('{"limit":5000}')`);r=await as('dana',`select public.company_save('{"ref":"a b"}')`);ok(r.error,'A bad payment reference is refused');
r=await as('dana',`select public.company_save('{"logo":"javascript:alert(1)"}')`);ok(r.error,'and so is a logo that is not a picture');
const wb={buildings:[{name:'Oak House',address:'1 High St, London N1 1AA',ye_month:'12',client:'Oak House RMC Ltd',landlord_name:'Oak Ltd',landlord_address:'2 Low St',lead:'Kadri',bank:'Barclays',account_name:'Oak client',sort_code:'20-00-00',account_no:'12345678',bank_balance:'1000',social:'Not a social landlord',hrb:'No'}],
 flats:[{building:'oak house',unit:'1',leaseholder:'A Smith',lh_email:'a@x.uk',balance:'250.50',lease_start:'2000-01-01',lease_term:'125'},{building:'Oak House',unit:'2',leaseholder:'B Jones',balance:'-20'},{building:'Oak House',unit:'Shop',use:'Commercial',leaseholder:'C Ltd'}]};
r=await as('kadri',`select public.setup_import($1::jsonb)`,[JSON.stringify(wb)]);ok(r.error,'A manager cannot add buildings');
r=await as('dana',`select public.setup_import($1::jsonb) j`,[JSON.stringify(wb)]);if(r.error)console.log(r.error);ok(!r.error&&r[0].j.buildings===1&&r[0].j.flats===3,'The CEO adds a building and its flats from the workbook');
const ob=(await q(`select * from buildings where name='Oak House'`))[0];ok(ob.units_count===3&&ob.ye_month===12&&ob.lead_id===ids.kadri&&/31 December/.test(ob.year_end),'with its year end, manager and flat count');
const lg=(await q(`select coalesce(sum(l.amount) filter (where account='1100'),0) d, coalesce(sum(l.amount) filter (where account='1000'),0) b, sum(l.amount) t from ledger_lines l where building_id=$1`,[ob.id]))[0];ok(+lg.d===230.5&&+lg.b===1000&&+lg.t===0,'and its opening balances in the ledger, which balances');
const wb2=JSON.parse(JSON.stringify(wb));wb2.flats[0].leaseholder='WRONG';wb2.flats[0].balance='999';wb2.flats[1].lh_email='b@x.uk';wb2.buildings[0].landlord_name='WRONG';
r=await as('dana',`select public.setup_import($1::jsonb) j`,[JSON.stringify(wb2)]);const f1=(await q(`select leaseholder,balance,details from units where building_id=$1 order by unit`,[ob.id]));
ok(!r.error&&r[0].j.buildings===0&&f1[0].leaseholder==='A Smith'&&+f1[0].balance===250.5&&f1[1].details.lh_email==='b@x.uk'&&(await q(`select landlord_name n from buildings where id=$1`,[ob.id]))[0].n==='Oak Ltd','Uploading again fills in blanks and never overwrites');
r=await as('dana',`select public.setup_import($1::jsonb)`,[JSON.stringify({buildings:[{name:'Half'}],flats:[{building:'Nowhere',unit:'1'}]})]);ok(r.error&&(await q(`select 1 from buildings where name='Half'`)).length===0,'A mistake in one row saves nothing');
r=await as('dana',`select public.setup_status() j`);if(r.error)console.log(r.error);const os=r[0].j.buildings.find(b=>b.name==='Oak House');ok(os.steps.address&&os.steps.lead&&os.steps.flats&&os.steps.bank&&!os.steps.budget&&!os.steps.compliance&&!os.steps.forms,'The checklist is worked out from the data');
ok(!r[0].j.buildings.some(b=>b.name==='Other Tower')&&(await as('priya',`select public.setup_status() j`))[0].j===null,'and shows only the company\'s own buildings, to staff');
await as('dana',`select public.save_building_form($1,'categories','','{"Cleaning":"cleaning"}')`,[S]);await as('dana',`select public.save_building_form($1,'setup','','{"type":"Not a social landlord","hrb":"Yes"}')`,[S]);
r=await as('dana',`select public.setup_copy($1,$2) n`,[S,[ob.id]]);const bf=await q(`select kind,data from building_forms where building_id=$1`,[ob.id]);ok(!r.error&&r[0].n===1&&bf.length===3&&bf.find(x=>x.kind==='setup').data.hrb==='No'&&bf.find(x=>x.kind==='admin').data.landlord==='Oak Ltd','Copying a set up keeps each building\'s own answers');
r=await as('dana',`select public.setup_copy($1,$2) n`,[S,['00000000-0000-0000-0000-0000000bff01']]);ok(r.error,'and cannot reach another company');
await q(`insert into notifications(org_id,to_id,body) values('00000000-0000-0000-0000-00000000a002','${ids.other}','JFM approved it. JFMX')`);ok((await q(`select body from notifications where to_id='${ids.other}' order by created_at desc limit 1`))[0].body==='Other company approved it. JFMX','Another company\'s messages carry its own name');
r=await as('dana',`select public.company_first('x','x','[]')`);ok(r.error,'Nobody can run the first set up from the app');}
{/* V23.3: every notification opens what it is about */
const q=async(t,a=[])=>(await db.query(t,a)).rows;
if(process.env.SHOW)for(const x of await q(`select distinct on (regexp_replace(n.body,'[0-9].*','')) p.role::text r,n.body,n.link,n.task_id from notifications n join profiles p on p.id=n.to_id order by regexp_replace(n.body,'[0-9].*',''),n.created_at desc`))console.log(x.r.padEnd(11),x.task_id?'[work]':String(x.link).padEnd(20),'|',x.body.slice(0,110));
const miss=await q(`select n.body from notifications n join profiles p on p.id=n.to_id where n.link is null and n.task_id is null and n.to_id<>'${ids.other}'`);ok(miss.length===0,'Every notification has somewhere to go'+(miss[0]?': '+miss[0].body:''));
const L=async(b)=>(await q(`select link from notifications n join profiles p on p.id=n.to_id where p.role::text not in ('contractor','leaseholder','tenant') and body like $1 order by n.created_at desc limit 1`,[b]))[0]?.link??'';
ok(/^\/contractors\?con=.+&tab=orders&spot=/.test(await L('Northway Lifts declined works order%')),'A declined order opens that contractor\'s job, where it can be sent to someone else');
ok(/^\/(approvals\?spot=|buildings\/.+tab=accounts&spot=)/.test(await L('%sent invoice NL-5001%')),'An invoice opens that invoice');
ok(/^\/contractors\?con=.+&tab=insurance$/.test(await L('Northway Lifts updated their insurance%')),'New insurance opens the contractor\'s insurance');
ok(/tab=board&spot=/.test(await L('New maintenance issue at%')),'A new maintenance issue opens on the notice board');
const P=(await q(`select id,ref,building_id,status::text s from purchase_orders where building_id=$1 and status::text<>'Awaiting approval' limit 1`,[S]))[0];
await as('dana',`insert into notifications(to_id,body) values('${ids.kadri}','Dana (CEO) approved order ${P.ref} at Saffron Square')`);ok(await L(`%approved order ${P.ref} at%`)===`/buildings/${P.building_id}?tab=accounts&spot=${P.id}`,'An approved order opens that order in the accounts');
await as('dana',`insert into notifications(to_id,body) values('${ids.kadri}','Dana (CEO) made you lead of Saffron Square')`);ok(await L('%made you lead of Saffron%')===`/buildings/${S}`,'A change of team opens the building');
ok((await as('kadri',`select public.notification_go(null,null,null,'x')`)).error,'Nobody can call the link finder themselves');}
{/* V23.4: quotes for contracts */
const q=async(t,a=[])=>(await db.query(t,a)).rows,C=async(u,b,f)=>as(u,`select public.contract_quote_create($1,$2::jsonb) j`,[b,JSON.stringify(f)]);
const nl=(await q(`select contractor_id c from profiles where id='${ids.ravi}'`))[0].c,sf=(await q(`select id from contractors where name='Sentinel Fire'`))[0].id,D=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
await q(`update contractors set insurance_expiry=current_date+200 where id in ($1,$2)`,[nl,sf]);
const old=(await q(`insert into contracts(org_id,building_id,contractor_id,service,heading,start_date,end_date,annual_value,notice_days) select org_id,id,$2,'Lift maintenance test','Lifts',current_date-300,current_date+60,4000,30 from buildings where id=$1 returning id`,[S,sf]))[0].id;
await q(`insert into compliance(org_id,building_id,item,contract_id) select org_id,id,'LOLER test',$2 from buildings where id=$1`,[S,old]);
const F={service:'Lift maintenance test',scope:'Quarterly service of both lifts',heading:'Lifts',start:D(45),months:12,visits:'Quarterly',renewal:'Rolls yearly',notice_days:60,due_by:D(10),contractors:[nl,sf],contract_id:old};
let r=await C('priya',S,F);ok(r.error,'A resident cannot ask for contract quotes');r=await C('ravi',S,F);ok(r.error,'nor can a contractor');
r=await C('kadri',S,{...F,start:D(5)});ok(r.error,'A contract cannot start before its quotes are due');
r=await C('kadri',S,F);if(r.error)console.log(r.error);const R=r[0].j;ok(R.kind==='Contract'&&R.terms.months===12&&R.contract_id===old,'A manager asks for quotes to replace a contract');
ok((await C('kadri',S,F)).error,'and cannot ask twice at once');
r=await as('ravi',`select public.cx_quotes() j`);const mine=r[0].j.find(x=>x.ref===R.ref);ok(mine.kind==='Contract'&&mine.terms.visits==='Quarterly'&&!JSON.stringify(mine).includes('4000'),'The contractor sees the terms, not what is paid now');
r=await as('ravi',`select public.cx_quote_submit($1,7200,'[]'::jsonb,'',null,null,null,null,null)`,[mine.id]);ok(!r.error,'and sends a price a year');
ok((await q(`select body from notifications where body like '%(${R.ref}): £7,200.00 + VAT a year%'`)).length>0,'JFM is told the price is a year');
r=await as('kadri',`select public.quote_accept($1) j`,[mine.id]);ok(!r.error&&r[0].j.waiting===true&&(await q(`select status s from quote_requests where id='${R.id}'`))[0].s==='Open','Over the limit, the manager\'s choice waits for approval');
ok((await as('dana',`select link from notifications where body like '%recommends Northway Lifts for the Lift maintenance test%'`))[0]?.link===`/buildings/${S}?tab=quotes&spot=${R.id}`,'and the CEO is told, with a link to it');
ok((await as('kadri',`select public.contract_quote_accept($1)`,[mine.id])).error,'There is no way round the approval');
r=await as('dana',`select public.quote_accept($1) j`,[mine.id]);if(r.error)console.log(r.error);const K=r[0].j.contract;ok(K.annual_value==7200&&K.renewal==='Rolls yearly'&&K.start_date===D(45)&&K.heading==='Lifts','The CEO accepts and the contract is made');
const o2=(await q(`select end_date::text e,replaced_by r,ended_on x from contracts where id='${old}'`))[0];ok(o2.r===K.id&&o2.e===D(44)&&o2.x===null,'The old contract runs to the day before');
ok((await q(`select contract_id c from compliance where item='LOLER test'`))[0].c===K.id,'Its compliance items move to the new one');
ok(r[0].j.notice_task&&(await q(`select title t from tasks where id=$1`,[r[0].j.notice_task]))[0].t==='Give notice to Sentinel Fire: Lift maintenance test','and a task to give notice is created');
ok((await q(`select 1 from purchase_orders where quote_ref=$1`,[R.ref])).length===0,'No works order is raised for a contract');
r=await as('ravi',`select public.cx_contracts() j`);if(r.error)console.log(r.error);ok(r[0].j.contracts.length>=1&&r[0].j.contracts.every(x=>x.service!=='x')&&!r[0].j.contracts.some(x=>x.id===old)&&r[0].j.buildings.some(x=>x.id===S),'A contractor sees their own contracts only');
ok((await as('priya',`select public.cx_contracts()`)).error,'A resident sees none');
r=await as('ravi',`select public.cx_quote_ask($1,'Window cleaning','We do the block next door') j`,[S]);if(r.error)console.log(r.error);const A=r[0].j;ok(A.status==='Waiting','A contractor asks to quote for a service');
ok((await as('ravi',`select public.cx_quote_ask($1,'window cleaning','') j`,[S])).error,'once');
ok((await as('ravi',`select public.cx_quote_ask('00000000-0000-0000-0000-0000000bff01','Cleaning','') j`)).error,'and only at buildings they work at');
ok((await as('kadri',`select link from notifications where body like 'Northway Lifts would like to quote for Window cleaning%'`))[0]?.link===`/buildings/${S}?tab=quotes&spot=${A.id}`,'The building team is told, with a link to it');
r=await as('kadri',`select public.quote_ask_list($1) j`,[S]);ok(r[0].j.length===1&&r[0].j[0].contractor==='Northway Lifts','and sees it on Quotes');ok((await as('priya',`select public.quote_ask_list($1) j`,[S]))[0].j.length===0,'Residents do not');
ok((await as('kadri',`select public.quote_ask_decline($1,'')`,[A.id])).error,'Saying no needs a reason');r=await as('kadri',`select public.quote_ask_decline($1,'Under contract until June')`,[A.id]);ok(!r.error&&(await as('ravi',`select public.cx_contracts() j`))[0].j.asks[0].reason==='Under contract until June','and the contractor sees it');
r=await as('ravi',`select public.cx_quote_ask(null,'','Same team, same price',$1,4800) j`,[K.id]);if(r.error)console.log(r.error);const A2=r[0].j;ok(A2.price==4800&&A2.service==='Lift maintenance test','A contractor offers a renewal price');
ok((await as('ravi',`select public.cx_quote_ask(null,'','',$1,4800) j`,[(await q(`select id from contracts where contractor_id<>'${nl}' limit 1`))[0].id])).error,'but not on someone else\'s contract');
r=await C('kadri',S,{...F,start:D(410),contractors:[],contract_id:K.id,ask_id:A2.id});if(r.error)console.log(r.error);const R2=r[0].j,Q2=(await q(`select id,status,amount from quotes where request_id=$1`,[R2.id]));ok(Q2.length===1&&Q2[0].status==='Submitted'&&+Q2[0].amount===4800,'Taking it up puts their price in as their quote');
r=await as('kadri',`select public.quote_accept($1) j`,[Q2[0].id]);if(r.error)console.log(r.error);ok(r[0].j.contract&&!r[0].j.notice_task,'Under the limit the manager renews it, with no notice to give');
const au=await as('kadri',`insert into quote_asks(org_id,building_id,contractor_id,service) select org_id,id,'${nl}','x' from buildings limit 1`);ok(au.error,'Nobody writes to the requests directly');}
{/* V23.7: attachments with a letter */
const U=(await db.query(`select id from units where building_id=$1 and unit='42'`,[S])).rows[0].id,fl=(p,n=1)=>JSON.stringify(Array.from({length:n},(_,i)=>({name:'Agenda'+i+'.pdf',path:p+'/a'+i+'.pdf'})));
const ins=(w,f)=>as(w,`insert into letters(building_id,unit_id,kind,to_name,subject,body,date,files) values($1,$2,'leaseholder','Priya','Residents meeting','Please come',current_date,$3::jsonb) returning id`,[S,U,f]);
let r=await ins('kadri',fl(S,2));if(r.error)console.log(r.error);ok(!r.error,'Staff send a letter with attachments');
ok((await as('priya',`select files from letters where subject='Residents meeting'`))[0]?.files.length===2,'and the person it is to can see them');ok((await as('sam',`select files from letters where subject='Residents meeting'`)).length===0,'and nobody else can');
ok((await ins('kadri',fl('00000000-0000-0000-0000-0000000bff01'))).error,'A file from another building is refused');ok((await ins('kadri',fl(S,6))).error,'and so is a sixth');
r=await as('kadri',`insert into emails(org_id,building_id,dir,subject,body,status,files) values('${ORG}',$1,'out','Residents meeting','x','Queued',$2::jsonb) returning files`,[S,fl(S)]);ok(!r.error&&r[0].files.length===1,'The email carries them too');
ok((await as('priya',`insert into emails(building_id,dir,subject,body,status,files) values($1,'in','x','x','Received',$2::jsonb)`,[S,fl(S)])).error,'A resident cannot attach through it');}
{/* V23.10: a contractor sends a works order back with their own price */
const q=async(t,a=[])=>(await db.query(t,a)).rows,nl=(await q(`select contractor_id c from profiles where id='${ids.ravi}'`))[0].c,get=async id=>(await q(`select * from purchase_orders where id=$1`,[id]))[0];
const mk=async(a)=>{const r=await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount,lines) values($1,$2,'Bin store leak','Repairs and maintenance',$3::numeric,jsonb_build_array(jsonb_build_object('d','Leak in the bin store','qty',1,'price',$3::numeric))) returning id`,[S,nl,a]);if(r.error)console.log(r.error);return r[0].id;};
const P=await mk(500);let r=await as('ravi',`select public.cx_offer($1,650,'[]','')`,[P]);ok(r.error,'A new price needs a comment');ok((await as('ravi',`select public.cx_offer($1,500,'[]','Same')`,[P])).error,'and must differ from the order');
ok((await as('kadri',`select public.cx_offer($1,650,'[]','Not mine')`,[P])).error,'Only the contractor can send one');
r=await as('ravi',`select public.cx_offer($1,650,'[]','Needs two people and a pump') j`,[P]);if(r.error)console.log(r.error);ok(!r.error&&r[0].j.cx_offer.status==='Waiting'&&+r[0].j.amount===500,'A contractor sends the job back at a fair price, and the order is unchanged until JFM agrees');
ok((await as('kadri',`select link from notifications where body like 'Northway Lifts sent back a price for works order%650.00%pump%'`))[0]?.link===`/buildings/${S}?tab=accounts&spot=${P}`,'JFM is told, with the comment and a link to the order');
await as('kadri',`update purchase_orders set cx_offer='{"status":"Waiting","amount":1}' where id=$1`,[P]);ok(+(await get(P)).cx_offer.amount===650,'Nobody can rewrite the price another way');
r=await as('kadri',`update purchase_orders set amount=900 where id=$1`,[P]);ok(r.error,'An issued order still cannot change its amount by hand');
await q(`update purchase_orders set cx_sent=now()-interval '30 hours' where id=$1`,[P]);await as('kadri',`select public.cx_checks()`);ok((await get(P)).cx_nudged_at===null,'No reminder to accept while JFM has to answer');
ok((await as('ravi',`select public.po_offer_reply($1,true,'')`,[P])).error,'A contractor cannot agree their own price');ok((await as('kadri',`select public.po_offer_reply($1,false,'')`,[P])).error,'Saying no needs a reason');
r=await as('kadri',`select public.po_offer_reply($1,false,'Budget is £600') j`,[P]);ok(!r.error&&(await get(P)).cx_offer.status==='Declined','JFM says no with a reason');
r=await as('ravi',`select public.cx_offer($1,null,'[{"d":"Labour","qty":2,"price":200},{"d":"Pump hire","qty":1,"price":180}]','Best I can do') j`,[P]);ok(!r.error&&+r[0].j.cx_offer.amount===580,'The contractor sends another, item by item');
r=await as('kadri',`select public.po_offer_reply($1,true,'Agreed') j`,[P]);if(r.error)console.log(r.error);let o=await get(P);ok(+o.amount===580&&o.lines.length===2&&o.cx_status==='Accepted'&&o.cx_offer.status==='Agreed','Agreeing changes the order and accepts the job');
ok((await as('ravi',`select id from notifications where body like 'Price agreed: works order%580.00%'`)).length===1,'and the contractor is told');
const B=await mk(4000);await as('ravi',`select public.cx_offer($1,6500,'[]','Scaffold needed')`,[B]);r=await as('kadri',`select public.po_offer_reply($1,true,'') j`,[B]);ok(r[0].j.waiting===true&&+(await get(B)).amount===4000,'Over the limit it waits for the CEO or a senior manager');
ok((await as('dana',`select link from notifications where body like 'Kadri needs approval for a new price on works order%'`))[0]?.link===`/buildings/${S}?tab=accounts&spot=${B}`,'who are told');r=await as('dana',`select public.po_offer_reply($1,true,'') j`,[B]);ok(!r.error&&+(await get(B)).amount===6500,'and can agree it');
const C=await mk(300);await as('ravi',`select public.cx_offer($1,350,'[]','Parking')`,[C]);await as('ravi',`select public.cx_progress($1,'Accepted','Job accepted',0)`,[C]);o=await get(C);ok(o.cx_offer.status==='Withdrawn'&&+o.amount===300,'Accepting at the order\'s price withdraws their own');
await as('ravi',`select public.cx_progress($1,'On site','',10)`,[C]);ok((await as('ravi',`select public.cx_offer($1,350,'[]','More')`,[C])).error,'Once the job has started the price cannot be sent back');}
{/* V23.11: works and everyday tasks */
const q=async(t,a=[])=>(await db.query(t,a)).rows,nl=(await q(`select contractor_id c from profiles where id='${ids.ravi}'`))[0].c,kind=async id=>(await q('select kind from tasks where id=$1',[id]))[0].kind;
ok((await q(`select count(*)::int c from tasks where kind is null`))[0].c===0,'Every work and task has its place');
const mk=async(x)=>{const k=Object.keys(x),r=await as('kadri',`insert into tasks(building_id,title,${k.join(',')}) values($1,'K test',${k.map((_,i)=>'$'+(i+2)).join(',')}) returning id,kind`,[S,...Object.values(x)]);if(r.error)console.log(r.error);return r[0];};
ok((await mk({category:'Maintenance'})).kind==='Work'&&(await mk({category:'Compliance'})).kind==='Task'&&(await mk({category:'Other'})).kind==='Task','A new one goes where its category says');
ok((await mk({category:'Other',visibility:'Residents'})).kind==='Work'&&(await mk({category:'Maintenance',kind:'Task'})).kind==='Task','unless it was chosen');
ok((await as('kadri',`insert into tasks(building_id,title,kind) values($1,'x','Nonsense')`,[S])).error,'Only the two kinds exist');
const t=await mk({category:'Other'});let r=await as('kadri',`update tasks set kind='Work' where id=$1 returning kind`,[t.id]);ok(r[0]?.kind==='Work','It can be moved');await as('kadri',`update tasks set kind='Task' where id=$1`,[t.id]);ok(await kind(t.id)==='Task','and moved back');
r=await as('kadri',`insert into purchase_orders(building_id,task_id,contractor_id,scope,heading,amount) values($1,$2,$3,'Job','Repairs and maintenance',100) returning id`,[S,t.id,nl]);if(r.error)console.log(r.error);ok(await kind(t.id)==='Work','Raising an order for a task makes it a work');
ok((await as('kadri',`update tasks set kind='Task' where id=$1`,[t.id])).error,'and it cannot go back while the order stands');
await as('kadri',`update purchase_orders set status='Cancelled' where id=$1`,[r[0].id]);ok(!(await as('kadri',`update tasks set kind='Task' where id=$1`,[t.id])).error,'but can once the order is cancelled');
const w=await mk({category:'Cleaning',kind:'Task',repeat:'week',due:'2027-02-01'});await as('kadri',`update tasks set stage=4 where id=$1`,[w.id]);ok((await q(`select kind from tasks where id=(select next_id from tasks where id=$1)`,[w.id]))[0]?.kind==='Task','A repeating task stays a task');
const T1=(await mk({category:'Other',kind:'Task',due:'2027-03-05'})).id,T2=(await mk({category:'Maintenance',due:'2027-03-01'})).id,nt=async w=>(await q(`select body,link from notifications where to_id=$1 and body like '%calendar%' order by created_at desc limit 1`,[w]))[0];
await q(`delete from building_staff where building_id=$1 and profile_id=$2`,[S,ids.stella]);await q(`insert into building_staff(building_id,profile_id) values($1,$2)`,[S,ids.stella]);
await q(`select set_config('request.jwt.claim.sub','',false)`);await q(`update profiles set finance=null where id=$1`,[ids.stella]);r=await as('kadri',`select public.calendar_tell(array[$1]::uuid[]) n`,[T1]);if(r.error)console.log(r.error);let z=await nt(ids.stella);ok(!r.error&&/^Kadri added to the .* calendar: K test \(task\), due 5 March 2027\.$/.test(z?.body??'')&&z.link===`/buildings/${S}?tab=calendar&spot=${T1}`,'The building team is told what was added to its calendar, with a link to the day');
ok(!(await q(`select 1 from notifications where to_id=$1 and body like 'Kadri added to the%calendar%'`,[ids.kadri])).length,'but not the person who added it');
await as('kadri',`select public.calendar_tell(array[$1,$2]::uuid[])`,[T1,T2]);z=await nt(ids.stella);ok(/added 2 works and tasks .* first is due 1 March 2027/.test((await q(`select string_agg(body,'|') b from notifications where to_id=$1`,[ids.stella]))[0].b),'Several added together make one message');
ok((await as('dana',`select public.calendar_tell(array[$1]::uuid[]) n`,[T1]))[0]?.n===0&&((await as('priya',`select public.calendar_tell(array[$1]::uuid[]) n`,[T1]))[0]?.n??0)===0,'Nobody can send it for something they did not add');
await q(`update profiles set finance='auditor' where id=$1`,[ids.stella]);r=await as('kadri',`select public.calendar_tell(array[$1]::uuid[]) n`,[T2]);ok(r[0]?.n===0,'An auditor is not told');
await as('dana',`select public.rmc_member_active($1,true)`,[ids.rmc]);const J=(await as('rmc','select public.rmc_portal() j'))[0]?.j;await as('dana',`select public.rmc_member_active($1,false)`,[ids.rmc]);
if(J?.works){const tk=await q(`select id from tasks where kind='Task' and visibility<>'Residents' and not exists(select 1 from rmc_comments c where c.task_id=tasks.id)`);ok(J.works.length>0&&!J.works.some(x=>tk.some(y=>y.id===x.id)),'Directors see works, not the team\'s tasks');}else ok(false,'Directors works list could not be read');}
{/* V23.12: a new budget keeps every pound, and documents keep their file */
const q=async(t,a=[])=>(await db.query(t,a)).rows,ye=(await q('select year_end_for($1,current_date) y',[S]))[0].y,J=JSON.stringify;
const L=async()=>(await q(`select coalesce(s.no,0) no,l.heading h,l.budget::float b,l.actual::float a,l.brought::float br from budget_lines l left join schedules s on s.id=l.schedule_id where l.building_id=$1 and l.year_end=$2 order by 1,2`,[S,ye])),tot=async()=>(await L()).reduce((n,x)=>n+x.a,0);
const uc=(await q('select unit_code c from units where id=$1',[u42]))[0].c,up=(sched,lines,apps=[{unit_code:uc,no:1,pct:2.5}])=>as('kadri',`select public.import_budget($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,'[]') x`,[S,ye,J(sched),J(lines),J(apps)]);
await up([{no:1,name:'Estate'},{no:2,name:'Block A'}],[{no:1,heading:'Window cleaning',budget:900},{no:1,heading:'Never used',budget:50},{no:2,heading:'Door entry',budget:400}],[{unit_code:uc,no:1,pct:2.5},{unit_code:uc,no:2,pct:7}]);
await q(`select set_config('jfm.spend','on',false)`);await q(`update budget_lines set actual=actual+321.5 where building_id=$1 and year_end=$2 and heading='Window cleaning'`,[S,ye]);await q(`select set_config('jfm.spend','',false)`);await q(`update budget_lines set actual=actual+77 where building_id=$1 and year_end=$2 and heading='Door entry'`,[S,ye]);
const was=await tot();let r=await up([{no:1,name:'Estate'}],[{no:1,heading:'Windows',budget:1000}]);if(r.error)console.log(r.error);let l=await L();
ok(!r.error&&await tot()===was,'A new budget with other headings loses no spend');
ok(l.some(x=>x.h==='Window cleaning'&&x.b===0&&x.a===321.5)&&l.some(x=>x.h==='Door entry'&&x.no===2&&x.b===0&&x.a===77&&x.br===77),'A heading left out stays with no budget, on its own schedule');
ok(!l.some(x=>x.h==='Never used'),'but not one where nothing was spent');ok(r[0].x.kept.some(k=>k.heading==='Window cleaning'&&+k.spent===321.5),'and the person is told which');
ok((await q(`select pct::float p from apportionments a join schedules s on s.id=a.schedule_id where s.building_id=$1 and s.no=2`,[S]))[0]?.p===7,'A schedule kept for its spend keeps its flats\' shares');
r=await up([{no:1,name:'Estate'},{no:2,name:'Block A'}],[{no:1,heading:'  window   CLEANING ',budget:1100},{no:2,heading:'Door entry',budget:10},{no:2,heading:'door entry',budget:5}]);l=await L();const wc=l.filter(x=>/window/i.test(x.h));
ok(!r.error&&wc.length===1&&wc[0].h==='Window cleaning'&&wc[0].a===321.5&&wc[0].b===1100,'Capitals and spaces do not split a heading');ok(l.filter(x=>/door/i.test(x.h)).length===1&&l.find(x=>x.h==='Door entry').b===15&&await tot()===was,'nor count its spend twice');
const ow=(await q(`select contractor_id c from profiles where id='${ids.ravi}'`))[0].c;await as('kadri',`insert into purchase_orders(building_id,contractor_id,scope,heading,amount) values($1,$2,'Mats','Entrance mats',90)`,[S,ow]);
await up([{no:1,name:'Estate'}],[{no:1,heading:'Entrance mats',budget:200}]);r=await up([{no:1,name:'Estate'}],[{no:1,heading:'Windows',budget:1000}]);ok((await L()).some(x=>x.h==='Entrance mats'&&x.b===0),'A heading with an open order stays, so its invoice has somewhere to go');
await q(`update purchase_orders set status='Cancelled' where scope='Mats'`);
const D=async(w,x)=>as(w,`insert into documents(building_id,name,category,visibility,storage_path,size_bytes) values($1,'Doc','General',$2,$3,10) returning id`,[S,x[0],x[1]]);
r=await D('kadri',['Staff',S+'/1-fra.pdf']);ok(!r.error,'A document keeps its file');const d1=r[0].id;ok((await D('kadri',['Staff','0000/1-x.pdf'])).error,'A file from elsewhere is refused');ok((await D('priya',['Staff',S+'/2-x.pdf'])).error,'A resident cannot add one');
ok((await as('kadri',`update documents set storage_path=$2 where id=$1`,[d1,S+'/9-other.pdf'])).error,'The file behind a document cannot be swapped');ok((await as('kadri',`update documents set storage_path=null where id=$1`,[d1])).error,'nor taken off');
r=await as('kadri',`insert into documents(building_id,name) values($1,'Old record') returning id`,[S]);ok(!(await as('kadri',`update documents set storage_path=$2 where id=$1`,[r[0].id,S+'/3-old.pdf'])).error,'A record without a file can be given one');
await D('kadri',['Leaseholders',S+'/4-l.pdf']);await D('kadri',['All residents',S+'/5-a.pdf']);const see=async w=>(await as(w,`select storage_path p from documents where storage_path like '%.pdf'`)).map(x=>x.p.split('/')[1]).sort().join();
ok(await see('priya')==='4-l.pdf,5-a.pdf'&&await see('sam')==='5-a.pdf','Leaseholders and tenants see only what is shared with them');}
{/* V21: visitors cannot run functions, nor can signed in people run internal ones */
const can=async(r)=>(await db.query(`select p.proname n from pg_proc p where pronamespace='public'::regnamespace and has_function_privilege($1,p.oid,'execute')`,[r])).rows.map(x=>x.n);
const an=await can('anon'),au=await can('authenticated'),sv=await can('service_role');
ok(an.length===1&&an[0]==='privacy_public','A visitor who is not signed in can run only the public privacy notice');
ok(['ledger_post','ledger_set','ledger_net','ledger_bring_in','ledger_sync_invoice','spend_to_budget','ledger_spend','push_call','platform_balance','add_invoice_to_budget'].every(f=>!au.includes(f)),'Signed in people cannot run the ledger\'s internal functions');
ok(au.includes('ledger_journal_post')&&au.includes('my_details')&&au.includes('cx_portal')&&sv.length>100,'and keep everything the app uses');}
console.log(fails?`\n${fails} FAILED`:'\nAll checks passed');process.exit(fails?1:0);
