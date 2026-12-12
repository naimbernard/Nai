import { AccFigs, AccountsVersion, Building, BudgetLine } from '../core/models';
import { readExcel } from './excel';
import { money } from './format';

export const ACC_LAYOUT = 'jfm-accounts-1';
const num = (v: unknown) => typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !isNaN(+v.replace(/[£,\s]/g, '')) ? +v.replace(/[£,\s]/g, '') : NaN;
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface AccCheck { figs: AccFigs; changes: string[]; warnings: string[]; errors: string[]; }

/**
 * Checks an accounts Excel file before anything is changed: it must be this building's download for this year,
 * every heading must be one of the budget headings, amounts must be numbers of 0 or more.
 * Returns the new figures and a plain list of what would change. Arrears are never taken from a file.
 */
export async function checkAccounts(file: Blob, b: Building, lines: BudgetLine[], yearEnd: string, versions: AccountsVersion[], label: (l: BudgetLine) => string = l => l.heading): Promise<AccCheck> {
  const errors: string[] = [], warnings: string[] = [], changes: string[] = [];
  let x: Record<string, (string | number | null)[][]>;
  try { x = await readExcel(file); } catch { return { figs: { budget: [] }, changes, warnings, errors: ['This is not an Excel file the platform can read. Use the accounts download, edit it, then upload it.'] }; }
  const meta: Record<string, string> = {}; (x['_jfm'] ?? []).forEach(r => { if (r[0] != null) meta[String(r[0])] = String(r[1] ?? ''); });
  if (!x['_jfm']) warnings.push('This file was not downloaded from the platform. The layout is checked anyway.');
  else {
    if (meta['layout'] !== ACC_LAYOUT) errors.push('This file uses a different layout. Download the accounts again and make your changes in that file.');
    if (meta['building'] && meta['building'] !== b.id) errors.push(`This file is for ${meta['building_name'] || 'another building'}, not ${b.name}.`);
    if (meta['year_end'] && meta['year_end'] !== yearEnd) errors.push(`This file is for the year to ${meta['year_end']}. Only this year's accounts can be uploaded.`);
    const latest = versions.length ? Math.max(...versions.map(v => v.n)) : 0, was = +(meta['version'] || 0);
    if (was < latest) warnings.push(`This file was downloaded ${was ? 'at version ' + was : 'before the first upload'}. Version ${latest} has been saved since. Uploading replaces those figures with the ones in this file.`);
  }
  const bud = x['Budget'];
  if (!bud) return { figs: { budget: [] }, changes, warnings, errors: [...errors, 'There is no Budget sheet in this file.'] };
  const head = (bud[3] ?? []).map(v => String(v ?? '').trim());
  if (head[0] !== 'Heading' || head[1] !== 'Budget' || !['Actual', 'Spent'].includes(head[2])) errors.push('The Budget sheet must keep its columns: Heading, Budget, Actual.');
  const figs: AccFigs = { budget: [] }, seen = new Set<string>();
  for (let i = 4; i < bud.length; i++) {
    const r = bud[i] ?? [], h = String(r[0] ?? '').trim(); if (!h) continue; if (h === 'Total') break;
    // a line is named by its heading, or "S2 Heading" when the building has schedules (V14.4)
    const cur = lines.find(l => label(l).toLowerCase() === h.toLowerCase()) ?? lines.find(l => label(l) === l.heading && l.heading.toLowerCase() === h.toLowerCase());
    if (!cur) { errors.push(`Row ${i + 1}: "${h}" is not a budget heading for this building.`); continue; }
    const nm = label(cur);
    if (seen.has(cur.id)) { errors.push(`Row ${i + 1}: "${nm}" appears twice.`); continue; } seen.add(cur.id);
    const nb = num(r[1]), na = num(r[2]);
    if (isNaN(nb) || nb < 0) { errors.push(`Row ${i + 1}: the budget for ${nm} must be a number of 0 or more.`); continue; }
    if (isNaN(na) || na < 0) { errors.push(`Row ${i + 1}: the actual for ${nm} must be a number of 0 or more.`); continue; }
    figs.budget.push({ id: cur.id, heading: cur.heading, budget: r2(nb), actual: r2(na) });
    if (r2(nb) !== r2(cur.budget)) changes.push(`${nm}: budget ${money(cur.budget)} to ${money(nb)}`);
    if (r2(na) !== r2(cur.actual)) changes.push(`${nm}: actual ${money(cur.actual)} to ${money(na)}`);
  }
  lines.filter(l => !seen.has(l.id)).forEach(l => { warnings.push(`${label(l)} is not in the file, so it stays as it is.`); figs.budget.push({ id: l.id, heading: l.heading, budget: l.budget, actual: l.actual }); });
  const sum = x['Summary'] ?? [], rr = sum.find(r => String(r?.[0] ?? '').trim() === 'Reserve fund');
  if (rr) { const v = num(rr[1]); if (isNaN(v) || v < 0) errors.push('The reserve fund on the Summary sheet must be a number of 0 or more.'); else { figs.reserve = r2(v); if (r2(v) !== r2(b.reserve)) changes.push(`Reserve fund: ${money(b.reserve)} to ${money(v)}`); } }
  if (x['Arrears']) warnings.push('Arrears come from the client account and are not changed by an upload.');
  figs.budget.sort((a, z) => a.heading.localeCompare(z.heading));
  return { figs, changes, warnings, errors };
}

/** What changed between two sets of figures, for restoring an earlier version. */
export function diffFigs(from: AccFigs, to: AccFigs): string[] {
  const out: string[] = [];
  to.budget.forEach(h => { const f = from.budget.find(x => h.id && x.id ? x.id === h.id : x.heading === h.heading); if (!f) return;
    if (r2(f.budget) !== r2(h.budget)) out.push(`${h.heading}: budget ${money(f.budget)} to ${money(h.budget)}`);
    if (r2(f.actual) !== r2(h.actual)) out.push(`${h.heading}: actual ${money(f.actual)} to ${money(h.actual)}`); });
  if (to.reserve != null && from.reserve != null && r2(to.reserve) !== r2(from.reserve)) out.push(`Reserve fund: ${money(from.reserve)} to ${money(to.reserve)}`);
  return out;
}
