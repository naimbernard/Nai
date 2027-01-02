import { DataApi } from '../core/api';
import { Building, Profile, PurchaseOrder, STAGES, Task } from '../core/models';
import { styledExcel } from './excel';
import { fmtDate, today } from './format';
import { Period } from './period';
import { fileSafe } from './pdf';
import { kindOf } from './work-kind';

/** Works to Excel, for one building or all of them: responsible person, assignment, purchase orders. Open works always; completed ones in the period. */
export async function worksExcel(api: DataApi, buildings: Building[], people: Profile[], by: string, period: Period) {
  const nm = (id?: string | null) => { const p = people.find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : ''; };
  const all = await api.tasks({}), pos: PurchaseOrder[] = (await Promise.all(buildings.map(b => api.list<PurchaseOrder>('purchase_orders', b.id).catch(() => [])))).flat();
  const ids = new Set(buildings.map(b => b.id)), L = all.filter(t => t.building_id && ids.has(t.building_id) && (t.stage < 4 || period.in(t.updated_at)));
  const asg = (t: Task) => !t.assign ? '' : t.assign.status === 'Sent' ? `Sent to ${nm(t.assign.to)}` : t.assign.status === 'Accepted' ? `Accepted by ${nm(t.assign.to)}` : t.assign.status === 'Declined' ? `Declined by ${nm(t.assign.to)}` : t.assign.status === 'Escalated' ? 'Waiting for a manager' : t.assign.status;
  const cons = await api.contractors().catch(() => []);
  const cn = (id?: string | null) => cons.find(c => c.id === id)?.name ?? '';
  const row = (t: Task) => { const b = buildings.find(x => x.id === t.building_id)!, o = pos.filter(p => p.task_id === t.id && p.status !== 'Cancelled' && p.status !== 'Rejected');
    return [b.name, kindOf(t), t.ref ?? '', t.title, t.category, t.priority, STAGES[t.stage], t.stage < 4 && t.due && t.due < today() ? 'Overdue' : t.stage === 4 ? 'Completed' : 'Open', t.due ? fmtDate(t.due) : '', t.stage < 4 && t.due ? Math.round((Date.parse(t.due + 'T12:00:00Z') - Date.parse(today() + 'T12:00:00Z')) / 864e5) : '',
      nm(t.owner_id), asg(t), t.visibility === 'Residents' ? 'Staff and residents' : 'Staff only', t.description ?? '', t.internal_note ?? '', t.source ?? '',
      o.map(p => `${p.ref} ${cn(p.contractor_id)} ${p.status}${(p as any).cx_status ? ', ' + (p as any).cx_status : ''}${(p as any).cx_visit ? ', visit ' + String((p as any).cx_visit).slice(0, 10) : ''}`).join('; '), o.reduce((s, p) => s + +p.amount, 0) || null,
      t.repeat ? 'Every ' + t.repeat : '', nm(t.created_by), fmtDate(t.created_at.slice(0, 10)), nm(t.updated_by), fmtDate(t.updated_at.slice(0, 10)), t.stage === 4 ? fmtDate(t.updated_at.slice(0, 10)) : '']; };
  const sort = (a: Task, z: Task) => (a.stage === 4 ? 1 : 0) - (z.stage === 4 ? 1 : 0) || kindOf(z).localeCompare(kindOf(a)) || (a.due ?? '9').localeCompare(z.due ?? '9');
  const head = ['Building', 'Work or task', 'Reference', 'Title', 'Category', 'Priority', 'Stage', 'Status', 'Due', 'Days until due', 'Responsible', 'Assignment', 'Who can see it', 'Description for residents', 'Internal note', 'Came from', 'Works orders (contractor, status, visit)', 'Ordered (net)', 'Repeats', 'Created by', 'Created', 'Last updated by', 'Last updated', 'Completed'];
  const one = buildings.length === 1;
  await styledExcel(`Works_${one ? fileSafe(buildings[0].name) : 'all_buildings'}_${period.file()}_${today()}`, by, [
    { name: 'Works', title: `Works and tasks, ${one ? buildings[0].name : 'all buildings'} · open, and completed ${period.name().toLowerCase()}`, head, money: [17], rows: L.slice().sort(sort).map(row) },
    ...(one ? [] : [{ name: 'Summary', title: 'Works by building', head: ['Building', 'Open', 'Overdue', 'Completed in period'], rows: buildings.map(b => { const x = L.filter(t => t.building_id === b.id); return [b.name, x.filter(t => t.stage < 4).length, x.filter(t => t.stage < 4 && t.due && t.due < today()).length, x.filter(t => t.stage === 4).length]; }) }]),
  ]);
}
