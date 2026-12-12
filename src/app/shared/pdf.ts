/** JFM branded PDF downloads: charcoal header with a lime line, tables, page numbers, who downloaded it. Loaded only when needed. */
export interface PdfSection { title?: string; head: string[]; body: (string | number)[][]; }
export interface PdfLetter { to: string; address: string[]; date: string; subject: string; body: string; footer: string; }
let last: any = null;
/** For tests: the last PDF the app made. */
export const lastPdf = () => last;

export async function tablePdf(file: string, title: string, sub: string, by: string, sections: PdfSection[]) {
  last = { type: 'table', file, title, sections }; (window as any).JFM_LAST_PDF = last;
  const doc = await newDoc();
  doc.setFillColor(58, 62, 66); doc.rect(0, 0, 595, 64, 'F'); doc.setFillColor(157, 195, 60); doc.rect(0, 64, 595, 4, 'F');
  doc.setTextColor(255); doc.setFontSize(16); doc.text('JFM Property Platform', 40, 30); doc.setFontSize(11); doc.text(title, 40, 48);
  doc.setTextColor(60); doc.setFontSize(9); doc.text(sub, 40, 84); doc.text(`Downloaded by ${by} on ${new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`, 40, 97);
  let y = 112;
  for (const s of sections) {
    if (s.title) { doc.setFontSize(11); doc.setTextColor(79, 115, 18); doc.text(s.title, 40, y + 8); y += 14; }
    (doc as any).autoTable({
      startY: y, head: [s.head], body: s.body.length ? s.body : [[{ content: 'Nothing recorded', colSpan: s.head.length }]], margin: { left: 40, right: 40 },
      styles: { fontSize: 8.5, cellPadding: 4 }, headStyles: { fillColor: [58, 62, 66] },
      didParseCell: (d: any) => { if (d.section !== 'body') return; const v = String(d.cell.raw); if (/^(Issue|Overdue|Missing|Service overdue|Poor)$/.test(v)) d.cell.styles.textColor = [180, 20, 20]; else if (/^(Due soon|Fair|Service due soon)$/.test(v)) d.cell.styles.textColor = [170, 100, 0]; else if (/^(OK|Valid|In date|Good)$/.test(v)) d.cell.styles.textColor = [20, 120, 60]; },
    });
    y = (doc as any).lastAutoTable.finalY + 22;
  }
  pageNumbers(doc); save(doc, file);
}

export async function lettersPdf(file: string, letters: PdfLetter[]) {
  last = { type: 'letters', file, count: letters.length, letters }; (window as any).JFM_LAST_PDF = last;
  const doc = await newDoc();
  letters.forEach((l, k) => {
    if (k) doc.addPage();
    doc.setFillColor(58, 62, 66); doc.rect(0, 0, 595, 54, 'F'); doc.setFillColor(157, 195, 60); doc.rect(0, 54, 595, 4, 'F');
    doc.setTextColor(255); doc.setFontSize(15); doc.text('JFM Block Management', 40, 34);
    doc.setTextColor(30); doc.setFontSize(10); let y = 96;
    [l.to, ...l.address].filter(Boolean).forEach(s => { doc.text(s, 40, y); y += 14; }); doc.text(l.date, 555, 96, { align: 'right' });
    y += 20; doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.splitTextToSize(l.subject, 515).forEach((s: string) => { doc.text(s, 40, y); y += 15; });
    doc.setFont('helvetica', 'normal'); y += 6; doc.setFontSize(10.5);
    doc.splitTextToSize(l.body, 515).forEach((s: string) => { if (y > 790) { doc.addPage(); y = 60; } doc.text(s, 40, y); y += 14.5; });
    doc.setFontSize(8); doc.setTextColor(120); doc.text(l.footer, 40, 820);
  });
  save(doc, file);
}

/** Statements of account, one or more flats, one page each (more if long). */
export async function statementsPdf(file: string, list: import('./statement').Statement[], by: string) {
  last = { type: 'statements', file, count: list.length, statements: list.map(s => ({ flat: s.u.unit, opening: s.opening, lines: s.lines.length, closing: s.closing })) }; (window as any).JFM_LAST_PDF = last;
  const doc = await newDoc(), gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n), d = (x: string) => new Date(x + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  list.forEach((s, k) => {
    if (k) doc.addPage();
    doc.setFillColor(58, 62, 66); doc.rect(0, 0, 595, 64, 'F'); doc.setFillColor(157, 195, 60); doc.rect(0, 64, 595, 4, 'F');
    doc.setTextColor(255); doc.setFontSize(16); doc.text('JFM Block Management', 40, 30); doc.setFontSize(11); doc.text('Statement of account, service charge', 40, 48);
    doc.setTextColor(30); doc.setFontSize(10); let y = 96;
    [s.u.leaseholder ?? 'Leaseholder', ...(s.u.details?.lh_addr ? s.u.details.lh_addr.split(/,\s*/) : [`Flat ${s.u.unit}`, s.b.name])].forEach(t => { doc.text(t, 40, y); y += 14; });
    const right: [string, string][] = [['Statement date', d(s.to)], ['Property', `Flat ${s.u.unit}, ${s.b.name}`], ...(s.u.unit_code ? [['Unit code', s.u.unit_code] as [string, string]] : []), ['Period', `${d(s.from)} to ${d(s.to)}`], ['Your reference', s.ref]];
    right.forEach(([a, b], i) => { doc.setTextColor(110); doc.text(a, 330, 96 + i * 14); doc.setTextColor(30); doc.text(b, 420, 96 + i * 14); });
    (doc as any).autoTable({
      startY: Math.max(y, 160) + 10, margin: { left: 40, right: 40 }, head: [['Date', 'Detail', 'Charges', 'Payments', 'Balance']],
      body: [[d(s.from), 'Balance brought forward', '', '', gbp(s.opening)], ...s.lines.map(l => [d(l.date), l.detail, l.charge ? gbp(l.charge) : '', l.paid ? gbp(l.paid) : '', gbp(l.balance)])],
      foot: [['', 'Totals for the period', gbp(s.charged), gbp(s.paid), gbp(s.closing)]],
      styles: { fontSize: 9, cellPadding: 5 }, headStyles: { fillColor: [58, 62, 66] }, footStyles: { fillColor: [237, 243, 224], textColor: [30, 30, 30], fontStyle: 'bold' },
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    });
    y = (doc as any).lastAutoTable.finalY + 22;
    doc.setFillColor(s.closing > 0 ? 253 : 237, s.closing > 0 ? 227 : 243, s.closing > 0 ? 227 : 224); doc.roundedRect(40, y, 515, 34, 6, 6, 'F');
    doc.setFontSize(12); doc.setFont('helvetica', 'bold'); doc.setTextColor(30);
    doc.text(s.closing > 0 ? `Balance due: ${gbp(s.closing)}` : s.closing < 0 ? `In credit: ${gbp(-s.closing)}` : 'Nothing to pay. Thank you.', 52, y + 22); doc.setFont('helvetica', 'normal');
    y += 56; doc.setFontSize(10);
    if (s.bank) {
      doc.text('How to pay', 40, y); y += 14; doc.setFontSize(9.5);
      [`Bank transfer or standing order to ${s.bank.account_name}, ${s.bank.bank}`, `Sort code ${s.bank.sort_code}   Account number ${s.bank.account_no}`, `Always quote your reference ${s.ref} so your payment is matched to your flat.`].forEach(t => { doc.text(t, 40, y); y += 13; });
    }
    doc.setFontSize(8); doc.setTextColor(120); doc.text(`Issued by JFM Block Management on behalf of the landlord. Downloaded by ${by}.`, 40, 808);
  });
  pageNumbers(doc); save(doc, file);
}

export async function newDoc() {
  const { jsPDF } = await import('jspdf'); const at = await import('jspdf-autotable');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  if (!(doc as any).autoTable) (at as any).applyPlugin?.(jsPDF);
  return doc;
}
export function pageNumbers(doc: any) { const n = doc.getNumberOfPages(); for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Page ${p} of ${n}`, 555, 820, { align: 'right' }); } }
export function save(doc: any, file: string) {
  const blob: Blob = doc.output('blob'), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = file.endsWith('.pdf') ? file : file + '.pdf'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
