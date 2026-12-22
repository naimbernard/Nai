import { payRef } from './bank';
import { DataApi } from '../core/api';
import { Building, Invoice, PurchaseOrder, yearEndOf, yeMonth } from '../core/models';
import { styledExcel } from './excel';
import { fmtDate, today } from './format';
import { fileSafe } from './pdf';

/** One Excel with this year's accounts for every building the person can see. */
export async function portfolioAccountsExcel(api: DataApi, buildings: Building[], by: string) {
  const yr = 'this service charge year (each building\'s own year end)';
  const data = await Promise.all(buildings.map(async b => {
    const ye = yearEndOf(today(), yeMonth(b));
    const [bud, units, inv, po] = await Promise.all([api.budget(b.id), api.units(b.id), api.list<Invoice>('invoices', b.id), api.list<PurchaseOrder>('purchase_orders', b.id)]);
    return { b, bud: bud.filter(h => h.year_end === ye), units, inv: inv.filter(v => yearEndOf(v.date, yeMonth(b)) === ye), po };
  }));
  const S = (L: { budget?: number; actual?: number; amount?: number; balance?: number }[], k: 'budget' | 'actual' | 'amount' | 'balance') => L.reduce((s, x) => s + +(x[k] ?? 0), 0);
  const ye = today();
  await styledExcel(`Accounts_all_buildings_${ye}`, by, [
    { name: 'Summary', title: `All buildings, ${yr}`, head: ['Building', 'Flats', 'Budget', 'Spent to date', 'Left to spend', 'Committed on orders', 'Waiting for approval', 'Reserve fund', 'Arrears', 'Flats in arrears', 'Asked for Direct Debit'], money: [2, 3, 4, 5, 6, 7, 8], total: true,
      rows: data.map(d => { const bu = S(d.bud, 'budget'), ac = S(d.bud, 'actual'), ow = d.units.filter(u => u.balance > 0);
        return [d.b.name, d.units.length || d.b.units_count, bu, ac, bu - ac, S(d.po.filter(p => p.status === 'Issued'), 'amount'), S(d.inv.filter(v => v.status === 'Awaiting approval'), 'amount'), +d.b.reserve, S(ow, 'balance'), ow.length, d.units.filter(u => u.wants_dd).length]; }) },
    { name: 'Budget', title: `Budget by heading, ${yr}`, head: ['Building', 'Heading', 'Budget', 'Spent', 'Variance', 'Status'], money: [2, 3, 4], total: true,
      rows: data.flatMap(d => d.bud.map(h => [d.b.name, h.heading, +h.budget, +h.actual, +h.budget - +h.actual, h.actual > h.budget ? 'Over budget' : 'Under budget'])) },
    { name: 'Awaiting approval', title: 'Invoices waiting for approval', head: ['Building', 'Date', 'Invoice no.', 'Supplier', 'Heading', 'Description', 'Paid from', 'Days waiting', 'Amount'], money: [8], total: true,
      rows: data.flatMap(d => d.inv.filter(v => v.status === 'Awaiting approval').map(v => [d.b.name, v.date, v.inv_no ?? '', v.supplier, v.splits?.length ? 'Split' : v.heading, v.description ?? '', v.fund === 'RF' ? 'Reserve fund' : 'Service charge', Math.max(0, Math.round((Date.now() - Date.parse(String(v.created_at ?? v.date))) / 864e5)), +v.amount])) },
    { name: 'Invoices', title: `Every invoice, ${yr}`, head: ['Building', 'Date', 'Invoice no.', 'Supplier', 'Heading', 'Description', 'Status', 'Paid on', 'Amount'], money: [8], total: true,
      rows: data.flatMap(d => d.inv.map(v => [d.b.name, v.date, v.inv_no ?? '', v.supplier, v.splits?.length ? 'Split' : v.heading, v.description ?? '', v.status === 'Approved' ? 'Approved, not paid' : v.status, v.paid_on ?? '', +v.amount])) },
    { name: 'Open orders', title: 'Works orders issued and not invoiced', head: ['Building', 'Order', 'Raised', 'Job', 'Heading', 'Needed by', 'Amount'], money: [6], total: true,
      rows: data.flatMap(d => d.po.filter(p => p.status === 'Issued').map(p => [d.b.name, p.ref, p.created_at.slice(0, 10), p.scope, p.heading, p.needed_by ?? '', +p.amount])) },
    { name: 'Arrears', title: 'Arrears today', head: ['Building', 'Flat', 'Account no.', 'Payment reference', 'Leaseholder', 'Phone', 'Email', 'Asked for Direct Debit', 'Balance'], money: [8], total: true,
      rows: data.flatMap(d => d.units.filter(u => u.balance > 0).sort((a, z) => z.balance - a.balance).map(u => [d.b.name, u.unit, u.unit_code ?? '', payRef(d.b, u), u.leaseholder ?? '', u.details?.lh_phone ?? '', u.details?.lh_email ?? '', u.wants_dd ? 'Yes' : '', +u.balance])) },
  ]);
  return fileSafe(ye);
}
