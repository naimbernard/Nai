import { Activity, STAGES } from '../core/models';
import { fmtDate } from './format';
/** Money to the penny, as the books need. */
const money = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n ?? 0);

/** Which part of the platform a table belongs to. */
export const AREA: Record<string, string> = { tasks: 'Works', task_steps: 'Works', task_notes: 'Works', task_files: 'Works', emails: 'Inbox', notices: 'Notices', legal_matters: 'Legal', inspections: 'Site inspection',
  invoices: 'Accounts', purchase_orders: 'Accounts', budget_lines: 'Accounts', contractors: 'Accounts', contracts: 'Contracts', accounts_versions: 'Accounts', bank_tx: 'Client account', manual_payments: 'Client account', reconciliations: 'Client account', bank_accounts: 'Client account',
  units: 'People', letters: 'People', documents: 'Documents', compliance: 'Compliance', assets: 'Site', key_dates: 'Calendar', buildings: 'Team', building_staff: 'Team', profiles: 'Team', clients: 'My clients' };
export const areaOf = (a: Pick<Activity, 'table_name'>) => AREA[a.table_name] ?? 'Other';
/** Money and works: the records that replace Blockman and Asana. */
export const isFinance = (t: string) => ['Accounts', 'Client account', 'Contracts'].includes(AREA[t] ?? '');
export const isWorks = (t: string) => AREA[t] === 'Works';

/** Exact database time, to the second: Wed 9 Dec 2026, 12:54:03 */
export function stamp(iso: string) {
  const t = new Date(iso);
  return `${t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '')}, ${t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}

/** One line in plain words for a change. */
export function describe(a: Activity) {
  const x = a.after ?? a.before ?? {}, nm = x.title ?? x.name ?? x.item ?? x.what ?? x.subject ?? x.heading ?? x.supplier ?? x.body ?? '';
  if (a.table_name === 'tasks') return a.action === 'insert' ? `${(a.after as any)?.kind === 'Task' ? 'Task' : 'Work'} added: ${nm}` : a.action === 'delete' ? `Work removed: ${nm}` : a.before?.stage !== a.after?.stage ? `${nm}: moved to ${STAGES[a.after?.stage] ?? ''}` : `${nm}: updated`;
  if (a.table_name === 'task_steps') return `Step ${a.action === 'insert' ? 'added' : a.action === 'delete' ? 'removed' : x.done ? 'ticked off' : 'updated'}: ${x.body ?? ''}`;
  if (a.table_name === 'task_notes') return `Note: ${x.body ?? ''}`;
  if (a.table_name === 'task_files') return `File ${a.action === 'delete' ? 'removed' : 'added'}: ${x.name ?? ''}`;
  if (a.table_name === 'contracts') return `Contract ${x.service ?? ''}${x.ref ? ' (' + x.ref + ')' : ''}: ${a.action === 'insert' ? 'added' : x.ended_on && !a.before?.ended_on ? 'ended' : 'updated'}`;
  if (a.table_name === 'invoices') return `Invoice ${x.inv_no ? x.inv_no + ' ' : ''}${money(+(x.amount ?? 0))} from ${x.supplier ?? ''}: ${a.action === 'insert' ? 'entered' : a.action === 'delete' ? 'removed' : String(x.status ?? 'updated').toLowerCase()}`;
  if (a.table_name === 'purchase_orders') return `Order ${x.ref ?? ''}: ${a.action === 'insert' ? 'raised' : String(x.status ?? 'updated').toLowerCase()}`;
  if (a.table_name === 'accounts_versions') return `Accounts version ${x.n ?? ''} published${x.restored_from ? ` (restored from version ${x.restored_from})` : ''}`;
  if (a.table_name === 'budget_lines' && Array.isArray(a.after)) return 'Accounts updated from an Excel upload';
  if (a.table_name === 'budget_lines') return `Budget line ${x.heading ?? ''}: ${a.action === 'insert' ? 'added' : 'changed'}`;
  if (a.table_name === 'manual_payments') return `${x.method ?? 'Manual'} payment ${money(+(x.amount ?? 0))}: ${a.action === 'insert' ? 'entered' : a.action === 'delete' ? 'removed' : x.reversed_at && !a.before?.reversed_at ? 'reversed' : x.checked_at && !a.before?.checked_at ? 'checked by a second person' : 'updated'}`;
  if (a.table_name === 'bank_tx') return `Bank line ${money(+(x.amount ?? 0))} ${x.description ?? ''}: ${a.action === 'insert' ? 'imported' : a.action === 'delete' ? 'removed' : String(x.status ?? 'updated').toLowerCase()}`;
  if (a.table_name === 'reconciliations') return `Client account reconciled to ${fmtDate(x.statement_date ?? null)}, difference ${money(+(x.difference ?? 0))}`;
  if (a.table_name === 'emails') return `${x.dir === 'out' ? 'Email sent' : 'Email received'}: ${x.subject ?? ''}`;
  if (a.table_name === 'profiles' && x.view_as) return `${x.by} viewed the platform as ${x.view_as}`;
  return `${a.action === 'insert' ? 'Added' : a.action === 'delete' ? 'Removed' : 'Updated'}${nm ? ': ' + nm : ''}`;
}

const SKIP = new Set(['fingerprint', 'batch', 'entered_at', 'imported_at', 'matched_at', 'checked_at', 'done_at', 'id', 'org_id', 'building_id', 'created_at', 'updated_at', 'updated_by', 'created_by', 'reminded', 'search', 'task_id', 'seq', 'hash']);
const LABEL: Record<string, string> = { inv_no: 'Invoice number', end_date: 'End date', start_date: 'Start date', annual_value: 'Annual value', notice_days: 'Notice (days)', contractor_id: 'Contractor', contract_id: 'Contract', service: 'Service', amount: 'Amount', status: 'Status', stage: 'Stage', due: 'Due', owner_id: 'Responsible', priority: 'Priority', title: 'Title', budget: 'Budget', actual: 'Actual', reserve: 'Reserve fund',
  supplier: 'Supplier', heading: 'Heading', visibility: 'Shared with', description: 'Latest update', ref: 'Reference', repeat: 'Repeats', remind: 'Reminder', category: 'Category', balance: 'Balance', done: 'Done', paid_on: 'Paid on', reason: 'Reason' };
const MONEYISH = /amount|budget|actual|reserve|balance|total|cost|price|limit|annual_value/;

/** Field by field: what it was and what it is now, for updates. */
export function changes(a: Activity, name: (id: string) => string = id => id): { field: string; from: string; to: string }[] {
  if (a.action !== 'update' || !a.before || !a.after || Array.isArray(a.after)) return [];
  const show = (k: string, v: any): string => {
    if (v == null || v === '') return 'none';
    if (k === 'stage') return STAGES[+v] ?? String(v);
    if (k.endsWith('_id') && typeof v === 'string') return name(v);
    if (MONEYISH.test(k) && !isNaN(+v)) return money(+v);
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return stamp(v);
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtDate(v);
    if (typeof v === 'object') return 'changed';
    const s = String(v); return s.length > 60 ? s.slice(0, 58) + '…' : s;
  };
  const out: { field: string; from: string; to: string }[] = [];
  for (const k of Object.keys(a.after)) {
    if (SKIP.has(k)) continue;
    const b = a.before[k], n = a.after[k];
    if (JSON.stringify(b) === JSON.stringify(n)) continue;
    if (MONEYISH.test(k) && b != null && n != null && +b === +n) continue;
    out.push({ field: LABEL[k] ?? k.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase()), from: show(k, b), to: show(k, n) });
  }
  return out;
}
