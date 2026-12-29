import { DataApi } from '../core/api';
import { Adjustment, BankAccount, BudgetLine, Building, BuildingForm, Demand, Fund, FutureNotice, Invoice, Schedule, TrialRow, Unit, yearEndOf, yearStartOf, yeMonth } from '../core/models';
import { fmtDate } from './format';
import { ACC, ACCOUNTANT, ADMIN, ANNUAL, Block, CATS, Col, DEMAND, DEMAND_BUDGET, DEMAND_DOCS, FUTURE, guessCat, REVISED, STARTS, Vals } from './official-forms';
import { DemandDoc, demandsPdf, fileSafe, newDoc, save } from './pdf';
import { CO, coAddr } from './company';
import { priorYear } from './year-end-pdf';

const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
const num = (v: number | null | undefined) => v == null ? '' : v < 0 && r2(v) ? `(${Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : (r2(v) || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const gbp = (v: number) => (v < 0 ? '-£' : '£') + num(Math.abs(v));
const dayBefore = (d: string) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
export const AGENT = { get name() { return CO.legal; }, get addr() { return coAddr(); }, get email() { return CO.email; }, get tel() { return CO.tel; } };
const isDate = (s: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''));
const show = (s: any) => isDate(s) ? fmtDate(s) : String(s ?? '');
const LAV: [number, number, number] = [217, 217, 255];
const ticks = (opts: string[], v: any, words: any) => v && !opts.includes(v) ? String(v) : opts.map(o => `[${v === o ? 'X' : '  '}] ${o}${o.endsWith(':') && v === o && words ? ' ' + words : ''}`).join('\n');
const cell = (c: Col, r: any) => c.opts && !/^\s$/.test(r[c.k] ?? '') ? (/^n\/?a$/i.test(r.amt ?? '') && !r[c.k] ? 'N/A' : ticks(c.opts, r[c.k], r[c.k + '_w'])) : show(r[c.k]).trim();

export interface FormJob { blocks: Block[]; v: Vals; }
/** Draws forms one after another, each starting on a new page. mark: large grey words across every page, for a preview or a draft. */
export async function formsPdf(file: string, jobs: FormJob[], mark: string | null, by: string) {
  const doc: any = await newDoc(), starts: number[] = []; let y = 48, first = true;
  (window as any).JFM_LAST_PDF = { type: 'official', file, count: jobs.length, mark, jobs: jobs.slice(0, 3).map(j => j.v) };
  const room = (h: number) => { if (y + h > 790) { doc.addPage(); y = 48; } };
  const write = (t: string, o: { b?: boolean; size?: number; lead?: string; indent?: number } = {}) => {
    const s = o.size ?? 9.5, x = 40 + (o.indent ?? 0); doc.setFontSize(s); doc.setTextColor(20); doc.setFont('helvetica', o.b ? 'bold' : 'normal');
    if (o.lead) { doc.setFont('helvetica', 'bold'); room(s * 2.6); doc.text(o.lead, x, y); doc.setFont('helvetica', 'normal'); y += s * 1.35; }
    for (const p of t.split('\n')) for (const l of doc.splitTextToSize(p, 515 - (o.indent ?? 0)) as string[]) { room(s); doc.text(l, x, y); y += s * 1.35; } y += 4; doc.setFont('helvetica', 'normal'); };
  const table = (head: any[] | null, body: any[][], cols: any = {}, o: any = {}) => { doc.autoTable({ startY: y - 4, margin: { left: 40, right: 40, top: 44, bottom: 48 }, head: head ? [head] : undefined, body, theme: 'grid', rowPageBreak: 'avoid', styles: { fontSize: 9, cellPadding: 4.5, textColor: [20, 20, 20], lineColor: [90, 90, 90], lineWidth: 0.5, overflow: 'linebreak' }, headStyles: { fillColor: LAV, textColor: [20, 20, 20], fontStyle: 'bold' }, columnStyles: cols, ...o }); y = doc.lastAutoTable.finalY + 14; };
  for (const j of jobs) {
    if (!first) { doc.addPage(); } starts.push(doc.getNumberOfPages()); y = 52; first = false; const v = j.v;
    for (const b of j.blocks) {
      const nx = j.blocks[j.blocks.indexOf(b) + 1]; if (b.t === 'b' && nx && ['kv', 'grid', 'money'].includes(nx.t)) room(nx.t === 'kv' ? Math.min(60 + nx.rows.length * 26, 330) : 120); if (b.t === 'bar') room(nx && nx.t !== 'p' ? 110 : 80);
      if (b.t === 'h') { doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(20); room(20); doc.text(b.x, 297.5, y, { align: 'center' }); doc.setFont('helvetica', 'normal'); y += 22; }
      else if (b.t === 'break') { doc.addPage(); y = 52; }
      else if (b.t === 'bar') { room(52); doc.setFillColor(...LAV); doc.rect(40, y - 10, 515, 15, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(20); doc.text(b.x, 44, y + 1); doc.setFont('helvetica', 'normal'); y += 20; }
      else if (b.t === 'b') { room(30); write(b.x, { b: true, size: 10 }); }
      else if (b.t === 'p') write(b.x, { b: b.b, lead: b.lead });
      else if (b.t === 'extra') write(b.x);
      else if (b.t === 'text') { const t = String(v[b.k] ?? '').trim(); room(30); write(t || (b.optional ? 'None' : '..........................................................................................')); }
      else if (b.t === 'q') { write(b.x); write(ticks(b.opts, v[b.k], '').replace(/\n/g, '     ')); }
      else if (b.t === 'kv') table(b.head ? ['Information', 'Details'] : null, b.rows.map(r => [r.l, r.type === 'choice' ? ticks(r.opts!, v[r.k], v[r.k + '_w']) + (r.also ? `\n\n${r.also} ${v[r.k + '_w'] ?? ''}` : '') : show(v[r.k])]), { 0: { cellWidth: 215, fontStyle: 'bold' } }, { pageBreak: b.rows.length < 12 ? 'avoid' : 'auto', didParseCell: (c: any) => { if (c.section === 'body' && /^(Signed|Signature)$/.test(c.row.raw[0])) c.cell.styles.minCellHeight = 40; } });
      else if (b.t === 'grid') {
        const P = b.preset ?? [], R: any[] = P.map((p, i) => ({ ...p, ...(v[b.k]?.[i] ?? {}) })), more = (v[b.k] ?? []).slice(P.length); for (const m of more) R.push({ ...m, ...Object.fromEntries(Object.entries(b.from ?? {}).map(([k, t]) => [k, t + (m[k] ?? '')])) });
        const rows = R.map(r => b.cols.map(c => cell(c, r) + (c.k === 'amt' && r.u && r.amt && !/n\/?a/i.test(r.amt) ? '\n' + r.u : '')));
        const cs = Object.fromEntries(b.cols.map((c, i) => [i, c.w ? { cellWidth: c.w } : {}])); table(b.cols.map(c => c.h), rows.length ? rows : [b.cols.map((_, i) => i ? '' : b.none ?? '')], cs, { styles: { fontSize: 8.5, cellPadding: 4, textColor: [20, 20, 20], lineColor: [90, 90, 90], lineWidth: 0.5 }, didParseCell: (c: any) => { if (c.section === 'body' && /^TOTAL|^Total amount payable/.test(String(c.row.raw[0]))) c.cell.styles.fontStyle = 'bold'; } });
      } else if (b.t === 'money') {
        table(b.head, b.rows.map(r => { const x: any = [...r.c]; x._k = r.k; return x; }), { 0: { cellWidth: b.first ?? 200 }, ...(b.note ? { 1: { cellWidth: 40 } } : {}) }, { theme: 'plain', styles: { fontSize: 9, cellPadding: { top: 3, bottom: 3, left: 4, right: 4 }, textColor: [20, 20, 20] },
          didParseCell: (c: any) => { const k = c.row.raw?._k; if (c.column.index > (b.note ? 1 : 0)) c.cell.styles.halign = 'right'; if (c.section === 'body' && (k === 'total' || k === 'head')) c.cell.styles.fontStyle = 'bold'; if (c.section === 'body' && k === 'sub') { c.cell.styles.fontSize = 8; c.cell.styles.textColor = [90, 90, 90]; if (!c.column.index) c.cell.styles.cellPadding = { top: 1.5, bottom: 1.5, left: 16, right: 4 }; } if (k === 'total' && c.section === 'body' && c.column.index > (b.note ? 1 : 0)) { c.cell.styles.lineWidth = { top: 0.7, bottom: 0.7, left: 0, right: 0 }; c.cell.styles.lineColor = [40, 40, 40]; } } });
      }
    }
  }
  const N = doc.getNumberOfPages(); let q = -1;
  for (let i = 1; i <= N; i++) { doc.setPage(i); if (mark) { doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.13 })); doc.setTextColor(150, 0, 0); doc.setFontSize(mark.length > 12 ? 52 : 90); doc.setFont('helvetica', 'bold'); doc.text(mark, 310, 470, { align: 'center', angle: 45 }); doc.restoreGraphicsState(); doc.setFont('helvetica', 'normal'); } doc.setFontSize(8); doc.setTextColor(120); doc.text(`Prepared by ${AGENT.name}. Downloaded by ${by}.`, 40, 820);
    if (starts[q + 1] === i) q++; doc.text(`Page ${i - starts[q] + 1} of ${(starts[q + 1] ?? N + 1) - starts[q]}`, 555, 820, { align: 'right' }); }
  save(doc, file);
}

/* ---------- shared ---------- */
export const formOf = (F: BuildingForm[], kind: string, key = ''): Vals => F.find(f => f.kind === kind && f.key === key)?.data ?? {};
export const catOf = (cats: Vals, l: { heading: string; reserve?: boolean }) => l.reserve ? 'reserve' : cats[l.heading] ?? guessCat(l.heading, !!l.reserve);
export const homeAddr = (b: Building, u: Unit) => [`Flat ${u.unit}`, b.name, b.address].filter(Boolean).join(', ');
const who = (b: Building, u: Unit) => `${u.leaseholder ?? 'The leaseholder'}\n${u.details?.lh_addr || homeAddr(b, u)}`;
const lord = (b: Building) => `${b.landlord_name ?? ''}\n${b.landlord_address ?? ''}`;
const place = (b: Building) => [b.name, b.address].filter(Boolean).join('\n');

/* ---------- Schedule 1: future demand notices ---------- */
export function futureJobs(b: Building, units: Unit[], n: FutureNotice, orig: FutureNotice | null): FormJob[] {
  return units.filter(u => n.shares[u.id]).map(u => { const basic = { tenant: who(b, u), person: `${AGENT.name}\n${AGENT.addr}`, capacity: `Managing agent, acting for the landlord, ${b.landlord_name ?? ''}`, property: homeAddr(b, u), issued: n.issued_on, reason: n.reason, extra: `Our reference: ${n.ref}${n.extra ? '\n' + n.extra : ''}` };
    return orig ? { blocks: REVISED, v: { ...basic, o_date: orig.issued_on, o_ref: orig.ref, o_property: 'As above', items: n.items } }
      : { blocks: FUTURE, v: { ...basic, items: n.items.map((x, i) => ({ item: x.item, cost: num(x.cost ?? 0), share: num(n.shares[u.id][i] ?? 0), expected: x.expected })).filter(x => x.share !== '0.00') } }; });
}

/* ---------- Schedule 2: the service charge demand ---------- */
export interface DemandCtx { b: Building; lines: BudgetLine[]; schedules: Schedule[]; shares: { unit_id: string; schedule_id: string; charged?: boolean }[]; forms: BuildingForm[]; demands: Demand[]; }
const chargeKind = (d: Demand) => d.kind === 'Service charge' || d.kind === 'Balancing charge';
/** Service charge and balancing demands to homes dated on or after 1 November 2027. */
export const officialDemand = (d: Demand, u: Unit, social = false) => !social && chargeKind(d) && d.amount > 0 && (u.use ?? 'Residential') === 'Residential' && d.issue_date >= STARTS.demand;
/** The first demand that falls due in an accounting period carries the budget for that period. */
export function initialFor(d: Demand, all: Demand[], b: Building) {
  const p = yearEndOf(d.due_date, yeMonth(b)), L = all.filter(x => x.unit_id === d.unit_id && chargeKind(x) && x.amount > 0 && (x.status === 'Issued' || x.id === d.id) && yearEndOf(x.due_date, yeMonth(b)) === p).sort((a, z) => a.due_date.localeCompare(z.due_date) || a.issue_date.localeCompare(z.issue_date) || a.ref.localeCompare(z.ref));
  return !L.length || L[0].id === d.id ? p : null;
}
export function budgetRows(c: DemandCtx, unitId: string, ye: string) {
  const prev = dayBefore(yearStartOf(ye)), mine = c.shares.filter(a => a.unit_id === unitId && a.charged !== false).map(a => a.schedule_id), cats = formOf(c.forms, 'categories'), notes = formOf(c.forms, 'budget', ye);
  const pay = (l: BudgetLine) => !mine.length || !l.schedule_id || mine.includes(l.schedule_id), now = c.lines.filter(l => l.year_end === ye && pay(l)), was = c.lines.filter(l => l.year_end === prev && pay(l)), T = (L: BudgetLine[]) => r2(L.reduce((n, l) => n + +l.budget, 0));
  const nm = (l: BudgetLine) => { const s = c.schedules.find(x => x.id === l.schedule_id); return l.heading + (s && c.schedules.length > 1 ? `, schedule ${s.no}` : ''); };
  const rows = CATS.map(k => { const A = now.filter(l => catOf(cats, l) === k.id), B = was.filter(l => catOf(cats, l) === k.id), any = A.length || B.length; return { c: k.budget, now: any ? num(T(A)) : 'N/A', was: !any ? 'N/A' : was.length ? num(T(B)) : 'No record', n: any ? [notes[k.id], A.length > 1 || k.id === 'other' ? A.map(l => `${nm(l)}: ${gbp(+l.budget)}`).join('; ') : A.length === 1 ? nm(A[0]) : 'Not budgeted this period'].filter(Boolean).join('\n') : '' }; });
  return [...rows, { c: 'TOTAL ESTIMATED SERVICE CHARGE (OR TOTAL EXPENDITURE WHERE SERVICE CHARGES ARE FIXED)', now: num(T(now)), was: was.length ? num(T(was)) : 'No record', n: notes['total'] ?? '' }];
}
export function demandJob(x: DemandDoc, c: DemandCtx): FormJob {
  const { d, b, u } = x, ye = initialFor(d, c.demands, b), per = d.period === 'YE' ? `Balancing charge for the year to ${fmtDate(d.year_end)}` : `${d.period.replace(/^Q(\d)$/, 'Quarter $1')} of the year to ${fmtDate(d.year_end)}`;
  const v: Vals = { to: who(b, u), from: `${lord(b)}\nby its managing agent, ${AGENT.name}, ${AGENT.addr}`, premises: homeAddr(b, u), s47: lord(b), s48: b.notices_address || b.landlord_address || '',
    amounts: [{ d: 'Service charge for this demand', p: per, a: gbp(d.amount) }, { d: 'Less: credit, refund or rebate', p: 'None', a: '£0.00' }, { d: 'Plus or less: other adjustment', p: 'None', a: '£0.00' }, { d: 'Balance brought forward, where recoverable', p: 'Not included in this demand. See your statement of account.', a: '£0.00' }, { d: 'Total amount payable', p: '', a: gbp(d.amount) }],
    adjust: 'Reason for any credit, refund, rebate or other adjustment: none.', due: fmtDate(d.due_date), acc: x.bank?.account_name ?? '', bank: x.bank?.bank ?? '', sort: x.bank?.sort_code ?? '', no: x.bank?.account_no ?? '', ref: x.ref, cheque: 'N/A', chequeAt: 'N/A', method: 'N/A',
    building: place(b), period: ye ? `From ${fmtDate(yearStartOf(ye))} to ${fmtDate(ye)}` : '', budget: ye ? budgetRows(c, u.id, ye) : [], docs: [], how: d.lines.map(l => ({ n: `${l.no}. ${l.name}`, a: gbp(+l.amount) })) };
  return { v, blocks: [...DEMAND, ...(ye ? DEMAND_BUDGET : []), ...DEMAND_DOCS, { t: 'bar', x: 'Additional information' }, { t: 'extra', x: `Demand number ${d.ref}, dated ${fmtDate(d.issue_date)}.${d.status === 'Cancelled' ? ' CANCELLED: ' + (d.cancelled_reason ?? '') : ''} How this amount is made up:` }, { t: 'grid', k: 'how', cols: [{ h: 'Schedule in your lease', k: 'n' }, { h: 'Your share', k: 'a', w: 100 }] }] };
}
export async function demandCtx(api: DataApi, b: Building): Promise<DemandCtx> { const [lines, schedules, shares, forms, demands] = await Promise.all([api.budget(b.id), api.schedules(b.id).catch(() => []), api.apportionments(b.id).catch(() => []), api.forms(b.id).catch(() => []), api.demands(b.id).catch(() => [])]); return { b, lines, schedules, shares, forms, demands }; }
/** Every demand download goes through here: the official form where it applies, JFM's own layout for the rest. */
export async function demandFiles(api: DataApi, file: string, list: DemandDoc[], by: string) {
  if (!list.length) return; const maybe = list.some(x => officialDemand(x.d, x.u)); if (!maybe) return demandsPdf(file, list, by);
  const c = await demandCtx(api, list[0].b), social = formOf(c.forms, 'setup')['type'] === 'Social landlord', off = list.filter(x => officialDemand(x.d, x.u, social)), old = list.filter(x => !off.includes(x));
  if (off.length) await formsPdf(file, off.map(x => demandJob(x, c)), off.every(x => x.d.status === 'Cancelled') ? 'CANCELLED' : null, by); if (old.length) await demandsPdf(off.length ? file + '_other' : file, old, by);
}

/* ---------- Schedule 3: annual report ---------- */
export const annualJobs = (b: Building, units: Unit[], v: Vals): FormJob[] => units.filter(u => (u.use ?? 'Residential') === 'Residential').map(u => ({ blocks: ANNUAL, v: { ...v, dwelling: homeAddr(b, u) } }));
export const adminJob = (v: Vals): FormJob => ({ blocks: ADMIN, v });

/* ---------- Schedule 4: written statement of account ---------- */
export interface AccDoc { b: Building; ye: string; lines: BudgetLine[]; prev: BudgetLine[]; schedules: Schedule[]; T: TrialRow[]; P: TrialRow[]; demands: Demand[]; adjustments: Adjustment[]; invoices: Invoice[]; bank: BankAccount | null; cats: Vals; v: Vals; }
type Tri = { a: number | null; b: number | null; p: number | null };
export function statementNumbers(d: AccDoc) {
  const prevYe = dayBefore(yearStartOf(d.ye)), old = priorYear(d.lines, d.prev, d.schedules), seen = d.P.some(r => r.closing), now = d.T.some(r => r.closing || r.debit || r.credit);
  const mv = (T: TrialRow[], f: Fund, a: string) => r2(T.filter(r => r.fund === f && r.account === a).reduce((n, r) => n + r.credit - r.debit, 0)), cl = (T: TrialRow[], a: string, F: Fund[] = ['SC', 'RF']) => r2(T.filter(r => F.includes(r.fund) && r.account === a).reduce((n, r) => n + r.closing, 0));
  const dem = (ye: string, no: number | null) => { const D = d.demands.filter(x => x.kind === 'Service charge' && x.year_end === ye && x.status === 'Issued'); if (!D.length) return null;
    return r2(D.reduce((n, x) => { const cr = d.adjustments.filter(a => a.demand_id === x.id && a.status === 'Approved').reduce((m, a) => m + +a.amount, 0), part = no == null ? +x.amount : x.lines.filter(l => l.no === no).reduce((m, l) => m + +l.amount, 0); return n + part - (+x.amount ? cr * part / +x.amount : 0); }, 0)); };
  /* Reserve contributions are what the demands charged (ledger 4100), split over the schedules that were demanded. */
  const RL = d.lines.filter(l => l.reserve), RB = r2(RL.reduce((n, l) => n + +l.budget, 0)), RC = now ? mv(d.T, 'RF', '4100') : RB, resv = new Map<string, number>();
  const wt = RL.map(l => { const s = d.schedules.find(x => x.id === l.schedule_id), t = d.lines.filter(x => x.schedule_id === l.schedule_id).reduce((n, x) => n + +x.budget, 0), g = s ? dem(d.ye, s.no) : null; return g != null && t ? g * +l.budget / t : +l.budget; }), W = wt.reduce((n, x) => n + x, 0); let left = RC, end = wt.length - 1; while (end > 0 && !wt[end]) end--;
  RL.forEach((l, i) => { const x = i > end ? 0 : i === end ? r2(left) : r2(W ? RC * wt[i] / W : 0); left = r2(left - x); resv.set(l.id, x); });
  const act = (l: BudgetLine) => l.reserve ? resv.get(l.id) ?? 0 : +l.actual;
  const S = d.schedules.length && d.lines.some(l => d.schedules.some(x => x.id === l.schedule_id)) ? [...d.schedules].sort((a, z) => a.no - z.no) : [null];
  const out = S.map((s, i) => {
    const L = d.lines.filter(l => s ? l.schedule_id === s.id || (!i && (!l.schedule_id || !d.schedules.some(x => x.id === l.schedule_id))) : true);
    const cats = CATS.map(k => { const M = L.filter(l => catOf(d.cats, l) === k.id), gone = !i ? old.gone.filter(g => catOf(d.cats, g) === k.id) : []; const rows = [...M.map(l => ({ n: l.heading, a: r2(act(l)), b: r2(+l.budget), p: old.has ? old.of(l) : null })), ...gone.map(g => ({ n: g.heading, a: 0, b: 0, p: g.v }))];
      const t = (f: 'a' | 'b' | 'p') => rows.length ? f === 'p' && !old.has ? null : r2(rows.reduce((n, r) => n + (r[f] ?? 0), 0)) : 0; return { id: k.id, label: k.account, any: rows.length > 0, rows, a: t('a')!, b: t('b')!, p: t('p') }; });
    const extra = i ? [] : [['Bank charges', '5900'], ['Debts written off', '5800']].map(([n, a]) => ({ n, a: -mv(d.T, 'SC', a) || 0, p: seen ? -mv(d.P, 'SC', a) || 0 : null })).filter(x => x.a || x.p);
    const bud = r2(cats.reduce((n, k) => n + k.b, 0)), inc = { sc: { a: dem(d.ye, s?.no ?? null), b: bud, p: dem(prevYe, s?.no ?? null) } as Tri, other: { a: i ? 0 : r2(mv(d.T, 'SC', '4900') + mv(d.T, 'SC', '4300')), b: 0, p: seen ? i ? 0 : r2(mv(d.P, 'SC', '4900') + mv(d.P, 'SC', '4300')) : null } as Tri, tr: { a: i ? 0 : Math.max(mv(d.T, 'SC', '3100'), 0), b: 0, p: seen ? i ? 0 : Math.max(mv(d.P, 'SC', '3100'), 0) : null } as Tri };
    const tot = { a: r2(cats.reduce((n, k) => n + k.a, 0) + extra.reduce((n, x) => n + x.a, 0)), b: bud, p: old.has ? r2(cats.reduce((n, k) => n + (k.p ?? 0), 0) + extra.reduce((n, x) => n + (x.p ?? 0), 0)) : null };
    const ti = { a: inc.sc.a == null ? null : r2(inc.sc.a + inc.other.a! + inc.tr.a!), b: bud, p: inc.sc.p == null ? null : r2(inc.sc.p + (inc.other.p ?? 0) + (inc.tr.p ?? 0)) };
    return { name: s ? `Schedule ${s.no}: ${s.name}` : 'Whole building', cats, extra, inc, tot, ti, sur: { a: ti.a == null ? null : r2(ti.a - tot.a), b: r2(ti.b - tot.b), p: ti.p == null || tot.p == null ? null : r2(ti.p - tot.p) } };
  });
  const sheet = (T: TrialRow[], on: boolean) => { if (!on) return null; const due = cl(T, '1100'), cash = r2(cl(T, '1000') + cl(T, '1050') + cl(T, '1060')), pre = cl(T, '1150'), trade = -cl(T, '2000') || 0, acc = -cl(T, '2050') || 0, oth = r2(-cl(T, '2200') - cl(T, '2900')), over = due < 0 ? -due : 0, E = (f: Fund) => r2(-T.filter(r => r.fund === f && /^[345]/.test(r.account)).reduce((n, r) => n + r.closing, 0));
    const A = r2(Math.max(due, 0) + pre + cash), Li = r2(trade + acc + oth + over); return { due: Math.max(due, 0), pre, cash, A, trade, acc, oth, over, Li, net: r2(A - Li), rf: E('RF'), sc: E('SC') }; };
  const fund = (T: TrialRow[], on: boolean) => { if (!on) return null; const R = T.filter(r => r.fund === 'RF'), all = (a: string) => /^[345]/.test(a), op = r2(-R.filter(r => all(r.account)).reduce((n, r) => n + r.opening, 0) + R.filter(r => r.account === '3000').reduce((n, r) => n + r.credit - r.debit, 0)), con = r2(R.filter(r => /^4|^3100/.test(r.account)).reduce((n, r) => n + r.credit - r.debit, 0)), sp = r2(R.filter(r => /^5/.test(r.account)).reduce((n, r) => n + r.debit - r.credit, 0)); return { op, con, sp, cf: r2(op + con - sp) }; };
  const by = new Map<string, number>(); for (const x of d.invoices) if (['Approved', 'Paid'].includes(x.status) && x.date <= d.ye && (x.status === 'Approved' || (x.paid_on ?? '') > d.ye)) by.set(x.supplier, r2((by.get(x.supplier) ?? 0) + +x.amount));
  return { prevYe, now, seen, S: out, sheet: sheet(d.T, now), sheetP: sheet(d.P, seen), fund: fund(d.T, now), fundP: fund(d.P, seen), creditors: [...by].map(([n, v]) => ({ n, v })) };
}
export function statementJob(d: AccDoc): FormJob & { N: ReturnType<typeof statementNumbers> } {
  const N = statementNumbers(d), v = d.v, from = yearStartOf(d.ye), NR = 'No record', m = (x: number | null) => x == null ? NR : num(x), B: Block[] = [], H = ['', 'Notes', 'Actual costs: current accounting period (£)', 'Budget: current accounting period (£)', 'Actual costs: previous accounting period (£)'];
  B.push({ t: 'extra', x: d.b.name }, { t: 'h', x: 'WRITTEN STATEMENT OF ACCOUNT: GENERAL' }, { t: 'b', x: `For the accounting period from ${fmtDate(from)} to ${fmtDate(d.ye)}` }, { t: 'bar', x: 'Basic information' }, { t: 'kv', head: true, rows: [{ l: 'Landlord', k: 'landlord' }, { l: 'Property, block, development or estate', k: 'property' }, { l: 'Accounting period', k: 'period' }, { l: 'Statement date', k: 'date' }] });
  N.S.forEach((s, i) => {
    B.push({ t: 'break' }, { t: 'bar', x: 'Income and expenditure account' }); if (!i) B.push({ t: 'p', x: ACC.ie }, { t: 'p', x: ACC.ie2 }); B.push({ t: 'b', x: `Schedule: ${s.name}` });
    B.push({ t: 'money', note: true, first: 190, head: ['Income', 'Notes', 'Actual costs: current accounting period (£)', 'Budget: current accounting period (£)', 'Actual: previous accounting period (£)'], rows: [{ c: ['Service charges receivable', '', m(s.inc.sc.a), num(s.inc.sc.b), m(s.inc.sc.p)] }, { c: ['Other income receivable', '3', m(s.inc.other.a), 'N/A', m(s.inc.other.p)] }, { c: ['Interest receivable', '2', 'See note 2', 'N/A', 'See note 2'] }, { c: ['Transfer from reserve or sinking funds', '7', m(s.inc.tr.a), 'N/A', m(s.inc.tr.p)] }, { k: 'total', c: ['Total income', '', m(s.ti.a), num(s.ti.b), m(s.ti.p)] }] });
    const R: { c: string[]; k?: 'total' | 'head' | 'sub' }[] = [], line = (k: typeof s.cats[0]) => { R.push({ c: [k.label, '', k.any ? num(k.a) : 'N/A', k.any ? num(k.b) : 'N/A', k.any ? m(k.p) : 'N/A'] }); if (k.rows.length > 1 || k.id === 'other') k.rows.forEach(r => R.push({ k: 'sub', c: [r.n, '', num(r.a), num(r.b), m(r.p)] })); };
    s.cats.filter(k => k.id !== 'reserve').forEach(line); if (s.extra.length) { R.push({ c: ['Additional items', '', num(r2(s.extra.reduce((n, x) => n + x.a, 0))), 'N/A', m(s.extra[0].p == null ? null : r2(s.extra.reduce((n, x) => n + (x.p ?? 0), 0)))] }); s.extra.forEach(x => R.push({ k: 'sub', c: [x.n, '', num(x.a), '', m(x.p)] })); } else R.push({ c: ['Additional items', '', 'N/A', 'N/A', 'N/A'] });
    line(s.cats.find(k => k.id === 'reserve')!); R.push({ k: 'total', c: ['Total expenditure', '', num(s.tot.a), num(s.tot.b), m(s.tot.p)] }, { k: 'total', c: ['Surplus or (deficit) for the accounting period', '', m(s.sur.a), num(s.sur.b), m(s.sur.p)] });
    B.push({ t: 'money', note: true, first: 190, head: ['Expenditure category', ...H.slice(1)], rows: R });
  });
  const a = N.sheet, p = N.sheetP, two = (l: string, n: string, k: keyof NonNullable<typeof a>, t?: 'total' | 'head') => ({ k: t, c: [l, n, m(a ? a[k] : null), m(p ? p[k] : null)] }), BH = ['', 'Notes', 'Actual: current accounting period (£)', 'Actual: previous accounting period (£)'], BH2 = (x: string) => [x, 'Actual: current accounting period (£)', 'Actual: previous accounting period (£)'], one = (l: string, x: any, y: any, t?: 'total' | 'head' | 'sub') => ({ k: t, c: [l, x, y] });
  B.push({ t: 'break' }, { t: 'bar', x: `Balance sheet as at: ${fmtDate(d.ye)}` }, { t: 'p', x: ACC.bs }, { t: 'money', note: true, first: 230, head: BH, rows: [{ k: 'head', c: ['Assets', '', '', ''] }, two('Service charges due', '4', 'due'), two('Prepayments', '4', 'pre'), { c: ['Other debtors', '4', 'N/A', 'N/A'] }, two('Cash at bank', '5', 'cash'), two('Total assets', '', 'A', 'total'), { k: 'head', c: ['Liabilities', '6', '', ''] }, two('Trade creditors', '', 'trade'), two('Accruals', '', 'acc'), { c: ['Other creditors', '', m(a ? r2(a.oth + a.over) : null), m(p ? r2(p.oth + p.over) : null)] }, { c: ['Long-term liabilities', '', 'N/A', 'N/A'] }, two('Total liabilities', '', 'Li', 'total'), two('Net assets (total assets minus total liabilities)', '', 'net', 'total'), two('Reserve or sinking funds', '7', 'rf'), two('Additional item: service charge fund', '', 'sc'), { k: 'total', c: ['Balance', '', m(a ? r2(a.rf + a.sc) : null), m(p ? r2(p.rf + p.sc) : null)] }] },
    { t: 'bar', x: 'Approval' }, { t: 'extra', x: `Approved by ${v['aName'] || '....................'}, ${v['aPos'] || '....................'}, acting on behalf of ${v['aFor'] || '....................'}.\n\n\nSignature: ........................................          Date: ....................` },
    { t: 'break' }, { t: 'bar', x: 'Notes to the written statement of account' }, { t: 'b', x: '1. Accounting policies' }, { t: 'p', x: '1.1. Basis of preparation: [  ] cash basis   [X] accruals basis' }, { t: 'p', x: `1.2. Other material accounting policies: ${v['policies'] || '....................'}` }, { t: 'b', x: '2. Tax on bank interest received' }, { t: 'p', x: `2.1. ${ACC.n21}` }, { t: 'text', k: 'tax' }, { t: 'p', x: `2.2. ${ACC.n22}` }, { t: 'text', k: 'basis' }, { t: 'b', x: '3. Other income receivable' }, { t: 'p', x: `3.1. ${ACC.n31}` }, { t: 'text', k: 'income' }, { t: 'b', x: '4. Debtors and prepayments' });
  const na = 'N/A', g = (k: keyof NonNullable<typeof a>) => [m(a ? a[k] : null), m(p ? p[k] : null)] as [string, string], sumD = [m(a ? r2(a.due + a.pre) : null), m(p ? r2(p.due + p.pre) : null)], known = r2(N.creditors.reduce((n, x) => n + x.v, 0)), split = a && N.creditors.length > 0 && Math.abs(known - a.trade) < 0.01, i0 = p && N.seen;
  B.push({ t: 'money', first: 260, head: BH2('Debtor or prepayment category'), rows: [one('Service charges due or arrears', ...g('due')), one('Service charge deficit recoverable', na, na), one('Other sums recoverable', na, na), one('Total service charges due', ...g('due'), 'total'), one('Building insurance prepayments', na, na), one('Trade debtors', na, na), one('Other prepayments', ...g('pre')), one('Total prepayments', ...g('pre'), 'total'), one('Insurance claims receivable', na, na), one('Other debtors', na, na), one('Total other debtors', na, na, 'total'), one('Total debtors and prepayments', sumD[0], sumD[1], 'total')] },
    { t: 'b', x: '5. Cash at bank' }, { t: 'p', x: `5.1. ${ACC.n51}` }, { t: 'extra', x: (d.bank ? `${d.bank.bank}, account designated "${d.bank.account_name}", account ending ${String(d.bank.account_no).slice(-4)}.` : 'Account details have not been entered.') + (v['interest'] ? ` Interest is ${v['interest'] === 'Yes' ? '' : 'not '}earned.` : ' Interest: ....................') + ' The figure is after payments made or received by the year end that had not yet reached the bank.' }, { t: 'b', x: '6. Creditors' },
    { t: 'money', first: 260, head: BH2('Creditor'), rows: [one('Trade creditors', '', '', 'head'), ...(split ? N.creditors.map(x => one(x.n, num(x.v), i0 ? '' : NR, 'sub')) : [one('Approved invoices not yet paid', ...g('trade'), 'sub')]), one('Total trade creditors', ...g('trade'), 'total'), one('Accruals', '', '', 'head'), one('Costs of the period not yet invoiced', ...g('acc'), 'sub'), one('Total accruals', ...g('acc'), 'total'), one('Other creditors', '', '', 'head'), one('Service charges repayable or overpaid', ...g('over')), one('Tax payable on bank interest', 'See note 2', 'See note 2'), one('Other creditors: bank lines still to identify', ...g('oth')), one('Total other creditors', m(a ? r2(a.oth + a.over) : null), m(p ? r2(p.oth + p.over) : null), 'total'), one('Long-term liabilities', na, na), one('Total long-term liabilities', na, na, 'total'), one('Total', ...g('Li'), 'total')] },
    { t: 'b', x: '7. Reserve or sinking funds' }, { t: 'p', x: `7.1. ${ACC.n71}` }, { t: 'p', x: `7.2. ${ACC.n72}` }, { t: 'text', k: 'fund' });
  const F = N.fund, Fp = N.fundP, f = (k: 'op' | 'con' | 'sp' | 'cf', s = 1) => [m(F ? r2(s * F[k]) : null), m(Fp ? r2(s * Fp[k]) : null)] as [string, string];
  B.push({ t: 'money', first: 260, head: BH2('Fund and movement'), rows: [one('Fund: Reserve fund', '', '', 'head'), one('Opening balance', ...f('op')), one('Contributions', ...f('con')), one('Interest', 'See note 2', 'See note 2'), one('Less: Expenditure on works', ...f('sp', -1)), one('Balance carried forward', ...f('cf')), one('Total balance', ...f('cf'), 'total')] },
    { t: 'b', x: '8. Connected-party transactions' }, { t: 'p', x: `8.1. ${ACC.n81} [${v['party'] === 'Yes' ? 'X' : '  '}] Yes   [${v['party'] === 'No' ? 'X' : '  '}] No` }, { t: 'p', x: `8.2. ${ACC.n82}` }, { t: 'text', k: 'partyWho' }, { t: 'b', x: '9. Information for leaseholders' }, { t: 'p', x: `9.1. ${ACC.n91}` }, ...ACCOUNTANT);
  return { N, blocks: B, v: { ...v, landlord: d.b.landlord_name ?? '', property: place(d.b), period: `From ${fmtDate(from)} to ${fmtDate(d.ye)}` } };
}
