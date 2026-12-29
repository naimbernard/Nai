import { CO } from './company';
import { DataApi } from '../core/api';
import { Adjustment, Demand, Apportionment, BankAccount, BankTx, Building, BudgetLine, chargeLines, ManualPayment, quarterStart, Schedule, Unit, yearEndOf, yearStartOf, yeMonth } from '../core/models';
import { payRef } from './bank';
import { styledExcel } from './excel';
import { fmtDate, today } from './format';
import { fileSafe, statementsPdf } from './pdf';

export interface StLine { date: string; detail: string; charge: number; paid: number; balance: number; }
export interface Statement { b: Building; u: Unit; ref: string; from: string; to: string; opening: number; lines: StLine[]; charged: number; paid: number; closing: number; bank: BankAccount | null; }
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A leaseholder's statement of account for the service charge year so far.
 *  Charges are the half yearly service charge demands; payments are the real ones (bank statement lines matched to the flat, and cheques or cash entered by hand).
 *  The balance brought forward is worked out so the closing balance always equals the flat's balance in the database. */
export function buildStatement(b: Building, u: Unit, budget: BudgetLine[], tx: BankTx[], manual: ManualPayment[], bank: BankAccount | null, shares: Apportionment[] = [], schedules: Schedule[] = [], demands: Demand[] = [], adjustments: Adjustment[] = []): Statement {
  // V14.6: the building's own service charge year, from its lease
  const ye = yearEndOf(today(), yeMonth(b)), from = yearStartOf(ye), to = today();
  const raw: Omit<StLine, 'balance'>[] = [];
  const CL = chargeLines(u.id, schedules, budget, shares, ye).filter(l => l.charged && l.share > 0);
  const issued = demands.filter(d => d.unit_id === u.id && d.status === 'Issued' && d.issue_date >= from && d.issue_date <= to);
  if (demands.some(d => d.building_id === b.id && d.year_end === ye)) {
    // V15: once demands are issued for the year, the statement shows exactly what was demanded
    issued.forEach(d => raw.push({ date: d.issue_date, detail: `${d.kind} demand ${d.ref}, due ${fmtDate(d.due_date)}`, charge: d.amount, paid: 0 }));
  } else if (CL.length) {
    // V14.5: the flat's lease schedules, demanded each quarter as each schedule's frequency says
    const qd = [1, 2, 3, 4].map(n => quarterStart(ye, n));
    qd.forEach((d, i) => { const amt = r2(CL.reduce((n, l) => n + (l as any)['q' + (i + 1)], 0)); if (d <= to && amt > 0) raw.push({ date: d, detail: `Service charge demand, quarter ${i + 1} of year to ${fmtDate(ye)}`, charge: amt, paid: 0 }); });
  } else {
    // no schedules set: an equal share, demanded in two halves
    const unscheduled = budget.filter(h => h.year_end === ye && !h.schedule_id).reduce((s, h) => s + +h.budget, 0), half = r2(unscheduled / Math.max(1, b.units_count) / 2);
    [[quarterStart(ye, 1), 'first'], [quarterStart(ye, 3), 'second']].forEach(([d, h]) => { if (d <= to && half > 0) raw.push({ date: d, detail: `Service charge demand, ${h} half of year to ${fmtDate(ye)}`, charge: half, paid: 0 }); });
  }
  tx.filter(t => t.unit_id === u.id && t.status === 'Matched' && +t.amount > 0 && !t.manual_id && t.date >= from).forEach(t => raw.push({ date: t.date, detail: 'Payment received, bank transfer or standing order', charge: 0, paid: +t.amount }));
  manual.filter(m => m.unit_id === u.id && !m.reversed_at && m.received >= from).forEach(m => raw.push({ date: m.received, detail: `Payment received, ${m.method.toLowerCase()}${m.cheque_no ? ' ' + m.cheque_no : ''}`, charge: 0, paid: +m.amount }));
  // V21.1: approved credit notes, refunds and write offs
  adjustments.filter(a => a.unit_id === u.id && a.status === 'Approved' && a.posted_on && a.posted_on >= from).forEach(a => raw.push(a.kind === 'Refund' ? { date: a.posted_on!, detail: `Refund ${a.ref}`, charge: +a.amount, paid: 0 } : { date: a.posted_on!, detail: `${a.kind} ${a.ref}: ${a.reason}`, charge: 0, paid: +a.amount }));
  // Whatever the platform cannot explain: arrears from earlier years (brought forward), or payments made before the account was kept here.
  const gap = r2(u.balance - raw.reduce((s, l) => s + l.charge - l.paid, 0));
  if (gap < 0) { const d = bank?.opening_date && bank.opening_date > from ? bank.opening_date : from; raw.push({ date: d, detail: 'Payments received before this account was kept on the ' + CO.short + ' platform', charge: 0, paid: -gap }); }
  raw.sort((a, z) => a.date.localeCompare(z.date) || (z.charge - a.charge));
  const charged = r2(raw.reduce((s, l) => s + l.charge, 0)), paid = r2(raw.reduce((s, l) => s + l.paid, 0)), opening = gap > 0 ? gap : 0;
  let run = opening; const lines = raw.map(l => ({ ...l, balance: (run = r2(run + l.charge - l.paid)) }));
  return { b, u, ref: payRef(b, u), from, to, opening, lines, charged, paid, closing: r2(u.balance), bank };
}

/** Loads what a statement needs for a building. Staff see every flat; a leaseholder sees only their own payments. */
export async function statementData(api: DataApi, b: Building) {
  const [tx, manual, bank, budget, shares, schedules, demands, adjustments] = await Promise.all([api.list<BankTx>('bank_tx', b.id), api.list<ManualPayment>('manual_payments', b.id), api.bankAccount(b.id), api.budget(b.id), api.apportionments(b.id).catch(() => [] as Apportionment[]), api.schedules(b.id).catch(() => [] as Schedule[]), api.demands(b.id).catch(() => [] as Demand[]), api.adjustments(b.id).catch(() => [] as Adjustment[])]);
  return { tx, manual, bank, budget, shares, schedules, demands, adjustments };
}

export function statementPdf(list: Statement[], by: string, file?: string) {
  const one = list.length === 1 ? list[0] : null;
  return statementsPdf(file ?? (one ? `Statement_Flat_${fileSafe(one.u.unit)}_${fileSafe(one.b.name)}_${today()}` : `Statements_${fileSafe(list[0]?.b.name ?? '')}_${today()}`), list, by);
}
export function statementExcel(s: Statement, by: string) {
  return styledExcel(`Statement_Flat_${fileSafe(s.u.unit)}_${fileSafe(s.b.name)}_${today()}`, by, [{
    name: 'Statement', title: `Statement of account, Flat ${s.u.unit}, ${s.b.name}`, head: ['Date', 'Detail', 'Charges', 'Payments', 'Balance'], money: [2, 3, 4],
    rows: [[s.from, 'Balance brought forward', null, null, s.opening], ...s.lines.map(l => [l.date, l.detail, l.charge || null, l.paid || null, l.balance] as (string | number | null)[]), [s.to, s.closing > 0 ? 'Balance due' : s.closing < 0 ? 'In credit' : 'Nothing to pay', null, null, s.closing]],
  }]);
}
