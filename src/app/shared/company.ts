import { environment } from '../../environments/environment';
import { setLimit } from '../core/models';

/** V23: the managing agent whose platform this is. Every letter, PDF, message and label reads it from here, so the same code
 *  serves any company. The CEO fills it in once in Company set up; it is stored in the database. */
export interface Company {
  /** Used in sentences: "JFM has been told". */ short: string; /** On letterheads. */ trading: string; /** The legal entity, on accounts and statutory forms. */ legal: string; number: string;
  address: string; tel: string; email: string; web: string; invoices: string;
  /** Payment references start with it: JFM SAF 42. */ ref: string; /** Above this the CEO or a senior manager decides. */ limit: number; /** A picture as data, or a file on the site. */ logo: string;
}
export const JFM: Company = { short: 'JFM', trading: 'JFM Block Management', legal: 'JFM Block Management Ltd', number: '16012074', address: 'Middlesex House\n130 College Road\nHarrow\nHA1 1BQ', tel: '0203 865 7789', email: 'info@jfm-management.co.uk', web: 'www.jfm-management.co.uk', invoices: 'invoices@jfm-management.co.uk', ref: 'JFM', limit: 5000, logo: 'jfm-logo.jpg' };
const blank = (name: string): Company => ({ short: name, trading: name, legal: name, number: '', address: '', tel: '', email: '', web: '', invoices: '', ref: name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6), limit: 5000, logo: '' });
/** One object, filled in place, so every page that holds it sees the same details. */
export const CO: Company = { ...(environment.companyShort === 'JFM' ? JFM : blank(environment.companyShort)) };
export function setCompany(d: any) {
  if (!d) return; const own = Object.fromEntries(Object.entries(d).filter(([k, v]) => k !== 'name' && v != null && v !== '')), base = d.short || !/^JFM\b/.test(d.name ?? '') ? blank(d.short || d.trading || d.name || environment.companyShort) : JFM;
  Object.assign(CO, base, own, { limit: +(own['limit'] ?? base.limit) }); setLimit(CO.limit); if (typeof document !== 'undefined') document.title = `${CO.short} Platform`;
}
export const coLines = () => CO.address.split('\n').map(x => x.trim()).filter(Boolean);
export const coAddr = () => coLines().join(', ');
export const limitText = () => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(CO.limit);
/** Messages from the database that name the first company or its limit. */
export const coWords = (s: string) => CO.short === 'JFM' && CO.limit === 5000 ? s : s.replace(/\bJFM\b/g, CO.short).replace(/([Oo]ver) £5,000/g, `$1 ${limitText()}`);
/** The logo for a PDF, with its shape, or null. */
export async function coLogo(): Promise<{ data: string; type: string; ratio: number } | null> {
  if (!CO.logo) return null;
  try {
    const data = CO.logo.startsWith('data:') ? CO.logo : await fetch(CO.logo).then(r => r.ok ? r.blob() : Promise.reject()).then(b => new Promise<string>(res => { const f = new FileReader(); f.onload = () => res(String(f.result)); f.readAsDataURL(b); }));
    const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = data; }); return { data, type: data.includes('image/png') ? 'PNG' : 'JPEG', ratio: img.width / img.height };
  } catch { return null; }
}
