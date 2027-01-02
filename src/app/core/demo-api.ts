import { carryOn } from '../shared/budget-keep';
import { guessKind } from '../shared/work-kind';
import { demoGo } from './demo-go';
import { emailDraft } from '../shared/email-draft';
import { DataApi } from './api';
import { cxAwaitingOrders, cxImpl, cxSeed, installCx } from './demo-cx';
import { chargeFor, lineFor, seedSchedules, setYearEndIn, unitCodeOf } from './demo-sched';
import { cx17, quotes17 } from './demo-cx17';
import { cquotes } from './demo-cquotes';
import { res18, flats181 } from './demo-res18';
import { rmc19, seedRmc19, seedBlocks, cal19 } from './demo-rmc19';
import { res20 } from './demo-res20';
import { cx201 } from './demo-cx201';
import { fin211 } from './demo-fin211';
import { forms221 } from './demo-forms221';
import { setup230 } from './demo-setup230';
import { demoLedger, trialOf, statusOf, unitFundsOf, closingLines, grPreview, settledTo } from './demo-ledger';
import { Fund, fundName, QUARTER_DAYS, CommercialLease, YearEndFigures, YearEndAccount, Adjustment, SetupStatus, BuildingForm, FutureNotice, ContractorBank, PaymentRun, YearEndCheck, isFinanceLead, Demand, DemandRow, DemandSettings, r2d, yeMonth, checkSplits, invParts, AccFigs, AccountsVersion, Activity, LedgerCheck, Contract, Complaint, Asset, Assign, BankAccount, BoardNotice, Client, Email, NoticeRead, StaffLink, BankTx, Contractor, ManualPayment, Reconciliation, Invoice, LIMIT, Letter, MONEY, PurchaseOrder, yearEndOf, Building, BudgetLine, BuildingFacts, ComplianceItem, Doc, isStaff, isTop, KeyDate, NewTask, Profile, Table, Task, TaskFile, TaskNote, TaskStep, Unit } from './models';
import { fmtDate } from '../shared/format';
import { addDays } from '../shared/dates';

/**
 * Runs the app with fictional data and no database, following the same access rules as the database.
 * Used for demos, for testing, and as Plan C if the database is down.
 */
const ORG = 'org-jfm';
const NAMES = ['Saffron Square', 'Spline Place', 'Beta Road', 'Blue Lion Place', 'Horton Kirby', 'Garrick Hendon', 'Glen Eagle Heights', 'Hamilton Court', 'Park View Estate'];
const SUR = ['Hughes', 'Okafor', 'Lindqvist', 'Barros', 'Nowak', 'Adeyemi', 'Castell', 'Whitlock', 'Rahman', 'Fenwick', 'Marlow', 'Osei', 'Draper', 'Kovacs', 'Ibarra', 'Thorne', 'Mensah', 'Radley', 'Suzuki', 'Pell'];
const HEADS: [string, number][] = [['Cleaning and grounds', .16], ['Repairs and maintenance', .22], ['Lifts', .09], ['Utilities', .14], ['Insurance', .18], ['Fire and safety', .08], ['Management fee', .13]];
const day = (n: number) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const KEY = 'jfm_app_demo_v1';

interface Notice { id: string; to_id: string; body: string; urgent: boolean; task_id: string | null; created_at: string; read_at: string | null; link?: string | null; }
interface Store {
  people: Profile[]; buildings: Building[]; staff: { building_id: string; profile_id: string }[]; units: Unit[]; budget: BudgetLine[]; tasks: Task[]; steps: TaskStep[]; notes: TaskNote[]; activity: Activity[]; seq: number;
  files: TaskFile[]; notifications: Notice[]; assets: Asset[]; key_dates: KeyDate[]; compliance: ComplianceItem[]; inspections: any[]; documents: Doc[]; letters: Letter[]; logins?: Record<string, string>; emails: Email[]; notices: BoardNotice[]; notice_reads: NoticeRead[]; clients: Client[]; contractors: Contractor[]; purchase_orders: PurchaseOrder[]; invoices: Invoice[]; bank_accounts: BankAccount[]; bank_tx: BankTx[]; manual_payments: ManualPayment[]; reconciliations: Reconciliation[]; accounts_versions?: AccountsVersion[]; legal_matters?: any[]; contracts?: Contract[]; complaints?: Complaint[]; demands?: Demand[]; year_ends?: YearEndAccount[]; commercial?: CommercialLease[]; demand_settings?: { summary: string | null; by: string | null; at: string | null; gr_notes?: string | null; gr_by?: string | null; gr_at?: string | null };
  ledger_manual?: any[]; ledger_periods?: { building_id: string; year_end: string; at: string; by: string | null }[];
}
const COMP = ['Fire risk assessment', 'Lift thorough examination', 'Communal electrical inspection', 'Water hygiene risk assessment', 'Asbestos survey review', 'Buildings insurance renewal', 'Fire door inspection'];
const ASSETS: [string, string, string, string, number, string][] = [['Passenger lift', 'Lift', 'Core A, all floors', 'Otis Gen2', 12, 'Northway Lifts'], ['Fire alarm system', 'Fire safety', 'Panel in main lobby', 'Gent Vigilon', 6, 'Sentinel Fire'], ['Emergency lighting', 'Fire safety', 'All stairwells and corridors', 'Mixed', 12, 'Sentinel Fire'], ['Smoke ventilation (AOV)', 'Fire safety', 'Top of each stairwell', 'SE Controls', 12, 'Sentinel Fire'], ['Door entry system', 'Security and access', 'Main entrance', 'Comelit', 12, 'Secure Access Ltd'], ['Booster pump set', 'Heating and water', 'Basement plant room', 'Grundfos', 12, 'Aqua Services'], ['CCTV', 'Security and access', 'Entrance, car park, bin store', 'Hikvision', 12, 'Secure Access Ltd'], ['Car park gate', 'Security and access', 'Car park entrance', 'FAAC', 6, 'Gatekeepers UK']];
/** The alpha 2 records, the same as supabase/seed.sql. */
/** Contractors and three previous years of accounts, the same as supabase/seed.sql. */
function seed4(s: Store) {
  s.legal_matters ??= [
    { id: 'L1', org_id: ORG, building_id: 'b0', unit_id: null, type: 'Section 20', title: 'Lift replacement major works', stage: 1, next_action: day(21), note: 'Two estimates received. Observation period running.', created_by: 'u-kadri', created_at: new Date(Date.now() - 40 * 864e5).toISOString() },
    { id: 'L2', org_id: ORG, building_id: 'b0', unit_id: null, type: 'Arrears recovery', title: 'Flat 12 service charge arrears', stage: 1, next_action: day(10), note: 'Letter before action sent. Solicitor instructed.', created_by: 'u-kadri', created_at: new Date(Date.now() - 20 * 864e5).toISOString() },
    { id: 'L3', org_id: ORG, building_id: 'b1', unit_id: null, type: 'Insurance claim', title: 'Escape of water, flat 7 leaking to flat 3', stage: 2, next_action: day(7), note: 'Loss adjuster visited. Waiting for the report.', created_by: 'u-dana', created_at: new Date(Date.now() - 15 * 864e5).toISOString() },
  ];
  const cur = yearEndOf(day(0)), y = +cur.slice(0, 4);
  s.budget.forEach(h => { if (!h.year_end) h.year_end = cur; });
  if (!s.budget.some(h => h.year_end < cur)) {
    const L = s.budget.filter(h => h.year_end === cur);
    [1, 2, 3].forEach(k => L.forEach(h => { const i = +h.building_id.slice(1), bud = Math.round(h.budget / Math.pow(1.05, k) / 10) * 10;
      s.budget.push({ id: `${h.id}-y${k}`, building_id: h.building_id, year_end: `${y - k}-03-31`, heading: h.heading, budget: bud, actual: Math.round(bud * (1 + ((i * 7 + h.heading.length * 13 + k * 5) % 17 - 8) / 100) / 10) * 10 }); }));
  }
  s.contractors ??= ([['Northway Lifts', 'Lifts', 200], ['Sentinel Fire', 'Fire safety', 20], ['ClearFlow Drainage', 'Drainage', 300], ['Brightside Cleaning', 'Cleaning', 150], ['Secure Access Ltd', 'Security and access', -10]] as [string, string, number][])
    .map(([name, trade, ins], k) => ({ id: 'con' + k, name, trade, email: name.toLowerCase().replace(/[^a-z]/g, '') + '@example.com', phone: '020 7946 010' + (k + 1), insurance_expiry: day(ins) }));
  s.purchase_orders ??= []; s.invoices ??= [];
  cxAwaitingOrders(s);
  if (!s.complaints) {
    const at = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
    s.complaints = [
      { id: 'cp1', building_id: 'b0', unit_id: s.units.find(u => u.building_id === 'b0' && u.unit === '42')?.id ?? null, raised_by: 'u-priya', category: 'Bins and rubbish', subject: 'Bin store door left open', details: 'The bin store door near the car park has been propped open all week and foxes are getting in.', status: 'In progress', response: 'Contractor booked to fit a self closer on Thursday.', task_id: null,
        history: [{ at: at(6), status: 'Received', note: 'Maintenance issue raised', by: 'Priya' }, { at: at(5), status: 'Acknowledged', note: 'Thank you, we are looking into it.', by: 'Kadri (Key Client Manager)' }, { at: at(2), status: 'In progress', note: 'Contractor booked to fit a self closer on Thursday.', by: 'Kadri (Key Client Manager)' }], created_at: at(6), updated_at: at(2) },
      { id: 'cp2', building_id: 'b0', unit_id: s.units.find(u => u.building_id === 'b0' && u.unit === '18')?.id ?? null, raised_by: 'u-sam', category: 'Noise', subject: 'Drilling early on Saturday', details: 'Drilling from 7am on Saturday from a flat on the 4th floor.', status: 'Received', response: null, task_id: null,
        history: [{ at: at(1), status: 'Received', note: 'Maintenance issue raised', by: 'Sam' }], created_at: at(1), updated_at: at(1) },
      { id: 'cp3', building_id: 'b1', unit_id: null, raised_by: 'u-priya', category: 'Cleaning', subject: 'Stairwell not cleaned', details: 'Stairwell B has not been cleaned for two weeks.', status: 'Resolved', response: 'Cleaners re-briefed and stairwell B cleaned on Monday.', task_id: null,
        history: [{ at: at(12), status: 'Received', note: 'Maintenance issue raised', by: 'Resident' }, { at: at(9), status: 'Resolved', note: 'Cleaners re-briefed and stairwell B cleaned on Monday.', by: 'Kadri (Key Client Manager)' }], created_at: at(12), updated_at: at(9) },
    ] as Complaint[];
  }
  if (!s.contracts) {
    // V14.1: live contracts per building, linked to compliance, and this year's numbered invoices and works orders
    const C: [number, string, string, number, Contract['renewal'], number, number | null, number][] = [[0, 'Lift maintenance and breakdown cover', 'Lifts', 4200, 'Fixed term', -300, 65, 90], [1, 'Fire alarm and emergency lighting servicing', 'Fire and safety', 3100, 'Fixed term', -200, 165, 60],
      [3, 'Communal cleaning and grounds', 'Cleaning and grounds', 14400, 'Rolls monthly', -500, null, 30], [2, 'Drainage and water hygiene', 'Repairs and maintenance', 2600, 'Rolls yearly', -400, 330, 90], [4, 'Door entry and CCTV maintenance', 'Repairs and maintenance', 1800, 'Fixed term', -700, 30, 60]];
    s.contracts = s.buildings.flatMap((b, i) => C.map(([con, service, heading, value, renewal, starts, ends, notice], k) => {
      const c = s.contractors.find(x => x.id === 'con' + con)!;
      return { id: `${b.id}-ct${k}`, org_id: ORG, building_id: b.id, contractor_id: c.id, service, ref: `CT-${b.name.replace(/ /g, '').slice(0, 3).toUpperCase()}-0${k + 1}`, heading, start_date: day(starts - i * 11),
        end_date: ends == null ? null : day(ends + ((i * 37 + k * 23) % 5) * 40 - (i === 2 && k === 3 ? 400 : 0)), renewal, notice_days: notice, annual_value: Math.round(value * (1 + i * 0.04)),
        contact_name: c.name + ' office', contact_phone: c.phone, contact_email: c.email, notes: null, ended_on: null, ended_reason: null, created_by: 'u-kadri', created_at: new Date().toISOString() } as Contract; }));
    if (!s.contractors.some(c => c.name === 'Aviva Insurance')) s.contractors.push({ id: 'con-ins', name: 'Aviva Insurance', trade: 'Insurance', email: 'commercial@aviva.example', phone: '0800 015 1498', insurance_expiry: null });
    s.buildings.forEach((b, i) => { const due = s.compliance.find(c => c.building_id === b.id && c.item === 'Buildings insurance renewal')?.due ?? day(120);
      s.contracts!.push({ id: `${b.id}-ins`, org_id: ORG, building_id: b.id, contractor_id: 'con-ins', service: 'Buildings insurance policy', ref: 'AV-' + (480100 + i * 731), heading: 'Insurance', start_date: addDays(due, -365), end_date: due, renewal: 'Fixed term', notice_days: 60,
        annual_value: Math.round(b.units_count * 310 * (1 + i * 0.03)), contact_name: 'Hollis Broking, Sam Carter', contact_phone: '020 7946 0190', contact_email: 'renewals@hollisbroking.example', notes: 'Placed through Hollis Broking. Reinstatement value checked at last renewal.', ended_on: null, ended_reason: null, created_by: 'u-kadri', created_at: new Date().toISOString() }); });
    s.compliance.forEach(cp => { const ct = s.contracts!.filter(x => x.building_id === cp.building_id);
      cp.contract_id ??= (cp.item === 'Lift thorough examination' ? ct.find(x => x.service.startsWith('Lift')) : ['Fire risk assessment', 'Fire door inspection'].includes(cp.item) ? ct.find(x => x.service.startsWith('Fire alarm')) : cp.item === 'Water hygiene risk assessment' ? ct.find(x => x.service.startsWith('Drainage')) : cp.item === 'Buildings insurance renewal' ? ct.find(x => x.service === 'Buildings insurance policy') : undefined)?.id ?? null; });
    const W: [string, string, string, number, number][] = [['con0', 'Lifts', 'Replace lift landing door operator, 3rd floor', 1450, 95], ['con2', 'Repairs and maintenance', 'Clear and CCTV survey of the main drain run', 980, 60], ['con1', 'Fire and safety', 'Replace 6 emergency lighting units in stairwell B', 1260, 40]];
    const V: [string, string, string, number, number, number | null][] = [['Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, October', 1200, 62, null], ['Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, November', 1200, 32, null],
      ['Brightside Cleaning', 'Cleaning and grounds', 'Window cleaning, common parts', 380, 18, null], ['Northway Lifts', 'Lifts', 'Quarterly lift service', 1050, 70, null], ['Northway Lifts', 'Lifts', 'Works order: landing door operator', 1450, 80, 0],
      ['ClearFlow Drainage', 'Repairs and maintenance', 'Works order: drain clear and CCTV survey', 980, 45, 1], ['Secure Access Ltd', 'Repairs and maintenance', 'Door entry fault, fob reader replaced', 420, 25, null],
      ['Sentinel Fire', 'Fire and safety', 'Six monthly fire alarm service', 640, 50, null], ['Sentinel Fire', 'Fire and safety', 'Works order: emergency lighting units', 1260, 26, 2], ['British Gas Business', 'Utilities', 'Landlord supply electricity, quarter', 2310, 40, null],
      ['Thames Water', 'Utilities', 'Communal water supply', 690, 55, null], ['Aviva Insurance', 'Insurance', 'Buildings insurance, first instalment', 4800, 120, null], ['JFM Management', 'Management fee', 'Management fee, quarter 2', 2025, 70, null], ['JFM Management', 'Management fee', 'Management fee, quarter 3', 2025, 8, null]];
    s.buildings.forEach((b, i) => {
      const tag = b.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
      const pos = W.map(([con, heading, scope, amount, days], k) => ({ id: `${b.id}-po${k}`, building_id: b.id, ref: String(23400 + i * 3 + k), lines: [{ d: scope, qty: 1, price: amount + i * 40 }], quote_ref: 'Q' + (200 + i * 9 + k), invoice_to: s.clients?.find(c => c.id === b.client_id)?.name ?? null, task_id: null, contractor_id: con, scope, heading, amount: amount + i * 40, needed_by: day(-days + 14), status: 'Invoiced', raised_by: 'u-kadri', decided_by: null, decided_at: null, reason: null, created_at: new Date(Date.now() - days * 864e5).toISOString() } as PurchaseOrder));
      s.purchase_orders.push(...pos);
      V.forEach(([sup, heading, descr, amount, days, po], k) => { const con = s.contractors.find(c => c.name === sup); const p = po == null ? null : pos[po];
        s.invoices.push({ id: `${b.id}-inv${k}`, building_id: b.id, supplier: sup, contractor_id: con?.id ?? null, po_id: p?.id ?? null, heading, description: descr, amount: p ? p.amount : amount + i * 15, date: day(-days), status: 'Paid', approver_id: null, requested_by: 'u-kadri', decided_by: 'u-kadri', decided_at: new Date(Date.now() - (days - 2) * 864e5).toISOString(), reason: null, paid_on: day(-days + 10), created_at: new Date(Date.now() - days * 864e5).toISOString(), inv_no: `${sup.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()}-${2600 + i * 97 + k * 13}` } as Invoice); });
      // Waiting for a decision, so Approvals has work in it
      const A: [string, string, string, number, number, string | null][] = [['Brightside Cleaning', 'Cleaning and grounds', 'Communal cleaning, December', 1200, 3, null], ['ClearFlow Drainage', 'Repairs and maintenance', 'Gully clearance after the storm', 465, 2, null],
        ...(i === 0 ? [['Northway Lifts', 'Lifts', 'Lift car door replacement, both doors', 7850, 4, 'u-dana']] as [string, string, string, number, number, string | null][] : [])];
      A.forEach(([sup, heading, descr, amount, days, approver], k) => { const con = s.contractors.find(c => c.name === sup);
        s.invoices.push({ id: `${b.id}-aw${k}`, building_id: b.id, supplier: sup, contractor_id: con?.id ?? null, po_id: null, heading, description: descr, amount: amount + i * 20, date: day(-days), status: 'Awaiting approval', approver_id: approver, requested_by: 'u-kadri', decided_by: null, decided_at: null, reason: null, paid_on: null, created_at: new Date(Date.now() - days * 864e5).toISOString(), inv_no: `${sup.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()}-${3100 + i * 41 + k * 7}` } as Invoice); });
    });
  }
  s.bank_accounts ??= s.buildings.map((b, i) => ({ building_id: b.id, bank: 'Barclays', account_name: 'JFM Client Account re ' + b.name, sort_code: '20-45-' + (10 + i), account_no: String(40112200 + i * 1313).padStart(8, '0'), opening_balance: 15000 + i * 2500, opening_date: day(-60) }));
  s.bank_tx ??= []; s.manual_payments ??= []; s.reconciliations ??= [];
  if (!s.emails) {
    const M: [string, string, string, string, number][] = [['Priya Patel', 'patel.flat42@example.com', 'Leak in the bin store', 'Hi, water is coming through the bin store ceiling again after the rain. Also the light by the stairs on the 3rd floor is out. Thanks for fixing the gate last week.', 50],
      ['Northway Lifts', 'jobs@northwaylifts.example', 'Lift service visit', 'Our engineer will attend on Thursday for the routine service. Please arrange access to the motor room.', 300],
      ['Jane Hollis', 'jane@saffron.example', 'Budget for next year', "Could you send a copy of next year's draft budget before the board meeting?", 1500]];
    s.emails = s.buildings.flatMap((b, i) => M.map(([n, e, sub, body, mins], k) => ({ id: `${b.id}-e${k}`, building_id: b.id, owner_id: null, dir: 'in' as const, from_name: n, from_email: e, to_text: b.inbox_email, rcpts: [], subject: sub, body, status: 'Received' as const, sent_by: null, read_at: null, task_ids: [], reply_to: null, created_at: new Date(Date.now() - (mins + i * 37) * 60000).toISOString() })));
    s.notices = []; s.notice_reads = [];
  }
  if (!s.clients) {
    s.clients = [['c1', 'Saffron Square RMC Ltd', 'Residents management company', 'Jane Hollis'], ['c2', 'Northfield Estates', 'Freeholder', 'Tom Baker'], ['c3', 'Garrick Housing Association', 'Housing association', 'Ruth Adeyemi']]
      .map(([id, name, kind, contact], k) => ({ id, name, kind, contact, email: contact.split(' ')[0].toLowerCase() + '@' + name.split(' ')[0].toLowerCase() + '.example', phone: '020 7946 02' + (k + 10), address: null, company_no: String(10450000 + k * 7331), client_since: `${2016 + k * 2}-04-01`, renewal: day(40 + k * 120), fee: 180 + k * 15, manager_id: 'u-kadri', notes: null }));
    s.buildings.forEach((b, i) => b.client_id = i === 0 ? 'c1' : i < 5 ? 'c2' : 'c3');
    s.people.forEach(p => { p.active ??= true; p.cover_id ??= null; });
    if (!s.people.some(p => p.id === 'u-maya')) s.people.push({ id: 'u-maya', org_id: ORG, full_name: 'Maya Osei', short_name: 'Maya', role: 'kcm', title: 'Key Client Manager', sees_all: false, away: false, building_id: null, unit_id: null, cover_id: null, active: true, email: 'maya@jfm.example' },
      { id: 'u-tom', org_id: ORG, full_name: 'Tom Hughes', short_name: 'Tom', role: 'staff', title: 'Credit Control', sees_all: false, away: false, building_id: null, unit_id: null, cover_id: null, active: true, email: 'tom@jfm.example' });
    s.buildings.forEach((b, i) => { if (i >= 3 && i <= 5) b.lead_id = 'u-maya'; });
    if (!s.staff.length) s.staff.push({ building_id: 'b0', profile_id: 'u-tom' }, { building_id: 'b1', profile_id: 'u-tom' });
  }
}
const nextDue = (d: string, every: string) => { const t = new Date(d + 'T00:00:00Z'), dd = t.getUTCDate();
  if (every === 'week') t.setUTCDate(dd + 7); else { t.setUTCMonth(t.getUTCMonth() + (every === 'year' ? 12 : every === 'quarter' ? 3 : 1)); if (t.getUTCDate() !== dd) t.setUTCDate(0); }
  return t.toISOString().slice(0, 10); };
/** Fictional contact details for every flat, the same as supabase/seed.sql. */
function seed3(units: Unit[]): Letter[] {
  units.forEach(u => {
    if (u.details && Object.keys(u.details).length) return; const n = +u.unit, p5 = (x: number) => String(x % 100000).padStart(5, '0');
    u.details = { lh_phone: '07700 9' + p5(n * 37 + (u.leaseholder ?? '').length), lh_email: `${(u.leaseholder ?? 'owner').toLowerCase()}.flat${u.unit}@example.com`, lh_addr: u.tenant ? `${12 + n} Elm Grove, London` : '',
      t_phone: u.tenant ? '07700 8' + p5(n * 53) : '', t_email: u.tenant ? `${u.tenant.toLowerCase()}.flat${u.unit}@example.com` : '', occ: 1 + n % 4, help: n % 13 === 0 ? 'yes' : 'no',
      help_note: n % 13 === 0 ? 'Uses a wheelchair. Needs help on the stairs.' : '', ec_name: 'Contact for flat ' + u.unit, ec_rel: ['Daughter', 'Son', 'Partner', 'Friend'][n % 4], ec_phone: '07700 7' + p5(n * 71) };
  });
  return [];
}
function seed2(buildings: Building[]): Pick<Store, 'files' | 'notifications' | 'assets' | 'key_dates' | 'compliance' | 'inspections' | 'documents'> {
  const assets: Asset[] = [], key_dates: KeyDate[] = [], compliance: ComplianceItem[] = [];
  buildings.forEach((b, i) => {
    COMP.forEach((item, k) => compliance.push({ id: `${b.id}-c${k}`, building_id: b.id, item, due: i === 0 && k === 6 ? null : day(((i * 37 + k * 53) % 300) - 35), last_done: null, interval_months: 12 }));
    ASSETS.forEach(([name, category, location, make, months, contractor], k) => {
      if (k === 0 && b.units_count <= 30) return;
      assets.push({ id: `${b.id}-a${k}`, building_id: b.id, name, category, location, make, installed: `${2008 + ((i + k) % 12)}-0${1 + k % 9}-01`, last_service: day(-(((i * 41) % 200) + 40) - (k % 4) * Math.floor(months / 4) * 30), interval_months: months, contractor, warranty_end: null, condition: (['Good', 'Good', 'Fair', 'Good', 'Poor'] as const)[(i + k) % 5], notes: null });
    });
    ([['Buildings insurance renewal', 12], ['Budget to leaseholders', 60], ['Service charge year end', 113], ['AGM', 40]] as [string, number][])
      .forEach(([what, plus], k) => key_dates.push({ id: `${b.id}-k${k}`, building_id: b.id, what, date: day(plus + i * 9), every: 'year', kind: 'Key date' }));
    b.site = { address: `${10 + i * 7} ${b.name.split(' ')[0]} Road, London`, bins: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'][i % 5] + ' morning', meters: 'Ground floor plant room', stopcock: 'Basement plant room, left of the door', alarm: 'Main entrance lobby', assembly: 'Front car park', parking: 'Residents only, permits required' };
    b.facts = {};
  });
  return { files: [], notifications: [], assets, key_dates, compliance, inspections: [], documents: [] };
}
const RESIDENT_DOCS: Record<string, string[]> = { leaseholder: ['Leaseholders', 'All residents'], tenant: ['All residents'] };

function seed(): Store {
  const p = (id: string, full: string, short: string, role: Profile['role'], title: string, extra: Partial<Profile> = {}): Profile =>
    ({ id, org_id: ORG, full_name: full, short_name: short, role, title, sees_all: false, away: false, building_id: null, unit_id: null, ...extra });
  const buildings: Building[] = NAMES.map((name, i) => ({ id: 'b' + i, org_id: ORG, client_id: null, name, address: null, units_count: 24 + ((i * 13 + 3) % 5) * 8, lead_id: i < 3 ? 'u-kadri' : null, year_end: '31 March', reserve: (24 + ((i * 13 + 3) % 5) * 8) * (900 + i * 60), inbox_email: name.toLowerCase().replace(/ /g, '') + '@jfm.example', site: {}, facts: {} }));
  const units: Unit[] = [], budget: BudgetLine[] = [];
  buildings.forEach((b, i) => {
    for (let n = 1; n <= b.units_count; n++) units.push({ id: `${b.id}-u${n}`, building_id: b.id, unit: String(n), details: {}, leaseholder: SUR[(n * 7 + i * 3) % 20], tenant: (n + i) % 4 === 0 ? SUR[(n * 3 + i + 5) % 20] : null, balance: (n * 5 + i) % 11 === 0 ? 300 + ((n * 97 + i * 41) % 14) * 85 : 0, lease_start: `${1985 + ((n * 7 + i) % 35)}-${String(1 + ((n + i) % 12)).padStart(2, '0')}-01`, lease_term: [99, 125, 999, 99][(n + i) % 4], ground_rent: [250, 100, 0, 350][(n + i) % 4] });
    const total = b.units_count * (2100 + i * 90);
    HEADS.forEach(([heading, pc], k) => { const bud = Math.round(total * pc / 100) * 100; budget.push({ id: `${b.id}-h${k}`, building_id: b.id, year_end: yearEndOf(day(0)), heading, budget: bud, actual: Math.round(bud * (.6 + ((i + k * 3) % 6) * .1) / 10) * 10 }); });
  });
  Object.assign(units.find(u => u.building_id === 'b0' && u.unit === '42')!, { leaseholder: 'Patel', tenant: null, balance: 612 });
  Object.assign(units.find(u => u.building_id === 'b0' && u.unit === '18')!, { leaseholder: 'Okafor', tenant: 'Reed', balance: 0 });
  const now = new Date().toISOString();
  const T = (ref: string, b: string, title: string, category: string, priority: Task['priority'], stage: number, due: number, visibility: Task['visibility'], description: string, internal: string | null): Task =>
    ({ id: 't-' + ref, org_id: ORG, building_id: b, ref, title, category, priority, stage, due: day(due), owner_id: null, visibility, description, internal_note: internal, repeat: null, created_by: 'u-kadri', created_at: now, updated_at: now, updated_by: 'u-kadri' });
  const tasks = [
    T('T101', 'b0', 'Communal water ingress investigation', 'Maintenance', 'Critical', 3, -17, 'Residents', 'Contractor instructed; attendance date not confirmed.', 'Recurring water ingress. Check electrical safety before attendance.'),
    T('T102', 'b0', 'Fire door inspection evidence', 'Compliance', 'High', 1, -15, 'Internal', 'Awaiting evidence review.', 'Certificate missing from register; compliance not verified.'),
    T('T103', 'b0', 'Lift repair quotation', 'Maintenance', 'Medium', 2, 9, 'Residents', 'Quotation review underway; no works date confirmed.', 'Compare contractor quotes before approval.'),
    T('T104', 'b1', 'Communal lighting replacement', 'Maintenance', 'Medium', 2, 8, 'Residents', 'Replacement parts under review.', 'Await contractor specification.'),
    T('T105', 'b0', 'Service charge variance review', 'Finance', 'Low', 1, 12, 'Internal', 'Budget query being reviewed.', 'Finance records restricted.'),
    ...['Gutter clearance', 'Entry phone fault', 'Bin store door repair', 'Roof inspection after storm', 'Car park gate service', 'Stairwell redecoration', 'Garden boundary fence']
      .map((t, k) => T('T' + (106 + k), 'b' + (k + 2), t, 'Maintenance', k % 3 === 0 ? 'High' : 'Medium', k % 4, k * 6 - 8, 'Residents', 'Being arranged with the contractor.', null)),
  ];
  return {
    people: [p('u-dana', 'Dana Whitfield', 'Dana', 'ceo', 'CEO'), p('u-alex', 'Alex Morgan', 'Alex', 'senior', 'Senior Manager'), p('u-kadri', 'Kadri Tamm', 'Kadri', 'kcm', 'Key Client Manager'),
      p('u-naim', 'Naim', 'Naim', 'admin', 'Master Admin'), p('u-marc', 'Marc', 'Marc', 'admin', 'Master Admin'),
      p('u-priya', 'Priya Patel', 'Priya', 'leaseholder', 'Leaseholder', { building_id: 'b0', unit_id: 'b0-u42' }), p('u-sam', 'Sam Reed', 'Sam', 'tenant', 'Tenant', { building_id: 'b0', unit_id: 'b0-u18' })],
    buildings, staff: [], units, budget, tasks, steps: [], notes: [], activity: [], seq: 1, ...seed2(buildings), letters: seed3(units), ...({} as Pick<Store, 'emails' | 'notices' | 'notice_reads' | 'clients' | 'contractors' | 'purchase_orders' | 'invoices' | 'bank_accounts' | 'bank_tx' | 'manual_payments' | 'reconciliations'>),
  };
}

export const inspTitle = (d: string) => 'Monthly site inspection: ' + new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const LOGINS: Record<string, string> = { maya: 'u-maya', tom: 'u-tom', dana: 'u-dana', alex: 'u-alex', kadri: 'u-kadri', jordan: 'u-jordan', naim: 'u-naim', marc: 'u-marc', 'flat42.patel': 'u-priya', 'flat18.reed': 'u-sam' };

export class DemoApi extends DataApi {
  readonly demo = true;
  private s: Store;
  private me: Profile | null = null;
  private subs = new Set<(t: string) => void>();
  private mine = new Set<(a: Activity) => void>();
  /** Demo seal: each entry's hash covers the one before it, as in the database. */
  private seal(prev: string, a: Activity) {
    const txt = [prev, a.seq, a.building_id, a.table_name, a.row_id, a.action, a.actor_id, a.at, JSON.stringify(a.before), JSON.stringify(a.after)].join('|');
    let h1 = 0x811c9dc5, h2 = 0x01000193; for (let i = 0; i < txt.length; i++) { const c = txt.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0; }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }
  private bc = 'BroadcastChannel' in window ? new BroadcastChannel('jfm-demo') : null;

  constructor() {
    super();
    let s: Store | null = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* fresh start */ }
    this.s = s ?? seed();
    if (!this.s.assets) Object.assign(this.s, seed2(this.s.buildings)); // demo data saved before alpha 2
    if (!this.s.letters) this.s.letters = seed3(this.s.units); // before alpha 3
    seed4(this.s); cxSeed(this.s, LOGINS); seedSchedules(this.s);
    if (!this.s.demands) { // V15: demands; fictional landlords on three demo buildings so a run can be tried
      this.s.demands = []; this.s.demand_settings = { summary: null, by: null, at: null };
      const L: Record<string, [string, string]> = { b0: ['Saffron Square Freehold Ltd', '20 Example Wharf, London SE1 0AA'], b1: ['Spline Place Management Company Ltd', '4 Sample Row, London E1 0BB'], b2: ['Beta Road RTM Company Ltd', '9 Demo Lane, London N1 0CC'] };
      for (const b of this.s.buildings) if (L[b.id]) { b.landlord_name = L[b.id][0]; b.landlord_address = L[b.id][1]; b.notices_address = 'JFM, 1 Placeholder Street, London W1A 0ZZ'; }
    }
    if (!(this.s as any).geo1) { // V15.1: outward codes so contractors can be sorted by distance (fictional streets)
      (this.s as any).geo1 = true; const OC = ['SE1', 'E14', 'N1', 'SW11', 'W2', 'NW1', 'E1', 'SE16', 'W6', 'N7', 'SW8', 'E3'], CO = ['SE15', 'E1', 'N7', 'SW9', 'W3', 'NW10', 'E15', 'SE10', 'CR0', 'HA0'];
      this.s.buildings.forEach((b, i) => { if (b.site?.['address'] && !/[A-Z]{1,2}\d/.test(b.site['address'])) b.site['address'] += ' ' + OC[i % OC.length]; });
      this.s.contractors.forEach((c, i) => { c.details = { ...(c.details ?? {}), postcode: c.details?.['postcode'] ?? CO[i % CO.length] }; });
    }
    if (!this.s.commercial) { // V15.3: one fictional shop on Spline Place
      this.s.commercial = []; const shop = this.s.units.filter(u => u.building_id === 'b1').slice(-1)[0];
      if (shop) { shop.use = 'Commercial'; shop.leaseholder = 'Corner Coffee Ltd';
        this.s.commercial.push({ id: 'cl-demo-1', building_id: 'b1', unit_id: shop.id, tenant: 'Corner Coffee Ltd', contact_email: 'accounts@corner.example', start_date: '2022-06-24', end_date: '2032-06-23', rent: 24000, frequency: 'Quarterly', vat: true,
          review_date: '2027-06-24', review_basis: 'Open market', break_date: '2027-06-24', break_notice_months: 6, deposit: 6000, notes: 'Fictional demo lease.' }); }
    }
    if (!this.s.people.some(x => x.id === 'u-jordan')) { // V14.7: an account manager on Saffron Square and Spline Place
      const k = this.s.people.find(x => x.id === 'u-kadri')!;
      this.s.people.push({ ...k, id: 'u-jordan', full_name: 'Jordan Hale', short_name: 'Jordan', role: 'staff', title: 'Account Manager', email: 'jordan@jfm.example', sees_all: false, prefs: {} } as Profile);
      this.s.staff.push({ building_id: 'b0', profile_id: 'u-jordan' }, { building_id: 'b1', profile_id: 'u-jordan' });
    }
    if (this.s.purchase_orders && !this.s.purchase_orders.some((x: any) => x.id === 'demo-cx-po1') && this.s.contractors.some((c: any) => c.id === 'con0')) { // V17: a new job waiting for Northway
      const at = new Date(Date.now() - 2 * 36e5).toISOString(), nd = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
      (this.s.purchase_orders as any[]).push({ id: 'demo-cx-po1', building_id: 'b0', ref: '23598', lines: [{ d: 'Lift 2 landing door sensor, replace', qty: 1, price: 420 }, { d: 'Engineer call out and testing', qty: 1, price: 95 }], quote_ref: 'Q330', invoice_to: null, task_id: null, contractor_id: 'con0', scope: 'Lift 2 landing door sensor replacement', schedule: 'Schedule B, Block', heading: 'Lifts', amount: 515, needed_by: nd, status: 'Issued', raised_by: 'u-kadri', decided_by: 'u-kadri', decided_at: at, reason: null, created_at: at, cx_sent: at, cx_status: 'New', cx_pct: null, cx_updates: [{ at, by: 'JFM', status: 'New', note: 'Works order issued to you' }], cx_photos: [] });
      (this.s.notifications as any[]).unshift({ id: 'nt-demo-cx1', to_id: 'u-con0', body: 'New works order 23598 at Saffron Square: Lift 2 landing door sensor replacement. £515.00 + VAT.', urgent: false, link: '/contractor', task_id: null, created_at: at, read_at: null });
    }
    { const b0 = this.s.buildings.find(x => x.id === 'b0') as any; if (b0 && !b0.site?.access) b0.site = { ...(b0.site ?? {}), access: 'Key safe by the bin store; the concierge gives the code', parking: b0.site?.parking ?? 'Visitor bays 1 and 2, sign in with the concierge', contacts: 'Concierge 020 7946 0000, 8am to 8pm' }; }
    if (this.s.activity.some(a => a.seq == null)) { let prev = 'start', n = 0; for (const a of [...this.s.activity].reverse()) { a.seq = ++n; a.hash = this.seal(prev, a); prev = a.hash; } }
    /* Another tab saved: the message can arrive before that tab's save is readable here, so the reload waits for the
       storage event too (V20.4). */
    if (this.bc) this.bc.onmessage = e => {
      const t = String(e.data), before = this.raw(); this.lastTable = t;
      const tryNow = (n: number) => { const now = this.raw(); if (now !== before || n > 40) { this.reload(); this.lastTable = null; this.subs.forEach(cb => cb(t)); } else setTimeout(() => tryNow(n + 1), 25); };
      tryNow(0);
    };
    addEventListener('storage', e => { if (e.key === KEY && this.lastTable) { this.reload(); const t = this.lastTable; this.lastTable = null; this.subs.forEach(cb => cb(t)); } });
    setTimeout(() => this.reminders(), 3000); setInterval(() => this.reminders(), 15 * 60e3); setInterval(() => this.taskReminders(), 20e3);
  }
  private lastTable: string | null = null;
  private lastRaw = '';
  /** What this tab last read or wrote, to tell when another tab's save has arrived. */
  private raw() { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } }
  private reload() { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) this.s = s; } catch { /* keep */ } }
  private save(table: string) {
    if (table === 'purchase_orders') (this as any).cxScan?.();
    try { localStorage.setItem(KEY, JSON.stringify(this.s)); } catch { /* storage full */ }
    this.bc?.postMessage(table); this.subs.forEach(cb => cb(table));
  }
  private id(p: string) { return `${p}-${Date.now().toString(36)}-${(this.s.seq++).toString(36)}`; }
  private log(table: string, row: { id: string; building_id?: string | null; [k: string]: any }, action: string, before: any, after: any, buildingId?: string | null) {
    if (table === 'invoices' && before && after && before.status !== after.status) (cx17 as any).cxInvoiceNews.apply(this, [after]);
    const last = this.s.activity.find(x => x.seq != null);
    const a: Activity = { id: this.s.seq++, building_id: buildingId ?? row.building_id ?? null, table_name: table, row_id: row.id, action, actor_id: this.me?.id ?? null, at: new Date().toISOString(), before, after, seq: (last?.seq ?? 0) + 1 };
    a.hash = this.seal(last?.hash ?? 'start', a);
    this.s.activity.unshift(a);
    const copy = this.clone(a); setTimeout(() => this.mine.forEach(cb => cb(copy)), 120);
  }
  private clone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }
  private seesBuilding(b: Building) {
    const p = this.me; if (!p) return false;
    if (!isStaff(p)) return p.building_id === b.id;
    if (p.finance === 'auditor') return ((this.s as any).staff ?? []).some((x: any) => x.building_id === b.id && x.profile_id === p.id);
    return true;   // V19.7: everyone working can open every building
  }
  private canSeeTask(t: Task) {
    const p = this.me; if (!p) return false;
    if (t.assign?.to === p.id) return true;
    if (!t.building_id) return t.owner_id === p.id;
    const b = this.s.buildings.find(x => x.id === t.building_id); if (!b || !this.seesBuilding(b)) return false;
    return isStaff(p) || t.visibility === 'Residents';
  }
  private mustEdit(buildingId: string | null) {
    if (!isStaff(this.me)) throw new Error('Only JFM staff can change this.');
    if (this.me?.finance === 'auditor') throw new Error('This is a view only account. Nothing was changed.');
    if (buildingId) { const b = this.s.buildings.find(x => x.id === buildingId); if (!b || !this.seesBuilding(b)) throw new Error('You are not on this building.'); }
  }

  async resetPassword(_email: string) { /* demo: nothing to send */ }
  async signIn(user: string, password: string, keep = false) {
    seedRmc19(this.s as any);
    const u = user.trim().toLowerCase().replace(/@.*$/, ''), id = LOGINS[u] ?? this.s.logins?.[u];
    if (!id || password !== 'jfm2026') throw new Error('Wrong username or password.');
    this.me = this.s.people.find(p => p.id === id)!; sessionStorage.setItem(KEY + '_me', id); if (keep) localStorage.setItem(KEY + '_keep', id); else localStorage.removeItem(KEY + '_keep'); return this.me;
  }
  async restore() { const id = sessionStorage.getItem(KEY + '_me') ?? (() => { const k = localStorage.getItem(KEY + '_keep'); if (k) sessionStorage.setItem(KEY + '_me', k); return k; })(); this.me = this.s.people.find(p => p.id === id) ?? null; return this.me; }
  async signOut() { localStorage.removeItem(KEY + '_keep'); sessionStorage.removeItem(KEY + '_me'); sessionStorage.removeItem(KEY + '_from'); this.me = null; }
  async viewAs(profileId: string) {
    const fromId = this.viewingFrom() ?? this.me?.id, from = this.s.people.find(p => p.id === fromId);
    if (from?.role !== 'admin') throw new Error('Only a master admin can view as another account.');
    const t = this.s.people.find(p => p.id === profileId); if (!t) throw new Error('That account is not in your company.');
    if (t.role === 'admin') throw new Error('You cannot view as another master admin.');
    sessionStorage.setItem(KEY + '_from', from.id); sessionStorage.setItem(KEY + '_me', t.id); this.me = t;
    this.log('profiles', { id: t.id }, 'update', null, { view_as: t.short_name, by: from.short_name }); this.save('profiles'); return this.clone(t);
  }
  async backToMe() {
    const id = this.viewingFrom(); if (!id) return this.me!;
    sessionStorage.removeItem(KEY + '_from'); sessionStorage.setItem(KEY + '_me', id); this.me = this.s.people.find(p => p.id === id)!; return this.clone(this.me);
  }
  async draftTasks(subject: string, body: string, ctx: { from?: string; buildings?: { id: string; name: string }[] } = {}) { return { ...emailDraft(subject, body, ctx), ai: false }; }
  viewingFrom() { return sessionStorage.getItem(KEY + '_from'); }
  async people() { return this.clone(this.s.people); }
  async units(b: string) {
    const p = this.me; if (!p || p.role === 'tenant') return [];
    return this.clone(this.s.units.filter(u => u.building_id === b && (isStaff(p) ? this.seesBuilding(this.s.buildings.find(x => x.id === b)!) : u.id === p.unit_id)));
  }
  async updateUnit(id: string, patch: Partial<Unit>) {
    const u = this.s.units.find(x => x.id === id); if (!u) throw new Error('Flat not found.'); this.mustEdit(u.building_id);
    if ('unit_code' in patch) {
      const c = String(patch.unit_code ?? '').trim().toUpperCase() || unitCodeOf(this.s.buildings.find(b => b.id === u.building_id)!, u.unit);
      if (this.s.units.some(x => x.id !== u.id && (x.unit_code ?? '').toLowerCase() === c.toLowerCase())) throw new Error(`Unit code ${c} is already used by another flat. Every flat needs its own code.`);
      patch = { ...patch, unit_code: c };
    }
    const before = this.clone(u); Object.assign(u, patch, { id: u.id, building_id: u.building_id });
    this.log('units', u, 'update', before, this.clone(u)); this.save('units'); return this.clone(u);
  }
  async budget(b: string) { return this.me?.role === 'tenant' ? [] : this.clone(this.s.budget.filter(x => x.building_id === b && this.seesBuilding(this.s.buildings.find(y => y.id === b)!))); }
  /** V23.11: the same as task_kind_rules and task_is_work in the database. */
  ordered(id: string) { return this.s.purchase_orders.some(p => (p as any).task_id === id && !['Rejected', 'Cancelled'].includes(p.status)) || ((this.s as any).quote_requests ?? []).some((q: any) => q.task_id === id && q.status === 'Open'); }
  sortKinds() { for (const t of this.s.tasks) { if (!t.building_id) { t.kind = 'Task'; continue; } if (t.kind !== 'Work' && this.ordered(t.id)) t.kind = 'Work'; t.kind ??= guessKind(t); } }
  async tasks(o: { buildingId?: string; personal?: boolean; assigned?: boolean }) {
    this.sortKinds();
    /* V18.1: residents only ever get the public fields of a work (as resident_works() in the database). */
    if (this.me && ['leaseholder', 'tenant'].includes(this.me.role)) return (o.buildingId && !o.personal && !o.assigned) ? this.clone((flats181 as any).resWorks.call(this, o.buildingId)) as Task[] : [];
    return this.clone(this.s.tasks.filter(t => this.canSeeTask(t) && (!o.buildingId || t.building_id === o.buildingId) && (!o.personal || (!t.building_id && t.owner_id === this.me?.id)) && (!o.assigned || t.assign?.to === this.me?.id)));
  }
  async createTask(n: NewTask) {
    this.mustEdit(n.building_id);
    const now = new Date().toISOString(), t: Task = { ...n, id: this.id('t'), org_id: ORG, ref: null, stage: 0, repeat: null, created_by: this.me!.id, created_at: now, updated_at: now, updated_by: this.me!.id };
    if (!t.title?.trim()) throw new Error('Add a title.');
    t.kind = t.building_id ? t.kind ?? guessKind(t) : 'Task';
    this.s.tasks.unshift(t); this.log('tasks', t, 'insert', null, t); this.save('tasks'); this.added(t); return this.clone(t);
  }
  /** The same as calendar_tell() in the database. */
  async calendarTell(ids: string[]) {
    const me = this.me; if (!isStaff(me)) return;
    for (const b of this.s.buildings) {
      const L = this.s.tasks.filter(t => ids.includes(t.id) && t.building_id === b.id && t.created_by === me!.id && t.due && t.stage < 4 && !(t.source === 'Raised from site inspection' && !t.insp_key)).sort((a, z) => a.due!.localeCompare(z.due!)); if (!L.length) continue;
      const t = L[0], k = L.filter(x => x.kind === 'Task').length, due = new Date(t.due + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
      const body = L.length === 1 ? `${me!.short_name} added to the ${b.name} calendar: ${t.title} (${t.kind === 'Task' ? 'task' : 'work'}), due ${due}.` : `${me!.short_name} added ${L.length} ${k === L.length ? 'tasks' : k ? 'works and tasks' : 'works'} to the ${b.name} calendar. The first is due ${due}.`;
      const to = new Set([b.lead_id, ...L.map(x => x.owner_id), ...this.s.staff.filter(x => x.building_id === b.id).map(x => x.profile_id)].filter((x): x is string => !!x && x !== me!.id));
      if (L.length === 1 && t.assign?.status === 'Sent' && t.assign.to) to.delete(t.assign.to);
      to.forEach(id => { const p = this.s.people.find(x => x.id === id); if (p && isStaff(p) && p.active !== false && p.finance !== 'auditor') this.s.notifications.unshift({ id: this.id('nt'), to_id: id, body, urgent: false, task_id: null, link: `/buildings/${b.id}?tab=calendar&spot=${t.id}`, created_at: new Date().toISOString(), read_at: null }); });
    }
    this.save('notifications');
  }
  async updateTask(id: string, patch: Partial<Task>) {
    const t = this.s.tasks.find(x => x.id === id); if (!t || !this.canSeeTask(t)) throw new Error('Task not found.');
    const mine = t.assign?.to === this.me?.id; if (!mine) this.mustEdit(t.building_id); else if (!isStaff(this.me)) throw new Error('Only JFM staff can change this.');
    const before = this.clone(t); patch = { ...patch };
    if (patch.kind === 'Task' && t.kind !== 'Task' && this.ordered(id)) throw new Error('This has a works order or quotes being collected, so it stays under Works.');
    if ('assign' in patch) this.assignRules(t, patch);
    if ('remind' in patch && patch.remind !== t.remind) patch.reminded = false;   // same as the database trigger remind_reset
    Object.assign(t, patch, { updated_at: new Date().toISOString(), updated_by: this.me!.id });
    if (t.repeat && t.stage === 4 && before.stage !== 4 && !t.next_id) {   // same as the database trigger spawn_repeat
      const nid = this.id('t'), due = nextDue(t.due ?? day(0), t.repeat), now = new Date().toISOString();
      this.s.tasks.push({ ...this.clone(t), id: nid, stage: 0, due, assign: null, next_id: null, created_at: now, updated_at: now, created_by: this.me!.id, source: 'Repeats every ' + t.repeat });
      this.s.steps.filter(x => x.task_id === t.id).forEach(x => this.s.steps.push({ ...x, id: this.id('s'), task_id: nid, done: false, done_by: null, done_at: null }));
      t.next_id = nid; this.save('task_steps');
    }
    this.log('tasks', t, 'update', before, this.clone(t)); this.save('tasks'); return this.clone(t);
  }
  /** The same rules as the database trigger assign_rules. */
  private assignRules(t: Task, patch: Partial<Task>) {
    const a = patch.assign as Assign, o = t.assign ?? null, me = this.me!.id, now = new Date().toISOString(); if (!a) return;
    const can = !t.building_id || isTop(this.me) || this.seesBuilding(this.s.buildings.find(b => b.id === t.building_id)!);
    if (a.status === 'Sent' && (o?.status !== 'Sent' || a.to !== o?.to)) {
      if (!(can || o?.to === me)) throw new Error('You cannot assign this work.');
      const p = this.s.people.find(x => x.id === a.to);
      if (!p || !isStaff(p) || p.active === false) throw new Error('Choose a colleague.');
      if (p.away) throw new Error(`${p.short_name} is away. Send it to their cover instead.`);
      if (p.id === me) throw new Error('You cannot assign work to yourself. Make yourself responsible instead.');
      if (o?.status === 'Escalated' && !String(a.note ?? '').trim()) throw new Error('Write a note when you choose who takes it.');
      patch.assign = { ...a, from: me, at: now, seen_at: null };
    } else if ((a.status === 'Accepted' || a.status === 'Declined') && o?.status === 'Sent') {
      if (o.to !== me) throw new Error('Only the person it was sent to can answer.');
      if (a.status === 'Declined' && !String(a.reason ?? '').trim()) throw new Error('Say why you are declining.');
      patch.assign = { ...a, answered_at: now }; if (a.status === 'Accepted') patch.owner_id = me;
    } else if (a.status === 'Escalated') { if (o?.from !== me && !isTop(this.me)) throw new Error('Only the sender can send this to a manager.'); patch.assign = { ...a, escalated_at: now }; }
    else if (a.status === 'Taken back') { if (o?.from !== me && !isTop(this.me)) throw new Error('Only the sender can take this back.'); patch.owner_id = me; }
    else if (a.status === 'Handed back' && o?.status === 'Accepted') { if (o.to !== me) throw new Error('Only the person doing the work can hand it back.'); if (!String(a.reason ?? '').trim()) throw new Error('Say why you are handing it back.'); patch.owner_id = o.from ?? null; }
    else if (a.status === o?.status && a.seen_at && !o?.seen_at) { /* seen */ }
    else if (a.status === o?.status && a.new_due_ok != null) { if (o?.from !== me) throw new Error('Only the sender can agree a new date.'); if (a.new_due_ok && o?.new_due) patch.due = o.new_due; }
    else throw new Error('That change to the assignment is not allowed.');
  }
  /** Demo stand in for the database's reminder job (runs every 15 minutes on the live database). */
  /** Same as the database job task_reminders: each due reminder goes to the bell once. */
  taskReminders() {
    const now = new Date().toISOString(); let n = 0;
    this.s.tasks.filter(t => t.remind && !t.reminded && t.remind <= now && t.stage < 4).forEach(t => {
      this.s.notifications.unshift({ id: this.id('nt'), to_id: (t.owner_id ?? t.created_by)!, body: `Reminder: ${t.title}${t.due ? ', due ' + fmtDate(t.due) : ''}`, urgent: false, task_id: t.id, created_at: now, read_at: null }); t.reminded = true; n++;
    });
    if (n) this.save('notifications'); return n;
  }
  reminders() {
    const now = Date.now(), H = 3600e3, tops = this.s.people.filter(p => (p.role === 'ceo' || p.role === 'senior') && !p.away).map(p => p.id); let n = 0;
    const note = (to: string, body: string, task_id: string, urgent = false) => this.s.notifications.unshift({ id: this.id('nt'), to_id: to, body, urgent, task_id, created_at: new Date().toISOString(), read_at: null });
    this.s.tasks.filter(t => t.stage < 4 && t.assign && ['Sent', 'Escalated'].includes(t.assign.status)).forEach(t => {
      const a: any = t.assign;
      if (a.status === 'Sent' && Date.parse(a.at) < now - 24 * H && !a.r24) { note(a.to, `Reminder: ${t.title} is waiting for you to accept or decline.`, t.id); a.r24 = new Date().toISOString(); n++; }
      if (a.status === 'Sent' && Date.parse(a.at) < now - 48 * H && !a.r48) { tops.forEach(x => note(x, `Urgent: ${t.title} has had no answer for 48 hours.`, t.id, true)); a.r48 = new Date().toISOString(); n++; }
      if (a.status === 'Escalated' && Date.parse(a.escalated_at) < now - 4 * H && !a.r4) { tops.forEach(x => note(x, `Still waiting: choose who takes ${t.title}.`, t.id, true)); if (a.from) note(a.from, `${t.title} is still waiting for a manager. They have been reminded.`, t.id); a.r4 = new Date().toISOString(); n++; }
    });
    if (n) { this.save('notifications'); this.save('tasks'); } return n;
  }
  async notices() { return this.clone(this.s.notifications.filter(n => n.to_id === this.me?.id).slice(0, 60).map(n => ({ ...n, link: demoGo(this.s, this.me, n, this.spotLink(n)) }))) as any; }
  /** V19.5: as notification_spot() in the database: point quote and report alerts at the exact item. */
  private spotLink(n: any) {
    const l: string | null = n.link ?? null; if (!l || !l.startsWith('/buildings/') || l.includes('spot=')) return l;
    const b = l.slice(11).split('?')[0].split('/')[0], S: any = this.s;
    const q = /\((Q\d+)\)/.exec(n.body)?.[1]; if (q) { const r = (S.quote_requests ?? []).find((x: any) => x.ref === q && x.building_id === b); if (r) return `/buildings/${b}?tab=quotes&spot=${r.id}`; }
    const br = /\((BR\d+)\)/.exec(n.body)?.[1] ?? /report (BR\d+)/.exec(n.body)?.[1]; if (br) { const r = (S.resident_reports ?? []).find((x: any) => x.ref === br && x.building_id === b); if (r) return `/buildings/${b}?tab=reports&spot=${r.id}`; }
    return l;
  }
  async markRead(ids: string[]) { const now = new Date().toISOString(); this.s.notifications.forEach(n => { if (ids.includes(n.id) && n.to_id === this.me?.id) n.read_at = now; }); this.save('notifications'); }
  async staffLinks() { return isStaff(this.me) ? this.clone(this.s.staff) as StaffLink[] : []; }
  private mustTop() { if (!isTop(this.me)) throw new Error('Only the CEO or a senior manager can change this.'); }
  async setStaff(building_id: string, profile_id: string, on: boolean) {
    this.mustTop(); const has = this.s.staff.some(x => x.building_id === building_id && x.profile_id === profile_id);
    if (on && !has) this.s.staff.push({ building_id, profile_id }); if (!on) this.s.staff = this.s.staff.filter(x => !(x.building_id === building_id && x.profile_id === profile_id));
    this.log('building_staff', { id: profile_id, building_id }, on ? 'insert' : 'delete', on ? null : { building_id, profile_id }, on ? { building_id, profile_id } : null); this.save('building_staff');
  }
  async updateBuilding(id: string, patch: Partial<Building>) {
    this.mustTop(); const b = this.s.buildings.find(x => x.id === id); if (!b) throw new Error('Building not found.');
    const before = this.clone(b); Object.assign(b, patch, { id }); this.log('buildings', b, 'update', before, this.clone(b), id); this.save('buildings'); return this.clone(b);
  }
  async updateProfile(id: string, patch: Partial<Profile>) {
    const p = this.s.people.find(x => x.id === id); if (!p) throw new Error('Person not found.'); const me = this.me!;
    if (id !== me.id) this.mustTop();
    if (patch.finance !== undefined && patch.finance !== p.finance) throw new Error('Only the CEO or a master admin can give accountant access.');
    if (patch.role && patch.role !== p.role) { if (id === me.id) throw new Error('You cannot change your own role.'); if ((patch.role === 'admin' || p.role === 'admin') && me.role !== 'admin') throw new Error('Only a master admin can change a master admin.'); }
    if (patch.sees_all !== undefined && patch.sees_all !== p.sees_all && !isTop(me)) throw new Error('Only the CEO or a senior manager can change who sees every building.');
    const before = this.clone(p); Object.assign(p, patch, { id }); if (id === me.id) this.me = p;
    this.log('profiles', p as any, 'update', before, this.clone(p), null); this.save('profiles'); return this.clone(p);
  }
  async addEmployee(n: { full_name: string; short_name: string; email: string; title: string; role: Profile['role']; sees_all: boolean }) {
    this.mustTop(); if (!n.full_name.trim() || !n.short_name.trim()) throw new Error('Give their name.');
    if (this.s.people.some(p => p.email && p.email.toLowerCase() === n.email.toLowerCase())) throw new Error('Someone already has that email address.');
    const p: Profile = { id: this.id('u'), org_id: ORG, full_name: n.full_name.trim(), short_name: n.short_name.trim(), role: n.role, title: n.title, sees_all: n.sees_all, away: false, building_id: null, unit_id: null, cover_id: null, active: true, email: n.email.trim() };
    this.s.people.push(p); LOGINS[p.short_name.toLowerCase()] = p.id; this.s.logins = { ...(this.s.logins ?? {}), [p.short_name.toLowerCase()]: p.id };
    this.log('profiles', p as any, 'insert', null, p, null); this.save('profiles'); return this.clone(p);
  }
  async emails(b: string | null) {
    const me = this.me!; if (b) { const bl = this.s.buildings.find(x => x.id === b); if (!isStaff(me) || !bl || !this.seesBuilding(bl)) return []; }
    return this.clone(this.s.emails.filter(e => b ? e.building_id === b : e.owner_id === me.id).sort((a, z) => z.created_at.localeCompare(a.created_at)));
  }
  async sendEmail(e: Partial<Email>) {
    if (e.building_id) this.mustEdit(e.building_id); else if (!isStaff(this.me)) throw new Error('Only JFM staff can send email.');
    if ((e.rcpts ?? []).some(r => r.kind === 'tenant') && MONEY.test((e.subject ?? '') + ' ' + (e.body ?? ''))) throw new Error('This email mentions money and has tenants on it. Send it to leaseholders only.');
    const r: Email = { id: this.id('em'), building_id: e.building_id ?? null, owner_id: e.building_id ? null : this.me!.id, dir: 'out', from_name: this.me!.full_name, from_email: null, to_text: e.to_text ?? '', rcpts: e.rcpts ?? [], subject: e.subject || '(no subject)', body: e.body ?? '', files: e.files ?? [], status: 'Sent', sent_by: this.me!.id, read_at: new Date().toISOString(), task_ids: [], reply_to: e.reply_to ?? null, created_at: new Date().toISOString() };
    this.s.emails.unshift(r); this.log('emails', r as any, 'insert', null, r, r.building_id); this.save('emails'); return this.clone(r);
  }
  async markEmail(id: string, patch: Partial<Pick<Email, 'read_at' | 'task_ids'>>) {
    const e = this.s.emails.find(x => x.id === id); if (!e) return; if (e.building_id) this.mustEdit(e.building_id); else if (e.owner_id !== this.me?.id) throw new Error('Not yours.');
    Object.assign(e, patch); this.save('emails');
  }
  async report(building_id: string, subject: string, body: string) {
    const me = this.me!; if (isStaff(me) || me.building_id !== building_id) throw new Error('You can only write to your own building.');
    if (!subject.trim() || !body.trim()) throw new Error('Say what the problem is.');
    const b = this.s.buildings.find(x => x.id === building_id)!, u = this.s.units.find(x => x.id === me.unit_id);
    const r: Email = { id: this.id('em'), building_id, owner_id: null, dir: 'in', from_name: me.full_name + (u ? `, Flat ${u.unit}` : ''), from_email: null, to_text: b.inbox_email, rcpts: [], subject: subject.trim(), body: body.trim(), status: 'Received', sent_by: me.id, read_at: null, task_ids: [], reply_to: null, created_at: new Date().toISOString() };
    this.s.emails.unshift(r); this.log('emails', r as any, 'insert', null, r, building_id); this.save('emails');
  }
  async noticeReads(b: string) { const ids = new Set(this.s.notices.filter(n => n.building_id === b).map(n => n.id)); return isStaff(this.me) ? this.clone(this.s.notice_reads.filter(r => ids.has(r.notice_id))) : this.clone(this.s.notice_reads.filter(r => r.profile_id === this.me?.id && ids.has(r.notice_id))); }
  async addDocument(d: any, file: File | null) {
    if (!file) return this.insert<Doc>('documents', d); if (file.size > 25 * 1048576) throw new Error(`${file.name} is over 25 MB.`);
    const r = await this.insert<Doc>('documents', { ...d, storage_path: `${d.building_id}/${Date.now()}-${file.name}`, size_bytes: file.size }); await idbPut(r.id, file); return r;
  }
  async attachDocument(d: Doc, file: File) {
    if (d.storage_path) throw new Error('This document already has its file. Add the new one as its own document.'); if (file.size > 25 * 1048576) throw new Error(`${file.name} is over 25 MB.`);
    await idbPut(d.id, file); return this.update<Doc>('documents', d.id, { storage_path: `${d.building_id}/${Date.now()}-${file.name}`, size_bytes: file.size });
  }
  async documentUrl(d: Doc) { if (!this.canRead('documents', d)) return null; const b = await idbGet(d.id).catch(() => null); return b ? URL.createObjectURL(b) : null; }
  async removeDocument(d: Doc) { await this.remove('documents', d.id); }
  async letterUpload(b: string, f: File) { const { data, ...x } = await this.noticeUpload(b, f); const S: any = this.s; (S.letter_files ??= {})[x.path] = data; this.save('letters'); return x; }
  async letterFile(path: string) { const ok = (L: any[]) => L.some(l => (l.files ?? []).some((z: any) => z.path === path) && this.canRead('letters', l)); return isStaff(this.me) || ok(this.s.letters) ? (this.s as any).letter_files?.[path] ?? null : null; }
  async noticeUpload(b: string, f: File) {
    if (f.size > 2e6) throw new Error(`${f.name} is over 2 MB, the most the demo keeps on this device.`);
    const data = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(new Error('The file could not be read.')); r.readAsDataURL(f); });
    return { name: f.name, path: `${b}/${Date.now()}-${f.name}`, size: f.size, type: f.type, data };
  }
  async noticeFile(path: string) { for (const n of this.s.notices ?? []) for (const f of (n as any).files ?? []) if (f.path === path) return f.data ?? null; return null; }
  async readNotice(notice_id: string) { if (!this.s.notice_reads.some(r => r.notice_id === notice_id && r.profile_id === this.me!.id)) { this.s.notice_reads.push({ notice_id, profile_id: this.me!.id, read_at: new Date().toISOString() }); this.save('notice_reads'); } }
  async clients() { return isStaff(this.me) ? this.clone(this.s.clients) : []; }
  async saveClient(c: Partial<Client>) {
    this.mustTop(); if (!c.name?.trim()) throw new Error('Give the client a name.');
    let r = c.id ? this.s.clients.find(x => x.id === c.id) : undefined; const before = r ? this.clone(r) : null;
    if (r) Object.assign(r, c); else { r = { id: this.id('c'), name: c.name.trim(), kind: c.kind ?? null, contact: null, email: null, phone: null, address: null, company_no: null, client_since: null, renewal: null, fee: null, manager_id: null, ...c } as Client; this.s.clients.push(r); }
    this.log('clients', r as any, before ? 'update' : 'insert', before, this.clone(r), null); this.save('clients'); return this.clone(r);
  }
  private taskOf(taskId: string) { const t = this.s.tasks.find(x => x.id === taskId); if (!t || !this.canSeeTask(t) || (!isStaff(this.me) && t.assign?.to !== this.me?.id)) throw new Error('Task not found.'); return t; }
  async steps(taskId: string) { this.taskOf(taskId); return this.clone(this.s.steps.filter(x => x.task_id === taskId).sort((a, z) => a.position - z.position)); }
  async addStep(task_id: string, body: string, position: number, extra: { owner_id?: string | null; due?: string | null } = {}) {
    const t = this.taskOf(task_id); this.mustEdit(t.building_id);
    const st: TaskStep = { id: this.id('s'), task_id, body: body.slice(0, 120), position, done: false, done_by: null, done_at: null, owner_id: extra.owner_id ?? null, due: extra.due ?? null };
    this.s.steps.push(st); this.log('task_steps', { id: task_id }, 'insert', null, st, t.building_id); this.save('task_steps'); return this.clone(st);
  }
  async setStep(id: string, done: boolean) {
    const st = this.s.steps.find(x => x.id === id); if (!st) return; const t = this.taskOf(st.task_id); this.mustEdit(t.building_id);
    const before = this.clone(st); Object.assign(st, { done, done_by: done ? this.me!.id : null, done_at: done ? new Date().toISOString() : null });
    this.log('task_steps', { id: st.task_id }, 'update', before, this.clone(st), t.building_id); this.save('task_steps');
  }
  async deleteStep(id: string) {
    const i = this.s.steps.findIndex(x => x.id === id); if (i < 0) return; const t = this.taskOf(this.s.steps[i].task_id); this.mustEdit(t.building_id);
    const [st] = this.s.steps.splice(i, 1); this.log('task_steps', { id: st.task_id }, 'delete', st, null, t.building_id); this.save('task_steps');
  }
  async notes(taskId: string) { this.taskOf(taskId); return this.clone(this.s.notes.filter(x => x.task_id === taskId)); }
  async addNote(task_id: string, body: string, file_id: string | null = null) {
    const t = this.taskOf(task_id); this.mustEdit(t.building_id);
    if (!body.trim() || body.length > 140) throw new Error('Notes are 1 to 140 characters.');
    const n: TaskNote = { id: this.id('n'), task_id, author_id: this.me!.id, body, created_at: new Date().toISOString(), file_id };
    this.s.notes.push(n); this.log('task_notes', { id: task_id }, 'insert', null, n, t.building_id); this.save('task_notes'); return this.clone(n);
  }
  async activity(o: { buildingId?: string; rowId?: string; limit?: number }) {
    if (!isStaff(this.me)) return [];
    return this.clone(this.s.activity.filter(a => (!o.buildingId || a.building_id === o.buildingId) && (!o.rowId || a.row_id === o.rowId)
      && (a.building_id ? this.seesBuilding(this.s.buildings.find(b => b.id === a.building_id)!) : isTop(this.me))).slice(0, o.limit ?? 50));
  }
  async files(taskId: string) { this.taskOf(taskId); return this.clone(this.s.files.filter(f => f.task_id === taskId)); }
  async addFile(task_id: string, file: File) {
    const t = this.taskOf(task_id); this.mustEdit(t.building_id);
    if (file.size > 10 * 1024 * 1024) throw new Error('Files can be up to 10 MB.');
    const f: TaskFile = { id: this.id('f'), task_id, name: file.name, size_bytes: file.size, storage_path: 'demo/' + task_id + '/' + file.name, uploaded_by: this.me!.id, created_at: new Date().toISOString() };
    await idbPut(f.id, file).catch(() => undefined);
    this.s.files.push(f); this.log('task_files', { id: task_id }, 'insert', null, f, t.building_id); this.save('task_files'); return this.clone(f);
  }
  async fileUrl(f: TaskFile) { const b = await idbGet(f.id).catch(() => null); return b ? URL.createObjectURL(b) : null; }
  async notify(to_id: string, body: string, task_id: string | null = null, urgent = false, link: string | null = null) {
    if (!isStaff(this.me)) throw new Error('Only JFM staff can send notifications.');
    this.s.notifications.unshift({ id: this.id('nt'), to_id, body, urgent, task_id, link, created_at: new Date().toISOString(), read_at: null }); this.save('notifications');
  }
  private rows(table: Table) { if (table === 'blocks') seedBlocks(this.s as any); return (this.s as any)[table] as any[]; }
  private canRead(table: Table, row: any) {
    const b = this.s.buildings.find(x => x.id === row.building_id); if (!b || !this.seesBuilding(b)) return false;
    if (isStaff(this.me)) return true;
    if (table === 'contracts') return false;
    if (table === 'complaints') return row.raised_by === this.me!.id;
    if (table === 'invoices') return row.approver_id === this.me!.id;
    if (table === 'notices') return (!row.ends || row.ends >= day(0)) && (row.audience === 'All residents' || this.me!.role === 'leaseholder')
      && (!row.blocks?.length || row.blocks.includes(this.s.units.find(u => u.id === this.me!.unit_id)?.block_id) || !!(this.me as any).rmc);
    if (table === 'blocks') return true;
    if (table === 'bank_tx') return this.me!.role === 'leaseholder' && row.unit_id === this.me!.unit_id && row.status === 'Matched';
    if (table === 'manual_payments') return this.me!.role === 'leaseholder' && row.unit_id === this.me!.unit_id && !row.reversed_at;
    if (table === 'letters') return row.unit_id === this.me!.unit_id && row.kind === this.me!.role;
    return table === 'documents' && (RESIDENT_DOCS[this.me!.role] ?? []).includes(row.visibility);
  }
  async bankAccount(b: string) {
    const bl = this.s.buildings.find(x => x.id === b); if (!bl || !this.seesBuilding(bl) || this.me!.role === 'tenant') return null;
    return this.clone(this.s.bank_accounts.find(a => a.building_id === b) ?? null);
  }
  async saveBankAccount(a: BankAccount) {
    this.mustEdit(a.building_id); const i = this.s.bank_accounts.findIndex(x => x.building_id === a.building_id), before = i >= 0 ? this.clone(this.s.bank_accounts[i]) : null;
    const row = { ...a }; if (i >= 0) this.s.bank_accounts[i] = row; else this.s.bank_accounts.push(row);
    this.log('bank_accounts', { id: a.building_id, building_id: a.building_id }, before ? 'update' : 'insert', before, row); this.save('bank_accounts'); return this.clone(row);
  }
  platformBalance(b: string, d: string) { return (this.s.bank_accounts.find(a => a.building_id === b)?.opening_balance ?? 0) + this.s.bank_tx.filter(t => t.building_id === b && t.date <= d).reduce((s, t) => s + t.amount, 0); }
  /** The same rules as the database triggers for bank lines, hand entries and reconciliations. */
  private ledger(table: Table, r: any, old: any | null) {
    const me = this.me!, now = new Date().toISOString(), unit = (id: string) => this.s.units.find(u => u.id === id)!;
    if (table === 'bank_tx') {
      if (old && (r.date !== old.date || r.amount !== old.amount || r.description !== old.description)) throw new Error('Imported bank lines cannot be edited.');
      if (r.date > day(0)) throw new Error('Bank lines cannot be dated in the future.');
      if (!old && this.s.bank_tx.some(t => t.building_id === r.building_id && t.fingerprint === r.fingerprint)) throw new Error('This line was already imported.');
      const was = !!old && old.status === 'Matched' && old.unit_id && !old.manual_id && old.amount > 0, now_ = r.status === 'Matched' && r.unit_id && !r.manual_id && r.amount > 0;
      if (r.status === 'Matched' && (!old || old.status !== 'Matched')) { r.matched_by = me.id; r.matched_at = now; }
      if (r.status !== 'Matched') { r.matched_by = null; r.matched_at = null; r.adj_id = null; r.run_id = null; }
      if (r.adj_id) { const a = ((this.s as any).adjustments ?? []).find((x: any) => x.id === r.adj_id); if (!a || a.kind !== 'Refund' || a.status !== 'Approved' || a.amount !== -r.amount) throw new Error('That refund does not match this line.'); }
      if (r.run_id) { const p = ((this.s as any).payment_runs ?? []).find((x: any) => x.id === r.run_id); if (!p || p.status !== 'Paid' || p.total !== -r.amount) throw new Error('That payment run does not match this line. Mark the run paid first.'); }
      if (was && (!now_ || r.unit_id !== old.unit_id)) unit(old.unit_id).balance += old.amount;
      if (now_ && (!was || r.unit_id !== old.unit_id)) unit(r.unit_id).balance -= r.amount;
      if (r.invoice_id && r.status === 'Matched') { const v = this.s.invoices.find(x => x.id === r.invoice_id); if (v && v.status === 'Approved') { v.status = 'Paid'; v.paid_on = r.date; } }
      if (r.manual_id) { const m = this.s.manual_payments.find(x => x.id === r.manual_id); if (m) m.bank_tx_id = r.id; }
      if (old?.manual_id && r.manual_id !== old.manual_id) { const m = this.s.manual_payments.find(x => x.id === old.manual_id); if (m) m.bank_tx_id = null; }
      r.balanceChanged = true;
    }
    if (table === 'manual_payments') {
      if (!old) {
        if (r.received > day(0)) throw new Error('The date received cannot be in the future.');
        if (!(r.amount > 0)) throw new Error('Enter the amount.');
        if (r.method === 'Cheque' && !String(r.cheque_no ?? '').trim()) throw new Error('A cheque needs its number.');
        Object.assign(r, { entered_by: me.id, entered_at: now, checked_by: null, checked_at: null, reversed_by: null, reversed_at: null, reversed_reason: r.reversed_reason ?? null, bank_tx_id: null });
        unit(r.unit_id).balance -= r.amount; return;
      }
      if (r.amount !== old.amount || r.unit_id !== old.unit_id || r.received !== old.received) throw new Error('A hand entry cannot be changed. Reverse it with a reason and enter it again.');
      if (r.checked_by && !old.checked_by) { if (old.reversed_at) throw new Error('This entry was reversed.'); if (me.id === old.entered_by) throw new Error('A different colleague must check this entry.'); r.checked_by = me.id; r.checked_at = now; }
      if (r.reversed_at && !old.reversed_at) {
        if (!String(r.reversed_reason ?? '').trim()) throw new Error('Give a reason for reversing.');
        if (old.bank_tx_id) throw new Error('This payment has cleared on the bank statement. Unmatch the bank line first.');
        r.reversed_by = me.id; r.reversed_at = now; unit(old.unit_id).balance += old.amount;
      }
    }
    if (table === 'reconciliations') {
      if (r.statement_date > day(0)) throw new Error('The statement date cannot be in the future.');
      r.platform_balance = this.platformBalance(r.building_id, r.statement_date); r.difference = Math.round((r.bank_balance - r.platform_balance) * 100) / 100; r.done_by = me.id; r.done_at = now;
    }
  }
  async contractors() { if (!isStaff(this.me)) return []; return this.clone(this.s.contractors).sort((a, z) => a.name.localeCompare(z.name)); }
  async saveContractor(c: Partial<Contractor>) {
    if (!isStaff(this.me)) throw new Error('Only JFM staff can change this.');
    if (!c.name?.trim()) throw new Error('Give the contractor a name.');
    let r = c.id ? this.s.contractors.find(x => x.id === c.id) : undefined; const before = r ? this.clone(r) : null;
    if (!r && this.s.contractors.some(x => x.name.toLowerCase() === c.name!.trim().toLowerCase())) throw new Error('That contractor is already on the list.');
    if (r) Object.assign(r, c); else { r = { id: this.id('con'), name: c.name.trim(), trade: c.trade ?? null, email: c.email ?? null, phone: c.phone ?? null, insurance_expiry: c.insurance_expiry ?? null, details: c.details ?? {} }; this.s.contractors.push(r); }
    this.log('contractors', r, before ? 'update' : 'insert', before, this.clone(r), null); this.save('contractors'); return this.clone(r);
  }
  /** The same rules as the database triggers for orders and invoices. */
  private money(table: Table, r: any, old: any | null) {
    const me = this.me!, top = isTop(me), now = new Date().toISOString();
    if (table === 'purchase_orders') {
      { const b = this.s.buildings.find(x => x.id === r.building_id); r.invoice_to = old?.invoice_to ?? this.s.clients.find(x => x.id === b?.client_id)?.name ?? b?.name ?? null; }   // V23.2: always the client
      if (Array.isArray(r.lines) && r.lines.length) {
        if (r.lines.some((l: any) => !String(l.d ?? '').trim() || !(+l.qty > 0) || !(+l.price >= 0))) throw new Error('Every line needs a description, a quantity above 0 and a price.');
        const total = Math.round(r.lines.reduce((n: number, l: any) => n + +l.qty * +l.price, 0) * 100) / 100;
        if (!(total > 0)) throw new Error('The order total must be above £0.');
        if (!old || JSON.stringify(r.lines) !== JSON.stringify(old.lines)) r.amount = total;
      }
      if (!old) {
        const c = this.s.contractors.find(x => x.id === r.contractor_id);
        if (c?.insurance_expiry && c.insurance_expiry < day(0) && !r.retro) throw new Error(`This contractor's insurance expired on ${c.insurance_expiry}. Update it before raising an order.`);
        if (r.retro && !String(r.retro_inv ?? '').trim()) throw new Error('A retrospective order must name the invoice it covers.');
        r.retro = !!r.retro; r.retro_inv = r.retro ? String(r.retro_inv).trim() : null;
        if (!(r.amount > 0)) throw new Error('Enter the amount.');
        r.status = r.amount <= LIMIT ? 'Issued' : 'Awaiting approval'; r.raised_by = me.id; r.ref = String(Math.max(23500, ...this.s.purchase_orders.map(p => +p.ref! || 0)) + 1);
        if (r.status === 'Issued') { r.decided_by = me.id; r.decided_at = now; }
        return;
      }
      if (!!r.retro !== !!old.retro || (r.retro_inv ?? null) !== (old.retro_inv ?? null)) throw new Error('Whether an order was raised retrospectively cannot be changed.');
      if (r.amount !== old.amount && old.status !== 'Awaiting approval') throw new Error('An issued order cannot change its amount. Cancel it and raise a new one.');
      if (old.status === 'Awaiting approval' && ['Issued', 'Rejected'].includes(r.status)) {
        if (!top) throw new Error('Only the CEO or a senior manager can decide orders over £5,000.');
        if (r.status === 'Rejected' && !String(r.reason ?? '').trim()) throw new Error('Give a reason for rejecting.');
        r.decided_by = me.id; r.decided_at = now;
      }
    }
    if (table === 'invoices') {
      if (!old) {
        if (r.date > day(0)) throw new Error('The invoice date cannot be in the future.');
        if (!(r.amount > 0)) throw new Error('Enter the amount.');
        if (!r.po_id) throw new Error('Every invoice must be against a works order. If there was none, raise one retrospectively from the invoice.');
        r.fund = r.fund === 'RF' ? 'RF' : 'SC';
        const th = checkSplits(r.splits, r.amount); if (th) r.heading = th; else r.splits = null;
        r.status = 'Awaiting approval'; r.requested_by = me.id; r.amend_log = []; r.amend_note = null; r.amended_by = null; r.amended_at = null;
        const ap = this.s.people.find(p => p.id === r.approver_id);
        if (r.amount > LIMIT && !(ap && ['ceo', 'senior', 'admin'].includes(ap.role))) throw new Error('Invoices over £5,000 need a named approver: the CEO or a senior manager.');
        const po = this.s.purchase_orders.find(p => p.id === r.po_id); if (po && po.status === 'Issued') po.status = 'Invoiced';
        return;
      }
      if (JSON.stringify(r.amend_log ?? []) !== JSON.stringify(old.amend_log ?? [])) throw new Error('The amendment record cannot be edited.');
      const F: [string, string][] = [['supplier', 'supplier'], ['contractor_id', 'contractor'], ['inv_no', 'invoice number'], ['date', 'invoice date'], ['description', 'description'], ['amount', 'amount'], ['heading', 'heading'], ['splits', 'split'], ['po_id', 'works order'], ['approver_id', 'approver'], ['fund', 'fund']];
      const changed = F.filter(([k]) => JSON.stringify(r[k] ?? null) !== JSON.stringify(old[k] ?? null)).map(([, l]) => l);
      if (changed.length) {
        if (old.status !== 'Awaiting approval') throw new Error(`Only invoices waiting for approval can be amended. This one is ${old.status.toLowerCase()}.`);
        if (r.status !== old.status) throw new Error('Amend the invoice first, then approve or reject it.');
        if (!String(r.amend_note ?? '').trim()) throw new Error('Say why the invoice is being amended.');
        if (r.date > day(0)) throw new Error('The invoice date cannot be in the future.');
        if (!r.po_id) throw new Error('Every invoice must be against a works order.');
        if (!(+r.amount > 0)) throw new Error('The amount must be above £0.');
        const th = checkSplits(r.splits, +r.amount); if (th) r.heading = th; else r.splits = null;
        const ap = this.s.people.find(p => p.id === r.approver_id);
        if (+r.amount > LIMIT && !(ap && ['ceo', 'senior', 'admin'].includes(ap.role))) throw new Error('Over £5,000 it needs a named approver: the CEO or a senior manager.');
        r.amended_by = me.id; r.amended_at = now;
        r.amend_log = [...(old.amend_log ?? []), { at: now, by: me.id, note: String(r.amend_note).trim(), changed, before: { supplier: old.supplier, inv_no: old.inv_no ?? null, date: old.date, amount: old.amount, heading: old.heading, splits: old.splits ?? null, po_id: old.po_id, description: old.description } }];
        if (r.po_id !== old.po_id) { const po = this.s.purchase_orders.find(p => p.id === r.po_id); if (po && po.status === 'Issued') po.status = 'Invoiced'; }
      } else if (r.amend_note !== old.amend_note || r.amended_by !== old.amended_by || r.amended_at !== old.amended_at) throw new Error('The amendment details are set by the database.');
      if (old.status === 'Awaiting approval' && r.status === 'Approved') {
        if (!r.po_id) throw new Error('This invoice has no works order. Amend it and link one, or raise one retrospectively, before approving.');
        const po = this.s.purchase_orders.find(p => p.id === r.po_id);
        if (po?.status === 'Awaiting approval') throw new Error('Its works order is still waiting for approval. Decide the order first.');
        if (po && ['Rejected', 'Cancelled'].includes(po.status)) throw new Error(`Its works order was ${po.status.toLowerCase()}. Link a valid order before approving.`);
      }
      if (old.status === 'Awaiting approval' && ['Approved', 'Rejected'].includes(r.status)) {
        if (old.amount > LIMIT && !top) throw new Error('Only the CEO or a senior manager can decide invoices over £5,000.');
        if (r.status === 'Rejected' && !String(r.reason ?? '').trim()) throw new Error('Give a reason for rejecting.');
        r.decided_by = me.id; r.decided_at = now;
        if (r.status === 'Approved') {
          this.ensureBrought(); const parts: string[] = [], overs: string[] = [], m = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
          for (const p of invParts(r)) {
            if ((r as any).fund === 'RF') { parts.push(`${m(p.amount)} on ${p.heading}, paid from the reserve fund, so not counted against the budget`); continue; }
            const set = settledTo(this.s, r.building_id), dd = set && r.date <= set ? addDays(set, 1) : r.date;
            const h = lineFor(this.s, r.building_id, yearEndOf(dd, yeMonth(this.s.buildings.find(x => x.id === r.building_id))), p.heading, p.schedule);
            if (!h) { parts.push(`${m(p.amount)} on ${p.heading} (no budget line for it this year)`); continue; }
            const before = h.actual; h.actual = Math.round((h.actual + p.amount) * 100) / 100;
            if (h.budget > 0) {
              const pct = Math.round(h.actual / h.budget * 100);
              parts.push(`${m(p.amount)} added to ${p.heading}: ${m(h.actual)} of ${m(h.budget)} used (${pct}%)${before < h.budget * 0.8 && h.actual >= h.budget * 0.8 && h.actual <= h.budget ? '. Now over 80% of its budget' : ''}`);
              if (before <= h.budget && h.actual > h.budget) overs.push(`${p.heading} is ${m(h.actual - h.budget)} over budget (${pct}% of ${m(h.budget)})`);
            } else parts.push(`${m(p.amount)} added to ${p.heading}: ${m(h.actual)} spent, no budget set for this heading`);
          }
          const b = this.s.buildings.find(x => x.id === r.building_id), link = `/buildings/${r.building_id}?tab=accounts`;
          const tell = (body: string, urgent: boolean) => { const to = new Set<string>([...(b?.lead_id ? [b.lead_id] : []), ...this.s.staff.filter(x => x.building_id === r.building_id).map(x => x.profile_id), ...(urgent ? this.s.people.filter(p => p.role === 'ceo' || p.role === 'senior').map(p => p.id) : [])]); to.delete(me.id);
            for (const id of to) this.s.notifications.push({ id: this.id('n'), org_id: ORG, to_id: id, body, urgent, task_id: null, read_at: null, link, created_at: now } as any); };
          if (parts.length) tell(`Invoice ${r.inv_no ?? 'without a number'} (${r.supplier ?? 'supplier'}) approved at ${b?.name}. ${parts.join('; ')}.`, false);
          if (overs.length) tell(`Over budget at ${b?.name}: ${overs.join('; ')}, after invoice ${r.inv_no ?? 'without a number'}.`, true);
          this.save('notifications');
        }
      }
      if (r.status === 'Paid' && old.status !== 'Paid') {
        if (old.status !== 'Approved') throw new Error('Only approved invoices can be paid.');
        r.paid_on ??= day(0); if (r.paid_on > day(0)) throw new Error('The paid date cannot be in the future.');
      }
    }
  }
  async list<T>(table: Table, buildingId: string) { return this.clone(this.rows(table).filter(r => r.building_id === buildingId && this.canRead(table, r))) as T[]; }
  private checkRow(table: Table, r: any) {
    if (table === 'key_dates') (cal19 as any).kdCheck.call(this, r);
    if ((table === 'key_dates' || table === 'notices') && r.blocks?.length) { const ok = new Set(((this.s as any).blocks ?? []).filter((k: any) => k.building_id === r.building_id).map((k: any) => k.id)); if (r.blocks.some((x: string) => !ok.has(x))) throw new Error('Choose blocks from this building.'); }
    if (table === 'blocks') { const n = String(r.name ?? '').trim(); if (!n || n.length > 60) throw new Error('Give the block a name.');
      if (((this.s as any).blocks ?? []).some((k: any) => k.building_id === r.building_id && k.id !== r.id && k.name.toLowerCase() === n.toLowerCase())) throw new Error('There is already a block with that name.'); r.name = n; r.sort ??= 0; }
    if (table === 'assets' && r.last_service && r.last_service > day(0)) throw new Error('The last service date cannot be in the future.');
    if (table === 'compliance' && r.last_done && r.last_done > day(0)) throw new Error('The date done cannot be in the future.');
    if (table === 'complaints' && this.s.complaints) {
      const old = this.s.complaints.find(x => x.id === r.id);
      if (old) {
        if (r.subject !== old.subject || r.details !== old.details || r.raised_by !== old.raised_by) throw new Error('What the resident wrote cannot be changed.');
        if (['Resolved', 'Closed'].includes(r.status) && r.status !== old.status && !String(r.response ?? '').trim()) throw new Error(`Say what was done before marking it ${r.status.toLowerCase()}.`);
        if (r.status !== old.status || r.response !== old.response || r.task_id !== old.task_id) {
          const who = this.me ? `${this.me.short_name} (${this.me.title})` : 'JFM';
          r.history = [...(old.history ?? []), { at: new Date().toISOString(), status: r.status, note: String(r.response ?? '').trim() || (r.task_id !== old.task_id && r.task_id ? 'Linked to a work' : 'Status changed'), by: who }];
          r.updated_at = new Date().toISOString();
          if (r.raised_by !== this.me?.id) this.s.notifications.push({ id: this.id('n'), org_id: ORG, to_id: r.raised_by, body: `Your maintenance issue "${r.subject}" is now ${String(r.status).toLowerCase()}${String(r.response ?? '').trim() ? ': ' + r.response : ''}`, urgent: false, task_id: null, read_at: null, created_at: new Date().toISOString() } as any);
        }
      }
    }
    if (table === 'contracts') {
      if (!(r.service ?? '').trim()) throw new Error('Say what the contract covers.');
      if (r.end_date && r.end_date < r.start_date) throw new Error('The end date cannot be before the start date.');
      if (r.ended_on && !(r.ended_reason ?? '').trim()) throw new Error('Give a reason for ending the contract.');
      if (r.ended_on && r.ended_on > day(0)) throw new Error('The end date cannot be in the future.');
    }
    if (table === 'invoices' && r.inv_no) { const key = (x: any) => (x.contractor_id ?? x.supplier ?? '').toLowerCase() + '|' + String(x.inv_no).toLowerCase();
      if (this.s.invoices.some(x => x.id !== r.id && x.building_id === r.building_id && x.inv_no && key(x) === key(r))) throw new Error(`Invoice ${r.inv_no} from ${r.supplier} is already entered for this building.`); }
    if (table === 'letters' && r.kind === 'tenant' && MONEY.test(r.subject + ' ' + r.body)) throw new Error('Tenants cannot be sent letters about money.');
    if (table === 'notices' && r.audience === 'All residents' && MONEY.test(r.title + ' ' + r.body)) throw new Error('Notices for all residents cannot mention money, because tenants see them. Choose Leaseholders only.');
    if (table === 'inspections' && r.status === 'In progress' && this.s.inspections.some(i => i.building_id === r.building_id && i.status === 'In progress' && i.id !== r.id)) throw new Error('An inspection is already open for this building.');
  }
  async insert<T>(table: Table, row: Partial<T>) {
    const r: any = { ...row }; this.mustEdit(r.building_id);
    const now = new Date().toISOString();
    Object.assign(r, { id: this.id(table.slice(0, 2)), org_id: ORG }, table === 'inspections' ? { status: 'In progress', items: {}, result: null, started_by: this.me!.id, started_at: now, completed_by: null, completed_at: null, sop: 'Standard site inspection SOP, version 1', ...row } : {},
      table === 'documents' ? { created_by: this.me!.id, date: r.date ?? day(0), visibility: r.visibility ?? 'Staff', category: r.category ?? 'General', storage_path: r.storage_path ?? null } : {}, table === 'key_dates' ? { every: r.every ?? null, kind: r.kind ?? 'Key date' } : {}, table === 'bank_tx' ? { imported_by: this.me!.id, imported_at: now, batch: r.batch ?? null, file_name: r.file_name ?? null, how: r.how ?? null, unit_id: r.unit_id ?? null, invoice_id: r.invoice_id ?? null, manual_id: r.manual_id ?? null, status: r.status ?? 'Needs review' } : {}, table === 'notices' ? { created_by: this.me!.id, pinned: !!r.pinned, ends: r.ends ?? null, emailed: !!r.emailed, audience: r.audience ?? 'All residents' } : {}, table === 'letters' ? { created_by: this.me!.id, date: r.date ?? day(0), emailed: !!r.emailed, template: r.template ?? null, batch: r.batch ?? null, address: r.address ?? null } : {}, { created_at: now });
    this.checkRow(table, r); this.money(table, r, null); this.ledger(table, r, null); delete r.balanceChanged; this.rows(table).push(r);
    if (['bank_tx', 'manual_payments'].includes(table)) this.save('units'); this.log(table, r, 'insert', null, r); this.save(table); return this.clone(r) as T;
  }
  async update<T>(table: Table, id: string, patch: Partial<T>) {
    const r = this.rows(table).find(x => x.id === id); if (!r || !this.canRead(table, r)) throw new Error('Not found.');
    this.mustEdit(r.building_id); const before = this.clone(r); const next = { ...r, ...patch, id: r.id, building_id: r.building_id };
    this.checkRow(table, next); this.money(table, next, r); this.ledger(table, next, r); delete next.balanceChanged; Object.assign(r, next);
    if (['bank_tx', 'manual_payments'].includes(table)) this.save('units'); this.log(table, r, 'update', before, this.clone(r)); this.save(table);
    if (table === 'inspections' && r.status === 'Completed' && before.status !== 'Completed') { // V15.3: completes the month's inspection work
      const t = inspTitle((r.completed_at ?? new Date().toISOString()).slice(0, 10)); for (const x of this.s.tasks) if (x.building_id === r.building_id && x.title === t && x.stage < 4) x.stage = 4; this.save('tasks');
    }
    return this.clone(r) as T;
  }
  async remove(table: Table, id: string) {
    const list = this.rows(table), i = list.findIndex(x => x.id === id); if (i < 0) return; this.mustEdit(list[i].building_id);
    if (table === 'bank_tx') throw new Error('Imported bank lines are never deleted. Mark them instead.');
    if (table === 'manual_payments') throw new Error('Hand entries are never deleted. Reverse them with a reason.');
    if (table === 'contracts') throw new Error('Contracts are never deleted. End the contract with a reason instead.');
    const [r] = list.splice(i, 1); this.log(table, r, 'delete', r, null); this.save(table);
  }
  async accountsVersions(b: string) { const bl = this.s.buildings.find(x => x.id === b); return isStaff(this.me) && bl && this.seesBuilding(bl) ? this.clone((this.s.accounts_versions ?? []).filter(v => v.building_id === b).sort((a, z) => z.n - a.n)) : []; }
  async applyAccounts(b: string, figs: AccFigs, changes: string[], file: File | null = null, restoredFrom: number | null = null) {
    this.mustEdit(b); const bl = this.s.buildings.find(x => x.id === b)!, ye = yearEndOf(day(0), yeMonth(bl)), V = (this.s.accounts_versions ??= []);
    const L = this.s.budget.filter(h => h.building_id === b && h.year_end === ye);
    for (const h of figs.budget) { if (h.budget < 0 || h.actual < 0) throw new Error('Budget and actual must be 0 or more.'); if (!L.some(x => h.id ? x.id === h.id : x.heading === h.heading)) throw new Error(`"${h.heading}" is not a budget heading for this building.`); }
    if (figs.reserve != null && figs.reserve < 0) throw new Error('The reserve fund must be 0 or more.');
    const at = new Date().toISOString();
    if (!V.some(v => v.building_id === b)) V.push({ id: this.id('av'), building_id: b, n: 1, year_end: ye, figs: { reserve: bl.reserve, budget: L.map(h => ({ id: h.id, heading: h.heading, budget: h.budget, actual: h.actual })).sort((a, z) => a.heading.localeCompare(z.heading)) }, changes: [], file_name: null, file_path: null, restored_from: null, by_id: null, at });
    this.ensureBrought(); const before = this.clone(L);
    for (const h of figs.budget) { const x = L.find(y => h.id ? y.id === h.id : y.heading === h.heading)!; x.brought = r2d(+(x.brought ?? 0) + +h.actual - +x.actual); x.budget = h.budget; x.actual = h.actual; }
    if (figs.reserve != null) bl.reserve = figs.reserve;
    const n = Math.max(...V.filter(v => v.building_id === b).map(v => v.n)) + 1;
    const v: AccountsVersion = { id: this.id('av'), building_id: b, n, year_end: ye, figs: this.clone(figs), changes, file_name: file?.name ?? null, file_path: null, restored_from: restoredFrom, by_id: this.me!.id, at };
    V.push(v); this.log('budget_lines', { id: v.id, building_id: b }, 'update', before, this.clone(L), b); this.save('budget_lines'); return n;
  }
  async buildingSpend(b: string) {
    const me = this.me; if (!me || me.role !== 'leaseholder' || me.building_id !== b) return [];
    const m = yeMonth(this.s.buildings.find(x => x.id === b)), from = yearEndOf(day(0), m); return this.s.invoices.filter(v => v.building_id === b && (v.status === 'Approved' || v.status === 'Paid') && yearEndOf(v.date, m) === from)
      .sort((a, z) => z.date.localeCompare(a.date)).flatMap(v => invParts(v).map(p => ({ heading: p.heading, supplier: v.supplier, description: v.description, amount: p.amount, date: v.date, schedule: p.schedule })));
  }
  async wantDirectDebit(yes: boolean) {
    const me = this.me; if (me?.role !== 'leaseholder') throw new Error('Only leaseholders can ask for Direct Debit.');
    const u = this.s.units.find(x => x.id === me.unit_id); if (u) { u.wants_dd = yes ? new Date().toISOString() : null; this.save('units'); }
  }
  async setBuildingInfo(id: string, site: Record<string, string> | null = null, facts: BuildingFacts | null = null) {
    const b = this.s.buildings.find(x => x.id === id); if (!b) throw new Error('Building not found.'); this.mustEdit(id);
    if (facts && Object.values(facts).some(d => d && d > day(0))) throw new Error('Dates cannot be in the future.');
    const before = this.clone(b); if (site) b.site = site; if (facts) b.facts = facts;
    this.log('buildings', b, 'update', before, this.clone(b), b.id); this.save('buildings'); return this.clone(b);
  }
  onChange(cb: (t: string, info?: { b: string[] | null; ids: string[]; rows?: any[] }) => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  onMyActivity(cb: (a: Activity) => void) { this.mine.add(cb); return () => { this.mine.delete(cb); }; }
  async raiseComplaint(c: Pick<Complaint, 'category' | 'subject' | 'details'>) {
    const me = this.me; if (!me || isStaff(me) || !me.building_id) throw new Error('Only residents raise maintenance issues here.');
    if (String(c.subject ?? '').trim().length < 3) throw new Error('Say what the issue is.');
    if (String(c.details ?? '').trim().length < 3) throw new Error('Give some details.');
    const now = new Date().toISOString();
    const r: Complaint = { id: this.id('cp'), building_id: me.building_id, unit_id: me.unit_id ?? null, raised_by: me.id, category: c.category || 'Other', subject: c.subject.trim(), details: c.details.trim(), status: 'Received', response: null, task_id: null,
      history: [{ at: now, status: 'Received', note: 'Maintenance issue raised', by: me.short_name }], created_at: now, updated_at: now };
    (this.s.complaints ??= []).push(r); this.log('complaints', r as any, 'insert', null, r);
    const lead = this.s.buildings.find(b => b.id === me.building_id)?.lead_id;
    if (lead) this.s.notifications.push({ id: this.id('n'), org_id: ORG, to_id: lead, body: `New maintenance issue at ${this.s.buildings.find(b => b.id === me.building_id)?.name}: ${r.subject}`, urgent: false, task_id: null, read_at: null, created_at: now } as any);
    this.save('complaints'); return this.clone(r);
  }
  async verifyLedger(): Promise<LedgerCheck> {
    if (!this.me || !isTop(this.me)) throw new Error('Only the CEO and senior managers can check the change record.');
    const list = [...this.s.activity].filter(a => a.seq != null).sort((a, b) => a.seq! - b.seq!);
    let prev = 'start', bad: number | null = null, n = 1;
    for (const a of list) { if (bad == null && (a.seq !== n || a.hash !== this.seal(prev, a))) bad = a.seq!; prev = a.hash ?? ''; n = a.seq! + 1; }
    return { entries: list.length, intact: bad == null, broken_at: bad, last_at: list.at(-1)?.at ?? null };
  }
  /** Demo only: start again from the original fictional data. */
  /* V14.4: schedules, apportionments and the budget upload. */
  async schedules(b: string) { const bl = this.s.buildings.find(x => x.id === b); if (!bl || !this.seesBuilding(bl) || this.me?.role === 'tenant') return []; return this.clone(((this.s as any).schedules ?? []).filter((x: any) => x.building_id === b).sort((a: any, z: any) => a.no - z.no)); }
  async apportionments(b: string) {
    const bl = this.s.buildings.find(x => x.id === b); if (!bl || !this.seesBuilding(bl)) return [];
    const A = ((this.s as any).apportionments ?? []).filter((a: any) => a.building_id === b);
    return this.clone(isStaff(this.me) ? A : this.me?.role === 'leaseholder' ? A.filter((a: any) => a.unit_id === this.me!.unit_id) : []);
  }
  async unitCharge(u: string, ye: string) {
    const un = this.s.units.find(x => x.id === u); if (!un) return [];
    const ok = (isStaff(this.me) && this.seesBuilding(this.s.buildings.find(b => b.id === un.building_id)!)) || (this.me?.role === 'leaseholder' && this.me.unit_id === u);
    return ok ? chargeFor(this.s, u, ye) : [];
  }

  // V15: demands
  private canSeeDemand(d: Demand) { const p = this.me; if (!p) return false; if (isStaff(p)) { const b = this.s.buildings.find(x => x.id === d.building_id); return !!b && this.seesBuilding(b); } return p.role === 'leaseholder' && (p as any).unit_id === d.unit_id; }
  async demands(b: string) { return this.clone((this.s.demands ?? []).filter(d => d.building_id === b && this.canSeeDemand(d)).sort((a, z) => z.issue_date.localeCompare(a.issue_date) || z.issued_at.localeCompare(a.issued_at))); }
  async demandPreview(b: string, ye: string, q: number): Promise<DemandRow[]> {
    const bl = this.s.buildings.find(x => x.id === b); if (!bl || !isStaff(this.me) || !this.seesBuilding(bl)) return [];
    if (!(q >= 1 && q <= 4)) throw new Error('Choose quarter 1, 2, 3 or 4.');
    const out: DemandRow[] = [];
    for (const u of this.s.units.filter(x => x.building_id === b).sort((a, z) => (a.unit_code ?? a.unit).localeCompare(z.unit_code ?? z.unit, undefined, { numeric: true }))) {
      const lines = chargeFor(this.s, u.id, ye).filter(c => c.charged && (c as any)['q' + q] > 0).map(c => ({ no: c.no, name: c.name, amount: (c as any)['q' + q] as number }));
      const amount = r2d(lines.reduce((n, l) => n + l.amount, 0)); if (amount <= 0) continue;
      out.push({ unit_id: u.id, unit: u.unit, unit_code: u.unit_code ?? null, leaseholder: u.leaseholder, use: u.use ?? 'Residential', lines, amount,
        done: (this.s.demands ?? []).some(d => d.unit_id === u.id && d.kind === 'Service charge' && d.year_end === ye && d.period === 'Q' + q && d.status === 'Issued') });
    }
    return out;
  }
  async issueDemands(b: string, ye: string, q: number, issued: string, due: string) {
    this.mustEdit(b); const bl = this.s.buildings.find(x => x.id === b)!;
    if (!bl.landlord_name?.trim() || !bl.landlord_address?.trim()) throw new Error("Add the landlord's name and address for this building first (the law requires them on every demand).");
    if (due < issued) throw new Error('The due date cannot be before the issue date.');
    const rows = (await this.demandPreview(b, ye, q)).filter(r => !r.done);
    if (rows.some(r => r.use === 'Residential') && !this.s.demand_settings?.summary?.trim()) throw new Error("Enter the Summary of tenants' rights and obligations in Settings first. A residential demand without it can be withheld.");
    if (!rows.length) throw new Error('Nothing to issue: every flat with a charge this quarter already has its demand.');
    const code = bl.code ?? bl.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(), at = new Date().toISOString();
    for (const r of rows) {
      this.s.demands!.push({ id: this.id('dem'), building_id: b, unit_id: r.unit_id, ref: `${code}/${ye.slice(2, 4)}/Q${q}/${r.unit_code ?? r.unit}`, kind: 'Service charge', year_end: ye, period: 'Q' + q,
        issue_date: issued, due_date: due, lines: r.lines, amount: r.amount, status: 'Issued', issued_by: this.me!.id, issued_at: at, cancelled_by: null, cancelled_at: null, cancelled_reason: null, emailed_at: null });
      const u = this.s.units.find(x => x.id === r.unit_id)!; u.balance = r2d(u.balance + r.amount);
    }
    const total = r2d(rows.reduce((n, r) => n + r.amount, 0)), f = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    this.log('demands', { id: b, building_id: b }, 'insert', null, { summary: `Issued ${rows.length} service charge demand${rows.length === 1 ? '' : 's'}, quarter ${q} of the year to ${f(ye)}, £${total.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} in total, due ${f(due)}` }, b);
    this.save('demands'); this.save('units'); return { issued: rows.length, total };
  }
  async cancelDemand(id: string, reason: string) {
    const d = (this.s.demands ?? []).find(x => x.id === id); if (!d) throw new Error('Demand not found.'); this.mustEdit(d.building_id);
    if (d.status === 'Cancelled') throw new Error('That demand is already cancelled.');
    if (!reason?.trim()) throw new Error('Give the reason for cancelling.');
    const cn = ((this.s as any).adjustments ?? []).find((x: any) => x.demand_id === id && ['Awaiting approval', 'Approved'].includes(x.status)); if (cn) throw new Error(`Credit note ${cn.ref} is against this demand. Reverse or reject it first.`);
    Object.assign(d, { status: 'Cancelled', cancelled_by: this.me!.id, cancelled_at: new Date().toISOString(), cancelled_reason: reason.trim().slice(0, 300) });
    const u = this.s.units.find(x => x.id === d.unit_id); if (u) u.balance = r2d(u.balance - d.amount);
    this.log('demands', { id: d.id, building_id: d.building_id }, 'update', { status: 'Issued' }, { status: 'Cancelled', summary: `Cancelled demand ${d.ref}, £${d.amount.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}: ${reason.trim()}` }, d.building_id);
    this.save('demands'); this.save('units');
  }
  async demandsEmailed(ids: string[]) { let n = 0; for (const d of this.s.demands ?? []) if (ids.includes(d.id)) { try { this.mustEdit(d.building_id); d.emailed_at = new Date().toISOString(); n++; } catch { /* not theirs */ } } this.save('demands'); return n; }
  async demandSettings(): Promise<DemandSettings> { const d = this.s.demand_settings ?? { summary: null, by: null, at: null }; return { ...d, by: this.s.people.find(p => p.id === d.by)?.short_name ?? null, gr_by: this.s.people.find(p => p.id === d.gr_by)?.short_name ?? null, org: 'JFM' }; }

  // V16: the double entry ledger, worked out from the demo's records with the database's rules.
  private ledgerSees(b: string) { const bl = this.s.buildings.find(x => x.id === b); return !!bl && isStaff(this.me) && this.seesBuilding(bl); }
  private top3() { return isFinanceLead(this.me); }
  async ledgerTrial(b: string, from: string, to: string) { return this.ledgerSees(b) ? trialOf(demoLedger(this.s, b), from, to) : []; }
  async ledgerJournal(b: string, o: { fund?: Fund | null; account?: string | null; unitId?: string | null; limit?: number; beforeNo?: number | null } = {}) {
    if (!this.ledgerSees(b)) return [];
    const by = new Map((this.s.ledger_manual ?? []).map((m: any) => [m.at, this.s.people.find(p => p.id === m.by)?.short_name ?? null]));
    return demoLedger(this.s, b).filter(e => (!o.beforeNo || e.no < o.beforeNo) && (!o.fund && !o.account && !o.unitId || e.lines.some(l => (!o.fund || l.fund === o.fund) && (!o.account || l.account === o.account) && (!o.unitId || l.unit_id === o.unitId))))
      .sort((a, z) => z.no - a.no).slice(0, Math.min(o.limit ?? 100, 500)).map(e => ({ ...e, by: by.get(e.at) ?? e.by }));
  }
  async ledgerStatus(b: string) { return this.ledgerSees(b) ? statusOf(demoLedger(this.s, b), this.s, b, this.platformBalance(b, day(0))) : null; }
  private ledgerKeep(b: string, date: string, memo: string, src_type: string, lines: any[]) {
    for (const f of ['SC', 'RF', 'GR']) if (Math.abs(lines.filter(l => l.fund === f).reduce((n, l) => n + +l.amount, 0)) > 0.004) throw new Error(`Ledger entry does not balance in the ${f} fund.`);
    const at = new Date().toISOString(); (this.s.ledger_manual ??= []).push({ building_id: b, date, memo, src_type, src_id: null, at, by: this.me!.id, lines: lines.map(l => ({ account: l.account, fund: l.fund, unit_id: null, heading: l.heading || null, schedule: l.schedule || null, amount: r2d(+l.amount) })) });
    this.save('ledger_manual'); return at;
  }
  async ledgerTransfer(b: string, from: Fund, to: Fund, amt: number, date: string, memo: string) {
    this.mustEdit(b);
    if (!from || !to || from === to) throw new Error('Choose two different funds.');
    if (!(amt > 0)) throw new Error('Enter an amount above £0.');
    if (date > day(0)) throw new Error('A transfer cannot be dated in the future.');
    if (!memo?.trim()) throw new Error('Say what the transfer is for.');
    this.ledgerKeep(b, date, `Transfer from ${fundName(from).toLowerCase()} to ${fundName(to).toLowerCase()}: ${memo.trim()}`, 'transfer',
      [{ account: '1000', fund: to, amount: amt }, { account: '3100', fund: to, amount: -amt }, { account: '1000', fund: from, amount: -amt }, { account: '3100', fund: from, amount: amt }]);
    this.log('ledger_entries', { id: b, building_id: b }, 'insert', null, { summary: `Moved £${amt.toFixed(2)} from the ${fundName(from).toLowerCase()} to the ${fundName(to).toLowerCase()}: ${memo.trim()}` }, b);
  }
  async ledgerJournalPost(b: string, date: string, memo: string, lines: { account: string; fund: Fund; heading?: string | null; schedule?: string | null; amount: number }[]) {
    if (!(this.top3() && this.ledgerSees(b))) throw new Error('Only the accountant, the CEO, a senior manager or a master admin can post a journal.');
    if (!memo?.trim()) throw new Error('Say what the journal is for.');
    if (date > day(0)) throw new Error('A journal cannot be dated in the future.');
    if ((lines ?? []).length < 2) throw new Error('A journal needs at least two lines.');
    for (const l of lines) {
      if (['1000', '1100'].includes(l.account)) throw new Error("The bank and leaseholder debtors follow the statement and the flats' accounts, so they cannot be journalled.");
      if (l.account === '5000' && !String(l.heading ?? '').trim()) throw new Error('Give the budget heading for expenditure.');
    }
    this.ensureBrought(); const cost = lines.filter(l => l.account === '5000' && l.fund === 'SC' && +l.amount), set = settledTo(this.s, b); if (cost.length && set && date <= set) date = addDays(set, 1);
    const jy = yearEndOf(date, yeMonth(this.s.buildings.find(x => x.id === b))), hit = cost.map(l => { const h = lineFor(this.s, b, jy, l.heading!, l.schedule ?? null); if (!h || h.reserve) throw new Error(`"${l.heading}" is not a spending heading in the budget for the year to ${fmtDate(jy)}.`); return { h, v: +l.amount }; });
    this.ledgerKeep(b, date, 'Journal: ' + memo.trim(), 'journal', lines);
    for (const x of hit) x.h.actual = r2d(+x.h.actual + x.v); if (hit.length) this.save('budget_lines');
    this.log('ledger_entries', { id: b, building_id: b }, 'insert', null, { summary: `Journal posted: ${memo.trim()}` }, b);
  }
  async ledgerCloseYear(b: string, ye: string) {
    if (!(this.top3() && this.ledgerSees(b))) throw new Error('Only the accountant, the CEO, a senior manager or a master admin can close a year.');
    if (ye > day(0)) throw new Error('That year has not ended yet.');
    const P = (this.s.ledger_periods ?? []).filter(p => p.building_id === b).map(p => p.year_end).sort(), last = P[P.length - 1] ?? null;
    if (last && ye <= last) throw new Error(`The ledger is already closed to ${last}.`);
    const lines = closingLines(demoLedger(this.s, b), ye, last);
    const at = new Date().toISOString(); (this.s.ledger_manual ??= []).push({ building_id: b, date: ye, memo: `Year end ${ye}: income and expenditure carried to each fund`, src_type: 'close', src_id: b, at, by: this.me!.id, lines });
    (this.s.ledger_periods ??= []).push({ building_id: b, year_end: ye, at, by: this.me!.short_name });
    this.save('ledger_manual'); this.save('ledger_periods');
    this.log('ledger_periods', { id: b, building_id: b }, 'insert', null, { summary: `Ledger closed to ${ye}` }, b);
  }
  async ledgerAlign(b: string) { if (!(this.top3() && this.ledgerSees(b))) throw new Error('Only the CEO, a senior manager or a master admin can do this.'); return 0; }
  async unitFunds(u: string) {
    const un = this.s.units.find(x => x.id === u); if (!un) return null; const bl = this.s.buildings.find(x => x.id === un.building_id)!;
    if (!((isStaff(this.me) && this.seesBuilding(bl)) || (this.me?.role === 'leaseholder' && this.me.unit_id === u))) return null;
    return unitFundsOf(demoLedger(this.s, un.building_id), u);
  }
  async groundRentPreview(b: string, from: string, to: string) { return this.ledgerSees(b) && to >= from ? grPreview(this.s, b, from, to) : []; }
  async issueGroundRent(b: string, from: string, to: string, issued: string, due: string) {
    this.mustEdit(b); const bl = this.s.buildings.find(x => x.id === b)!;
    if (!bl.landlord_name?.trim() || !bl.landlord_address?.trim()) throw new Error("Add the landlord's name and address for this building first.");
    if (!this.s.demand_settings?.gr_notes?.trim()) throw new Error('Enter the notes for ground rent notices in Settings first. The notice must be in the prescribed form.');
    const yr = new Date(from + 'T00:00:00Z'); yr.setUTCFullYear(yr.getUTCFullYear() + 1); yr.setUTCDate(yr.getUTCDate() - 1);
    if (to < from || to > yr.toISOString().slice(0, 10)) throw new Error('The period must end after it starts, and be a year or less.');
    const dd = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    if (due < dd(issued, 30) || due > dd(issued, 60)) throw new Error('The date due must be between 30 and 60 days after the notice (section 166).');
    const rows = grPreview(this.s, b, from, to).filter(r => !r.done && r.amount > 0);
    if (!rows.length) throw new Error('Nothing to issue: no flat with a ground rent is left to demand for that period.');
    const code = bl.code ?? bl.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(), at = new Date().toISOString(), f = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    for (const r of rows) {
      (this.s.demands ??= []).push({ id: this.id('dem'), building_id: b, unit_id: r.unit_id, ref: `${code}/GR/${from.slice(2).replace(/-/g, '')}/${r.unit_code ?? r.unit}`, kind: 'Ground rent', year_end: to, period: `${from} to ${to}`,
        issue_date: issued, due_date: due, lines: [{ no: 1, name: `Ground rent, ${f(from)} to ${f(to)}`, amount: r.amount }], amount: r.amount, status: 'Issued', issued_by: this.me!.id, issued_at: at, cancelled_by: null, cancelled_at: null, cancelled_reason: null, emailed_at: null });
      const u = this.s.units.find(x => x.id === r.unit_id)!; u.balance = r2d(u.balance + r.amount);
    }
    const total = r2d(rows.reduce((n, r) => n + r.amount, 0));
    this.log('demands', { id: b, building_id: b }, 'insert', null, { summary: `Issued ${rows.length} ground rent notice${rows.length === 1 ? '' : 's'}, ${f(from)} to ${f(to)}, £${total.toFixed(2)} in total, due ${f(due)}` }, b);
    this.save('demands'); this.save('units'); return { issued: rows.length, total };
  }
  async setGroundRentNotes(t: string) {
    if (!this.top3()) throw new Error('Only the CEO, a senior manager or a master admin can change the ground rent notes.');
    if ((t ?? '').trim().length < 100) throw new Error('Paste the full notes for the notice; that looks too short.');
    this.s.demand_settings = { ...(this.s.demand_settings ?? { summary: null, by: null, at: null }), gr_notes: t.trim(), gr_by: this.me!.id, gr_at: new Date().toISOString() };
    this.log('organisations', { id: 'org' }, 'update', null, { summary: 'Notes for ground rent notices updated' }, null); this.save('demand_settings');
  }


  /** V15.3: every building is inspected once a month; this month's inspection work for each building not yet inspected. */
  async inspectionCheck() {
    if (!isStaff(this.me)) return 0; const t0 = new Date().toISOString().slice(0, 10), m = t0.slice(0, 8) + '01', t = inspTitle(t0); let n = 0;
    const last = new Date(Date.UTC(+t0.slice(0, 4), +t0.slice(5, 7), 0)).toISOString().slice(0, 10), now = new Date().toISOString();
    for (const b of this.s.buildings) {
      if (this.s.inspections.some(i => i.building_id === b.id && i.status === 'Completed' && (i.completed_at ?? '') >= m) || this.s.tasks.some(x => x.building_id === b.id && x.title === t)) continue;
      this.s.tasks.push({ id: this.id('t'), org_id: ORG, building_id: b.id, ref: null, title: t, category: 'Compliance', priority: 'Medium', stage: 0, due: last, owner_id: b.lead_id, visibility: 'Internal',
        description: "Every building is inspected once a month as standard. Do it on the building's Site inspection tab; this work completes itself when the inspection is finished.", internal_note: null, repeat: null, created_by: null, created_at: now, updated_at: now, updated_by: null } as any); n++;
    }
    if (n) this.save('tasks'); return n;
  }
  async setupCheck() {
    if (!isStaff(this.me)) return 0; let n = (forms221 as any).formsRemind.call(this, new Date().toISOString().slice(0, 10)); if (this.s.demand_settings?.summary?.trim()) return n;
    for (const p of this.s.people.filter(x => x.role === 'ceo' && x.active !== false)) {
      if (this.s.notifications.some(x => x.to_id === p.id && x.link === '/settings?sec=demands' && !x.read_at)) continue;
      this.s.notifications.unshift({ id: this.id('nt'), to_id: p.id, body: "Action needed before any demand can be issued: enter the Summary of tenants' rights and obligations. Tap to do it now.", urgent: true, task_id: null, link: '/settings?sec=demands', read_at: null, created_at: new Date().toISOString() }); n++;
    }
    if (n) this.save('notifications'); return n;
  }
  // V15.3: commercial leases
  async commercialLeases(b: string) { const bl = this.s.buildings.find(x => x.id === b); if (!bl || !isStaff(this.me) || !this.seesBuilding(bl)) return []; return this.clone((this.s.commercial ?? []).filter(c => c.building_id === b)); }
  async saveCommercialLease(unitId: string, l: Partial<CommercialLease>) {
    const u = this.s.units.find(x => x.id === unitId); if (!u) throw new Error('Unit not found.'); this.mustEdit(u.building_id);
    if (!l.tenant?.trim()) throw new Error('Enter the tenant.');
    if (!l.start_date || !l.end_date || l.end_date <= l.start_date) throw new Error('The lease must end after it starts.');
    if (!(+(l.rent ?? -1) >= 0)) throw new Error('Enter the yearly rent.');
    if (l.break_date && (l.break_date <= l.start_date || l.break_date >= l.end_date)) throw new Error('A break date must fall within the lease.');
    this.s.commercial ??= []; u.use = 'Commercial';
    const old = this.s.commercial.find(c => c.unit_id === unitId), row: CommercialLease = { id: old?.id ?? this.id('cl'), building_id: u.building_id, unit_id: unitId, tenant: l.tenant.trim(), contact_email: l.contact_email?.trim() || null,
      start_date: l.start_date, end_date: l.end_date, rent: +l.rent!, frequency: l.frequency ?? 'Quarterly', vat: !!l.vat, review_date: l.review_date || null, review_basis: l.review_basis || null,
      break_date: l.break_date || null, break_notice_months: l.break_notice_months ?? null, deposit: l.deposit ?? null, notes: l.notes?.trim() || null, updated_at: new Date().toISOString() };
    if (old) Object.assign(old, row); else this.s.commercial.push(row);
    this.log('commercial_leases', { id: row.id, building_id: u.building_id }, old ? 'update' : 'insert', old ? this.clone(old) : null, { summary: `${old ? 'Changed' : 'Added'} commercial lease for unit ${u.unit}: ${row.tenant}, £${row.rent.toLocaleString('en-GB', { minimumFractionDigits: 2 })} a year` }, u.building_id);
    this.save('commercial'); this.save('units'); return row.id;
  }
  async issueRentDemands(b: string, day: string, due: string) {
    this.mustEdit(b); const bl = this.s.buildings.find(x => x.id === b)!;
    if (!bl.landlord_name?.trim() || !bl.landlord_address?.trim()) throw new Error("Add the landlord's name and address for this building first.");
    const code = bl.code ?? bl.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(), at = new Date().toISOString(); let n = 0, tot = 0;
    this.s.demands ??= [];
    for (const c of (this.s.commercial ?? []).filter(c => c.building_id === b && day >= c.start_date && day < c.end_date && c.rent > 0 && (c.frequency === 'Quarterly' ? QUARTER_DAYS.includes(day.slice(5)) : day.slice(8) === '01'))) {
      if (this.s.demands.some(d => d.unit_id === c.unit_id && d.kind === 'Rent' && d.period === day && d.status === 'Issued')) continue;
      const u = this.s.units.find(x => x.id === c.unit_id)!, net = r2d(c.rent / (c.frequency === 'Monthly' ? 12 : 4)), vat = c.vat ? r2d(net * 0.2) : 0, f = new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      this.s.demands.push({ id: this.id('dem'), building_id: b, unit_id: c.unit_id, ref: `${code}/RENT/${day.slice(2).replace(/-/g, '')}/${u.unit_code ?? u.unit}`, kind: 'Rent', year_end: day, period: day, issue_date: at.slice(0, 10), due_date: due,
        lines: [{ no: 1, name: `Rent, ${c.frequency.toLowerCase()} from ${f}`, amount: net }, ...(vat ? [{ no: 2, name: 'VAT at 20%', amount: vat }] : [])], amount: r2d(net + vat), status: 'Issued', issued_by: this.me!.id, issued_at: at, cancelled_by: null, cancelled_at: null, cancelled_reason: null, emailed_at: null });
      u.balance = r2d(u.balance + net + vat); n++; tot = r2d(tot + net + vat);
    }
    if (!n) throw new Error('No commercial lease has rent due on that date that is not already demanded. Quarterly rent falls on 25 March, 24 June, 29 September and 25 December; monthly rent on the 1st.');
    this.log('demands', { id: b, building_id: b }, 'insert', null, { summary: `Issued ${n} rent demand${n === 1 ? '' : 's'} for ${new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, £${tot.toLocaleString('en-GB', { minimumFractionDigits: 2 })} in total` }, b);
    this.save('demands'); this.save('units'); return { issued: n, total: tot };
  }
  // V15.2: alerts when closed need the live database
  async pushPublicKey() { return null; }
  async savePush() { /* demo: nothing to save */ }
  async dropPush() { /* demo */ }
  async pushStatus() { return { ready: false, devices: [], all: null }; }
  async pushTest() { throw new Error('Test alerts need the live site.'); }
  async setupPush(): Promise<{ public_key: string; already?: boolean }> { throw new Error('In the demo, alerts work while JFM is open. Alerts when JFM is closed need the live database.'); }
  // V15.1: year end accounts
  /** V21: spend on a line = brought over + the ledger (invoices and journals), as the database keeps it. */
  private ensureBrought() {
    const need = this.s.budget.filter(l => l.brought === undefined || l.brought === null); if (!need.length) return;
    const inv = new Map<string, number>(), jr = new Map<string, number>(), add = (m: Map<string, number>, k: string | undefined, v: number) => { if (k) m.set(k, r2d((m.get(k) ?? 0) + v)); };
    const yeOf = (b: string, d: string) => yearEndOf(d, yeMonth(this.s.buildings.find(x => x.id === b)));
    for (const v of this.s.invoices.filter(x => ['Approved', 'Paid'].includes(x.status) && (x as any).fund !== 'RF')) for (const p of invParts(v)) add(inv, lineFor(this.s, v.building_id, yeOf(v.building_id, v.date), p.heading, p.schedule)?.id, p.amount);
    for (const e of (this.s.ledger_manual ?? []).filter((x: any) => x.src_type === 'journal')) for (const l of e.lines) if (l.account === '5000' && l.fund === 'SC') add(jr, lineFor(this.s, e.building_id, yeOf(e.building_id, e.date), l.heading, l.schedule ?? null)?.id, +l.amount);
    for (const l of need) { l.brought = r2d(+l.actual - (inv.get(l.id) ?? 0)); if (!l.reserve) l.actual = r2d(+l.actual + (jr.get(l.id) ?? 0)); }
    this.save('budget_lines');
  }
  private ledgerSpend(b: string, ye: string) {
    const m = new Map<string, { heading: string; amount: number; journals: number; line?: BudgetLine }>(), mo = yeMonth(this.s.buildings.find(x => x.id === b));
    for (const e of demoLedger(this.s, b)) if (e.src_type !== 'close' && yearEndOf(e.date, mo) === ye) for (const l of e.lines) if (l.account === '5000' && l.fund === 'SC') {
      const k = `${l.heading ?? 'Other'}|${l.schedule ?? ''}`; let r = m.get(k); if (!r) { const ln = lineFor(this.s, b, ye, l.heading ?? 'Other', l.schedule ?? null); m.set(k, r = { heading: l.heading ?? 'Other', amount: 0, journals: 0, line: ln?.reserve ? undefined : ln }); }
      r.amount = r2d(r.amount + l.amount); if (e.src_type === 'journal') r.journals = r2d(r.journals + l.amount);
    }
    return [...m.values()];
  }
  async yearEndCheck(b: string, ye: string): Promise<YearEndCheck | null> {
    if (!this.ledgerSees(b)) return null; this.ensureBrought();
    const st = (await this.ledgerStatus(b))!, S = this.ledgerSpend(b, ye), problems: string[] = [], notes: string[] = [], m = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n), mo = yeMonth(this.s.buildings.find(x => x.id === b));
    if (st.funds.some(f => Math.abs(f.debits - f.credits) > 0.004)) problems.push('A fund in the ledger does not balance.');
    if (Math.abs(st.bank_ledger - st.bank_platform) > 0.004) problems.push(`The ledger's bank balance (${m(st.bank_ledger)}) differs from the client account (${m(st.bank_platform)}).`);
    if (st.units_out) problems.push(`${st.units_out} flat balance${st.units_out === 1 ? '' : 's'} differ from the ledger. Use Bring the ledger into line first.`);
    for (const x of S) if (!x.line && x.amount) problems.push(`${m(x.amount)} was spent on "${x.heading}", which has no budget line this year, so it cannot be shared between the flats. Move it to a heading in the budget with a journal.`);
    const L = this.s.budget.filter(l => l.building_id === b && l.year_end === ye && !l.reserve), brought = r2d(L.reduce((n, l) => n + +(l.brought ?? 0), 0)), tab = r2d(L.reduce((n, l) => n + +l.actual, 0)), led = r2d(S.filter(x => x.line).reduce((n, x) => n + x.amount, 0)), journals = r2d(S.reduce((n, x) => n + x.journals, 0));
    if (brought) notes.push(`${m(brought)} of the spend was brought over or typed in with an accounts upload, so it has no invoice on the platform. Check it against the earlier records.`);
    if (Math.abs(tab - brought - led) > 0.004) notes.push(`The Accounts tab shows ${m(tab)} and the ledger ${m(r2d(brought + led))}. The ledger is used, and the Accounts tab is brought into line when the accounts are certified.`);
    const w = this.s.invoices.filter(v => v.building_id === b && v.status === 'Awaiting approval' && yearEndOf(v.date, mo) === ye); if (w.length) notes.push(`${w.length} invoice${w.length === 1 ? '' : 's'} dated in the year (${m(w.reduce((n, v) => n + +v.amount, 0))}) still wait for approval and are not counted.`);
    const k = this.s.bank_tx.filter(t => t.building_id === b && ['Needs review', 'Suggested'].includes(t.status) && t.date <= ye).length; if (k) notes.push(`${k} bank line${k === 1 ? '' : 's'} up to the year end still need review.`);
    const wo = r2d(demoLedger(this.s, b).filter(e => e.src_type !== 'close' && yearEndOf(e.date, mo) === ye).flatMap(e => e.lines).filter(l => l.account === '5800').reduce((n, l) => n + l.amount, 0)); if (wo) notes.push(`Debts written off (${new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(wo)}) are not in the flats' share. Check the lease before recharging them.`);
    const bc = r2d(demoLedger(this.s, b).filter(e => e.src_type !== 'close' && yearEndOf(e.date, mo) === ye).flatMap(e => e.lines).filter(l => l.account === '5900' && l.fund === 'SC').reduce((n, l) => n + l.amount, 0)); if (bc) notes.push(`Bank charges of ${m(bc)} are not in the flats' share. To include them, journal them to a budget heading.`);
    return { problems, notes, brought, invoices: r2d(led - journals), journals, total: r2d(brought + led) };
  }
  private async yearEndOk(b: string, ye: string) { const c = await this.yearEndCheck(b, ye); if (c?.problems.length) throw new Error(`The accounts do not agree with the ledger yet. ${c.problems[0]}`); }
  async ledgerAccrual(b: string, ye: string, kind: 'Accrual' | 'Prepayment', heading: string, schedule: string | null, amt: number, memo: string) {
    if (!(this.top3() && this.ledgerSees(b))) throw new Error('Only the accountant, the CEO, a senior manager or a master admin can record an accrual.');
    if (ye >= day(0)) throw new Error('That service charge year has not ended yet.');
    if (ye <= (settledTo(this.s, b) ?? '')) throw new Error(`The year to ${fmtDate(ye)} is settled: it was closed or its balancing was issued. Record it in the next year.`);
    if (!(amt > 0)) throw new Error('Enter an amount above £0.'); if (!memo?.trim()) throw new Error('Say what it is for.');
    this.ensureBrought(); const l = lineFor(this.s, b, ye, heading, schedule); if (!l || l.reserve) throw new Error(`"${heading}" is not a spending heading in the budget for the year to ${fmtDate(ye)}.`);
    const v = r2d(amt) * (kind === 'Accrual' ? 1 : -1), other = kind === 'Accrual' ? '2050' : '1150', nxt = addDays(ye, 1);
    const L = (x: number) => [{ account: '5000', fund: 'SC', heading, schedule, amount: x }, { account: other, fund: 'SC', amount: -x }];
    this.ledgerKeep(b, ye, `${kind}: ${memo.trim()}`, 'journal', L(v)); this.ledgerKeep(b, nxt, `${kind} taken back out: ${memo.trim()}`, 'journal', L(-v));
    l.actual = r2d(+l.actual + v); const n = lineFor(this.s, b, yearEndOf(nxt, yeMonth(this.s.buildings.find(x => x.id === b))), heading, schedule); if (n && !n.reserve) n.actual = r2d(+n.actual - v);
    this.log('ledger_entries', { id: b, building_id: b }, 'insert', null, { summary: `${kind} of £${r2d(amt).toFixed(2)} on ${heading} for the year to ${fmtDate(ye)}: ${memo.trim()}` }, b); this.save('budget_lines');
  }
  async yearEndFigures(b: string, ye: string): Promise<YearEndFigures | null> {
    const bl = this.s.buildings.find(x => x.id === b); if (!bl || !isStaff(this.me) || !this.seesBuilding(bl)) return null;
    this.ensureBrought(); const led = new Map<string, number>(); for (const x of this.ledgerSpend(b, ye)) if (x.line) led.set(x.line.id, r2d((led.get(x.line.id) ?? 0) + x.amount));
    const S = ((this.s as any).schedules ?? []).filter((x: any) => x.building_id === b).sort((a: any, z: any) => a.no - z.no), first = S[0]?.no;
    const sch = S.map((sc: any) => {
      const L = this.s.budget.filter(l => l.building_id === b && l.year_end === ye && (l.schedule_id === sc.id || (!l.schedule_id && sc.no === first)));
      const budget = r2d(L.reduce((n, l) => n + +l.budget, 0)), reserve = r2d(L.filter(l => l.reserve).reduce((n, l) => n + +l.budget, 0));
      const actual = r2d(L.filter(l => !l.reserve).reduce((n, l) => n + +(l.brought ?? 0) + (led.get(l.id) ?? 0), 0) + reserve);
      return { id: sc.id, no: sc.no, name: sc.name, budget, reserve, actual, variance: r2d(actual - budget) };
    });
    const A = ((this.s as any).apportionments ?? []).filter((a: any) => a.building_id === b);
    const flats = this.s.units.filter(u => u.building_id === b).map(u => {
      const lines = A.filter((a: any) => a.unit_id === u.id).map((a: any) => {
        const sc = sch.find((x: any) => x.id === a.schedule_id); if (!sc) return null;
        const m = a.method ?? 'Percentage', charged = a.charged !== false;
        const amount = !charged || m === 'Fixed' ? 0 : m === 'Equal' ? r2d(sc.variance / Math.max(1, A.filter((x: any) => x.schedule_id === a.schedule_id && x.charged !== false && x.method === 'Equal').length)) : r2d(sc.variance * (+a.pct) / 100);
        return { no: sc.no, name: sc.name, amount };
      }).filter((l: any) => l && l.amount !== 0).sort((a: any, z: any) => a.no - z.no);
      return { unit_id: u.id, unit: u.unit, code: u.unit_code ?? null, leaseholder: u.leaseholder, use: u.use ?? 'Residential', lines, amount: r2d(lines.reduce((n: number, l: any) => n + l.amount, 0)) };
    }).filter(f => f.amount !== 0).sort((a, z) => (a.code ?? a.unit).localeCompare(z.code ?? z.unit, undefined, { numeric: true }));
    return { year_end: ye, schedules: sch.map(({ id, ...x }: any) => x), flats };
  }
  async yearEndAccounts(b: string) { const bl = this.s.buildings.find(x => x.id === b); if (!bl || !isStaff(this.me) || !this.seesBuilding(bl)) return []; return this.clone((this.s.year_ends ?? []).filter(y => y.building_id === b).sort((a, z) => z.year_end.localeCompare(a.year_end))); }
  async certifyYearEnd(b: string, ye: string, accountant: string, certified: string) {
    this.mustEdit(b); const t = new Date().toISOString().slice(0, 10);
    if (ye >= t) throw new Error('That service charge year has not ended yet.');
    if (!accountant?.trim()) throw new Error('Enter who certified the accounts.');
    if (!certified || certified > t) throw new Error('Enter the date the accounts were certified.');
    this.s.year_ends ??= []; const old = this.s.year_ends.find(y => y.building_id === b && y.year_end === ye);
    if (old?.status === 'Balancing issued') throw new Error('Balancing charges for that year are already issued.');
    await this.yearEndOk(b, ye); for (const l of this.s.budget.filter(x => x.building_id === b && x.year_end === ye && !x.reserve)) l.actual = r2d(+(l.brought ?? 0) + this.ledgerSpend(b, ye).filter(x => x.line?.id === l.id).reduce((n, x) => n + x.amount, 0)); this.save('budget_lines');
    const figures = (await this.yearEndFigures(b, ye))!, row: YearEndAccount = { id: old?.id ?? this.id('ye'), building_id: b, year_end: ye, status: 'Certified', accountant: accountant.trim(), certified_on: certified, figures, certified_by: this.me!.id, certified_at: new Date().toISOString(), issued_by: null, issued_at: null };
    if (old) Object.assign(old, row); else this.s.year_ends.push(row);
    const f = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    this.log('year_end_accounts', { id: b, building_id: b }, 'insert', null, { summary: `Accounts for the year to ${f(ye)} certified by ${accountant.trim()} on ${f(certified)}` }, b); this.save('year_ends');
  }
  async issueBalancing(b: string, ye: string, issued: string, due: string) {
    this.mustEdit(b); const y = (this.s.year_ends ?? []).find(x => x.building_id === b && x.year_end === ye);
    if (!y) throw new Error('Record the certified accounts for that year first.');
    if (y.status === 'Balancing issued') throw new Error('Balancing charges for that year are already issued.');
    await this.yearEndOk(b, ye); const nowF = (await this.yearEndFigures(b, ye))!, key = (f: YearEndFigures) => JSON.stringify([f.schedules.map(x => [x.no, x.actual]), f.flats.map(x => [x.unit_id, x.amount]).sort()]);
    if (key(nowF) !== key(y.figures)) throw new Error('The figures have changed since the accounts were certified. Have the accountant check them, then record the certified accounts again.');
    if (due < issued) throw new Error('The due date cannot be before the issue date.');
    const bl = this.s.buildings.find(x => x.id === b)!;
    if (!bl.landlord_name?.trim() || !bl.landlord_address?.trim()) throw new Error("Add the landlord's name and address for this building first (the law requires them on every demand).");
    if (y.figures.flats.some(f => f.amount > 0 && (f.use ?? 'Residential') === 'Residential') && !this.s.demand_settings?.summary?.trim()) throw new Error("Enter the Summary of tenants' rights and obligations in Settings first.");
    const code = bl.code ?? bl.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(), at = new Date().toISOString(); let n = 0, chg = 0, cr = 0;
    this.s.demands ??= [];
    for (const f of y.figures.flats) {
      if (!f.amount) continue;
      this.s.demands.push({ id: this.id('dem'), building_id: b, unit_id: f.unit_id, ref: `${code}/${ye.slice(2, 4)}/YE/${f.code ?? f.unit}`, kind: 'Balancing charge', year_end: ye, period: 'YE', issue_date: issued, due_date: due, lines: f.lines, amount: f.amount, status: 'Issued', issued_by: this.me!.id, issued_at: at, cancelled_by: null, cancelled_at: null, cancelled_reason: null, emailed_at: null });
      const u = this.s.units.find(x => x.id === f.unit_id); if (u) u.balance = r2d(u.balance + f.amount);
      n++; if (f.amount > 0) chg = r2d(chg + f.amount); else cr = r2d(cr - f.amount);
    }
    Object.assign(y, { status: 'Balancing issued', issued_by: this.me!.id, issued_at: at });
    const fm = (x: number) => x.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), fd = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    this.log('demands', { id: b, building_id: b }, 'insert', null, { summary: `Issued year end balancing for the year to ${fd(ye)}: ${n} flats, £${fm(chg)} charged, £${fm(cr)} credited` }, b);
    this.save('demands'); this.save('units'); this.save('year_ends'); return { issued: n, charged: chg, credited: cr };
  }
  async setLandlord(b: string, name: string, address: string, notices: string) {
    this.mustEdit(b); if (!name?.trim() || !address?.trim()) throw new Error("Enter the landlord's name and address.");
    const bl = this.s.buildings.find(x => x.id === b)!, before = { landlord_name: bl.landlord_name, landlord_address: bl.landlord_address, notices_address: bl.notices_address };
    Object.assign(bl, { landlord_name: name.trim(), landlord_address: address.trim(), notices_address: notices?.trim() || null });
    this.log('buildings', bl, 'update', before, { landlord_name: name.trim(), summary: 'Landlord details for demands updated' }, b); this.save('buildings');
  }
  async setDemandSummary(t: string) {
    if (!['ceo', 'senior', 'admin'].includes(this.me?.role ?? '')) throw new Error('Only the CEO, a senior manager or a master admin can change the summary of rights.');
    if ((t ?? '').trim().length < 200) throw new Error('Paste the full summary of rights; that looks too short.');
    const had = !!this.s.demand_settings?.summary; this.s.demand_settings = { summary: t.trim(), by: this.me!.id, at: new Date().toISOString() };
    for (const x of this.s.notifications) if (x.link === '/settings?sec=demands' && !x.read_at) x.read_at = new Date().toISOString(); this.save('notifications');
    this.log('organisations', { id: 'org' }, 'update', { had_summary: had }, { summary: "Summary of tenants' rights and obligations updated" }, null); this.save('demand_settings');
  }
  async setYearEnd(b: string, m: number) {
    this.mustEdit(b); if (!(m >= 1 && m <= 12)) throw new Error('Choose the month the service charge year ends.');
    const bl = this.s.buildings.find(x => x.id === b)!, before = { ye_month: yeMonth(bl) }, cur = setYearEndIn(this.s, bl, m);
    this.log('buildings', bl, 'update', before, { ye_month: m, summary: `Service charge year end changed to ${(bl as any).year_end}` }, b); this.save('buildings'); return cur;
  }
  async saveUnitSchedules(unitId: string, rows: any[]) {
    const u = this.s.units.find(x => x.id === unitId); if (!u) throw new Error('Flat not found.'); this.mustEdit(u.building_id);
    const st: any = this.s, S = (st.schedules ?? []).filter((x: any) => x.building_id === u.building_id);
    for (const r of rows) {
      if (!S.some((x: any) => x.id === r.schedule_id)) throw new Error('That schedule is not on this building.');
      if ((r.method ?? 'Percentage') === 'Percentage' && !(+r.pct > 0) && r.charged !== false) throw new Error('Enter the percentage for each schedule that is charged.');
      if (r.method === 'Fixed' && !(+r.fixed >= 0)) throw new Error('Enter the fixed yearly amount.');
    }
    const before = this.clone((st.apportionments ?? []).filter((a: any) => a.unit_id === unitId));
    st.apportionments = (st.apportionments ?? []).filter((a: any) => a.unit_id !== unitId);
    st.apportionments.push(...rows.map(r => ({ building_id: u.building_id, unit_id: unitId, schedule_id: r.schedule_id, pct: +r.pct || 0, method: r.method ?? 'Percentage', fixed: r.fixed == null || r.fixed === '' ? null : +r.fixed, frequency: r.frequency ?? 'Quarterly', charged: r.charged !== false })));
    this.log('apportionments', { id: unitId, building_id: u.building_id }, 'update', { schedules: before }, { schedules: rows, summary: `Lease schedules updated for ${u.unit_code ?? u.unit}` }, u.building_id);
    this.save('units'); return rows.length;
  }
  async importBudget(b: string, ye: string, sched: { no: number; name: string }[], lines: any[], apps: any[], newUnits: any[], frequency: string = 'Quarterly') {
    this.mustEdit(b); const st: any = this.s; st.schedules ??= []; st.apportionments ??= [];
    if (!sched.length) throw new Error('The upload has no schedules.');
    const bl = this.s.buildings.find(x => x.id === b)!;
    // check everything before changing anything
    const codes = new Map(this.s.units.map(u => [(u.unit_code ?? '').toLowerCase(), u]));
    for (const n of newUnits) if (codes.has(String(n.unit_code).toLowerCase())) throw new Error(`Unit code ${n.unit_code} is already used by another flat. Every flat needs its own code.`);
    const newCodes = new Set(newUnits.map(n => String(n.unit_code).toLowerCase()));
    for (const a of apps) { const u = codes.get(String(a.unit_code).toLowerCase()); if (!(u && u.building_id === b) && !newCodes.has(String(a.unit_code).toLowerCase())) throw new Error(`Unit code ${a.unit_code} is not a flat in this building.`); if (!sched.some(s => s.no === +a.no)) throw new Error(`Schedule ${a.no} is not in the upload.`); }
    for (const l of lines) if (!sched.some(s => s.no === +l.no)) throw new Error(`Budget line "${l.heading}" is for schedule ${l.no}, which is not in the upload.`);
    for (const n of newUnits) { const u: any = { id: this.id('u'), building_id: b, unit: String(n.unit || n.unit_code).slice(0, 80), unit_code: String(n.unit_code).toUpperCase(), unit_type: n.unit_type ?? null, area_sqft: n.area_sqft ?? null, leaseholder: null, tenant: null, balance: 0, lease_start: null, lease_term: null, ground_rent: null, details: {} }; this.s.units.push(u); codes.set(u.unit_code.toLowerCase(), u); }
    const S0: any[] = st.schedules.filter((x: any) => x.building_id === b), cur = ye === yearEndOf(day(0), yeMonth(bl)); this.ensureBrought();
    const old = this.s.budget.filter(x => x.building_id === b && x.year_end === ye).map(l => ({ no: S0.find(s => s.id === l.schedule_id)?.no ?? 0, heading: l.heading, l: this.clone(l) })), was = old.reduce((n, o) => n + +o.l.actual, 0);
    const before = { schedules: this.clone(S0), lines: this.s.budget.filter(x => x.building_id === b && x.year_end === ye).length };
    this.s.budget = this.s.budget.filter(x => !(x.building_id === b && x.year_end === ye));
    const S = sched.map(s => ({ id: S0.find(x => x.no === +s.no)?.id ?? this.id('sch'), building_id: b, no: +s.no, name: String(s.name).trim().slice(0, 80) }));
    const go = carryOn(old, lines);
    lines.forEach((l, k) => {
      const sid = S.find(s => s.no === +l.no)!.id, { heading: h0, old: o } = go.lines[k], heading = h0.slice(0, 120), ex = this.s.budget.find(x => x.building_id === b && x.year_end === ye && x.schedule_id === sid && x.heading === heading);
      if (ex) { ex.budget = Math.round((ex.budget + +l.budget) * 100) / 100; return; }
      this.s.budget.push({ id: this.id('bl'), building_id: b, year_end: ye, heading, budget: Math.round(+l.budget * 100) / 100, actual: +(o?.l.actual ?? 0), brought: +(o?.l.brought ?? 0), schedule_id: sid, code: l.code || null, grp: l.grp || null, reserve: !!l.reserve });
    });
    const kept: { no: number | null; heading: string; spent: number }[] = [], keptS = new Set<string>();
    for (const o of go.left) {
      const waits = cur && !this.s.budget.some(x => x.building_id === b && x.year_end === ye && x.heading === o.heading) && (this.s.purchase_orders.some(p => p.building_id === b && p.heading === o.heading && ['Awaiting approval', 'Issued'].includes(p.status))
        || this.s.invoices.some(v => v.building_id === b && v.status === 'Awaiting approval' && (v.heading === o.heading || (v.splits ?? []).some((z: any) => z.heading === o.heading))));
      if (!+o.l.actual && !+(o.l.brought ?? 0) && !waits) continue;
      this.s.budget.push({ ...o.l, id: this.id('bl'), budget: 0 }); if (o.l.schedule_id) keptS.add(o.l.schedule_id); kept.push({ no: o.no || null, heading: o.heading, spent: +o.l.actual });
    }
    const now_ = this.s.budget.filter(x => x.building_id === b && x.year_end === ye).reduce((n, x) => n + +x.actual, 0); if (Math.abs(now_ - was) > 0.005) throw new Error('The spend would have changed, so nothing was saved.');
    const only = (id: string) => keptS.has(id) && !S.some(s => s.id === id);   // a schedule that stays only because money was spent on it keeps its shares
    st.apportionments = st.apportionments.filter((a: any) => a.building_id !== b || only(a.schedule_id));
    st.schedules = st.schedules.filter((x: any) => x.building_id !== b || only(x.id));
    st.schedules.push(...S);
    const seen = new Map<string, any>();
    for (const a of apps) { const u = codes.get(String(a.unit_code).toLowerCase())!, sid = S.find(s => s.no === +a.no)!.id; seen.set(`${u.id}|${sid}`, { building_id: b, unit_id: u.id, schedule_id: sid, pct: +a.pct, method: 'Percentage', frequency, charged: true }); }
    st.apportionments.push(...seen.values());
    this.log('budget_lines', { id: `import-${b}-${ye}`, building_id: b }, 'IMPORT' as any, before, { summary: `Budget and apportionments set up for the year ending ${ye}: ${S.length} schedules, ${lines.length} budget lines, ${seen.size} flat shares${newUnits.length ? `, ${newUnits.length} flats added` : ''}${kept.length ? `, ${kept.length} kept with no budget: ${kept.map(k => k.heading).join(', ')}` : ''}` }, b);
    bl.units_count = this.s.units.filter(u => u.building_id === b).length;
    this.save('budget_lines');
    return { schedules: S.length, lines: lines.length, apportionments: seen.size, units: newUnits.length, kept };
  }
  /* V14.3: contractor records and the contractor's own account (demo-cx.ts). */
  async cxAll(...a: any[]): Promise<any> { return (cxImpl as any).cxAll.apply(this, a); }
  async cxSave(...a: any[]): Promise<any> { return (cxImpl as any).cxSave.apply(this, a); }
  async cxAdd(...a: any[]): Promise<any> { return (cxImpl as any).cxAdd.apply(this, a); }
  async cxLogin(...a: any[]): Promise<any> { return (cxImpl as any).cxLogin.apply(this, a); }
  async cxStaffMsg(...a: any[]): Promise<any> { return (cxImpl as any).cxStaffMsg.apply(this, a); }
  async cxInvoiceFile(...a: any[]): Promise<any> { return (cxImpl as any).cxInvoiceFile.apply(this, a); }
  async cxPortal(...a: any[]): Promise<any> { (this as any).cxPortalOld = (cxImpl as any).cxPortal; return (cx17 as any).cxPortal17.apply(this, a); }
  /* V17: the contractor job flow (demo-cx17.ts). */
  async cxOffer(...a: any[]): Promise<any> { return (cx17 as any).cxOffer.apply(this, a); }
  async offerReply(...a: any[]): Promise<any> { return (cx17 as any).offerReply.apply(this, a); }
  async cxDecline(...a: any[]): Promise<any> { return (cx17 as any).cxDecline.apply(this, a); }
  async cxBook(...a: any[]): Promise<any> { return (cx17 as any).cxBook.apply(this, a); }
  async cxAddFile(...a: any[]): Promise<any> { return (cx17 as any).cxAddFile.apply(this, a); }
  async cxDone(...a: any[]): Promise<any> { return (cx17 as any).cxDone.apply(this, a); }
  async cxCompliance(...a: any[]): Promise<any> { return (cx17 as any).cxCompliance.apply(this, a); }
  async cxReassign(...a: any[]): Promise<any> { return (cx17 as any).cxReassign.apply(this, a); }
  async cxChecks(): Promise<number> { return (cx17 as any).cxChecks.apply(this); }
  async cxFile(path: string): Promise<string | null> { return (cx17 as any).cxFileData.apply(this, [path]); }
  async assignBlock(b: string, ids: string[], blk: string | null): Promise<number> {
    this.mustEdit(b); seedBlocks(this.s as any); const S: any = this.s;
    if (blk && !S.blocks.some((k: any) => k.id === blk && k.building_id === b)) throw new Error('That block is not in this building.');
    let n = 0; for (const u of this.s.units) if (u.building_id === b && ids.includes(u.id)) { (u as any).block_id = blk; n++; }
    const bn = S.blocks.find((k: any) => k.id === blk)?.name;
    this.log('blocks', { id: blk ?? b, building_id: b }, 'update', null, { summary: `${n} flat${n === 1 ? '' : 's'} ${blk ? 'put in ' + bn : 'taken out of their block'}` }, b);
    this.save('units'); return n;
  }
  async residentCalendar(b: string): Promise<any[]> { return (cal19 as any).residentCalendar.call(this, b); }
  /* V20: residents' portal and privacy (demo-res20.ts). */
  /* V23: company set up (demo-setup230.ts). */
  async companyInfo(...a: any[]): Promise<any> { return (setup230 as any).companyInfo.apply(this, a); }
  async companySave(...a: any[]): Promise<void> { return (setup230 as any).companySave.apply(this, a); }
  async setupStatus(...a: any[]): Promise<SetupStatus | null> { return (setup230 as any).setupStatus.apply(this, a); }
  async setupImport(...a: any[]): Promise<any> { return (setup230 as any).setupImport.apply(this, a); }
  async setupCopy(...a: any[]): Promise<number> { return (setup230 as any).setupCopy.apply(this, a); }
  /* V22.1: official forms (demo-forms221.ts). */
  async forms(...a: any[]): Promise<BuildingForm[]> { return (forms221 as any).forms.apply(this, a); }
  async saveForm(...a: any[]): Promise<void> { return (forms221 as any).saveForm.apply(this, a); }
  async futureNotices(...a: any[]): Promise<FutureNotice[]> { return (forms221 as any).futureNotices.apply(this, a); }
  async futureShares(...a: any[]): Promise<Record<string, number[]>> { return (forms221 as any).futureShares.apply(this, a); }
  async futureGive(...a: any[]): Promise<string> { return (forms221 as any).futureGive.apply(this, a); }
  async futureVoid(...a: any[]): Promise<void> { return (forms221 as any).futureVoid.apply(this, a); }
  /* V21.1: credit notes, refunds, write offs, payment runs (demo-fin211.ts). */
  async setFinance(...a: any[]): Promise<void> { return (fin211 as any).setFinance.apply(this, a); }
  async adjustments(...a: any[]): Promise<Adjustment[]> { return (fin211 as any).adjustments.apply(this, a); }
  async adjustRaise(...a: any[]): Promise<string> { return (fin211 as any).adjustRaise.apply(this, a); }
  async adjustDecide(...a: any[]): Promise<void> { return (fin211 as any).adjustDecide.apply(this, a); }
  async adjustReverse(...a: any[]): Promise<void> { return (fin211 as any).adjustReverse.apply(this, a); }
  async contractorBank(...a: any[]): Promise<ContractorBank[]> { return (fin211 as any).contractorBank.apply(this, a); }
  async setContractorBank(...a: any[]): Promise<void> { return (fin211 as any).setContractorBank.apply(this, a); }
  async checkContractorBank(...a: any[]): Promise<void> { return (fin211 as any).checkContractorBank.apply(this, a); }
  async paymentRuns(...a: any[]): Promise<PaymentRun[]> { return (fin211 as any).paymentRuns.apply(this, a); }
  async runCreate(...a: any[]): Promise<string> { return (fin211 as any).runCreate.apply(this, a); }
  async runDecide(...a: any[]): Promise<void> { return (fin211 as any).runDecide.apply(this, a); }
  async runPaid(...a: any[]): Promise<void> { return (fin211 as any).runPaid.apply(this, a); }
  async runCancel(...a: any[]): Promise<void> { return (fin211 as any).runCancel.apply(this, a); }
  async cxPaid(inv: string, d?: string | null): Promise<any> { return (cx201 as any).cxPaid.call(this, inv, d); }
  async privacyGet(): Promise<any> { return (res20 as any).privacyGet.call(this); }
  async privacyAccept(v: number): Promise<void> { return (res20 as any).privacyAccept.call(this, v); }
  async privacySet(b: string, a: boolean, f: boolean): Promise<void> { return (res20 as any).privacySet.call(this, b, a, f); }
  async privacyPublic(): Promise<string | null> { return (res20 as any).privacyPublic.call(this); }
  async buildings(): Promise<Building[]> { return (res20 as any).buildings.call(this); }
  async setResidentInfo(b: string, info: Record<string, string>): Promise<void> { return (res20 as any).setResidentInfo.call(this, b, info); }
  async myDetails(): Promise<any> { return (res20 as any).myDetails.call(this); }
  async detailRequest(c: Record<string, any>, note: string): Promise<void> { return (res20 as any).detailRequest.call(this, c, note); }
  async detailDecide(id: string, ok: boolean, why: string): Promise<void> { return (res20 as any).detailDecide.call(this, id, ok, why); }
  async detailConfirm(): Promise<void> { return (res20 as any).detailConfirm.call(this); }
  async detailRequests(b: string): Promise<any[]> { return (res20 as any).detailRequests.call(this, b); }
  /* V19: RMC accounts (demo-rmc19.ts). */
  async rmcSettings(b: string): Promise<any> { return (rmc19 as any).rmcSettings.call(this, b); }
  async rmcSetAccess(b: string, co: string, p: Record<string, boolean>): Promise<void> { return (rmc19 as any).rmcSetAccess.call(this, b, co, p); }
  async rmcAdd(b: string, f: any): Promise<void> { return (rmc19 as any).rmcAdd.call(this, b, f); }
  async rmcActive(pid: string, on: boolean): Promise<void> { return (rmc19 as any).rmcActive.call(this, pid, on); }
  async rmcPortal(): Promise<any> { return (rmc19 as any).rmcPortal.call(this); }
  async rmcThread(t: string): Promise<any[]> { return (rmc19 as any).rmcThread.call(this, t); }
  async rmcComment(t: string, b: string): Promise<void> { return (rmc19 as any).rmcComment.call(this, t, b); }
  /* V18.1: flats involved in a work (demo-res18.ts). */
  async workFlats(t: string): Promise<any[]> { return (flats181 as any).workFlats.call(this, t); }
  async workFlatSet(t: string, u: string, l: boolean, c: boolean): Promise<void> { return (flats181 as any).workFlatSet.call(this, t, u, l, c); }
  async workThread(t: string, u: string): Promise<any[]> { return (flats181 as any).workThread.call(this, t, u); }
  async workComment(t: string, u: string, b: string): Promise<void> { return (flats181 as any).workComment.call(this, t, u, b); }
  /* V18: maintenance reports (BR) and polls (demo-res18.ts). */
  async reports(b: string): Promise<any[]> { return (res18 as any).reports.call(this, b); }
  async reportRaise(f: any, photos: File[]): Promise<any> { return (res18 as any).reportRaise.call(this, f, photos); }
  async reportMove(id: string, patch: any): Promise<any> { return (res18 as any).reportMove.call(this, id, patch); }
  async reportPhoto(path: string): Promise<string | null> { return (res18 as any).reportPhoto.call(this, path); }
  async polls(b: string): Promise<any[]> { return (res18 as any).polls.call(this, b); }
  async pollCreate(b: string, f: any): Promise<void> { return (res18 as any).pollCreate.call(this, b, f); }
  async pollVote(p: string, c: number): Promise<void> { return (res18 as any).pollVote.call(this, p, c); }
  async pollClose(p: string): Promise<void> { return (res18 as any).pollClose.call(this, p); }
  /* V17.1: quote requests (demo-cx17.ts). */
  async quoteList(...a: any[]): Promise<any[]> { return (quotes17 as any).quoteList.apply(this, a); }
  async quoteRequest(...a: any[]): Promise<any> { return (quotes17 as any).quoteRequest.apply(this, a); }
  async quoteInviteMore(...a: any[]): Promise<number> { return (quotes17 as any).quoteInviteMore.apply(this, a); }
  async findOrders(ref: string): Promise<PurchaseOrder[]> { if (!isStaff(this.me)) return []; return this.clone(this.s.purchase_orders.filter(p => (p.ref ?? '').toLowerCase().includes(ref.toLowerCase()) && this.canRead('purchase_orders', p)).sort((a, z) => z.created_at.localeCompare(a.created_at)).slice(0, 10)) as PurchaseOrder[]; }
  async contractQuote(...a: any[]): Promise<any> { return (cquotes as any).contractQuote.apply(this, a); }
  async quoteAsks(...a: any[]): Promise<any[]> { return (cquotes as any).quoteAsks.apply(this, a); }
  async quoteAskDecline(...a: any[]): Promise<void> { return (cquotes as any).quoteAskDecline.apply(this, a); }
  async cxContracts(): Promise<any> { return (cquotes as any).cxContracts.apply(this); }
  async cxQuoteAsk(...a: any[]): Promise<any> { return (cquotes as any).cxQuoteAsk.apply(this, a); }
  async quoteAccept(...a: any[]): Promise<any> { const S: any = this.s, q = (S.quotes ?? []).find((x: any) => x.id === a[0]); if (S.quote_requests?.find((r: any) => r.id === q?.request_id)?.kind === 'Contract') return (cquotes as any).contractQuoteAccept.apply(this, a); return (quotes17 as any).quoteAccept.apply(this, a); }
  async quoteCancel(...a: any[]): Promise<void> { return (quotes17 as any).quoteCancel.apply(this, a); }
  async cxQuotes(): Promise<any[]> { return (quotes17 as any).cxQuotes.apply(this); }
  async cxQuoteSubmit(...a: any[]): Promise<any> { return (quotes17 as any).cxQuoteSubmit.apply(this, a); }
  async cxQuoteVisit(...a: any[]): Promise<any> { return (quotes17 as any).cxQuoteVisit.apply(this, a); }
  async quoteVisitReply(...a: any[]): Promise<void> { return (quotes17 as any).quoteVisitReply.apply(this, a); }
  async cxQuoteDecline(...a: any[]): Promise<any> { return (quotes17 as any).cxQuoteDecline.apply(this, a); }
  async cxSeen(...a: any[]): Promise<any> { return (cxImpl as any).cxSeen.apply(this, a); }
  async cxProgress(...a: any[]): Promise<any> { return (cx17 as any).cxProgress.apply(this, a); }
  async cxInvoice(...a: any[]): Promise<any> { (this as any).cxInvoiceOld = (cxImpl as any).cxInvoice; return (cx17 as any).cxInvoice17.apply(this, a); }
  async cxMsg(...a: any[]): Promise<any> { return (cxImpl as any).cxMsg.apply(this, a); }
  async cxWorkers(...a: any[]): Promise<any> { return (cxImpl as any).cxWorkers.apply(this, a); }
  reset() { this.s = seed(); seed4(this.s); cxSeed(this.s, LOGINS); seedSchedules(this.s); this.save('all'); }
}

/* V17: the contractor job flow helpers, without replacing the class's own methods. */
Object.keys(cx17).forEach(k => { if (!(k in (DemoApi.prototype as any))) (DemoApi.prototype as any)[k] = (cx17 as any)[k]; });
Object.keys(fin211).forEach(k => { if (!(k in (DemoApi.prototype as any))) (DemoApi.prototype as any)[k] = (fin211 as any)[k]; });
Object.keys(res20).forEach(k => { if (!(k in (DemoApi.prototype as any))) (DemoApi.prototype as any)[k] = (res20 as any)[k]; });
Object.keys(rmc19).forEach(k => { if (!(k in (DemoApi.prototype as any))) (DemoApi.prototype as any)[k] = (rmc19 as any)[k]; });
Object.keys(flats181).forEach(k => { if (!(k in (DemoApi.prototype as any))) (DemoApi.prototype as any)[k] = (flats181 as any)[k]; });
Object.keys(res18).forEach(k => { if (!(k in (DemoApi.prototype as any))) (DemoApi.prototype as any)[k] = (res18 as any)[k]; });
Object.keys(quotes17).forEach(k => { if (!(k in (DemoApi.prototype as any))) (DemoApi.prototype as any)[k] = (quotes17 as any)[k]; });

/* Demo files live in this browser's IndexedDB until the live database is connected. */
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => { const r = indexedDB.open('jfm-demo-files', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function idbPut(id: string, blob: Blob) { const d = await idb(); return new Promise<void>((res, rej) => { const t = d.transaction('f', 'readwrite'); t.objectStore('f').put(blob, id); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
async function idbGet(id: string) { const d = await idb(); return new Promise<Blob | null>(res => { const r = d.transaction('f').objectStore('f').get(id); r.onsuccess = () => res(r.result ?? null); r.onerror = () => res(null); }); }
installCx(DemoApi.prototype);
