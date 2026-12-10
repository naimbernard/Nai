import { DataApi } from '../core/api';
import { Building, Inspection, Task, TaskFile } from '../core/models';
import { SOP_ITEMS } from '../core/sop';
import { fileSafe, newDoc, pageNumbers, save } from './pdf';

/** Turns a stored photo into something the PDF can show, scaled down so the file stays small. Videos and other files are skipped. */
async function photo(api: DataApi, f: TaskFile): Promise<{ data: string; w: number; h: number } | null> {
  if (!/\.(jpe?g|png|webp|heic|gif)$/i.test(f.name)) return null;
  try {
    const url = await api.fileUrl(f); if (!url) return null;
    const blob = await (await fetch(url)).blob(); if (!blob.type.startsWith('image/')) return null;
    const img = await createImageBitmap(blob), k = Math.min(1, 900 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/jpeg', 0.78), w: c.width, h: c.height };
  } catch { return null; }
}

/**
 * The site inspection report in the same layout as JFM's own: a cover page with the building, date and time and how many
 * issues were found, then every check with its photo on the left and what was found beside it.
 */
export async function inspectionPdf(api: DataApi, b: Building, i: Inspection, tasks: Task[], by: string) {
  const doc = await newDoc(), at = new Date(i.completed_at ?? i.started_at), d2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d2(at.getDate())}.${d2(at.getMonth() + 1)}.${at.getFullYear()}, ${d2(at.getHours())}:${d2(at.getMinutes())}`;
  const checks = SOP_ITEMS.filter(x => i.items[x.key]);
  const issues = checks.filter(x => i.items[x.key].st === 'issue').length;

  // Photos: on the work each issue became, and on the evidence record for checks that passed.
  const ids = new Set<string>(tasks.filter(t => t.insp_id === i.id).map(t => t.id)); if (i.result?.evidence) ids.add(i.result.evidence);
  const files = (await Promise.all([...ids].map(id => api.files(id).catch(() => [] as TaskFile[])))).flat();
  const photoFor = async (key: string, label: string) => {
    const t = tasks.find(x => x.insp_id === i.id && x.insp_key === key);
    const f = files.find(x => (t && x.task_id === t.id) || (x.task_id === i.result?.evidence && x.name.startsWith(label + ' - ')));
    return f ? photo(api, f) : null;
  };

  // Cover page
  doc.setFont('times', 'bold'); doc.setFontSize(26); doc.setTextColor(80, 90, 105);
  const title = `${b.name} ${stamp}`, lines: string[] = doc.splitTextToSize(title, 500); lines.forEach((t, k) => doc.text(t, 297, 250 + k * 30, { align: 'center' }));
  const y0 = 250 + lines.length * 30;
  doc.setFont('times', 'normal'); doc.setFontSize(13); doc.setTextColor(0);
  doc.text(at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), 297, y0 + 10, { align: 'center' });
  doc.setFont('times', 'bold'); doc.text(`${issues} Issue${issues === 1 ? '' : 's'} Identified`, 297, y0 + 40, { align: 'center' });
  doc.setFont('times', 'normal'); doc.setFontSize(10); doc.setTextColor(110);
  doc.text(`${checks.length} checks · ${checks.filter(x => i.items[x.key].st === 'ok').length} OK · ${checks.filter(x => i.items[x.key].st === 'na').length} not applicable`, 297, y0 + 62, { align: 'center' });
  doc.text(`Inspected by ${checks.length ? i.items[checks[0].key].by : ''}`, 297, y0 + 78, { align: 'center' });

  // One block per check: photo on the left, what was found on the right, a line under it
  const BH = 178, X0 = 70, IMGX = 112, IMGW = 92, TX = 225, R = 525;
  let y = 0, n = 0;
  for (const x of checks) {
    if (n % 4 === 0) { doc.addPage(); y = 60; }
    n++;
    const it = i.items[x.key], p = await photoFor(x.key, x.label);
    if (p) { const k = Math.min(IMGW / p.w, (BH - 18) / p.h), w = p.w * k, h = p.h * k; doc.addImage(p.data, 'JPEG', IMGX + (IMGW - w), y, w, h); }
    else { doc.setDrawColor(220); doc.setFillColor(246, 246, 246); doc.rect(IMGX, y, IMGW, 60, 'FD'); doc.setFontSize(8); doc.setTextColor(150); doc.text('No photo', IMGX + IMGW / 2, y + 33, { align: 'center' }); }
    doc.setFont('times', 'bold'); doc.setFontSize(13); doc.setTextColor(80, 90, 105); doc.text(`${n}. ${x.label}`, TX, y + 12);
    doc.setFont('times', 'normal'); doc.setFontSize(10.5);
    const st = it.st === 'issue' ? 'Issue' : it.st === 'ok' ? 'No issues' : 'Not applicable';
    if (it.st === 'issue') doc.setTextColor(190, 30, 45); else doc.setTextColor(0);
    const body: string[] = doc.splitTextToSize(it.st === 'issue' ? (it.note || 'Issue found') : it.note ? `${st}. ${it.note}` : st, R - TX);
    body.slice(0, 7).forEach((t, k) => doc.text(t, TX, y + 30 + k * 15));
    const t = tasks.find(z => z.insp_id === i.id && z.insp_key === x.key);
    if (t) { doc.setFontSize(8.5); doc.setTextColor(110); doc.text(`Work raised: ${t.title}`, TX, y + 30 + Math.min(body.length, 7) * 15 + 4); }
    doc.setDrawColor(200); doc.line(X0, y + BH, R + 30, y + BH);
    y += BH + 14;
  }
  pageNumbers(doc);
  void by;
  save(doc, `${fileSafe(b.name)}_${stamp.replace(/[^0-9]+/g, '.')}`);
}
