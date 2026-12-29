import { CO } from './company';
import { BankAccount, BudgetLine, Building, Fund, Schedule, TrialRow, YearEndAccount, YearEndCheck, YearEndFigures } from '../core/models';
import { fmtDate } from './format';
import { fileSafe, newDoc, pageNumbers, save } from './pdf';

const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
/** Accounts style: whole pounds and pence, minus figures in brackets, nothing for nil. */
const n2 = (v: number | null | undefined) => v == null ? '' : !r2(v) ? '0.00' : v < 0 ? `(${Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface YearEndDoc { b: Building; ye: string; from: string; prevYe: string; F: YearEndFigures; lines: BudgetLine[]; prev: BudgetLine[]; schedules: Schedule[]; T: TrialRow[]; P: TrialRow[]; C: YearEndCheck | null; rec: YearEndAccount | null; bank: BankAccount | null; moved: boolean; }

const exp = (r: TrialRow) => r2(r.debit - r.credit), inc = (r: TrialRow) => r2(r.credit - r.debit);
const sum = (T: TrialRow[], f: Fund[], t: (a: string) => boolean, g: (r: TrialRow) => number) => r2(T.filter(r => f.includes(r.fund) && t(r.account)).reduce((n, r) => n + g(r), 0));

/** Last year's spend for each of this year's budget lines. A heading that moved into (or out of) a schedule still lines up. */
export function priorYear(lines: BudgetLine[], prev: BudgetLine[], schedules: Schedule[]) {
  const act = (l: BudgetLine) => l.reserve ? +l.budget : +l.actual, key = (l: BudgetLine) => `${schedules.find(s => s.id === l.schedule_id)?.name ?? ''}|${l.heading}`, old = new Map<string, number>(), res = new Set<string>();
  for (const l of prev) { old.set(key(l), r2((old.get(key(l)) ?? 0) + act(l))); if (l.reserve) res.add(key(l)); }
  const live = new Set(lines.map(key)); for (const [k, v] of [...old]) if (!live.has(k)) { const l = lines.find(x => x.heading === k.split('|')[1]); if (l) { old.set(key(l), r2((old.get(key(l)) ?? 0) + v)); old.delete(k); } }
  const firsts = new Map<string, string>(); for (const l of lines) if (!firsts.has(key(l))) firsts.set(key(l), l.id);
  return { has: prev.length > 0, of: (l: BudgetLine) => firsts.get(key(l)) === l.id ? old.get(key(l)) ?? 0 : 0, gone: [...old].filter(([k, v]) => !live.has(k) && v).map(([k, v]) => ({ heading: k.split('|')[1], reserve: res.has(k), v })) };
}
/** Every figure in the PDF, worked out once so it can be checked. */
export function yearEndNumbers(d: YearEndDoc) {
  const now = d.T.some(r => r.closing || r.debit || r.credit), seen = d.P.some(r => r.closing), act = (l: BudgetLine) => l.reserve ? +l.budget : +l.actual, key = (l: BudgetLine) => `${d.schedules.find(s => s.id === l.schedule_id)?.name ?? ''}|${l.heading}`;
  const hasPrev = d.prev.length > 0, old = new Map<string, number>(); for (const l of d.prev) old.set(key(l), r2((old.get(key(l)) ?? 0) + act(l)));
  // A heading that moved into (or out of) a schedule since last year still lines up with itself.
  const live = new Set(d.lines.map(key)); for (const [k, v] of [...old]) if (!live.has(k)) { const l = d.lines.find(x => x.heading === k.split('|')[1]); if (l) { old.set(key(l), r2((old.get(key(l)) ?? 0) + v)); old.delete(k); } }
  const used = new Set<string>();
  const row = (l: BudgetLine) => { const k = key(l), first = !used.has(k); used.add(k); return { heading: l.heading, reserve: !!l.reserve, budget: +l.budget, actual: act(l), last: hasPrev ? (first ? old.get(k) ?? 0 : 0) : null }; };
  const groups = [...d.schedules].sort((a, z) => a.no - z.no).map(s => ({ name: `Schedule ${s.no}: ${s.name}`, rows: d.lines.filter(l => l.schedule_id === s.id).sort((a, z) => +!!a.reserve - +!!z.reserve || a.heading.localeCompare(z.heading)).map(row) })).filter(g => g.rows.length);
  const loose = d.lines.filter(l => !l.schedule_id || !d.schedules.some(s => s.id === l.schedule_id)); if (loose.length) groups.push({ name: groups.length ? 'Not in a schedule' : 'Service charge', rows: loose.map(row) });
  const gone = [...old].filter(([k, v]) => !used.has(k) && v); if (gone.length) groups.push({ name: 'Headings used last year only', rows: gone.map(([k, v]) => ({ heading: k.split('|')[1], reserve: false, budget: 0, actual: 0, last: v })) });
  const tot = (k: 'budget' | 'actual' | 'last') => r2(groups.reduce((n, g) => n + g.rows.reduce((m, r) => m + (r[k] ?? 0), 0), 0));
  const spend = { budget: tot('budget'), actual: tot('actual'), last: hasPrev ? tot('last') : null };
  /* Income: what was demanded. Contributions demanded straight into the reserve are income of the year as well as a transfer to it. */
  const isDemand = (a: string) => a === '4000' || a === '4100', dem = sum(d.T, ['SC', 'RF'], isDemand, inc), demLast = seen ? sum(d.P, ['SC', 'RF'], isDemand, inc) : null;
  const other = sum(d.T, ['SC'], a => a === '4900', inc), otherLast = seen ? sum(d.P, ['SC'], a => a === '4900', inc) : null;
  const balan = sum(d.T, ['SC', 'RF'], a => a === '4300', inc), balanLast = seen ? sum(d.P, ['SC', 'RF'], a => a === '4300', inc) : null;
  const extra = [['Bank charges', '5900'], ['Debts written off', '5800']].map(([name, a]) => ({ name, v: sum(d.T, ['SC'], x => x === a, exp), last: seen ? sum(d.P, ['SC'], x => x === a, exp) : null })).filter(x => x.v || x.last);
  const bal = (T: TrialRow[], f: Fund[], a: string) => r2(T.filter(r => f.includes(r.fund) && r.account === a).reduce((n, r) => n + r.closing, 0));
  const SHEET: [string, string, 1 | -1][] = [['1000', 'Client bank account', 1], ['1050', 'Payments received, not yet banked', 1], ['1060', 'Payments out, not yet on the statement', 1], ['1100', 'Owed by leaseholders', 1], ['1150', 'Prepayments', 1], ['2000', 'Owed to suppliers', -1], ['2050', 'Accruals', -1], ['2200', 'VAT', -1], ['2900', 'Bank lines still to identify', -1]];
  const side = (s: 1 | -1) => SHEET.filter(x => x[2] === s).map(([a, name]) => ({ name, sc: r2(bal(d.T, ['SC'], a)), rf: r2(bal(d.T, ['RF'], a)), last: seen ? r2(bal(d.P, ['SC', 'RF'], a)) : null })).filter(x => x.sc || x.rf || x.last || x.name === 'Client bank account');
  const assets = side(1), liabs = side(-1), add = (L: { sc: number; rf: number; last: number | null }[]) => ({ sc: r2(L.reduce((n, x) => n + x.sc, 0)), rf: r2(L.reduce((n, x) => n + x.rf, 0)), last: seen ? r2(L.reduce((n, x) => n + (x.last ?? 0), 0)) : null });
  const A = add(assets), Li = add(liabs), net = { sc: r2(A.sc + Li.sc), rf: r2(A.rf + Li.rf), last: seen ? r2(A.last! + Li.last!) : null };
  const fund = (T: TrialRow[], f: Fund) => { const all = (a: string) => /^[345]/.test(a); return { bf: r2(-sum(T, [f], all, r => r.opening) - sum(T, [f], a => a === '3000', exp)), inc: sum(T, [f], a => a.startsWith('4'), inc), tr: sum(T, [f], a => a === '3100', inc), exp: sum(T, [f], a => a.startsWith('5'), exp), cf: r2(-sum(T, [f], all, r => r.closing)) }; };
  return { now, seen, hasPrev, groups, spend, dem, demLast, other, otherLast, balan, balanLast, extra, assets, liabs, A, Li, net, sc: fund(d.T, 'SC'), rf: fund(d.T, 'RF'), scLast: seen ? fund(d.P, 'SC') : null, rfLast: seen ? fund(d.P, 'RF') : null,
    variance: r2(d.F.schedules.reduce((n, s) => n + s.variance, 0)), prep: r2(bal(d.T, ['SC', 'RF'], '1150')), accr: r2(-bal(d.T, ['SC', 'RF'], '2050')), arrears: r2(bal(d.T, ['SC', 'RF'], '1100')) };
}

/** V22: the year end accounts as a finished document: income and expenditure against budget and last year, balance sheet,
 * reserve fund, notes, and a page each for JFM's approval and the accountant's own report. A draft until certified. */
export async function yearEndPdf(d: YearEndDoc, by: string) {
  const N = yearEndNumbers(d), doc = await newDoc(), draft = !d.rec || d.moved, yr = fmtDate(d.ye), yShort = d.ye.slice(0, 4), pShort = d.prevYe.slice(0, 4), name = d.b.name;
  (window as any).JFM_LAST_PDF = { type: 'yearend', draft, numbers: N };
  const head = (t: string) => { doc.setFillColor(58, 62, 66); doc.rect(0, 0, 595, 54, 'F'); doc.setFillColor(157, 195, 60); doc.rect(0, 54, 595, 3, 'F'); doc.setTextColor(255); doc.setFontSize(13); doc.text(t, 40, 26); doc.setFontSize(9.5); doc.text(`${name}, year ended ${yr}`, 40, 42); if (draft) { doc.setFontSize(10); doc.text('DRAFT', 555, 32, { align: 'right' }); } doc.setTextColor(30); };
  const page = (t: string) => { doc.addPage(); head(t); return 78; };
  const last = () => (doc as any).lastAutoTable.finalY as number;
  const table = (y: number, H: string[], body: any[], o: any = {}) => { (doc as any).autoTable({ startY: y, margin: { left: 40, right: 40, top: 78, bottom: 46 }, head: [H], body, styles: { fontSize: 9, cellPadding: { top: 3.5, bottom: 3.5, left: 5, right: 5 }, textColor: [30, 30, 30], lineColor: [225, 228, 230] }, theme: 'plain', headStyles: { fontStyle: 'bold', fillColor: [237, 240, 241] },
    didParseCell: (c: any) => { if (c.column.index > 0) c.cell.styles.halign = 'right'; const k = c.row.raw?._k; if (c.section === 'body' && k) { c.cell.styles.fontStyle = 'bold'; if (k === 'total') { c.cell.styles.lineWidth = { top: 0.8, bottom: 0.8 }; c.cell.styles.lineColor = [58, 62, 66]; } if (k === 'group') c.cell.styles.fillColor = [246, 249, 238]; } },
    didDrawPage: (p: any) => { if (p.pageNumber > 1 && o.title) head(o.title); }, columnStyles: { 0: { cellWidth: o.first ?? 'auto' } } }); return last(); };
  const R = (cells: string[], k?: 'total' | 'sub' | 'group') => { const r: any = [...cells]; if (k) r._k = k; return r; };
  const para = (t: string, y: number, size = 10) => { doc.setFontSize(size); for (const l of doc.splitTextToSize(t, 515) as string[]) { if (y > 780) { doc.addPage(); head('Notes to the accounts'); y = 84; } doc.text(l, 40, y); y += size * 1.42; } return y + 6; };
  const h2 = (t: string, y: number) => { if (y > 740) { doc.addPage(); head('Notes to the accounts'); y = 84; } doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(t, 40, y); doc.setFont('helvetica', 'normal'); return y + 16; };

  // Cover
  doc.setFillColor(58, 62, 66); doc.rect(0, 0, 595, 300, 'F'); doc.setFillColor(157, 195, 60); doc.rect(0, 300, 595, 6, 'F'); doc.setTextColor(255);
  doc.setFontSize(13); doc.text('Service charge accounts', 50, 120); doc.setFontSize(28); (doc.splitTextToSize(name, 490) as string[]).slice(0, 2).forEach((l, i) => doc.text(l, 50, 156 + i * 34)); doc.setFontSize(14); doc.text(`For the year ended ${yr}`, 50, 232);
  doc.setTextColor(30); doc.setFontSize(11); let y = 350;
  const facts: [string, string][] = [['Property', [name, (d.b as any).site?.address].filter(Boolean).join(', ')], ['Units', String(d.b.units_count)], ['Landlord', d.b.landlord_name || 'Not entered'], ['Managing agent', CO.legal], ['Accounting period', `${fmtDate(d.from)} to ${yr}`], ['Status', draft ? (d.moved ? 'Draft: the figures changed after they were certified' : d.ye >= new Date().toISOString().slice(0, 10) ? 'Draft: the year has not ended yet' : 'Draft: not certified yet') : `Certified by ${d.rec!.accountant} on ${fmtDate(d.rec!.certified_on)}`]];
  facts.forEach(([a, v]) => { doc.setTextColor(110); doc.text(a, 50, y); doc.setTextColor(30); const L = doc.splitTextToSize(v, 360) as string[]; L.forEach((l, i) => doc.text(l, 185, y + i * 14)); y += 10 + L.length * 14; });
  y += 14; doc.setFont('helvetica', 'bold'); doc.text('Contents', 50, y); doc.setFont('helvetica', 'normal'); ['Income and expenditure', 'Balance sheet', 'Reserve fund and service charge fund', 'Notes to the accounts', 'Approval by the managing agent', "Accountant's report"].forEach((t, i) => doc.text(t, 50, y + 20 + i * 16));

  // Income and expenditure
  y = page('Income and expenditure'); const L = (v: number | null) => v == null ? 'No record' : n2(v), H = ['£', `Budget ${yShort}`, `Actual ${yShort}`, `Difference`, `Actual ${pShort}`];
  const body: any[] = [R(['Income', '', '', '', ''], 'group'), R(['Service charge demanded', '', N.dem ? n2(N.dem) : 'See note 2', '', N.demLast ? n2(N.demLast) : 'See note 2'])];
  if (N.other || N.otherLast) body.push(R(['Other income', '', n2(N.other), '', L(N.otherLast)]));
  if (N.balan || N.balanLast) body.push(R(['Balancing for an earlier year, issued in the year', '', n2(N.balan), '', L(N.balanLast)]));
  const income = r2(N.dem + N.other + N.balan), incomeLast = N.demLast ? r2(N.demLast + (N.otherLast ?? 0) + (N.balanLast ?? 0)) : null; body.push(R(['Total income', '', N.dem ? n2(income) : '', '', incomeLast == null ? '' : n2(incomeLast)], 'total'));
  for (const g of N.groups) {
    body.push(R([g.name, '', '', '', ''], 'group')); for (const r of g.rows) body.push(R([r.heading + (r.reserve ? ' (paid into the reserve fund)' : ''), n2(r.budget), n2(r.actual), n2(r2(r.budget - r.actual)), r.last == null ? 'No record' : n2(r.last)]));
    const s = (k: 'budget' | 'actual') => r2(g.rows.reduce((n, r) => n + r[k], 0)); if (g.rows.length > 1) body.push(R([`Total, ${g.name.split(':')[0]}`, n2(s('budget')), n2(s('actual')), n2(r2(s('budget') - s('actual'))), g.rows[0].last == null ? '' : n2(r2(g.rows.reduce((n, r) => n + (r.last ?? 0), 0)))], 'sub'));
  }
  for (const x of N.extra) body.push(R([x.name + ' (note 5)', '', n2(x.v), '', L(x.last)]));
  const ex = r2(N.spend.actual + N.extra.reduce((n, x) => n + x.v, 0)), exLast = N.spend.last == null ? null : r2(N.spend.last + N.extra.reduce((n, x) => n + (x.last ?? 0), 0));
  body.push(R(['Total expenditure', n2(N.spend.budget), n2(ex), n2(r2(N.spend.budget - ex)), L(exLast)], 'total'));
  if (N.dem) body.push(R([income - ex >= 0 ? 'Surplus of income over expenditure' : 'Deficit: expenditure over income', '', n2(r2(income - ex)), '', incomeLast != null && exLast != null ? n2(r2(incomeLast - exLast)) : ''], 'total'));
  y = table(y, H, body, { title: 'Income and expenditure', first: 235 }) + 16;
  doc.setFontSize(9); doc.setTextColor(90); if (y > 780) { doc.addPage(); head('Income and expenditure'); y = 84; } doc.text('Figures in brackets are minus. In the difference column they mean over budget. Note 4 explains the balancing.', 40, y); doc.setTextColor(30);

  // Balance sheet
  y = page(`Balance sheet at ${yr}`); const none = `The platform's ledger started after ${yr}, so there is no balance sheet here for that date. The accountant should take it from that year's signed accounts.`;
  if (!N.now) para(none, y + 6); else { const BH = ['£', 'Service charge', 'Reserve fund', `Total ${yShort}`, `Total ${pShort}`], br = (x: { name: string; sc: number; rf: number; last: number | null }, k?: 'total') => R([x.name, n2(x.sc), n2(x.rf), n2(r2(x.sc + x.rf)), L(x.last)], k);
  y = table(y, BH, [R(['Assets', '', '', '', ''], 'group'), ...N.assets.map(x => br(x)), br({ name: 'Total assets', ...N.A }, 'total'), R(['Less: owed', '', '', '', ''], 'group'), ...N.liabs.map(x => br(x)), br({ name: 'Total owed', ...N.Li }, 'total'), br({ name: 'Net assets', ...N.net }, 'total'),
    R(['Held as', '', '', '', ''], 'group'), br({ name: 'Service charge fund', sc: N.sc.cf, rf: 0, last: N.scLast?.cf ?? null }), br({ name: 'Reserve fund', sc: 0, rf: N.rf.cf, last: N.rfLast?.cf ?? null }), br({ name: 'Total funds', sc: N.sc.cf, rf: N.rf.cf, last: N.scLast ? r2(N.scLast.cf + N.rfLast!.cf) : null }, 'total')], { title: `Balance sheet at ${yr}`, first: 200 }) + 18;
  doc.setFontSize(9); doc.setTextColor(90); doc.text('Ground rent belongs to the landlord. It is kept in its own fund and is not part of these accounts.', 40, y); doc.setTextColor(30); }

  // Funds
  y = page('Reserve fund and service charge fund'); const fr = (t: string, a: ReturnType<typeof yearEndNumbers>['rf'], p: typeof a | null) => [R([t, '', ''], 'group'), R(['Balance at the start of the year', n2(a.bf), L(p?.bf ?? null)]), R(['Demanded and other income', n2(a.inc), L(p?.inc ?? null)]), R(['Transfers between the funds', n2(a.tr), L(p?.tr ?? null)]), R(['Spent in the year', n2(-a.exp), L(p ? -p.exp : null)]), R(['Balance at the end of the year', n2(a.cf), L(p?.cf ?? null)], 'total')];
  if (!N.now) para(none.replace('no balance sheet here for that date', 'no movement on the funds here'), y + 6); else table(y, ['£', yShort, pShort], [...fr('Reserve fund', N.rf, N.rfLast), ...fr('Service charge fund', N.sc, N.scLast)], { title: 'Reserve fund and service charge fund', first: 300 });

  // Notes
  y = page('Notes to the accounts') + 6;
  y = h2('1. How these accounts are prepared', y); y = para(`They cover the service charge at ${name} for ${fmtDate(d.from)} to ${yr}. Costs are counted when the work was done or the service supplied, whether or not they had been paid by the year end.`, y);
  y = h2('2. Income', y); y = para(N.dem ? `Service charge demanded is the total of the demands issued for the year from the platform, less any cancelled or credited, before the year end balancing.` : `Demands for this year were not issued from this platform, so the total demanded is not shown. The accountant should enter it from the earlier records.`, y);
  y = h2('3. Money held', y); y = para(d.bank ? `Service charge and reserve money is held in the client account ${d.bank.account_name} at ${d.bank.bank}, account ending ${String(d.bank.account_no).slice(-4)}.` + (!N.now ? '' : ` The platform's bank balance at ${yr} was £${n2(r2(N.assets.find(a => a.name === 'Client bank account')!.sc + N.assets.find(a => a.name === 'Client bank account')!.rf))}.`) : 'Bank account details have not been entered.', y);
  y = h2(`4. ${N.variance > 0 ? 'Deficit' : 'Surplus'} for the year and balancing`, y); y = para(!N.variance ? 'Spending equalled the budget, so there is no balancing.' : `Spending was £${n2(Math.abs(N.variance))} ${N.variance > 0 ? 'more' : 'less'} than the budget. Each flat is ${N.variance > 0 ? 'charged' : 'credited'} its share of each schedule under its lease.${d.rec?.status === 'Balancing issued' ? ` This was issued on ${fmtDate(d.rec.issued_at!.slice(0, 10))}.` : ' It has not been issued yet.'}`, y);
  if (d.F.schedules.length > 1) { y = table(y, ['Schedule', 'Budget', 'Actual', 'Surplus (deficit)'], d.F.schedules.map(s => R([`${s.no}. ${s.name}`, n2(s.budget), n2(s.actual), n2(-s.variance)])), { title: 'Notes to the accounts', first: 230 }) + 18; }
  let no = 5; if (N.extra.length) { y = h2(`${no}. Bank charges and debts written off`, y); y = para('These are costs of the service charge fund but are not in any schedule, so they are not in the flats\' balancing. Whether they can be recharged depends on the lease.', y); no++; }
  if (N.prep || N.accr) { y = h2(`${no}. Accruals and prepayments`, y); y = para(`Accruals of £${n2(N.accr)} are costs of the year not invoiced by the year end. Prepayments of £${n2(N.prep)} were paid in the year for the next one.`, y); no++; }
  if (N.arrears) { y = h2(`${no}. Owed by leaseholders`, y); y = para(N.arrears > 0 ? `Leaseholders owed £${n2(N.arrears)} at the year end, after flats in credit.` : `Leaseholders were £${n2(-N.arrears)} in credit at the year end.`, y); no++; }
  if (d.C?.brought) { y = h2(`${no}. Records from before the platform`, y); y = para(`£${n2(d.C.brought)} of the spending was brought over from earlier records or an accounts upload, so its invoices are not on the platform. It is counted in income and expenditure. In the funds and the balance sheet it is already inside the opening balance.`, y); no++; }
  if (!N.seen || !N.hasPrev) { y = h2(`${no}. Last year`, y); y = para(`"No record" means the platform holds no ${!N.seen && !N.hasPrev ? 'figures' : !N.seen ? 'ledger' : 'spending'} for the year to ${fmtDate(d.prevYe)}. The accountant can take them from last year's signed accounts.`, y); }

  // Approval
  y = page('Approval by the managing agent') + 14; y = para(`These accounts were prepared by ${CO.legal} from the records it keeps for ${name}.`, y, 10.5) + 24;
  const line = (t: string, v = '') => { doc.setFontSize(10); doc.setTextColor(110); doc.text(t, 40, y); doc.setTextColor(30); if (v) doc.text(v, 170, y); doc.setDrawColor(150); doc.line(165, y + 4, 480, y + 4); y += 38; };
  line('Signed'); line('Name'); line('Position'); line('Date');
  // Accountant
  y = page("Accountant's report") + 14; y = para("The accountant's own signed report goes here. " + CO.short + " does not write it. Replace this page with it, or attach it behind these accounts.", y, 10.5) + 24;
  line('Accountant', d.rec && !d.moved ? d.rec.accountant : ''); line('Date', d.rec && !d.moved ? fmtDate(d.rec.certified_on) : ''); line('Signed');
  if (draft && d.C?.problems.length) { y += 10; y = h2('Still to put right before certifying', y); d.C.problems.forEach(p => { y = para('• ' + p, y); }); }
  doc.setFontSize(8); doc.setTextColor(120); const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Prepared by ${CO.legal}. Downloaded by ${by}.`, 40, 820); }
  pageNumbers(doc); save(doc, `Service_charge_accounts_${fileSafe(name)}_${d.ye}${draft ? '_DRAFT' : ''}`);
  return N;
}
