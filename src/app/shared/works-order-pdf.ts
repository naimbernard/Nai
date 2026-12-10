import { Building, Contractor, PurchaseOrder, WoLine } from '../core/models';
import { fmtDate } from './format';
import { fileSafe, newDoc, pageNumbers, save } from './pdf';

/** JFM's office details, as printed on their works orders. */
export const JFM_OFFICE = { lines: ['Middlesex House', '130 College Road', 'Harrow', 'HA1 1BQ'], tel: '0203 865 7789', email: 'info@jfm-management.co.uk', web: 'www.jfm-management.co.uk', invoices: 'invoices@jfm-management.co.uk' };

const n2 = (n: number) => n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const longDate = (d: string) => { const t = new Date(d + 'T12:00:00Z'), day = t.getUTCDate(), s = [1, 21, 31].includes(day) ? 'st' : [2, 22].includes(day) ? 'nd' : [3, 23].includes(day) ? 'rd' : 'th';
  return `${day}${s} ${t.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`; };
export const conCode = (c: Contractor | null) => (c?.name ?? 'CONTRACTOR').replace(/\b(ltd|limited|plc|llp)\b/gi, '').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 12);
export const woLines = (p: PurchaseOrder): WoLine[] => p.lines?.length ? p.lines : [{ d: p.scope, qty: 1, price: +p.amount }];

let logo: Promise<string | null> | null = null;
function loadLogo() {
  return logo ??= fetch('jfm-logo.jpg').then(r => r.ok ? r.blob() : null).then(b => b ? new Promise<string>(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.readAsDataURL(b); }) : null).catch(() => null);
}

export interface WoInfo { p: PurchaseOrder; b: Building; c: Contractor | null; issuedBy: { name: string; phone?: string | null; email?: string | null }; authorisedBy?: string | null; }

/** A works order in the same layout as JFM's own: letterhead, contractor, WORKS ORDER number, lines, totals, deadline, terms, expense account, invoice to. */
export async function worksOrderPdf(w: WoInfo) {
  const doc = await newDoc(), img = await loadLogo(), { p, b, c } = w;
  const L = 40, R = 555, grey = [204, 204, 204] as const, blue = [0, 51, 204] as const;
  const head = () => {
    if (img) doc.addImage(img, 'JPEG', 380, 26, 175, 74);
    else { doc.setFont('helvetica', 'bold'); doc.setFontSize(26); doc.setTextColor(110); doc.text('jFM', 470, 70); doc.setFontSize(9); doc.text('BLOCK & ESTATE MANAGEMENT', R, 92, { align: 'right' }); }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(120);
    [...JFM_OFFICE.lines, '', 'Tel: ' + JFM_OFFICE.tel, JFM_OFFICE.email, JFM_OFFICE.web].forEach((t, i) => doc.text(t, R, 112 + i * 11, { align: 'right' }));
    doc.setFontSize(11); doc.setTextColor(130); doc.text('Please send all invoices in PDF format to ', 300, 812, { align: 'right' });
    doc.setFont('helvetica', 'bold'); doc.text(JFM_OFFICE.invoices, 300, 812); doc.setFont('helvetica', 'normal');
  };
  const bar = (y: number, cols: [string, number, number][]) => { cols.forEach(([t, x, wd]) => { doc.setFillColor(...grey); doc.rect(x, y - 11, wd, 16, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(0); doc.text(t, x + 3, y); }); doc.setFont('helvetica', 'normal'); };
  head();
  const issued = (p.decided_at ?? p.created_at).slice(0, 10);
  doc.setFontSize(10); doc.setTextColor(0);
  doc.text(longDate(issued), L, 118);
  const conLines = [c?.name ?? 'Contractor', ...(c?.email ? [c.email] : []), ...(c?.phone ? [c.phone] : [])];
  conLines.forEach((t, i) => doc.text(t, L + 40, 150 + i * 13));
  doc.setFontSize(8); doc.text(`Contractor: ${c?.name ?? ''}     Ph: ${c?.phone ?? ''}     ${c?.email ?? ''}     Customer Code: ${conCode(c)}`, L, 262);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...blue); doc.text(`WORKS ORDER: ${p.ref ?? ''}`, 297, 292, { align: 'center' }); doc.setFont('helvetica', 'normal');
  if (p.retro) { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(176, 40, 40); doc.text(`RAISED RETROSPECTIVELY FOR INVOICE ${(p.retro_inv ?? '').toUpperCase()}`, 297, 305, { align: 'center' }); doc.setFont('helvetica', 'normal'); doc.setTextColor(0, 0, 0); }
  let y = 318; bar(y, [['Block Name & Location', L, 180], ['Works To Be Carried Out', L + 183, R - L - 183]]);
  y += 20; const X = L + 186, W = R - X;
  doc.setFontSize(10); doc.setTextColor(...blue); doc.text(b.name, L + 3, y); doc.setTextColor(0);
  const addr = (b.site?.['address'] ?? '').split(/,\s*|\n/).filter(Boolean);
  addr.forEach((t: string, i: number) => doc.text(t, L + 3, y + 13 * (i + 1)));
  const lines = woLines(p), sub = Math.round(lines.reduce((n, l) => n + l.qty * l.price, 0) * 100) / 100, vat = Math.round(sub * 20) / 100;
  const out: [string, boolean?][] = [['Good morning,'], [''], [p.quote_ref ? `Thank you for your Quote Ref ${p.quote_ref}. Please may we instruct the works as follows:-` : 'Please may we instruct the works as follows:-'], [''], ['Item & Description Qty Price Total'], ['']];
  if (p.scope && !(lines.length === 1 && lines[0].d === p.scope)) out.push([p.scope], ['']);
  for (const l of lines) { out.push([l.d]); out.push([`${l.qty.toFixed(1)} ${n2(l.price)} ${n2(l.qty * l.price)}`]); out.push(['']); }
  out.push([`Sub Total ${n2(sub)}`], [`Total Taxable Amount ${n2(sub)}`], [`Standard Rate (20%) ${n2(vat)}`], [`Grand Total £${n2(sub + vat)}`, true], [''], ['Kindly provide your proposed schedule of works upon receipt of this Work Order.'], [''], ['Kind regards,'], [w.issuedBy.name.split(' ')[0]]);
  for (const [t, bold] of out) {
    const wrapped: string[] = t ? doc.splitTextToSize(t, W) : [''];
    for (const s of wrapped) {
      if (y > 780) { doc.addPage(); head(); y = 160; bar(y, [['Block Name & Location', L, 180], ['Works To Be Carried Out', L + 183, R - L - 183]]); y += 20; }
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.text(s, X, y); y += 13;
    }
  }
  doc.setFont('helvetica', 'normal');
  if (y > 700) { doc.addPage(); head(); y = 190; } else y += 18;
  const c3 = (R - L) / 3;
  bar(y, [['Deadline Date', L, c3 - 3], ['Special Terms & Conditions', L + c3, c3 - 3], ['Budget Heading & Schedule', L + 2 * c3, c3]]);
  y += 18; doc.setFontSize(9.5); doc.setTextColor(0);
  doc.text(p.needed_by ? fmtDate(p.needed_by) : '', L + 3, y);
  const terms: string[] = doc.splitTextToSize(p.terms ?? '', c3 - 8); terms.forEach((t, i) => doc.text(t, L + c3 + 3, y + i * 12));
  doc.text(p.heading ?? '', L + 2 * c3 + 3, y); if (p.schedule) doc.text(p.schedule, L + 2 * c3 + 3, y + 12);
  y += Math.max(1, terms.length) * 12 + 14;
  doc.setFontSize(8); doc.text(`Code: ${conCode(c)}     Issued On: ${fmtDate(issued).replace(/ /g, '')}     Issued By: ${w.issuedBy.name}${w.issuedBy.phone ? '     Ph: ' + w.issuedBy.phone : ''}${w.issuedBy.email ? '     ' + w.issuedBy.email : ''}`, L, y);
  y += 18; doc.setFontSize(10.5); doc.text(`Invoice to: ${(p.invoice_to ?? b.name).toUpperCase()}`, L, y);
  if (w.authorisedBy) { y += 14; doc.setFontSize(8.5); doc.setTextColor(90); doc.text(`Authorised by ${w.authorisedBy}`, L, y); }
  y += 18; doc.setFontSize(8.5); doc.setTextColor(220, 0, 0);
  (doc.splitTextToSize(`Please include the Block Name, Budget Heading and Works Order Number ${p.ref} on your invoice. Failure to do so may result in your invoice being returned and payment delayed.`, R - L) as string[]).forEach((t, i) => doc.text(t, L, y + i * 11));
  pageNumbers(doc);
  save(doc, `Works_order_${p.ref}_${fileSafe(b.name)}_${fileSafe(c?.name ?? '')}`);
}
