import { Fund, GroundRentRow, LedgerEntry, LedgerLine, LedgerStatus, TrialRow, UnitFunds, grAmount, invParts, r2d } from './models';

/** V16 demo: the same posting rules as the database, worked out from the demo's records each time they are needed.
 * Transfers, journals and year closes are kept as they are posted. */
type L = Omit<LedgerLine, 'unit'>;
interface Ev { date: string; seq: string; memo: string; src_type: LedgerEntry['src_type']; src_id: string | null; reversal?: boolean; lines: () => L[] }

const FUNDS: Fund[] = ['SC', 'RF', 'GR'];
const pair = (a: string, c: string, split: Partial<Record<Fund, number>>, ua: string | null = null, uc: string | null = null): L[] => {
  const out: L[] = [];
  for (const f of FUNDS) { const v = r2d(split[f] ?? 0); if (v) { out.push({ account: a, fund: f, unit_id: ua, heading: null, amount: v }); out.push({ account: c, fund: f, unit_id: uc, heading: null, amount: -v }); } }
  return out;
};
const neg = (ls: L[]) => ls.map(l => ({ ...l, amount: -l.amount }));

/** The last year end whose spending is settled: closed, or its balancing issued, before a moment in time. */
export const settledTo = (s: any, b: string, at = '9999'): string | null => [...(s.ledger_periods ?? []).filter((p: any) => p.building_id === b && p.at < at).map((p: any) => p.year_end),
  ...(s.year_ends ?? []).filter((y: any) => y.building_id === b && y.status === 'Balancing issued' && (y.issued_at ?? '') < at).map((y: any) => y.year_end)].sort().pop() ?? null;

export function demoLedger(s: any, b: string): LedgerEntry[] {
  const bl = s.buildings.find((x: any) => x.id === b); if (!bl) return [];
  const ba = s.bank_accounts.find((a: any) => a.building_id === b);
  const unitName = (id: string) => { const u = s.units.find((x: any) => x.id === id); return u ? (u.unit_code ?? u.unit) : ''; };
  const debt = new Map<string, Record<Fund, number>>();
  const alloc = (u: string, amt: number): Record<Fund, number> => {
    const d = debt.get(u) ?? { SC: 0, RF: 0, GR: 0 }, sc = Math.max(d.SC, 0), rf = Math.max(d.RF, 0), gr = Math.max(d.GR, 0), pos = sc + rf + gr;
    if (amt <= 0 || pos <= 0) return { SC: amt, RF: 0, GR: 0 };
    if (amt >= pos) return { SC: r2d(amt - rf - gr), RF: rf, GR: gr };
    const a = r2d(amt * rf / pos), g = r2d(amt * gr / pos); return { SC: r2d(amt - a - g), RF: a, GR: g };
  };
  /** V21: an invoice is a cost on its own date; approved after that year was settled, it counts from the day after. */
  const spendDate = (v: any) => { const at = v.decided_at ?? v.created_at ?? v.date, L = settledTo(s, b, at); if (v.fund !== 'RF' && L && v.date <= L) { const d = new Date(L + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); } return v.date; };
  const out: LedgerEntry[] = []; let no = 0;
  const manualSplit = new Map<string, Record<Fund, number>>(), refundSplit = new Map<string, Partial<Record<Fund, number>>>();
  const ev: Ev[] = [];
  const od = ba?.opening_date ?? (s.bank_tx.filter((t: any) => t.building_id === b).map((t: any) => t.date).sort()[0] ?? new Date().toISOString().slice(0, 10));
  const ob = +(ba?.opening_balance ?? 0), rf = Math.min(Math.max(+(bl.reserve ?? 0), 0), Math.max(ob, 0));
  ev.push({ date: od, seq: '0', memo: 'Opening balance of the client account', src_type: 'opening', src_id: b, lines: () => pair('1000', '3000', { SC: ob - rf, RF: rf }) });

  const reserveFrac = (ye: string, no: number) => {
    const sc = (s.schedules ?? []).find((x: any) => x.building_id === b && x.no === no); if (!sc) return 0;
    const L = s.budget.filter((l: any) => l.schedule_id === sc.id && l.year_end === ye), tot = L.reduce((n: number, l: any) => n + +l.budget, 0);
    return tot > 0 ? L.filter((l: any) => l.reserve).reduce((n: number, l: any) => n + +l.budget, 0) / tot : 0;
  };
  for (const d of (s.demands ?? []).filter((x: any) => x.building_id === b)) {
    const lines = (): L[] => {
      if (d.kind === 'Service charge') { const res = r2d(d.lines.reduce((n: number, l: any) => n + r2d(+l.amount * reserveFrac(d.year_end, l.no)), 0)); return [...pair('1100', '4000', { SC: d.amount - res }, d.unit_id), ...pair('1100', '4100', { RF: res }, d.unit_id)]; }
      if (d.kind === 'Balancing charge') return pair('1100', '4300', { SC: d.amount }, d.unit_id);
      if (d.kind === 'Ground rent') return pair('1100', '4200', { GR: d.amount }, d.unit_id);
      if (d.kind === 'Rent') { const vat = d.lines.filter((l: any) => /^VAT/i.test(l.name)).reduce((n: number, l: any) => n + +l.amount, 0); return [...pair('1100', '4210', { GR: d.amount - vat }, d.unit_id), ...pair('1100', '2200', { GR: vat }, d.unit_id)]; }
      return pair('1100', '4900', { SC: d.amount }, d.unit_id);
    };
    const memo = `${d.kind} demand ${d.ref}, ${unitName(d.unit_id)}`; let first: L[] | null = null;
    ev.push({ date: d.issue_date, seq: d.issued_at ?? d.issue_date, memo, src_type: 'demand', src_id: d.id, lines: () => (first = lines()) });
    if (d.status === 'Cancelled') ev.push({ date: (d.cancelled_at ?? d.issue_date).slice(0, 10), seq: d.cancelled_at ?? 'z', memo: 'Reversed: ' + memo, src_type: 'demand', src_id: d.id, reversal: true, lines: () => neg(first ?? lines()) });
  }
  for (const v of s.invoices.filter((x: any) => x.building_id === b && ['Approved', 'Paid'].includes(x.status))) {
    const f: Fund = v.fund === 'RF' ? 'RF' : 'SC', memo = `Invoice ${v.inv_no || 'no number'}, ${v.supplier}`;
    ev.push({ date: spendDate(v), seq: v.decided_at ?? v.created_at ?? v.date, memo, src_type: 'invoice', src_id: v.id,
      lines: () => [...invParts(v).map(p => ({ account: '5000', fund: f, unit_id: null, heading: p.heading, schedule: p.schedule ?? null, amount: +p.amount })), { account: '2000', fund: f, unit_id: null, heading: null, amount: -v.amount }] });
    if (v.status === 'Paid') ev.push({ date: v.paid_on ?? v.date, seq: (v.paid_on ?? v.date) + 'p', memo: memo + ', paid', src_type: 'invoice_paid', src_id: v.id, lines: () => pair('2000', '1060', { [f]: v.amount }) });
  }
  for (const m of s.manual_payments.filter((x: any) => x.building_id === b)) {
    const memo = `${m.method} received from ${unitName(m.unit_id)}${m.cheque_no ? ', cheque ' + m.cheque_no : ''}`; let first: L[] | null = null;
    ev.push({ date: m.received, seq: m.entered_at ?? m.received, memo, src_type: 'manual', src_id: m.id, lines: () => { const sp = alloc(m.unit_id, m.amount); manualSplit.set(m.id, sp); return (first = pair('1050', '1100', sp, null, m.unit_id)); } });
    if (m.reversed_at) ev.push({ date: m.reversed_at.slice(0, 10), seq: m.reversed_at, memo: 'Reversed: ' + memo, src_type: 'manual', src_id: m.id, reversal: true, lines: () => { manualSplit.delete(m.id); return neg(first ?? []); } });
  }
  for (const t of s.bank_tx.filter((x: any) => x.building_id === b)) {
    const memo = `Bank ${t.date.split('-').reverse().join('/')}: ${String(t.description).slice(0, 120)}`;
    ev.push({ date: t.date, seq: t.date + (t.imported_at ?? '') + 'b', memo, src_type: 'bank', src_id: t.id, lines: () => {
      if (t.manual_id) { const sp = manualSplit.get(t.manual_id), tot = sp ? sp.SC + sp.RF + sp.GR : 0;
        const x = !sp || tot <= 0 ? { SC: t.amount } : (() => { const a = r2d(t.amount * sp.RF / tot), g = r2d(t.amount * sp.GR / tot); return { SC: r2d(t.amount - a - g), RF: a, GR: g }; })();
        return pair('1000', '1050', x); }
      if (t.invoice_id && t.status === 'Matched') { const f: Fund = s.invoices.find((v: any) => v.id === t.invoice_id)?.fund === 'RF' ? 'RF' : 'SC'; return pair('1000', '1060', { [f]: t.amount }); }
      if (t.adj_id && t.status === 'Matched') return pair('1000', '1060', refundSplit.get(t.adj_id) ? Object.fromEntries(Object.entries(refundSplit.get(t.adj_id)!).map(([f, v]) => [f, -v])) : { SC: t.amount });
      if (t.run_id && t.status === 'Matched') { const p = (s.payment_runs ?? []).find((x: any) => x.id === t.run_id), sp: any = {}; for (const z of p?.items ?? []) { const f = s.invoices.find((v: any) => v.id === z.invoice_id)?.fund === 'RF' ? 'RF' : 'SC'; sp[f] = r2d((sp[f] ?? 0) - z.amount); } return pair('1000', '1060', sp); }
      if (t.status === 'Matched' && t.unit_id && t.amount > 0) return pair('1000', '1100', alloc(t.unit_id, t.amount), null, t.unit_id);
      if (t.status === 'Bank charge') return pair('1000', '5900', { SC: t.amount });
      if (t.status === 'Not leaseholder') return pair('1000', '4900', { SC: t.amount });
      return pair('1000', '2900', { SC: t.amount });
    } });
  }
  for (const a of (s.adjustments ?? []).filter((x: any) => x.building_id === b && ['Approved', 'Reversed'].includes(x.status))) {
    const memo = `${a.kind} ${a.ref}, ${unitName(a.unit_id)}: ${a.reason}`; let first: L[] | null = null;
    const lines = (): L[] => {
      if (a.kind === 'Write off') return pair('5800', '1100', alloc(a.unit_id, a.amount), null, a.unit_id);
      if (a.kind === 'Refund') { const d = debt.get(a.unit_id), sp: Partial<Record<Fund, number>> = {}; let rest = a.amount; for (const f of FUNDS) { const v = Math.min(rest, Math.max(-(d?.[f] ?? 0), 0)); if (v) { sp[f] = v; rest = r2d(rest - v); } } if (rest) sp.SC = r2d((sp.SC ?? 0) + rest); refundSplit.set(a.id, sp); return pair('1100', '1060', sp, a.unit_id); }
      const inc = (out.find(x => x.src_type === 'demand' && x.src_id === a.demand_id && !x.reversal)?.lines ?? []).filter(l => l.account !== '1100').sort((x, z) => z.amount - x.amount), tot = -inc.reduce((n, l) => n + l.amount, 0), R: L[] = []; let rest = a.amount;
      inc.forEach((l, i) => { const v = i === inc.length - 1 ? rest : r2d(a.amount * -l.amount / tot); rest = r2d(rest - v); R.push({ account: l.account, fund: l.fund, unit_id: null, heading: null, amount: v }, { account: '1100', fund: l.fund, unit_id: a.unit_id, heading: null, amount: -v }); }); return R; };
    ev.push({ date: a.posted_on, seq: a.decided_at, memo, src_type: 'adjust', src_id: a.id, lines: () => (first = lines()) });
    if (a.status === 'Reversed') ev.push({ date: a.reversed_at.slice(0, 10), seq: a.reversed_at, memo: 'Reversed: ' + memo, src_type: 'adjust', src_id: a.id, reversal: true, lines: () => neg(first ?? []) });
  }
  for (const e of (s.ledger_manual ?? []).filter((x: any) => x.building_id === b))
    ev.push({ date: e.date, seq: e.at, memo: e.memo, src_type: e.src_type, src_id: e.src_id ?? null, lines: () => e.lines });

  ev.sort((a, z) => a.date.localeCompare(z.date) || a.seq.localeCompare(z.seq));
  const periods = (s.ledger_periods ?? []).filter((p: any) => p.building_id === b);
  const post = (e: Ev, lines: L[]) => {
    const ls = lines.filter(l => r2d(l.amount) !== 0); if (!ls.length) return;
    for (const l of ls) if (l.account === '1100' && l.unit_id) { const d = debt.get(l.unit_id) ?? { SC: 0, RF: 0, GR: 0 }; d[l.fund] = r2d(d[l.fund] + l.amount); debt.set(l.unit_id, d); }
    // An entry made after a year was closed, dated in that year, is dated the day after the year end instead.
    let date = e.date; const last = e.src_type === 'close' ? null : periods.filter((p: any) => p.year_end >= date && e.seq > p.at).map((p: any) => p.year_end).sort().pop();
    if (last) { const d = new Date(last + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); date = d.toISOString().slice(0, 10); }
    out.push({ id: `${e.src_type}-${e.src_id ?? ''}-${++no}`, no, date, memo: e.memo, src_type: e.src_type, src_id: e.src_id, reversal: !!e.reversal, by: null, at: e.seq, lines: ls.map(l => ({ ...l, unit: l.unit_id ? unitName(l.unit_id) : null })) });
  };
  for (const e of ev) post(e, e.lines());
  // Flats whose balance was set before the ledger: an opening balance brings them in line.
  for (const u of s.units.filter((x: any) => x.building_id === b)) {
    const d = debt.get(u.id), led = d ? d.SC + d.RF + d.GR : 0, diff = r2d(+u.balance - led);
    if (diff) post({ date: od, seq: '0u', memo: `Opening balance brought into the ledger, ${unitName(u.id)}`, src_type: 'balance', src_id: u.id, lines: () => [] }, pair('1100', '3000', { SC: diff }, u.id));
  }
  return out.sort((a, z) => a.date.localeCompare(z.date) || a.no - z.no).map((e, i) => ({ ...e, no: i + 1 }));
}

export function trialOf(E: LedgerEntry[], from: string, to: string): TrialRow[] {
  const m = new Map<string, TrialRow>();
  for (const e of E) for (const l of e.lines) {
    const heading = l.account === '5000' ? (l.heading ?? 'Other') : '', k = `${l.account}|${l.fund}|${heading}`;
    const r = m.get(k) ?? { account: l.account, fund: l.fund, heading, opening: 0, debit: 0, credit: 0, closing: 0 };
    if (e.date < from) r.opening = r2d(r.opening + l.amount);
    else if (e.date <= to && e.src_type !== 'close') { if (l.amount > 0) r.debit = r2d(r.debit + l.amount); else r.credit = r2d(r.credit - l.amount); }
    if (e.date <= to) r.closing = r2d(r.closing + l.amount);
    m.set(k, r);
  }
  return [...m.values()].sort((a, z) => a.account.localeCompare(z.account) || a.fund.localeCompare(z.fund) || a.heading.localeCompare(z.heading));
}

export function statusOf(E: LedgerEntry[], s: any, b: string, platform: number): LedgerStatus {
  const f = new Map<Fund, { fund: Fund; debits: number; credits: number }>(); let bank = 0; const deb = new Map<string, number>();
  for (const e of E) for (const l of e.lines) {
    const r = f.get(l.fund) ?? { fund: l.fund, debits: 0, credits: 0 }; if (l.amount > 0) r.debits = r2d(r.debits + l.amount); else r.credits = r2d(r.credits - l.amount); f.set(l.fund, r);
    if (l.account === '1000') bank = r2d(bank + l.amount);
    if (l.account === '1100' && l.unit_id) deb.set(l.unit_id, r2d((deb.get(l.unit_id) ?? 0) + l.amount));
  }
  const units = s.units.filter((u: any) => u.building_id === b).map((u: any) => ({ unit_id: u.id, unit: u.unit_code ?? u.unit, balance: +u.balance, ledger: deb.get(u.id) ?? 0 })).filter((u: any) => Math.abs(u.balance - u.ledger) > 0.004);
  return { funds: [...f.values()].sort((a, z) => a.fund.localeCompare(z.fund)), bank_ledger: bank, bank_platform: r2d(platform), units_out: units.length, units: units.slice(0, 50),
    periods: (s.ledger_periods ?? []).filter((p: any) => p.building_id === b).map((p: any) => ({ year_end: p.year_end, at: p.at, by: p.by })).sort((a: any, z: any) => z.year_end.localeCompare(a.year_end)), entries: E.length };
}

export function unitFundsOf(E: LedgerEntry[], u: string): UnitFunds {
  const r: UnitFunds = { SC: 0, RF: 0, GR: 0 };
  for (const e of E) for (const l of e.lines) if (l.account === '1100' && l.unit_id === u) r[l.fund] = r2d(r[l.fund] + l.amount);
  return r;
}

/** Lines that close a year: income, expenditure and transfers up to the year end carried into each fund brought forward. */
export function closingLines(E: LedgerEntry[], ye: string, after: string | null): L[] {
  const m = new Map<string, L>();
  for (const e of E) if (e.date <= ye && (!after || e.date > after)) for (const l of e.lines) if (/^(3100|4|5)/.test(l.account)) {
    const k = `${l.account}|${l.fund}|${l.heading ?? ''}`, r = m.get(k) ?? { account: l.account, fund: l.fund, unit_id: null, heading: l.heading, amount: 0 }; r.amount = r2d(r.amount + l.amount); m.set(k, r);
  }
  const rev = [...m.values()].filter(l => l.amount).map(l => ({ ...l, amount: -l.amount }));
  const byFund = new Map<Fund, number>(); for (const l of rev) byFund.set(l.fund, r2d((byFund.get(l.fund) ?? 0) - l.amount));
  return [...rev, ...[...byFund].filter(([, v]) => v).map(([f, v]) => ({ account: '3000', fund: f, unit_id: null, heading: null, amount: v }))];
}

export function grPreview(s: any, b: string, from: string, to: string): GroundRentRow[] {
  const per = `${from} to ${to}`;
  return s.units.filter((u: any) => u.building_id === b && +(u.ground_rent ?? 0) > 0 && (u.use ?? 'Residential') === 'Residential')
    .map((u: any) => ({ unit_id: u.id, unit: u.unit, unit_code: u.unit_code ?? null, leaseholder: u.leaseholder, ground_rent: +u.ground_rent, amount: grAmount(+u.ground_rent, from, to),
      done: (s.demands ?? []).some((d: any) => d.unit_id === u.id && d.kind === 'Ground rent' && d.period === per && d.status === 'Issued') }));
}
