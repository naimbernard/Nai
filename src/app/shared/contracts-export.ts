import { DataApi } from '../core/api';
import { Building, ComplianceItem, Contract, contractState, Contractor, Invoice, yearEndOf, yearStartOf, yeMonth } from '../core/models';
import { addDays } from './dates';
import { styledExcel, XSheet } from './excel';
import { fmtDate, today } from './format';
import { fileSafe, tablePdf } from './pdf';

const m0 = (n: number | null) => n == null ? '' : new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(n);
const STATUS: Record<string, string> = { 'Live': 'Live', 'Give notice': 'Give notice', 'Expired': 'Expired', 'Ended': 'Ended', 'Starts soon': 'Starts soon' };

/** Everything about each contract, for the buildings given: one row per contract. */
async function rows(api: DataApi, B: Building[]) {
  const [C, K, I, cons] = await Promise.all([Promise.all(B.map(b => api.list<Contract>('contracts', b.id).catch(() => []))), Promise.all(B.map(b => api.list<ComplianceItem>('compliance', b.id).catch(() => []))),
    Promise.all(B.map(b => api.list<Invoice>('invoices', b.id).catch(() => []))), api.contractors().catch(() => [] as Contractor[])]);
  const t = today();
  return B.flatMap((b, i) => C[i].map(c => { const from = addDays(yearStartOf(yearEndOf(t, yeMonth(b))), -1);
    const s = contractState(c, t), k = cons.find(x => x.id === c.contractor_id), paid = I[i].filter(v => v.contractor_id === c.contractor_id && (v.status === 'Approved' || v.status === 'Paid') && v.date > from && (!c.heading || v.heading === c.heading)).reduce((n, v) => n + +v.amount, 0);
    const ins = !k || /insur/i.test(k.trade ?? '') ? 'Not needed' : !k.insurance_expiry ? 'Not recorded' : k.insurance_expiry < t ? 'Expired' : k.insurance_expiry <= addDays(t, 30) ? 'Ends within 30 days' : 'In date';
    return { b, c, k, s, paid, ins, covers: K[i].filter(x => x.contract_id === c.id).map(x => x.item).join(', ') };
  })).sort((a, z) => a.b.name.localeCompare(z.b.name) || a.c.service.localeCompare(z.c.service));
}

export async function contractsExcel(api: DataApi, B: Building[], by: string) {
  const R = await rows(api, B), many = B.length > 1;
  const sheets: XSheet[] = [{ name: 'Contracts', title: many ? 'Contracts, all buildings' : `Contracts, ${B[0].name}`,
    head: ['Building', 'Service', 'Ref', 'Contractor', 'Trade', 'Contact', 'Phone', 'Email', 'Starts', 'Ends', 'Renewal', 'Notice (days)', 'Give notice by', 'Value a year', 'Paid this year', 'Status', 'Covers in compliance', 'Contractor insurance', 'Ended', 'Notes'],
    money: [13, 14], total: true,
    rows: R.map(r => [r.b.name, r.c.service, r.c.ref ?? '', r.k?.name ?? '', r.k?.trade ?? '', r.c.contact_name ?? '', r.c.contact_phone ?? '', r.c.contact_email ?? '', r.c.start_date, r.c.end_date ?? 'Rolling', r.c.renewal, r.c.notice_days,
      r.s.noticeBy ?? '', r.c.annual_value == null ? null : +r.c.annual_value, Math.round(r.paid * 100) / 100, STATUS[r.s.state], r.covers, r.ins, r.c.ended_on ? `${r.c.ended_on}: ${r.c.ended_reason ?? ''}` : '', r.c.notes ?? '']) }];
  await styledExcel(many ? 'Contracts_all_buildings' : `Contracts_${fileSafe(B[0].name)}`, by, sheets);
}

export async function contractsPdf(api: DataApi, B: Building[], by: string) {
  const R = await rows(api, B), many = B.length > 1;
  await tablePdf(many ? 'Contracts_all_buildings' : `Contracts_${fileSafe(B[0].name)}`, many ? 'Contracts, all buildings' : `Contracts, ${B[0].name}`, `As at ${fmtDate(today())} · ${R.filter(r => r.s.state === 'Live' || r.s.state === 'Give notice').length} live · value a year ${m0(R.filter(r => !r.c.ended_on).reduce((n, r) => n + +(r.c.annual_value ?? 0), 0))}`, by,
    B.map(b => ({ title: b.name, head: ['Service', 'Held by', 'Contact', 'Term', 'Give notice by', 'Value a year', 'Status', 'Covers'],
      body: R.filter(r => r.b.id === b.id).map(r => [`${r.c.service}${r.c.ref ? ' (' + r.c.ref + ')' : ''}`, `${r.k?.name ?? ''}${r.ins === 'Expired' ? ' (insurance expired)' : ''}`, [r.c.contact_name, r.c.contact_phone, r.c.contact_email].filter(Boolean).join(', '),
        `${fmtDate(r.c.start_date)} to ${r.c.end_date ? fmtDate(r.c.end_date) : 'rolling'}, ${r.c.renewal.toLowerCase()}`, r.s.noticeBy ? fmtDate(r.s.noticeBy) : '', m0(r.c.annual_value), r.c.ended_on ? 'Ended ' + fmtDate(r.c.ended_on) : STATUS[r.s.state], r.covers || 'Nothing linked']) })).filter(s => s.body.length));
}
