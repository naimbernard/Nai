export type Role = 'admin' | 'ceo' | 'senior' | 'kcm' | 'staff' | 'leaseholder' | 'tenant' | 'contractor';
export const STAGES = ['Logged', 'Reviewed', 'Arranging', 'Underway', 'Completed'] as const;
export const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
export const CATEGORIES = ['Maintenance', 'Compliance', 'Finance', 'Cleaning', 'Safety', 'Legal', 'Other'] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface Profile {
  id: string; org_id: string; full_name: string; short_name: string; role: Role; title: string | null;
  sees_all: boolean; away: boolean; building_id: string | null; unit_id: string | null;
  cover_id?: string | null; active?: boolean;
  /** V21: accountant access (journals, accruals, closing a year), given by the CEO. */
  finance?: 'accountant' | 'auditor' | null; email?: string | null; phone?: string | null; prefs?: Prefs;
  /** V19: the building of an RMC account (resident management company), if this is one. */
  rmc?: string | null;
  /** V14.3: set for contractor accounts, the company they sign in for. */
  contractor_id?: string | null;
}
export interface Building {
  id: string; org_id: string; client_id: string | null; name: string; address: string | null;
  units_count: number; lead_id: string | null; year_end: string; reserve: number; inbox_email: string | null;
  site: Record<string, string>; facts: BuildingFacts; resident_info?: Record<string, string>;
  /** V14.4: short code used in every unit code (SAF, SPL…). */
  code?: string | null;
  /** V14.6: the month the service charge year ends, from the lease (12 for 31 December). */
  ye_month?: number | null;
  /** V15: printed on every demand (LTA 1987 s47 and s48). */
  landlord_name?: string | null; landlord_address?: string | null; notices_address?: string | null;
}
export interface BuildingFacts { acc_issued?: string | null; hs?: string | null; fra?: string | null; }
export interface Unit { id: string; building_id: string; unit: string; block_id?: string | null; unit_code?: string | null; unit_type?: string | null; area_sqft?: number | null; leaseholder: string | null; tenant: string | null; balance: number; lease_start: string | null; lease_term: number | null; ground_rent: number | null; details: UnitDetails; wants_dd?: string | null;
  /** V15: residential flats get the summary of rights with each demand; commercial units do not. */
  use?: 'Residential' | 'Commercial'; }
/** Contact details, who lives there, fire help and emergency contact. Staff only. */
export interface UnitDetails {
  lh_phone?: string; lh_email?: string; lh_addr?: string; t_phone?: string; t_email?: string;
  occ?: number; help?: 'yes' | 'no'; help_note?: string; ec_name?: string; ec_rel?: string; ec_phone?: string; checked?: string;
}
export interface BudgetLine { id: string; building_id: string; year_end: string; heading: string; budget: number; actual: number;
  /** V14.4: the schedule the line belongs to, its expense code, its group (Staff costs, Utilities…) and whether it is a reserve fund contribution. */
  schedule_id?: string | null; code?: string | null; grp?: string | null; reserve?: boolean;
  /** V21: the part of actual with no invoice or journal here: brought over, or typed in with an accounts upload. */
  brought?: number; }
/** V14.4: a service charge schedule (Schedule 1 Estate, Schedule 2 Block A residential…). */
export interface Schedule { id: string; building_id: string; no: number; name: string; }
/** V14.4: a flat's percentage of one schedule. */
export interface Apportionment { building_id: string; unit_id: string; schedule_id: string; pct: number;
  /** V14.5: as on MyBlockman. Percentage of the schedule budget, a fixed yearly amount, or an equal share between the flats charged equally. */
  method?: 'Percentage' | 'Fixed' | 'Equal'; fixed?: number | null; frequency?: Frequency; charged?: boolean; }
export type Frequency = 'Yearly' | 'Half yearly' | 'Quarterly';
export const FREQUENCIES: Frequency[] = ['Yearly', 'Half yearly', 'Quarterly'];
/** V14.4: one line of a flat's service charge: a schedule it pays towards, its percentage and its share. */
export interface ChargeLine { schedule_id: string; no: number; name: string; pct: number; budget: number; reserve: number; share: number;
  method: 'Percentage' | 'Fixed' | 'Equal'; frequency: Frequency; charged: boolean; fixed: number | null; q1: number; q2: number; q3: number; q4: number; }
const c2 = (n: number) => Math.round(n * 100) / 100;
/** Splits a yearly charge into Q1 to Q4 of the service charge year. */
export function quarters(share: number, f: Frequency = 'Quarterly'): [number, number, number, number] {
  if (f === 'Yearly') return [share, 0, 0, 0];
  if (f === 'Half yearly') { const h = c2(share / 2); return [h, 0, c2(share - h), 0]; }
  const q = c2(share / 4); return [q, q, q, c2(share - 3 * q)];
}
/** A flat's lease schedules for one year, worked out the same way as the database (unit_charge). */
export function chargeLines(unitId: string, schedules: Schedule[], lines: BudgetLine[], shares: Apportionment[], ye: string): ChargeLine[] {
  return shares.filter(a => a.unit_id === unitId).flatMap(a => {
    const s = schedules.find(x => x.id === a.schedule_id); if (!s) return [];
    const L = lines.filter(l => l.schedule_id === s.id && l.year_end === ye), budget = L.reduce((n, l) => n + +l.budget, 0), reserve = L.filter(l => l.reserve).reduce((n, l) => n + +l.budget, 0);
    const method = a.method ?? 'Percentage', charged = a.charged !== false, frequency = a.frequency ?? 'Quarterly';
    const eq = shares.filter(x => x.schedule_id === s.id && x.charged !== false && x.method === 'Equal').length || 1;
    const share = !charged ? 0 : method === 'Fixed' ? c2(+(a.fixed ?? 0)) : method === 'Equal' ? c2(budget / eq) : c2(budget * +a.pct / 100);
    const [q1, q2, q3, q4] = quarters(share, frequency);
    return [{ schedule_id: s.id, no: s.no, name: s.name, pct: +a.pct, budget, reserve, share, method, frequency, charged, fixed: a.fixed ?? null, q1, q2, q3, q4 }];
  }).sort((x, z) => x.no - z.no);
}
/** A schedule's label as JFM writes it: "Schedule 2 · Block A residential". */
export const schedLabel = (s: Pick<Schedule, 'no' | 'name'>) => `Schedule ${s.no} · ${s.name}`;
export interface Task {
  id: string; org_id: string; building_id: string | null; ref: string | null; title: string; category: string;
  priority: Priority; stage: number; due: string | null; owner_id: string | null; visibility: 'Internal' | 'Residents';
  /** V18.1, residents only: the work involves their flat, and whether they can comment. */
  my_flat?: boolean; can_comment?: boolean;
  /** V19.1: residents of these blocks only (none = the whole building). */
  blocks?: string[] | null;
  description: string | null; internal_note: string | null; repeat: string | null;
  created_by: string | null; created_at: string; updated_at: string; updated_by: string | null;
  source?: string | null; insp_key?: string | null; insp_id?: string | null;
  /** V23.11: under Works or under Tasks on the building's Works tab. */
  kind?: 'Work' | 'Task';
  assign?: Assign | null; next_id?: string | null; remind?: string | null; reminded?: boolean;
}
export interface TaskStep { id: string; task_id: string; position: number; body: string; done: boolean; done_by: string | null; done_at: string | null; owner_id?: string | null; due?: string | null; }
export interface TaskNote { id: string; task_id: string; author_id: string; body: string; created_at: string; file_id?: string | null; }
export interface TaskFile { id: string; task_id: string; name: string; size_bytes: number; storage_path: string; uploaded_by: string; created_at: string; }
export interface Activity { id: number; building_id: string | null; table_name: string; row_id: string | null; action: string; actor_id: string | null; at: string; before: any; after: any; seq?: number | null; hash?: string | null; }
/** Result of checking the sealed change record. */
export interface LedgerCheck { entries: number; intact: boolean; broken_at: number | null; last_at: string | null; }
export type NewTask = Pick<Task, 'building_id' | 'title' | 'category' | 'priority' | 'due' | 'visibility' | 'description' | 'internal_note' | 'owner_id'> & Partial<Pick<Task, 'source' | 'insp_key' | 'insp_id' | 'kind'>>;

/* ---------- V14 alpha 2: site, assets, dates, compliance, inspections, documents ---------- */
export type Table = 'demands' | 'complaints' | 'contracts' | 'assets' | 'key_dates' | 'compliance' | 'inspections' | 'documents' | 'letters' | 'purchase_orders' | 'invoices' | 'bank_tx' | 'manual_payments' | 'reconciliations' | 'notices' | 'legal_matters' | 'blocks';
export const LEGAL_TYPES = ['Section 20', 'Arrears recovery', 'Insurance claim', 'Lease query', 'Dispute'] as const;
export interface LegalMatter { id: string; org_id?: string; building_id: string; unit_id: string | null; type: typeof LEGAL_TYPES[number]; title: string; stage: number; next_action: string | null; note: string | null; created_by: string | null; created_at: string; }
/** Section 20 follows the statutory consultation; everything else a simple path. */
export const legalStages = (type: string) => type === 'Section 20' ? ['Notice of intention', 'Statement of estimates', 'Award of contract', 'Closed'] : ['Open', 'With solicitor', 'Awaiting response', 'Closed'];
export const ASSET_CATS = ['Lift', 'Fire safety', 'Heating and water', 'Electrical', 'Security and access', 'Building fabric', 'Grounds', 'Other'] as const;
export const CONDITIONS = ['Good', 'Fair', 'Poor', 'Out of use'] as const;
export interface Asset {
  id: string; org_id?: string; building_id: string; name: string; category: string; location: string | null; make: string | null;
  installed: string | null; last_service: string | null; interval_months: number; contractor: string | null; warranty_end: string | null;
  condition: (typeof CONDITIONS)[number]; notes: string | null; created_at?: string;
}
export const EVENT_KINDS = ['Key date', 'Planned maintenance', 'Section 20 consultation', 'Works', 'Access needed', 'Meeting', 'Other'] as const;
export type EventAudience = 'Staff' | 'All residents' | 'Leaseholders';
export interface KeyDate { id: string; org_id?: string; building_id: string; what: string; date: string; every: 'year' | null; kind: (typeof EVENT_KINDS)[number];
  /** V19: a period (for example a section 20 consultation), a note for residents, who sees it, and which blocks (schedules; none = whole building). */
  ends?: string | null; details?: string | null; audience?: EventAudience; blocks?: string[] | null; po_id?: string | null; }
export interface ComplianceItem { id: string; org_id?: string; building_id: string; item: string; due: string | null; last_done: string | null; interval_months: number; contract_id?: string | null; }
/** A resident's complaint and every step of its progress. */
export const COMPLAINT_TYPES = ['Repairs', 'Cleaning', 'Noise', 'Security', 'Parking', 'Bins and rubbish', 'Lifts', 'Staff or service', 'Other'] as const;
export type ComplaintStatus = 'Received' | 'Acknowledged' | 'In progress' | 'Resolved' | 'Closed';
export interface Complaint {
  id: string; org_id?: string; building_id: string; unit_id: string | null; raised_by: string; category: string; subject: string; details: string;
  status: ComplaintStatus; response: string | null; task_id: string | null; history: { at: string; status: ComplaintStatus; note: string; by: string }[]; created_at: string; updated_at: string;
}
/** A service contract held by a contractor for one building. */
export interface Contract {
  id: string; org_id?: string; building_id: string; contractor_id: string; service: string; ref: string | null; heading: string | null;
  start_date: string; end_date: string | null; renewal: 'Fixed term' | 'Rolls yearly' | 'Rolls monthly'; notice_days: number; annual_value: number | null;
  contact_name: string | null; contact_phone: string | null; contact_email: string | null; notes: string | null; ended_on: string | null; ended_reason: string | null;
  created_by?: string | null; created_at?: string; replaced_by?: string | null;   // V23.4: the contract that takes over from this one
}
export type ContractState = 'Live' | 'Give notice' | 'Expired' | 'Ended' | 'Starts soon';
/** Where a contract stands today, and the last day to give notice. */
export function contractState(c: Contract, today: string): { state: ContractState; noticeBy: string | null; daysLeft: number | null } {
  const d = (a: string, b: string) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5);
  if (c.ended_on) return { state: 'Ended', noticeBy: null, daysLeft: null };
  if (c.start_date > today) return { state: 'Starts soon', noticeBy: null, daysLeft: null };
  if (!c.end_date) return { state: 'Live', noticeBy: null, daysLeft: null };
  const left = d(c.end_date, today), nb = new Date(Date.parse(c.end_date + 'T00:00:00Z') - c.notice_days * 864e5).toISOString().slice(0, 10);
  if (c.replaced_by) return { state: left < 0 ? 'Ended' : 'Live', noticeBy: null, daysLeft: left };   // its successor is agreed
  if (left < 0) return { state: c.renewal === 'Fixed term' ? 'Expired' : 'Live', noticeBy: null, daysLeft: left };
  return { state: today >= nb ? 'Give notice' : 'Live', noticeBy: nb, daysLeft: left };
}
export type CheckResult = 'ok' | 'issue' | 'na';
export interface InspCheck { st: CheckResult; note: string; by: string; at: string; }
export interface Inspection {
  id: string; org_id?: string; building_id: string; sop: string; status: 'In progress' | 'Completed'; items: Record<string, InspCheck>;
  result: { raised: string[]; updated: string[]; closed: string[]; evidence?: string | null } | null;
  started_by: string | null; started_at: string; completed_by: string | null; completed_at: string | null;
}
export const DOC_CATS = ['Leases', 'Insurance', 'Certificates', 'Surveys and reports', 'Budgets', 'Minutes', 'Legal', 'Letters', 'General'] as const;
export interface Doc { id: string; org_id?: string; building_id: string; name: string; category: string; visibility: 'Staff' | 'Leaseholders' | 'All residents'; date: string; storage_path: string | null; size_bytes?: number | null; created_by: string | null; created_at?: string; }
export const SITE_FIELDS: [string, string, string?][] = [['address', 'Address'], ['access', 'Access and entry', 'Staff only. Door codes, key safe, where keys are kept'], ['bins', 'Bin collection days'], ['meters', 'Meter locations', 'Staff only'], ['stopcock', 'Water stopcock', 'Staff only'], ['alarm', 'Fire alarm panel', 'Staff only'], ['assembly', 'Fire assembly point'], ['parking', 'Parking'], ['contacts', 'Out of hours and emergency contacts'], ['notes', 'Other notes', 'Staff only']];

/** V20: building information for residents, written by staff. */
export const RES_INFO: [string, string, string][] = [['emergency', 'In an emergency', 'e.g. Call 999 first. For fire, leave by the nearest stairs and go to the assembly point.'], ['out_of_hours', 'Out of hours', 'e.g. Out of hours line 0800 000 000 for leaks, lifts and loss of power'], ['concierge', 'Concierge and on site team', 'e.g. Concierge desk, ground floor, 7am to 11pm'], ['assembly', 'Fire assembly point', ''], ['bins', 'Bins and recycling', ''], ['parking', 'Parking', ''], ['moving', 'Moving in or out', 'e.g. Book the lift with the concierge 48 hours ahead'], ['useful', 'Useful numbers', 'e.g. Council, police non emergency 101'], ['other', 'Anything else', '']];
/** V20: a resident's request to change their details, checked by the building team. */
export interface DetailRequest { id: string; building_id: string; unit_id: string; profile_id: string; kind: 'leaseholder' | 'tenant'; changes: Record<string, any>; before: Record<string, any>; note: string | null; status: 'Pending' | 'Approved' | 'Rejected' | 'Withdrawn'; reason: string | null; decided_by: string | null; decided_at: string | null; created_at: string; }
export const DETAIL_LABEL: Record<string, string> = { lh_phone: 'Phone', lh_email: 'Email', lh_addr: 'Correspondence address', t_phone: 'Phone', t_email: 'Email', occ: 'People living in the flat', help: 'PEEP required', help_note: 'PEEP details', ec_name: 'Emergency contact', ec_rel: 'Relationship', ec_phone: 'Emergency contact phone' };
export const isStaff = (p: Profile | null) => !!p && p.role !== 'leaseholder' && p.role !== 'tenant' && p.role !== 'contractor';
export const isTop = (p: Profile | null) => !!p && (['admin', 'ceo', 'senior'].includes(p.role) || p.sees_all);
export const ROLE_NAME: Record<Role, string> = { admin: 'Master Admin', ceo: 'CEO', senior: 'Senior Manager', kcm: 'Key Client Manager', staff: 'Staff', leaseholder: 'Leaseholder', tenant: 'Tenant' , contractor: 'Contractor' };

/* ---------- V14 alpha 3: people and letters ---------- */
export interface Letter {
  id: string; org_id?: string; building_id: string; unit_id: string; kind: 'leaseholder' | 'tenant'; to_name: string; address: string | null;
  subject: string; body: string; template: string | null; batch: string | null; emailed: boolean; date: string; created_by: string | null; created_at?: string; files?: NoticeFile[];
}
/** Anything about money: never shown or sent to tenants. */
export const MONEY = /£|\bservice charge\b|\bbalance\b|\barrears\b|\binvoice\b|\bpayment\b|\bbudget\b/i;

/* ---------- V14 alpha 4: accounts ---------- */
export let LIMIT = 5000;
/** V23: set from the company's own details when someone signs in. */
export function setLimit(n: number) { LIMIT = n; }
export interface Contractor { id: string; org_id?: string; name: string; trade: string | null; email: string | null; phone: string | null; insurance_expiry: string | null; created_at?: string; details?: Record<string, any>; workers?: Record<string, any>[]; }
export interface PurchaseOrder {
  id: string; org_id?: string; building_id: string; ref: string | null; task_id: string | null; contractor_id: string; scope: string; heading: string; amount: number; needed_by: string | null;
  status: 'Awaiting approval' | 'Issued' | 'Rejected' | 'Invoiced' | 'Cancelled'; raised_by: string | null; decided_by: string | null; decided_at: string | null; reason: string | null; created_at: string;
  lines?: WoLine[]; quote_ref?: string | null; terms?: string | null; invoice_to?: string | null; email_id?: string | null; insp_id?: string | null; insp_key?: string | null; retro?: boolean; retro_inv?: string | null;
  /** V14.3: service charge schedule, and the contractor's own progress on the order. */
  schedule?: string | null; cx_sent?: string | null; cx_status?: string | null; cx_pct?: number | null; cx_updates?: { at: string; by: string; status: string; note?: string; pct?: number | null }[]; cx_closed?: string | null;
  /** V23.10: the price the contractor sent back. */
  cx_offer?: { amount: number; was: number; note: string; lines?: WoLine[]; at: string; by: string; status: 'Waiting' | 'Agreed' | 'Declined' | 'Withdrawn'; reply?: string | null; replied_at?: string; replied_by?: string; asked_by?: string } | null;
}
/** One line of a works order: what, how many, price each (excluding VAT). */
export interface WoLine { d: string; qty: number; price: number; }
/** V21.1: an invoice's total is what JFM pays, VAT included. vat is null on invoices from before it was recorded. */
export const vatText = (v: { vat?: number | null }) => v.vat == null ? '+ VAT' : +v.vat ? 'including VAT' : 'no VAT';
export interface Adjustment { id: string; building_id: string; unit_id: string; ref: string; kind: 'Credit note' | 'Refund' | 'Write off'; demand_id: string | null; amount: number; reason: string; status: 'Awaiting approval' | 'Approved' | 'Rejected' | 'Reversed';
  raised_by: string | null; raised_at: string; decided_by: string | null; decided_at: string | null; decided_reason: string | null; posted_on: string | null; reversed_at: string | null; reversed_reason: string | null; }
/** V23: what is set up and what is missing, worked out from the data. true = done. */
export interface SetupStatus { company: Record<string, boolean>; buildings: { id: string; name: string; steps: Record<string, boolean>; flats: number; emails: number }[]; }
/** V22.1: what staff typed into an official form, and future demand notices given. */
export interface BuildingForm { building_id: string; kind: 'setup' | 'categories' | 'budget' | 'annual' | 'statement' | 'admin'; key: string; data: Record<string, any>; updated_by: string | null; updated_at: string; }
export interface FutureItem { item: string; cost?: number; incurred?: string; schedule_id?: string | null; expected: string; n?: number; was?: string; }
export interface FutureNotice { id: string; building_id: string; ref: string; original_id: string | null; issued_on: string; items: FutureItem[]; shares: Record<string, number[]>; reason: string; extra: string | null; status: 'Given' | 'Void'; void_reason: string | null; given_by: string | null; given_at: string; }
export interface ContractorBank { contractor_id: string; account_name: string; sort_code: string; account_no: string; set_by: string | null; set_at: string; checked_by: string | null; checked_at: string | null; checked_how: string | null; }
export interface RunItem { invoice_id: string; contractor_id: string; supplier: string; inv_no: string; amount: number; account_name: string; sort_code: string; account_no: string; }
export interface PaymentRun { id: string; building_id: string; ref: string; pay_on: string; status: 'Awaiting approval' | 'Approved' | 'Paid' | 'Rejected' | 'Cancelled'; total: number; items: RunItem[]; created_by: string | null; created_at: string; decided_by: string | null; decided_at: string | null; reason: string | null; paid_on: string | null; }
export interface Invoice {
  id: string; org_id?: string; building_id: string; supplier: string; contractor_id: string | null; po_id: string | null; heading: string; description: string | null; amount: number; date: string; inv_no?: string | null;
  status: 'Awaiting approval' | 'Approved' | 'Rejected' | 'Paid'; approver_id: string | null;
  /** V16: paid from the service charge (SC) or the reserve fund (RF). */
  fund?: 'SC' | 'RF'; vat?: number | null; requested_by: string | null; decided_by: string | null; decided_at: string | null; reason: string | null; paid_on: string | null; created_at: string;
  /** V14.3: parts of the invoice on different headings and schedules, adding up to the amount. Null means all on its heading. */
  splits?: InvSplit[] | null; file_name?: string | null; file_path?: string | null; from_contractor?: boolean; amend_note?: string | null; amended_by?: string | null; amended_at?: string | null; amend_log?: InvAmend[];
}
export interface InvSplit { heading: string; schedule: string | null; amount: number; }
export interface InvAmend { at: string; by: string; note: string; changed: string[]; before: Partial<Pick<Invoice, 'supplier' | 'inv_no' | 'date' | 'amount' | 'heading' | 'splits' | 'po_id' | 'description'>>; }
/** Service charge schedules offered for a split. Anything else can be typed. */
export const SCHEDULES = ['Schedule A, Estate', 'Schedule B, Block', 'Schedule C, Car park', 'Schedule D, Commercial units'];
/** The parts of an invoice: its split, or the whole amount on its one heading. */
export const invParts = (v: Pick<Invoice, 'heading' | 'amount' | 'splits'>): InvSplit[] =>
  v.splits?.length ? v.splits.map(p => ({ heading: p.heading, schedule: p.schedule || null, amount: +p.amount })) : [{ heading: v.heading, schedule: null, amount: +v.amount }];
/** Checks a split adds up and returns the heading of its largest part, the same as the database. */
export function checkSplits(s: InvSplit[] | null | undefined, total: number): string | null {
  if (!s?.length) return null;
  if (s.length > 12) throw new Error('An invoice can be split into 12 parts at most.');
  if (s.some(p => !String(p.heading ?? '').trim() || !(+p.amount > 0) || String(p.schedule ?? '').length > 60)) throw new Error('Every part of the split needs a budget heading and an amount above £0.');
  const sm = Math.round(s.reduce((n, p) => n + +p.amount, 0) * 100) / 100, t = Math.round(total * 100) / 100;
  const gbp = (n: number) => n.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' });
  if (sm !== t) throw new Error(`The split adds up to ${gbp(sm)} but the invoice is ${gbp(t)}. Make them match.`);
  return [...s].sort((a, z) => +z.amount - +a.amount)[0].heading;
}
/** Service charge years end on 31 March. */
/** The last day of the service charge year containing date d. V14.6: m is the month the building's year ends (from its lease), March by default. */
export const yearEndOf = (d: string, m = 3) => { const y = +d.slice(0, 4), mo = +d.slice(5, 7), ey = mo > m ? y + 1 : y; const last = new Date(Date.UTC(ey, m, 0)).getUTCDate(); return `${ey}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`; };
/** The first day of the service charge year that ends on ye. */
export const yearStartOf = (ye: string) => { const y = +ye.slice(0, 4), m = +ye.slice(5, 7); return m === 12 ? `${y}-01-01` : `${y - 1}-${String(m + 1).padStart(2, '0')}-01`; };
/** The month a building's service charge year ends (3 when not set). */
export const yeMonth = (b: { ye_month?: number | null } | null | undefined) => b?.ye_month || 3;
/** The first day of quarter n (1 to 4) of the year that ends on ye. */
export const quarterStart = (ye: string, n: number) => { const s = yearStartOf(ye), y = +s.slice(0, 4), m = +s.slice(5, 7) - 1 + (n - 1) * 3; return `${y + Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, '0')}-01`; };
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/* ---------- V14 alpha 5: client account ---------- */
export interface BankAccount { building_id: string; org_id?: string; bank: string | null; account_name: string | null; sort_code: string | null; account_no: string | null; opening_balance: number; opening_date: string; }
export type TxStatus = 'Matched' | 'Suggested' | 'Needs review' | 'Not leaseholder' | 'Bank charge';
export interface BankTx {
  id: string; org_id?: string; building_id: string; date: string; description: string; amount: number; fingerprint: string; batch: string | null; file_name: string | null;
  status: TxStatus; how: string | null; unit_id: string | null; invoice_id: string | null; adj_id?: string | null; run_id?: string | null; manual_id: string | null; imported_by: string | null; imported_at: string; matched_by: string | null; matched_at: string | null;
}
export interface ManualPayment {
  id: string; org_id?: string; building_id: string; unit_id: string; amount: number; received: string; method: 'Cheque' | 'Cash' | 'Other'; cheque_no: string | null; note: string | null;
  entered_by: string | null; entered_at: string; checked_by: string | null; checked_at: string | null; reversed_by: string | null; reversed_at: string | null; reversed_reason: string | null; bank_tx_id: string | null;
}
export interface Reconciliation { id: string; org_id?: string; building_id: string; statement_date: string; bank_balance: number; platform_balance: number; difference: number; done_by: string | null; done_at: string; }

/* ---------- V14 alpha 6: team, assignment, bell, clients ---------- */
export type AssignStatus = 'Sent' | 'Accepted' | 'Declined' | 'Escalated' | 'Taken back' | 'Handed back';
export interface Assign { status: AssignStatus; from?: string; to?: string | null; note?: string; at?: string; seen_at?: string | null; reason?: string; answered_at?: string; new_due?: string | null; new_due_ok?: boolean | null; escalated_at?: string; }
export interface Notice { id: string; to_id: string; body: string; urgent: boolean; task_id: string | null; read_at: string | null; created_at: string; link?: string | null; }
export interface Client { id: string; org_id?: string; name: string; kind: string | null; contact: string | null; email: string | null; phone: string | null; address: string | null; company_no: string | null; client_since: string | null; renewal: string | null; fee: number | null; manager_id: string | null; notes?: string | null; }
export interface StaffLink { building_id: string; profile_id: string; }
export const DECLINE_REASONS = ['Not my building', 'On leave', 'Too busy this week', 'Not my area of work'];
export const POSITIONS = ['Key Client Manager', 'Senior Manager', 'Accounts', 'Credit Control', 'Maintenance Coordinator', 'Compliance Officer', 'Assistant', 'Auditor'];

/* ---------- V14 alpha 7: inboxes, notices, settings ---------- */
export interface Rcpt { name: string; email?: string | null; kind: 'leaseholder' | 'tenant' | 'other'; unit?: string | null; }
export interface Email {
  id: string; org_id?: string; building_id: string | null; owner_id: string | null; dir: 'in' | 'out'; from_name: string | null; from_email: string | null; to_text: string | null; rcpts: Rcpt[];
  subject: string; body: string; status: 'Received' | 'Draft' | 'Queued' | 'Sent' | 'Failed'; sent_by: string | null; read_at: string | null; task_ids: string[]; reply_to: string | null; created_at: string; files?: NoticeFile[];
}
export interface BoardNotice { id: string; org_id?: string; building_id: string; title: string; body: string; audience: 'All residents' | 'Leaseholders'; blocks?: string[] | null; pinned: boolean; ends: string | null; emailed: boolean; created_by: string | null; created_at: string; files?: NoticeFile[]; }
/** V19.7: a file attached to a notice by staff. */
export interface NoticeFile { name: string; path: string; size?: number; type?: string; data?: string; }
export interface NoticeRead { notice_id: string; profile_id: string; read_at: string; }
export interface Prefs { theme?: 'light' | 'dark' | 'system'; reduceMotion?: boolean; phoneAlerts?: boolean; confirm?: boolean; pushToken?: string; sound?: boolean; haptics?: 'on' | 'off'; hapAsked?: boolean; fx?: boolean; }

/** Figures held in an accounts version: the reserve fund and each budget heading for the year. */
export interface AccFigs { reserve?: number; budget: { id?: string; heading: string; budget: number; actual: number }[]; }
export interface AccountsVersion { id: string; building_id: string; n: number; year_end: string; figs: AccFigs; changes: string[]; file_name: string | null; file_path: string | null; restored_from: number | null; by_id: string | null; at: string; }
/** An approved invoice as a leaseholder sees it: no approver, no reasons. */
export interface Spend { heading: string; supplier: string; description: string | null; amount: number; date: string; schedule?: string | null; }

/** V15: a demand issued to one flat. Cancelled demands stay on record with the reason. */
export interface DemandLine { no: number; name: string; amount: number; }
export interface Demand {
  id: string; building_id: string; unit_id: string; ref: string; kind: 'Service charge' | 'Balancing charge' | 'Rent' | 'Ground rent' | 'Other';
  year_end: string; period: string; issue_date: string; due_date: string; lines: DemandLine[]; amount: number;
  status: 'Issued' | 'Cancelled'; issued_by: string | null; issued_at: string; cancelled_by: string | null; cancelled_at: string | null; cancelled_reason: string | null; emailed_at: string | null;
}
/** One flat in a quarter's run, before issuing. done: already demanded for that quarter. */
export interface DemandRow { unit_id: string; unit: string; unit_code: string | null; leaseholder: string | null; use: 'Residential' | 'Commercial'; lines: DemandLine[]; amount: number; done: boolean; }
/** The company's Summary of tenants' rights and obligations, entered once by the CEO, a senior manager or a master admin. */
export interface DemandSettings { summary: string | null; by: string | null; at: string | null; org: string;
  /** V16: the company's notes for ground rent notices (s166), pasted as prescribed. */
  gr_notes?: string | null; gr_by?: string | null; gr_at?: string | null; }
export const r2d = (n: number) => Math.round(n * 100) / 100;

/** V15.1: a year's service charge accounts: each schedule's budget against actual, and each flat's balancing charge (positive) or credit (negative). */
export interface YeSchedule { no: number; name: string; budget: number; reserve: number; actual: number; variance: number; }
export interface YeFlat { unit_id: string; unit: string; code: string | null; leaseholder: string | null; use: 'Residential' | 'Commercial'; lines: DemandLine[]; amount: number; }
export interface YearEndFigures { year_end: string; schedules: YeSchedule[]; flats: YeFlat[]; }
/** V21: whether a year's accounts agree with the ledger. problems stop certifying and balancing. */
export interface YearEndCheck { problems: string[]; notes: string[]; brought: number; invoices: number; journals: number; total: number; }
/** Who may post journals, record accruals and close a year. */
export const isFinanceLead = (p: Profile | null | undefined) => !!p && (['ceo', 'senior', 'admin'].includes(p.role) || (['kcm', 'staff'].includes(p.role) && p.finance === 'accountant'));
export interface YearEndAccount { id: string; building_id: string; year_end: string; status: 'Certified' | 'Balancing issued'; accountant: string; certified_on: string; figures: YearEndFigures; certified_by: string | null; certified_at: string; issued_by: string | null; issued_at: string | null; }

/** V15.3: a commercial unit's lease (shop, office), as Re-Leased keeps it. rent is a year, before VAT. */
export interface CommercialLease { id: string; building_id: string; unit_id: string; tenant: string; contact_email: string | null; start_date: string; end_date: string; rent: number;
  frequency: 'Quarterly' | 'Monthly'; vat: boolean; review_date: string | null; review_basis: 'Open market' | 'RPI' | 'CPI' | 'Fixed increase' | 'Turnover' | null;
  break_date: string | null; break_notice_months: number | null; deposit: number | null; notes: string | null; updated_at?: string; }
/** The English quarter days, when quarterly rent falls due. */
export const QUARTER_DAYS = ['03-25', '06-24', '09-29', '12-25'];

/** V16: the double entry ledger. Three funds, each balancing on its own. Amounts: debit positive, credit negative. */
export type Fund = 'SC' | 'RF' | 'GR';
export const FUNDS: { code: Fund; name: string }[] = [{ code: 'SC', name: 'Service charge' }, { code: 'RF', name: 'Reserve fund' }, { code: 'GR', name: 'Ground rent' }];
export const fundName = (f: string) => FUNDS.find(x => x.code === f)?.name ?? f;
export type AccType = 'Asset' | 'Liability' | 'Fund' | 'Income' | 'Expense';
export const ACCOUNTS: { code: string; name: string; type: AccType }[] = [
  { code: '1000', name: 'Client bank account', type: 'Asset' },
  { code: '1050', name: 'Payments received, not yet banked', type: 'Asset' },
  { code: '1060', name: 'Payments out, not yet on the statement', type: 'Asset' },
  { code: '1100', name: 'Leaseholder debtors', type: 'Asset' },
  { code: '1150', name: 'Prepayments', type: 'Asset' },
  { code: '2000', name: 'Supplier creditors', type: 'Liability' },
  { code: '2050', name: 'Accruals', type: 'Liability' },
  { code: '2200', name: 'VAT on rent', type: 'Liability' },
  { code: '2900', name: 'Bank lines to identify', type: 'Liability' },
  { code: '3000', name: 'Fund brought forward', type: 'Fund' },
  { code: '3100', name: 'Transfers between funds', type: 'Fund' },
  { code: '4000', name: 'Service charge demanded', type: 'Income' },
  { code: '4100', name: 'Reserve fund contributions', type: 'Income' },
  { code: '4200', name: 'Ground rent', type: 'Income' },
  { code: '4210', name: 'Commercial rent', type: 'Income' },
  { code: '4300', name: 'Balancing charges and credits', type: 'Income' },
  { code: '4900', name: 'Other income', type: 'Income' },
  { code: '5000', name: 'Expenditure', type: 'Expense' },
  { code: '5800', name: 'Debts written off', type: 'Expense' },
  { code: '5900', name: 'Bank charges', type: 'Expense' },
];
export const accName = (c: string) => ACCOUNTS.find(a => a.code === c)?.name ?? c;
export const accType = (c: string): AccType => ACCOUNTS.find(a => a.code === c)?.type ?? 'Asset';
/** Accounts a manual journal may use: never the bank or the leaseholder debtors. */
export const JOURNAL_ACCOUNTS = ACCOUNTS.filter(a => !['1000', '1100', '5800'].includes(a.code));
export interface LedgerLine { account: string; fund: Fund; unit_id: string | null; unit?: string | null; heading: string | null; schedule?: string | null; amount: number; }
export type LedgerSrc = 'opening' | 'balance' | 'demand' | 'invoice' | 'invoice_paid' | 'bank' | 'manual' | 'transfer' | 'journal' | 'close' | 'adjust';
export interface LedgerEntry { id: string; no: number; date: string; memo: string; src_type: LedgerSrc; src_id: string | null; reversal: boolean; by: string | null; at: string; lines: LedgerLine[]; }
export interface TrialRow { account: string; fund: Fund; heading: string; opening: number; debit: number; credit: number; closing: number; }
export interface LedgerStatus {
  funds: { fund: Fund; debits: number; credits: number }[]; bank_ledger: number; bank_platform: number;
  units_out: number; units: { unit_id: string; unit: string; balance: number; ledger: number }[];
  periods: { year_end: string; at: string; by: string | null }[]; entries: number;
}
export interface GroundRentRow { unit_id: string; unit: string; unit_code: string | null; leaseholder: string | null; ground_rent: number; amount: number; done: boolean; }
export type UnitFunds = Record<Fund, number>;
/** Ground rent for a period: whole months as twelfths, a full year as the year's rent, otherwise by the day. */
export function grAmount(rent: number, from: string, to: string): number {
  const f = new Date(from + 'T00:00:00Z'), t = new Date(to + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1);
  const months = (t.getUTCFullYear() - f.getUTCFullYear()) * 12 + t.getUTCMonth() - f.getUTCMonth();
  if (t.getUTCDate() === f.getUTCDate() && months > 0) return r2d(rent * months / 12);
  return r2d(rent * ((t.getTime() - f.getTime()) / 86400000) / 365);
}

/* V18: residents' portal. */
export const REPORT_TYPES = ['Leak or water', 'Lights and electrics', 'Lift', 'Doors, entry and keys', 'Heating and hot water', 'Bins and rubbish', 'Cleaning', 'Damage', 'Pests', 'Other'] as const;
export interface ResidentReport {
  id: string; building_id: string; unit_id: string | null; raised_by: string; ref: string; category: string; location: string; urgency: 'Normal' | 'Urgent';
  subject: string; details: string; photos: { name: string; path: string }[]; status: ComplaintStatus; response: string | null; task_id: string | null;
  history: { at: string; status: ComplaintStatus; note: string; by: string }[]; created_at: string; updated_at: string;
}
/** What residents see: Reported, then once the team accepts it, a progress tracker. */
export const REPORT_STEPS = ['Reported', 'Accepted', 'In progress', 'Fixed'] as const;
export const reportStep = (s: ComplaintStatus) => s === 'Received' ? 0 : s === 'Acknowledged' ? 1 : s === 'In progress' ? 2 : 3;
export const reportLabel = (s: ComplaintStatus) => s === 'Received' ? 'Reported' : s === 'Acknowledged' ? 'Accepted' : s === 'Resolved' ? 'Fixed' : s;
export interface Poll {
  id: string; question: string; details: string | null; options: string[]; audience: 'All residents' | 'Leaseholders'; closes_on: string; status: 'Open' | 'Closed'; open: boolean;
  created_at: string; by: string | null; mine: number | null; votes: number; eligible: number; counts: number[] | null;
}

/* V19: resident management company (RMC) accounts. */
export const RMC_PERMS: { key: string; label: string; hint: string }[] = [
  { key: 'works', label: 'Works', hint: 'Works in progress and recently completed: title, stage, due date and the public description' },
  { key: 'works_comment', label: 'Comment on works', hint: 'A conversation with the team on each work' },
  { key: 'works_request', label: 'Request a job', hint: 'Ask for a new job; it lands in Reports (BR), marked as from the RMC' },
  { key: 'compliance', label: 'Compliance', hint: 'Compliance register, insurance and site inspection results' },
  { key: 'budget', label: 'Budget and spend', hint: "This year's budget against spend, by heading, and the reserve fund" },
  { key: 'reports', label: 'Resident reports', hint: 'Maintenance reported by residents, anonymised (no names or flats)' },
  { key: 'invoices', label: 'Supplier invoices', hint: 'Supplier, heading, amount and status for the last 12 months' },
  { key: 'arrears', label: 'Arrears total', hint: 'The total owed by leaseholders and how many flats; never who owes what' },
];
export const RMC_DEFAULT: Record<string, boolean> = { works: true, works_comment: true, works_request: true, compliance: true, budget: true, reports: true, invoices: false, arrears: false };

/* V19.1: blocks, set up per building, separate from service charge schedules. */
export interface Block { id: string; org_id?: string; building_id: string; name: string; sort: number; created_at?: string; }
