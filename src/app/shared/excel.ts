import { CO } from './company';
/** JFM styled Excel downloads: charcoal title bar, lime headings, striped rows, money in pounds, statuses in colour. Loaded only when needed. */
export interface XSheet { name: string; title: string; head: string[]; rows: (string | number | null)[][]; money?: number[]; pct?: number[]; total?: boolean; }
const GOOD = /^(OK|Paid|Approved|Issued|Valid|In date|Under budget|Surplus|Live|Live, rolling|In force|Resolved)$/, BAD = /^(Issue|Overdue|Missing|Rejected|Over budget|Deficit|Expired|Lapsed|No policy)$/, WARN = /^(Due soon|Awaiting approval|Approved, not paid|Expiring soon|Give notice|Renewal due|Ends within 30 days|Received)$/;
let last: any = null;
export const lastExcel = () => last;
/** meta goes in a hidden sheet called _jfm, so an upload can tell which building, year and version a file came from. */
export async function styledExcel(file: string, by: string, sheets: XSheet[], meta?: Record<string, string | number>) {
  last = { file, sheets, meta }; (window as any).JFM_LAST_XLSX = last;
  const ExcelJS: any = (await import('exceljs')).default ?? (await import('exceljs'));
  const wb = new ExcelJS.Workbook(); wb.creator = CO.short + ' Property Platform';
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    const n = sh.head.length;
    ws.mergeCells(1, 1, 1, n); const t = ws.getCell(1, 1); t.value = sh.title; t.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } }; t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3A3E42' } }; ws.getRow(1).height = 24;
    ws.mergeCells(2, 1, 2, n); const s = ws.getCell(2, 1); s.value = `Downloaded by ${by} on ${new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`; s.font = { italic: true, size: 9, color: { argb: 'FF666666' } };
    const hr = ws.getRow(4); sh.head.forEach((h, i) => { const c = hr.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FF22300A' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF9DC33C' } }; c.border = { bottom: { style: 'thin' } }; });
    sh.rows.forEach((r, k) => {
      const row = ws.getRow(5 + k);
      r.forEach((v, i) => {
        const c = row.getCell(i + 1); c.value = v as any;
        if (sh.money?.includes(i) && typeof v === 'number') c.numFmt = '"£"#,##0.00;[Red]-"£"#,##0.00';
        if (sh.pct?.includes(i) && typeof v === 'number') c.numFmt = '0.00##"%"';
        if (k % 2) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F7EC' } };
        const sv = String(v ?? ''); if (GOOD.test(sv)) c.font = { color: { argb: 'FF17603A' }, bold: true }; else if (BAD.test(sv)) c.font = { color: { argb: 'FFB41414' }, bold: true }; else if (WARN.test(sv)) c.font = { color: { argb: 'FFAA6400' }, bold: true };
        c.border = { bottom: { style: 'hair', color: { argb: 'FFDDDDDD' } } };
      });
    });
    if (sh.total && sh.rows.length) {
      const row = ws.getRow(5 + sh.rows.length); row.getCell(1).value = 'Total'; row.font = { bold: true };
      sh.pct?.forEach(i => { const col = ws.getColumn(i + 1).letter, c = row.getCell(i + 1); c.value = { formula: `ROUND(SUM(${col}5:${col}${4 + sh.rows.length}),4)` }; c.numFmt = '0.00##"%"'; c.border = { top: { style: 'thin' } }; });
      sh.money?.forEach(i => { const col = ws.getColumn(i + 1).letter; const c = row.getCell(i + 1); c.value = { formula: `SUM(${col}5:${col}${4 + sh.rows.length})` }; c.numFmt = '"£"#,##0.00;[Red]-"£"#,##0.00'; c.border = { top: { style: 'thin' } }; });
    }
    sh.head.forEach((h, i) => { const w = Math.max(h.length, ...sh.rows.map(r => String(r[i] ?? '').length)); ws.getColumn(i + 1).width = Math.min(50, Math.max(10, w + 2)); });
    ws.headerFooter.oddFooter = '&L' + CO.short.replace(/&/g, '&&') + ' Property Platform&RPage &P of &N';
  }
  if (meta) { const m = wb.addWorksheet('_jfm', { state: 'veryHidden' }); Object.entries(meta).forEach(([k, v], i) => { m.getCell(i + 1, 1).value = k; m.getCell(i + 1, 2).value = v; }); }
  const buf = await wb.xlsx.writeBuffer(), blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = file.endsWith('.xlsx') ? file : file + '.xlsx'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Reads every sheet of an Excel file into rows of plain values (formulas give their result). */
export async function readExcel(file: Blob): Promise<Record<string, (string | number | null)[][]>> {
  const ExcelJS: any = (await import('exceljs')).default ?? (await import('exceljs'));
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
  const out: Record<string, (string | number | null)[][]> = {};
  wb.eachSheet((ws: any) => {
    const rows: (string | number | null)[][] = [];
    ws.eachRow({ includeEmpty: true }, (row: any, n: number) => {
      const r: (string | number | null)[] = []; row.eachCell({ includeEmpty: true }, (c: any, i: number) => {
        let v = c.value; if (v && typeof v === 'object') v = 'result' in v ? v.result : 'richText' in v ? v.richText.map((x: any) => x.text).join('') : 'text' in v ? v.text : v instanceof Date ? v.toISOString().slice(0, 10) : null;
        r[i - 1] = v ?? null; });
      rows[n - 1] = r; });
    out[ws.name] = Array.from(rows, r => r ?? []);
  });
  return out;
}
