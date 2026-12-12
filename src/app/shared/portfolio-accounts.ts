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
    { name: 'Awaiting approval', title: 'Invoices waiting for approval', head: ['Building', 'Date', 'Supplier', 'Heading', 'Amount'], money: [4], total: true,
      rows: data.flatMap(d => d.inv.filter(v => v.status === 'Awaiting approval').map(v => [d.b.name, v.date, v.supplier, v.heading, +v.amount])) },
    { name: 'Arrears', title: 'Arrears today', head: ['Building', 'Flat', 'Leaseholder', 'Balance'], money: [3], total: true,
      rows: data.flatMap(d => d.units.filter(u => u.balance > 0).sort((a, z) => z.balance - a.balance).map(u => [d.b.name, u.unit, u.leaseholder, +u.balance])) },
  ]);
  return fileSafe(ye);
}
