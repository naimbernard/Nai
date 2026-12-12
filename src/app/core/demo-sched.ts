/* V14.4: the demo side of service charge schedules, apportionments and unit codes (all fictional). */
import { Apportionment, Building, BudgetLine, ChargeLine, chargeLines, MONTHS, Schedule, Unit, yearEndOf, yeMonth } from './models';

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
export const codeOf = (name: string) => (name.replace(/[^A-Za-z]/g, '') + 'XXX').slice(0, 3).toUpperCase();
export const unitCodeOf = (b: Pick<Building, 'code' | 'name'>, unit: string) =>
  `${b.code || codeOf(b.name)}-${/^\d+$/.test(unit) ? unit.padStart(4, '0') : unit.replace(/[^A-Za-z0-9]+/g, '').toUpperCase()}`;

/** Equal shares that add up to exactly 100%. */
function equal(units: Unit[], s: Schedule): Apportionment[] {
  const n = units.length, each = r6(100 / n);
  return units.map((u, i) => ({ building_id: u.building_id, unit_id: u.id, schedule_id: s.id, pct: i === n - 1 ? r6(100 - each * (n - 1)) : each }));
}

/** Gives every building a code and every flat a unique unit code, then sets up schedules and shares for the demo buildings. */
export function seedSchedules(st: any) {
  const B: Building[] = st.buildings, U: Unit[] = st.units, used = new Set<string>();
  for (const b of B) { let c = b.code || codeOf(b.name), n = 1; while (used.has(c)) c = codeOf(b.name) + ++n; b.code = c; used.add(c); }
  const codes = new Set<string>();
  for (const u of U) { const b = B.find(x => x.id === u.building_id)!; let c = u.unit_code || unitCodeOf(b, u.unit), n = 1; while (codes.has(c.toLowerCase())) c = unitCodeOf(b, u.unit) + '-' + ++n; u.unit_code = c; codes.add(c.toLowerCase()); }
  for (const b of B) if (!b.ye_month) b.ye_month = 3;
  if (st.schedules) return;
  st.schedules = [] as Schedule[]; st.apportionments = [] as Apportionment[];
  const ye = yearEndOf(new Date().toISOString().slice(0, 10)), L: BudgetLine[] = st.budget;
  const plan: Record<string, { names: string[]; move: Record<string, number>; extra: [number, string, string, number, boolean?][]; who: ((u: Unit, i: number) => boolean)[] }> = {
    b0: { names: ['Estate', 'Residential blocks', 'Car park'], move: { Lifts: 2, Insurance: 2 },
      extra: [[1, 'Reserve fund contribution', '5181', 6000, true], [2, 'Reserve fund contribution', '5182', 9000, true], [3, 'Car park gates and doors', '5184', 1350], [3, 'Car park repairs', '5167', 500], [3, 'Reserve fund contribution', '5183', 1500, true]],
      who: [() => true, () => true, (_u, i) => i % 3 === 0] },
    b1: { names: ['Building', 'Undercroft car park', 'Pumping station'], move: {},
      extra: [[1, 'Reserve fund contribution', '5181', 7000, true], [2, 'Undercroft car park gates', '5184', 1350], [2, 'Undercroft car park repairs', '5167', 400], [2, 'Reserve fund contribution', '5182', 1500, true], [3, 'Pumping station maintenance', '5168', 2000], [3, 'Reserve fund contribution', '5183', 3500, true]],
      who: [() => true, (_u, i) => i % 2 === 0, () => true] },
  };
  const CODES: Record<string, string> = { 'Cleaning and grounds': '5290', 'Repairs and maintenance': '5160', Lifts: '5240', Utilities: '5130', Insurance: '5100', 'Fire and safety': '5262', 'Management fee': '5810' };
  for (const b of B) {
    const p = plan[b.id] ?? { names: ['Building'], move: {}, extra: [[1, 'Reserve fund contribution', '5181', 4000, true]], who: [() => true] };
    const S: Schedule[] = p.names.map((name, i) => ({ id: `${b.id}-s${i + 1}`, building_id: b.id, no: i + 1, name }));
    st.schedules.push(...S);
    for (const l of L.filter(x => x.building_id === b.id && x.year_end === ye)) { l.schedule_id = S[(p.move[l.heading] ?? 1) - 1].id; l.code = CODES[l.heading] ?? null; }
    p.extra.forEach(([no, heading, code, budget, reserve], k) => L.push({ id: `${b.id}-x${k}`, building_id: b.id, year_end: ye, heading, budget, actual: reserve ? 0 : Math.round(budget * .4), schedule_id: S[no - 1].id, code, reserve: !!reserve }));
    const units = U.filter(u => u.building_id === b.id).sort((a, z) => +a.unit - +z.unit || a.unit.localeCompare(z.unit));
    const freq = (i: number) => (i === S.length - 1 && S.length > 1 ? 'Yearly' : 'Quarterly') as any;
    if (b.id === 'b1') setYearEndIn(st, b, 12);   // Spline Place: year to 31 December, like Tamesis Place
    S.forEach((s, i) => st.apportionments.push(...equal(units.filter((u, k) => p.who[i](u, k)), s).map(a => ({ ...a, method: 'Percentage', frequency: freq(i), charged: true }))));
    // flats that belong to the last schedule but are not charged for it (shown as "Unit not charged")
    if (S.length > 1) units.filter((u, k) => !p.who[S.length - 1](u, k)).slice(0, 6).forEach(u => st.apportionments.push({ building_id: b.id, unit_id: u.id, schedule_id: S[S.length - 1].id, pct: 0, method: 'Percentage', frequency: 'Yearly', charged: false }));
  }
}

/** A flat's lease schedules for one year. */
export function chargeFor(st: any, unitId: string, ye: string): ChargeLine[] { return chargeLines(unitId, st.schedules ?? [], st.budget, st.apportionments ?? [], ye); }

/** Which budget line an invoice part counts against: the same heading in the named schedule, or the first schedule with it. */
export function lineFor(st: any, b: string, ye: string, heading: string, sched: string | null): BudgetLine | undefined {
  const S: Schedule[] = st.schedules ?? [], no = (l: BudgetLine) => S.find(s => s.id === l.schedule_id)?.no ?? 0;
  const L = (st.budget as BudgetLine[]).filter(l => l.building_id === b && l.year_end === ye && l.heading === heading);
  return L.sort((a, z) => +(!!sched && S.find(s => s.id === z.schedule_id)?.name === sched) - +(!!sched && S.find(s => s.id === a.schedule_id)?.name === sched) || +!z.schedule_id - +!a.schedule_id || no(a) - no(z))[0];
}

/** Sets a building's year end month; budget years move with it (newest becomes the current year, each earlier one a year before). */
export function setYearEndIn(st: any, b: Building, m: number) {
  const old = yeMonth(b), today = new Date().toISOString().slice(0, 10), cur = yearEndOf(today, m);
  if (old === m) return cur;
  const oldCur = yearEndOf(today, old), L: BudgetLine[] = st.budget.filter((l: BudgetLine) => l.building_id === b.id && l.year_end <= oldCur);
  const years = [...new Set(L.map(l => l.year_end))].sort().reverse();
  const map = new Map(years.map((y, k) => [y, `${+cur.slice(0, 4) - k}${cur.slice(4)}`]));
  for (const l of L) l.year_end = map.get(l.year_end)!;
  for (const v of (st.accounts_versions ?? []).filter((v: any) => v.building_id === b.id)) if (map.has(v.year_end)) v.year_end = map.get(v.year_end);
  b.ye_month = m; (b as any).year_end = `${new Date(Date.UTC(2000, m, 0)).getUTCDate()} ${MONTHS[m - 1]}`;
  return cur;
}
