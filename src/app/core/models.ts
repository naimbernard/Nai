export type Role = 'admin' | 'ceo' | 'senior' | 'kcm' | 'staff' | 'leaseholder' | 'tenant';
export const STAGES = ['Logged', 'Reviewed', 'Arranging', 'Underway', 'Completed'] as const;
export const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
export const CATEGORIES = ['Maintenance', 'Compliance', 'Finance', 'Cleaning', 'Safety', 'Legal', 'Other'] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface Profile {
  id: string; org_id: string; full_name: string; short_name: string; role: Role; title: string | null;
  sees_all: boolean; away: boolean; building_id: string | null; unit_id: string | null;
  cover_id?: string | null; active?: boolean; email?: string | null; phone?: string | null; prefs?: Prefs;
}
export interface Building {
  id: string; org_id: string; client_id: string | null; name: string; address: string | null;
  units_count: number; lead_id: string | null; year_end: string; reserve: number; inbox_email: string | null;
  site: Record<string, string>; facts: BuildingFacts;
}
export interface BuildingFacts { acc_issued?: string | null; hs?: string | null; fra?: string | null; }
export interface Unit { id: string; building_id: string; unit: string; leaseholder: string | null; tenant: string | null; balance: number; lease_start: string | null; lease_term: number | null; ground_rent: number | null; details: UnitDetails; wants_dd?: string | null; }
/** Contact details, who lives there, fire help and emergency contact. Staff only. */
export interface UnitDetails {
  lh_phone?: string; lh_email?: string; lh_addr?: string; t_phone?: string; t_email?: string;
  occ?: number; help?: 'yes' | 'no'; help_note?: string; ec_name?: string; ec_rel?: string; ec_phone?: string; checked?: string;
}
export interface BudgetLine { id: string; building_id: string; year_end: string; heading: string; budget: number; actual: number; }
export interface Task {
  id: string; org_id: string; building_id: string | null; ref: string | null; title: string; category: string;
  priority: Priority; stage: number; due: string | null; owner_id: string | null; visibility: 'Internal' | 'Residents';
  description: string | null; internal_note: string | null; repeat: string | null;
  created_by: string | null; created_at: string; updated_at: string; updated_by: string | null;
  source?: string | null; insp_key?: string | null; insp_id?: string | null;
  assign?: Assign | null; next_id?: string | null; remind?: string | null; reminded?: boolean;
}
export interface TaskStep { id: string; task_id: string; position: number; body: string; done: boolean; done_by: string | null; done_at: string | null; owner_id?: string | null; due?: string | null; }
export interface TaskNote { id: string; task_id: string; author_id: string; body: string; created_at: string; file_id?: string | null; }
export interface TaskFile { id: string; task_id: string; name: string; size_bytes: number; storage_path: string; uploaded_by: string; created_at: string; }
export interface Activity { id: number; building_id: string | null; table_name: string; row_id: string | null; action: string; actor_id: string | null; at: string; before: any; after: any; seq?: number | null; hash?: string | null; }
/** Result of checking the sealed change record. */
export interface LedgerCheck { entries: number; intact: boolean; broken_at: number | null; last_at: string | null; }
export type NewTask = Pick<Task, 'building_id' | 'title' | 'category' | 'priority' | 'due' | 'visibility' | 'description' | 'internal_note' | 'owner_id'> & Partial<Pick<Task, 'source' | 'insp_key' | 'insp_id'>>;

/* ---------- V14 alpha 2: site, assets, dates, compliance, inspections, documents ---------- */
export type Table = 'assets' | 'key_dates' | 'compliance' | 'inspections' | 'documents' | 'letters' | 'purchase_orders' | 'invoices' | 'bank_tx' | 'manual_payments' | 'reconciliations' | 'notices' | 'legal_matters';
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
export interface KeyDate { id: string; org_id?: string; building_id: string; what: string; date: string; every: 'year' | null; kind: 'Key date' | 'Planned maintenance'; }
export interface ComplianceItem { id: string; org_id?: string; building_id: string; item: string; due: string | null; last_done: string | null; interval_months: number; }
export type CheckResult = 'ok' | 'issue' | 'na';
export interface InspCheck { st: CheckResult; note: string; by: string; at: string; }
export interface Inspection {
  id: string; org_id?: string; building_id: string; sop: string; status: 'In progress' | 'Completed'; items: Record<string, InspCheck>;
  result: { raised: string[]; updated: string[]; closed: string[] } | null;
  started_by: string | null; started_at: string; completed_by: string | null; completed_at: string | null;
}
export const DOC_CATS = ['Leases', 'Insurance', 'Certificates', 'Surveys and reports', 'Budgets', 'Minutes', 'Legal', 'Letters', 'General'] as const;
export interface Doc { id: string; org_id?: string; building_id: string; name: string; category: string; visibility: 'Staff' | 'Leaseholders' | 'All residents'; date: string; storage_path: string | null; created_by: string | null; created_at?: string; }
export const SITE_FIELDS: [string, string, string?][] = [['address', 'Address'], ['access', 'Access and entry', 'Staff only. Door codes, key safe, where keys are kept'], ['bins', 'Bin collection days'], ['meters', 'Meter locations'], ['stopcock', 'Water stopcock'], ['alarm', 'Fire alarm panel'], ['assembly', 'Fire assembly point'], ['parking', 'Parking'], ['contacts', 'Out of hours and emergency contacts'], ['notes', 'Other notes']];

export const isStaff = (p: Profile | null) => !!p && p.role !== 'leaseholder' && p.role !== 'tenant';
export const isTop = (p: Profile | null) => !!p && (['admin', 'ceo', 'senior'].includes(p.role) || p.sees_all);
export const ROLE_NAME: Record<Role, string> = { admin: 'Master Admin', ceo: 'CEO', senior: 'Senior Manager', kcm: 'Key Client Manager', staff: 'Staff', leaseholder: 'Leaseholder', tenant: 'Tenant' };

/* ---------- V14 alpha 3: people and letters ---------- */
export interface Letter {
  id: string; org_id?: string; building_id: string; unit_id: string; kind: 'leaseholder' | 'tenant'; to_name: string; address: string | null;
  subject: string; body: string; template: string | null; batch: string | null; emailed: boolean; date: string; created_by: string | null; created_at?: string;
}
/** Anything about money: never shown or sent to tenants. */
export const MONEY = /£|\bservice charge\b|\bbalance\b|\barrears\b|\binvoice\b|\bpayment\b|\bbudget\b/i;

/* ---------- V14 alpha 4: accounts ---------- */
export const LIMIT = 5000;
export interface Contractor { id: string; org_id?: string; name: string; trade: string | null; email: string | null; phone: string | null; insurance_expiry: string | null; created_at?: string; }
export interface PurchaseOrder {
  id: string; org_id?: string; building_id: string; ref: string | null; task_id: string | null; contractor_id: string; scope: string; heading: string; amount: number; needed_by: string | null;
  status: 'Awaiting approval' | 'Issued' | 'Rejected' | 'Invoiced' | 'Cancelled'; raised_by: string | null; decided_by: string | null; decided_at: string | null; reason: string | null; created_at: string;
}
export interface Invoice {
  id: string; org_id?: string; building_id: string; supplier: string; contractor_id: string | null; po_id: string | null; heading: string; description: string | null; amount: number; date: string;
  status: 'Awaiting approval' | 'Approved' | 'Rejected' | 'Paid'; approver_id: string | null; requested_by: string | null; decided_by: string | null; decided_at: string | null; reason: string | null; paid_on: string | null; created_at: string;
}
/** Service charge years end on 31 March. */
export const yearEndOf = (d: string) => { const y = +d.slice(0, 4), m = +d.slice(5, 7); return `${m >= 4 ? y + 1 : y}-03-31`; };

/* ---------- V14 alpha 5: client account ---------- */
export interface BankAccount { building_id: string; org_id?: string; bank: string | null; account_name: string | null; sort_code: string | null; account_no: string | null; opening_balance: number; opening_date: string; }
export type TxStatus = 'Matched' | 'Suggested' | 'Needs review' | 'Not leaseholder' | 'Bank charge';
export interface BankTx {
  id: string; org_id?: string; building_id: string; date: string; description: string; amount: number; fingerprint: string; batch: string | null; file_name: string | null;
  status: TxStatus; how: string | null; unit_id: string | null; invoice_id: string | null; manual_id: string | null; imported_by: string | null; imported_at: string; matched_by: string | null; matched_at: string | null;
}
export interface ManualPayment {
  id: string; org_id?: string; building_id: string; unit_id: string; amount: number; received: string; method: 'Cheque' | 'Cash' | 'Other'; cheque_no: string | null; note: string | null;
  entered_by: string | null; entered_at: string; checked_by: string | null; checked_at: string | null; reversed_by: string | null; reversed_at: string | null; reversed_reason: string | null; bank_tx_id: string | null;
}
export interface Reconciliation { id: string; org_id?: string; building_id: string; statement_date: string; bank_balance: number; platform_balance: number; difference: number; done_by: string | null; done_at: string; }

/* ---------- V14 alpha 6: team, assignment, bell, clients ---------- */
export type AssignStatus = 'Sent' | 'Accepted' | 'Declined' | 'Escalated' | 'Taken back' | 'Handed back';
export interface Assign { status: AssignStatus; from?: string; to?: string | null; note?: string; at?: string; seen_at?: string | null; reason?: string; answered_at?: string; new_due?: string | null; new_due_ok?: boolean | null; escalated_at?: string; }
export interface Notice { id: string; to_id: string; body: string; urgent: boolean; task_id: string | null; read_at: string | null; created_at: string; }
export interface Client { id: string; org_id?: string; name: string; kind: string | null; contact: string | null; email: string | null; phone: string | null; address: string | null; company_no: string | null; client_since: string | null; renewal: string | null; fee: number | null; manager_id: string | null; notes?: string | null; }
export interface StaffLink { building_id: string; profile_id: string; }
export const DECLINE_REASONS = ['Not my building', 'On leave', 'Too busy this week', 'Not my area of work'];
export const POSITIONS = ['Key Client Manager', 'Senior Manager', 'Accounts', 'Credit Control', 'Maintenance Coordinator', 'Compliance Officer', 'Assistant'];

/* ---------- V14 alpha 7: inboxes, notices, settings ---------- */
export interface Rcpt { name: string; email?: string | null; kind: 'leaseholder' | 'tenant' | 'other'; unit?: string | null; }
export interface Email {
  id: string; org_id?: string; building_id: string | null; owner_id: string | null; dir: 'in' | 'out'; from_name: string | null; from_email: string | null; to_text: string | null; rcpts: Rcpt[];
  subject: string; body: string; status: 'Received' | 'Draft' | 'Queued' | 'Sent' | 'Failed'; sent_by: string | null; read_at: string | null; task_ids: string[]; reply_to: string | null; created_at: string;
}
export interface BoardNotice { id: string; org_id?: string; building_id: string; title: string; body: string; audience: 'All residents' | 'Leaseholders'; pinned: boolean; ends: string | null; emailed: boolean; created_by: string | null; created_at: string; }
export interface NoticeRead { notice_id: string; profile_id: string; read_at: string; }
export interface Prefs { theme?: 'light' | 'dark' | 'system'; reduceMotion?: boolean; phoneAlerts?: boolean; confirm?: boolean; pushToken?: string; sound?: boolean; haptics?: 'on' | 'off'; hapAsked?: boolean; fx?: boolean; }

/** Figures held in an accounts version: the reserve fund and each budget heading for the year. */
export interface AccFigs { reserve?: number; budget: { heading: string; budget: number; actual: number }[]; }
export interface AccountsVersion { id: string; building_id: string; n: number; year_end: string; figs: AccFigs; changes: string[]; file_name: string | null; file_path: string | null; restored_from: number | null; by_id: string | null; at: string; }
/** An approved invoice as a leaseholder sees it: no approver, no reasons. */
export interface Spend { heading: string; supplier: string; description: string | null; amount: number; date: string; }
