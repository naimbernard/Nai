/** V23.12: which line of the year so far each line of a new budget carries on from, so its spend follows it. The same rules as
 *  import_budget() in the database: the same schedule and name (capitals and spaces do not matter), or the same name from before
 *  the building had schedules. Whatever is left was not in the new budget. */
const norm = (h: string) => h.trim().replace(/\s+/g, ' ').toLowerCase();
export function carryOn<T extends { no: number; heading: string }>(old: T[], file: { no: number; heading: string }[]): { lines: { heading: string; old: T | null }[]; left: T[] } {
  const left = [...old], named = new Map<string, string>();
  const take = (no: number, h: string) => { const i = [left.findIndex(o => o.no === no && o.heading === h), left.findIndex(o => o.no === no && norm(o.heading) === norm(h))].find(x => x >= 0) ?? -1; return i < 0 ? null : left.splice(i, 1)[0]; };
  const lines = file.map(l => {
    const h = l.heading.trim(), k = l.no + '|' + norm(h); if (named.has(k)) return { heading: named.get(k)!, old: null };
    const o = take(+l.no, h) ?? take(0, h), heading = o?.heading ?? h; named.set(k, heading); return { heading, old: o };
  });
  return { lines, left };
}
