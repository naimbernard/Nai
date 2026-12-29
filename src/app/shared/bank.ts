import { CO } from './company';
import { Adjustment, PaymentRun, BankTx, Building, BudgetLine, Invoice, ManualPayment, TxStatus, Unit } from '../core/models';
import { addDays } from './dates';
import { today } from './format';

/** Each flat's payment reference, e.g. JFM SAF 42. Leaseholders quote it on standing orders. */
export const bCode = (b: Building) => b.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
export const payRef = (b: Building, u: Unit) => `${CO.ref} ${bCode(b)} ${u.unit}`;

export interface Line { date: string; desc: string; amount: number; }
function csvRows(t: string) {
  const out: string[][] = []; let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; } else cur += c;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out.filter(r => r.some(x => x.trim()));
}
const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function toIso(s: string): string | null {
  s = String(s ?? '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  if ((m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{2,4})$/)) && MON[m[2].toLowerCase()]) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${String(MON[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return null;
}
const num = (s: string) => { const v = parseFloat(String(s ?? '').replace(/[£,\s]/g, '').replace(/^\((.*)\)$/, '-$1')); return isNaN(v) ? 0 : v; };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Reads a CSV statement from online banking: Date, Description and Amount, or Paid in and Paid out, in most date formats. */
export function parseBank(txt: string): { list?: Line[]; bad?: number[]; err?: string } {
  const rows = csvRows(txt); if (rows.length < 2) return { err: 'The file has no rows. Export a CSV statement from online banking and try again.' };
  let h = -1; for (let i = 0; i < Math.min(rows.length, 10); i++) if (rows[i].some(c => /date/i.test(c))) { h = i; break; }
  if (h < 0) return { err: 'Could not find a Date column. The first rows must include headings such as Date, Description and Amount.' };
  const hd = rows[h].map(c => c.trim().toLowerCase()), ix = (re: RegExp) => hd.findIndex(c => re.test(c));
  const cD = ix(/date/), cA = ix(/^(amount|value|amount \(gbp\)|amount gbp)$/), cIn = ix(/paid in|money in|credit|receipts?$|^in$/), cOut = ix(/paid out|money out|debit|payments?$|^out$/);
  const cT = hd.map((c, i) => /desc|detail|narrat|reference|payee|memo|transaction|counter|name|type/.test(c) && ![cD, cA, cIn, cOut].includes(i) ? i : -1).filter(i => i >= 0);
  if (cA < 0 && cIn < 0 && cOut < 0) return { err: 'Could not find the money columns. Use either an Amount column, or Paid in and Paid out columns.' };
  const list: Line[] = [], bad: number[] = [];
  rows.slice(h + 1).forEach((r, k) => {
    const d = toIso(r[cD]), amt = cA >= 0 ? num(r[cA]) : r2(num(r[cIn]) - Math.abs(num(r[cOut])));
    if (!d) { if (r.join('').trim()) bad.push(h + k + 2); return; } if (!amt) return;
    list.push({ date: d, desc: cT.map(i => (r[i] ?? '').trim()).filter(Boolean).join(' · ') || 'No description', amount: r2(amt) });
  });
  return list.length ? { list, bad } : { err: 'No transactions found. Check the file has dates and amounts.' };
}

export interface Matched { status: TxStatus; how: string | null; unit_id: string | null; invoice_id: string | null; manual_id: string | null; run_id?: string | null; adj_id?: string | null; }
/** Works out what each line is: a flat's payment by reference, a cheque already entered by hand, a supplier invoice paid, a suggestion by surname, or one to review. */
export function matchLine(l: Line, b: Building, units: Unit[], invoices: Invoice[], manual: ManualPayment[], taken: Set<string>, runs: PaymentRun[] = [], refunds: Adjustment[] = []): Matched {
  const none: Matched = { status: 'Needs review', how: null, unit_id: null, invoice_id: null, manual_id: null };
  const D = l.desc.toUpperCase().replace(/\s+/g, ' ');
  if (l.amount > 0) {
    const m = manual.find(p => !p.reversed_at && !p.bank_tx_id && !taken.has(p.id) && Math.abs(p.amount - l.amount) < 0.01 && p.received <= l.date && p.received >= addDays(l.date, -30)
      && (p.method !== 'Cheque' || D.includes(String(p.cheque_no ?? '').replace(/^0+/, '')) || /CHQ|CHEQUE/.test(D)) && (p.method !== 'Cash' || /CASH|COUNTER|DEPOSIT/.test(D)));
    if (m) { taken.add(m.id); return { status: 'Matched', how: m.method + ' entered by hand', unit_id: m.unit_id, invoice_id: null, manual_id: m.id }; }
    const code = bCode(b), re = new RegExp(`${CO.ref}\\s*${code}\\s*(\\w+)`), r = D.match(re);
    const byRef = r && units.find(u => u.unit.toUpperCase() === r[1]);
    if (byRef) return { status: 'Matched', how: 'Reference', unit_id: byRef.id, invoice_id: null, manual_id: null };
    const byName = units.filter(u => u.leaseholder && new RegExp(`\\b${u.leaseholder.toUpperCase()}\\b`).test(D));
    if (byName.length === 1) return { status: 'Suggested', how: 'Name', unit_id: byName[0].id, invoice_id: null, manual_id: null };
    return none;
  }
  if (/\b(CHARGE|FEE|COMMISSION)\b/.test(D) && Math.abs(l.amount) < 100) return { ...none, status: 'Bank charge', how: 'Bank charge' };
  // V21.1: a payment run paid as one amount, or a refund that names the flat
  const p = runs.filter(p => p.status === 'Paid' && !taken.has(p.id) && Math.abs(+p.total + l.amount) < 0.01 && !p.items.some(i => taken.has(i.invoice_id)) && p.items.length > 1);
  if (p.length === 1) { taken.add(p[0].id); p[0].items.forEach(i => taken.add(i.invoice_id)); return { ...none, status: 'Matched', how: `Payment run ${p[0].ref}`, run_id: p[0].id }; }
  const a = refunds.find(a => a.kind === 'Refund' && a.status === 'Approved' && !taken.has(a.id) && Math.abs(+a.amount + l.amount) < 0.01 && D.includes(a.ref));
  if (a) { taken.add(a.id); return { ...none, status: 'Matched', how: `Refund ${a.ref}`, adj_id: a.id }; }
  const v = invoices.find(v => ['Approved', 'Paid'].includes(v.status) && !taken.has(v.id) && Math.abs(+v.amount + l.amount) < 0.01 && D.includes(v.supplier.split(' ')[0].toUpperCase()));
  if (v) { taken.add(v.id); return { status: 'Matched', how: 'Invoice', unit_id: null, invoice_id: v.id, manual_id: null }; }
  return none;
}

/** A demo statement for this building, so the matching can be shown without a real bank file. */
export function sampleStatement(b: Building, units: Unit[], budget: BudgetLine[]): string {
  const owe = units.filter(u => u.balance > 0), clear = units.filter(u => u.balance <= 0), annual = Math.round(budget.reduce((s, h) => s + +h.budget, 0) / Math.max(1, b.units_count)), so = (annual / 12).toFixed(2), d = (k: number) => addDays(today(), -k);
  const L = [['Date', 'Description', 'Paid in', 'Paid out']];
  owe.slice(0, 3).forEach((u, k) => L.push([d(20 - k * 3), `FASTER PAYMENT ${(u.leaseholder ?? '').toUpperCase()} ${payRef(b, u)}`, u.balance.toFixed(2), '']));
  clear.slice(0, 5).forEach((u, k) => L.push([d(15 - k), `STO ${(u.leaseholder ?? '').toUpperCase()} REF ${payRef(b, u).replace(/ /g, '')}`, so, '']));
  const nm = owe[3] ?? clear[6]; if (nm) L.push([d(9), `BANK GIRO CREDIT MRS ${(nm.leaseholder ?? '').toUpperCase()} SERVICE CHG`, (nm.balance > 0 ? nm.balance : +so).toFixed(2), '']);
  L.push([d(8), 'TRANSFER FROM UNKNOWN PAYER 88213', '150.00', ''], [d(5), 'ACCOUNT FEE', '', '12.50']);
  return L.map(r => r.map(c => /[,"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\n');
}
