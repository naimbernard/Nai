import { CO } from './company';
/* V14.4: reads a budget and apportionment workbook. Three layouts are understood:
   1. The JFM platform template (sheets "Budget" and "Apportionments"), downloaded from Accounts.
   2. A development budget with schedules side by side ("Schedule 1", "Schedule 2"… across, headings down), such as Battersea Reach,
      with an apportionment matrix sheet (unit code, then a percentage column for each schedule).
   3. A small site budget with schedules one under another ("Schedule 1 - Building", then "Schedule 2 - Undercroft Car Park"…).
   Nothing is saved here: the result is checked and shown first. */

export interface ImpSched { no: number; name: string; }
export interface ImpLine { no: number; heading: string; code: string | null; grp: string | null; budget: number; reserve: boolean; }
export interface ImpApp { unit_code: string; no: number; pct: number; }
export interface ImpUnit { unit_code: string; unit: string; unit_type: string | null; area_sqft: number | null; }
export interface ImpResult {
  layout: string; sched: ImpSched[]; lines: ImpLine[]; apps: ImpApp[]; units: ImpUnit[];
  /** matrix columns and the schedule each was matched to, for the person to check */
  mapping: { column: string; no: number | null; name: string | null }[];
  warnings: string[]; yearLabel: string | null;
}

type Grid = { name: string; rows: any[][] };

const val = (c: any): any => {
  if (c == null) return null;
  if (typeof c === 'object') { if ('result' in c) return val(c.result); if ('richText' in c) return c.richText.map((t: any) => t.text).join(''); if ('text' in c) return c.text; if (c instanceof Date) return c; if ('error' in c) return null; }
  return c;
};
const txt = (c: any) => { const v = val(c); return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); };
const num = (c: any): number | null => { const v = val(c); if (typeof v === 'number' && isFinite(v)) return v; if (typeof v === 'string' && /^-?[\d,.]+$/.test(v.trim())) { const n = +v.replace(/,/g, ''); return isFinite(n) ? n : null; } return null; };
const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.toLowerCase().replace(/ascencis/g, 'ascensis').replace(/\b(house|tower|costs?|the|block)\b/g, ' ')
  .replace(/venting|vent|cooling|cool/g, 'cool').replace(/residential|resi\b/g, 'resi').replace(/heating|com heating/g, 'heat').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

export async function readGrids(file: File | ArrayBuffer): Promise<Grid[]> {
  const ExcelJS: any = (await import('exceljs')).default ?? (await import('exceljs'));
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(file instanceof ArrayBuffer ? file : await file.arrayBuffer());
  const out: Grid[] = [];
  wb.eachSheet((ws: any) => {
    if (ws.state && ws.state !== 'visible' && !/matrix|alloc|budget|apportion/i.test(ws.name)) return;
    const rows: any[][] = [];
    ws.eachRow({ includeEmpty: true }, (row: any, n: number) => { const a: any[] = []; row.eachCell({ includeEmpty: true }, (c: any, k: number) => { a[k - 1] = c.value; }); rows[n - 1] = a; });
    out.push({ name: ws.name, rows: Array.from(rows, r => r ?? []) });
  });
  return out;
}

/* ---------- 1. the platform template ---------- */
function template(G: Grid[], R: ImpResult): boolean {
  const B = G.find(g => /^budget$/i.test(g.name)), A = G.find(g => /^apportionments$/i.test(g.name)); if (!B) return false;
  const hi = B.rows.findIndex(r => r.some(c => /^schedule no/i.test(txt(c))) && r.some(c => /^heading$/i.test(txt(c)))); if (hi < 0) return false;
  const H = B.rows[hi].map(txt), ix = (re: RegExp) => H.findIndex(h => re.test(h));
  const cNo = ix(/^schedule no/i), cName = ix(/^schedule name/i), cGrp = ix(/^group/i), cHead = ix(/^heading$/i), cCode = ix(/^expense code/i), cBud = ix(/^budget/i), cRes = ix(/^reserve/i);
  R.layout = CO.short + ' platform template';
  for (const r of B.rows.slice(hi + 1)) {
    const no = num(r[cNo]), head = txt(r[cHead]); if (!no || !head) continue;
    if (!R.sched.some(s => s.no === no)) R.sched.push({ no, name: txt(r[cName]) || `Schedule ${no}` });
    R.lines.push({ no, heading: head, code: cCode >= 0 ? txt(r[cCode]) || null : null, grp: cGrp >= 0 ? txt(r[cGrp]) || null : null, budget: r2(num(r[cBud]) ?? 0), reserve: cRes >= 0 ? /^y/i.test(txt(r[cRes])) : /reserve/i.test(head) });
  }
  if (A) matrix(A, R, true);
  return true;
}

/* ---------- 2. schedules across ---------- */
function across(G: Grid[], R: ImpResult): boolean {
  for (const g of G) {
    const hi = g.rows.findIndex(r => r.filter(c => /^schedule \d+$/i.test(txt(c))).length >= 2); if (hi < 0) continue;
    const top = g.rows[hi], names = g.rows[hi + 1] ?? [], cols: { c: number; no: number; name: string }[] = [];
    top.forEach((c, k) => { const m = /^schedule (\d+)$/i.exec(txt(c)); if (m) cols.push({ c: k, no: +m[1], name: txt(names[k]) || `Schedule ${m[1]}` }); });
    const first = Math.min(...cols.map(x => x.c));
    R.layout = `Development budget (${g.name})`; R.sched = cols.map(x => ({ no: x.no, name: x.name }));
    R.yearLabel = g.rows.slice(0, hi).map(r => r.map(txt).join(' ')).find(t => /period|year/i.test(t)) ?? null;
    let grp: string | null = null;
    for (const r of g.rows.slice(hi + 2)) {
      const label = r.slice(0, first).map(txt).find(t => t && !/^total$/i.test(t) && num(t) == null) ?? '';
      if (!label) continue;
      if (/^total budget|^service charge exp|variance|increase|in balance|^units$|^sqm$|total per|budget 20|^20\d\d /i.test(label)) { if (/^total budget/i.test(label)) break; continue; }
      const vals = cols.map(x => ({ no: x.no, v: num(r[x.c]) }));
      if (!vals.some(x => x.v != null)) { grp = label; continue; }
      for (const x of vals) if (x.v != null && Math.abs(x.v) >= 0.005) R.lines.push({ no: x.no, heading: label, code: null, grp, budget: r2(x.v), reserve: /reserve/i.test(label) });
    }
    for (const m of G) if (m !== g) matrix(m, R, false);
    return true;
  }
  return false;
}

/* ---------- 3. schedules one under another ---------- */
function down(G: Grid[], R: ImpResult): boolean {
  for (const g of G) {
    const first = (r: any[]) => r.findIndex(c => txt(c) !== '');
    const starts = g.rows.filter(r => /^schedule (\d+)\s*[-–:]\s*(.+)$/i.test(txt(r[first(r)])));
    if (!starts.length) continue;
    const lc = first(starts[0]);
    R.layout = `Site budget (${g.name})`;
    let no = 0, reserve = false, cBud = -1, cCode = -1;
    for (const [i, r] of g.rows.entries()) {
      const m = /^schedule (\d+)\s*[-–:]\s*(.+)$/i.exec(txt(r[lc]));
      if (m) {
        no = +m[1]; reserve = /reserve/i.test(m[2]);
        if (!reserve && !R.sched.some(s => s.no === no)) R.sched.push({ no, name: m[2].replace(/\s+/g, ' ').trim() });
        const H = r.map(txt), years = H.map((h, k) => ({ k, y: +(/(20\d\d)/.exec(h)?.[1] ?? 0) })).filter(x => x.y);
        if (years.length) { const last = years.sort((a, z) => z.y - a.y)[0]; cBud = last.k; R.yearLabel = H[last.k]; }
        const c = H.findIndex(h => /expense code/i.test(h)); if (c >= 0) cCode = c;
        continue;
      }
      if (!no) continue;
      const label = txt(r[lc]); if (!label || /total|sub-total/i.test(label)) continue;
      const v = num(r[cBud >= 0 ? cBud : lc + 3]); if (v == null) continue;
      if (!R.sched.some(s => s.no === no)) R.sched.push({ no, name: `Schedule ${no}` });
      R.lines.push({ no, heading: label, code: cCode >= 0 ? txt(r[cCode]) || null : null, grp: null, budget: r2(v), reserve: reserve || /reserve/i.test(label) });
    }
    for (const m of G) if (m !== g) matrix(m, R, false);
    return true;
  }
  return false;
}

/* ---------- apportionment matrix: a unit code column, then a percentage for each schedule ---------- */
function matrix(g: Grid, R: ImpResult, byNumber: boolean) {
  const hi = g.rows.slice(0, 40).findIndex(r => r.some(c => /unit\s*cod|qube ref|^unit ref/i.test(txt(c)))); if (hi < 0) return;
  const H = g.rows[hi].map(txt), sub = (g.rows[hi + 1] ?? []).map(txt);
  const find = (re: RegExp) => H.findIndex(h => re.test(h));
  const cQube = find(/qube ref/i), cUnit = cQube >= 0 ? cQube : find(/^unit code$|unit\s*cod/i), cProp = cQube >= 0 ? -1 : find(/property number/i);
  const cAddr = find(/address/i), cType = find(/^type$/i), cSq = find(/sq\s*ft/i);
  const pctCols: { c: number; label: string }[] = [];
  H.forEach((h, k) => {
    if (k <= cUnit || !h) return;
    if (/^s(\d+)\b/i.test(h) && byNumber) pctCols.push({ c: k, label: h });
    else if (sub[k] === '%') pctCols.push({ c: k, label: h });
    else if (/%/.test(h) && !/£/.test(h)) pctCols.push({ c: k, label: h.replace(/%/g, '').replace(/\s+/g, ' ').trim() });
  });
  if (!pctCols.length) return;
  const startRow = hi + 1 + (sub.some(x => x === '%') ? 1 : 0);
  const data = g.rows.slice(startRow).filter(r => txt(r[cUnit]) && !/total|check/i.test(txt(r[cUnit])));
  // schedules from the matrix when the budget had none
  const fromMatrix = !R.sched.length;
  function rawCode(r: any[]) { const u = txt(r[cUnit]); return (cProp >= 0 && txt(r[cProp]) ? `${txt(r[cProp])}/${u}` : u).toUpperCase(); }
  // a repeated code gets -2, -3… so every flat still has its own code; the person is told which ones to check
  const codes = new Map<any[], string>(), count = new Map<string, number>(), dups = new Set<string>();
  for (const r of data) { const c = rawCode(r), n = (count.get(c) ?? 0) + 1; count.set(c, n); codes.set(r, n === 1 ? c : `${c}-${n}`); if (n > 1) dups.add(c); }
  function code(r: any[]) { return codes.get(r)!; }
  if (dups.size) R.warnings.push(`${dups.size} unit code${dups.size === 1 ? ' is' : 's are'} used by more than one flat in "${g.name}" (${[...dups].slice(0, 6).join(', ')}${dups.size > 6 ? '…' : ''}). The repeats were given -2, -3 on the end so each flat has its own code. Check them after the upload.`);
  const assign = new Map<number, ImpSched | undefined>();
  if (byNumber) pctCols.forEach(p => assign.set(p.c, R.sched.find(x => x.no === +(/^s(\d+)/i.exec(p.label)?.[1] ?? 0))));
  else if (fromMatrix) pctCols.filter(p => !/^change$|^total/i.test(p.label)).forEach(p => { const s = { no: R.sched.length + 1, name: p.label }; R.sched.push(s); assign.set(p.c, s); });
  else {
    // match every column to a schedule by name, best matches first, each schedule used once
    const pairs: { c: number; s: ImpSched; sc: number }[] = [];
    for (const p of pctCols) if (!/^change$|^total/i.test(p.label)) for (const s of R.sched) { const sc = likeness(p.label, s.name); if (sc >= 0.6) pairs.push({ c: p.c, s, sc }); }
    pairs.sort((a, z) => z.sc - a.sc);
    const usedS = new Set<number>();
    for (const x of pairs) if (!assign.has(x.c) && !usedS.has(x.s.no)) { assign.set(x.c, x.s); usedS.add(x.s.no); }
  }
  for (const p of pctCols) {
    if (/^change$|^total/i.test(p.label)) continue;
    const s = assign.get(p.c);
    const vals = data.map(r => num(r[p.c]) ?? 0), sum = vals.reduce((a, z) => a + z, 0);
    if (!s && sum === 0) continue;   // an empty column with no schedule is simply not used
    R.mapping.push({ column: p.label, no: s?.no ?? null, name: s?.name ?? null });
    if (!s) continue;
    const scale = sum > 0.5 && sum < 1.5 ? 100 : 1;
    data.forEach((r, i) => { const v = vals[i] * scale; if (v > 0) R.apps.push({ unit_code: code(r), no: s.no, pct: Math.round(v * 1e8) / 1e8 }); });
  }
  for (const r of data) R.units.push({ unit_code: code(r), unit: (cAddr >= 0 ? txt(r[cAddr]) : '') || code(r), unit_type: cType >= 0 ? txt(r[cType]) || null : null, area_sqft: cSq >= 0 ? num(r[cSq]) : null });
}

/** How alike a matrix column name and a schedule name are, from 0 to 1. */
function likeness(x: string, y: string) {
  const a = [...new Set(norm(x).split(' ').filter(Boolean))], b = [...new Set(norm(y).split(' ').filter(Boolean))];
  const hit = a.filter(w => b.some(v => v === w || (Math.min(v.length, w.length) >= 3 && (v.startsWith(w) || w.startsWith(v))))).length;
  return hit / Math.max(a.length, b.length);
}

export async function readBudget(file: File | ArrayBuffer): Promise<ImpResult> {
  const G = await readGrids(file);
  const R: ImpResult = { layout: '', sched: [], lines: [], apps: [], units: [], mapping: [], warnings: [], yearLabel: null };
  if (!(template(G, R) || across(G, R) || down(G, R))) {
    // an apportionment matrix on its own
    for (const g of G) matrix(g, R, false);
    if (!R.sched.length) throw new Error('This file is not a budget the platform recognises. Download the template from Accounts, or use the development budget with its schedules across the top or one under another.');
    R.layout = 'Apportionment matrix';
  }
  R.sched.sort((a, z) => a.no - z.no);
  const dup = R.sched.filter((s, i) => R.sched.findIndex(x => x.no === s.no) !== i); if (dup.length) throw new Error(`Schedule ${dup[0].no} appears twice.`);
  for (const m of R.mapping) if (m.no == null && !/^change$|^total/i.test(m.column)) R.warnings.push(`Matrix column "${m.column}" does not match a schedule in the budget, so it is left out.`);
  return R;
}

/** Per schedule: budget, reserve, flats paying and how much of 100% is shared out. */
export function scheduleTotals(R: Pick<ImpResult, 'sched' | 'lines' | 'apps'>) {
  return R.sched.map(s => {
    const L = R.lines.filter(l => l.no === s.no), A = R.apps.filter(a => a.no === s.no);
    return { ...s, budget: r2(L.reduce((n, l) => n + l.budget, 0)), reserve: r2(L.filter(l => l.reserve).reduce((n, l) => n + l.budget, 0)), lines: L.length, flats: A.length, pct: Math.round(A.reduce((n, a) => n + a.pct, 0) * 1e4) / 1e4 };
  });
}
