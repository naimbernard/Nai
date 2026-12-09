import { DataApi } from '../core/api';
import { Building, Profile, PurchaseOrder, STAGES, Task } from '../core/models';
import { styledExcel } from './excel';
import { fmtDate, today } from './format';
import { Period } from './period';
import { fileSafe } from './pdf';

/** Works to Excel, for one building or all of them: responsible person, assignment, purchase orders. Open works always; completed ones in the period. */
export async function worksExcel(api: DataApi, buildings: Building[], people: Profile[], by: string, period: Period) {
  const nm = (id?: string | null) => { const p = people.find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : ''; };
  const all = await api.tasks({}), pos: PurchaseOrder[] = (await Promise.all(buildings.map(b => api.list<PurchaseOrder>('purchase_orders', b.id).catch(() => [])))).flat();
  const ids = new Set(buildings.map(b => b.id)), L = all.filter(t => t.building_id && ids.has(t.building_id) && (t.stage < 4 || period.in(t.updated_at)));
  const asg = (t: Task) => !t.assign ? '' : t.assign.status === 'Sent' ? `Sent to ${nm(t.assign.to)}` : t.assign.status === 'Accepted' ? `Accepted by ${nm(t.assign.to)}` : t.assign.status === 'Declined' ? `Declined by ${nm(t.assign.to)}` : t.assign.status === 'Escalated' ? 'Waiting for a manager' : t.assign.status;
  const row = (t: Task) => { const b = buildings.find(x => x.id === t.building_id)!, o = pos.filter(p => p.task_id === t.id && p.status !== 'Cancelled' && p.status !== 'Rejected');
    return [b.name, t.ref ?? '', t.title, t.category, t.priority, STAGES[t.stage], t.stage < 4 && t.due && t.due < today() ? 'Overdue' : t.stage === 4 ? 'Completed' : 'Open', t.due ? fmtDate(t.due) : '', nm(t.owner_id), asg(t), o.map(p => p.ref).join(', '), o.reduce((s, p) => s + +p.amount, 0) || null, t.repeat ? 'Every ' + t.repeat : '', fmtDate(t.updated_at.slice(0, 10))]; };
  const sort = (a: Task, z: Task) => (a.stage === 4 ? 1 : 0) - (z.stage === 4 ? 1 : 0) || (a.due ?? '9').localeCompare(z.due ?? '9');
  const head = ['Building', 'Reference', 'Work', 'Category', 'Priority', 'Stage', 'Status', 'Due', 'Responsible', 'Assignment', 'Orders', 'Ordered (net)', 'Repeats', 'Last updated'];
  const one = buildings.length === 1;
  await styledExcel(`Works_${one ? fileSafe(buildings[0].name) : 'all_buildings'}_${period.file()}_${today()}`, by, [
    { name: 'Works', title: `Works, ${one ? buildings[0].name : 'all buildings'} · open, and completed ${period.name().toLowerCase()}`, head, money: [11], rows: L.slice().sort(sort).map(row) },
    ...(one ? [] : [{ name: 'Summary', title: 'Works by building', head: ['Building', 'Open', 'Overdue', 'Completed in period'], rows: buildings.map(b => { const x = L.filter(t => t.building_id === b.id); return [b.name, x.filter(t => t.stage < 4).length, x.filter(t => t.stage < 4 && t.due && t.due < today()).length, x.filter(t => t.stage === 4).length]; }) }]),
  ]);
}
