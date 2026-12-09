export const money = (n: number | null | undefined) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(n ?? 0);
/** Milliseconds to add when this device's clock is more than 5 minutes out (see syncClock). */
let clockOffset = 0;
/** Checks the device clock against the website's server clock once at start, as on V13.8. */
export async function syncClock() {
  try { const r = await fetch(location.origin + '/manifest.webmanifest', { method: 'HEAD', cache: 'no-store' }); const d = Date.parse(r.headers.get('date') ?? ''); if (d && Math.abs(d - Date.now()) > 5 * 60e3) clockOffset = d - Date.now(); } catch { /* offline: keep the device clock */ }
}
export const now = () => new Date(Date.now() + clockOffset);
export const today = () => { const d = now(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const fmtDate = (d: string | null | undefined) => d ? new Date(d.length > 10 ? d : d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date';
export const when = (iso: string) => {
  const t = new Date(iso), tm = t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return t.toDateString() === new Date().toDateString() ? `today at ${tm}` : `${fmtDate(iso)} at ${tm}`;
};
/** Due dates in plain words: Overdue by 3 days, Due today, Due tomorrow, Due in 5 days. */
export function dueText(due: string | null, done: boolean): { text: string; tone: '' | 'warning' | 'danger' } {
  if (done) return { text: 'Completed', tone: '' };
  if (!due) return { text: 'No due date', tone: '' };
  const days = Math.round((new Date(due + 'T00:00:00').getTime() - new Date(today() + 'T00:00:00').getTime()) / 864e5);
  if (days < 0) return { text: `Overdue by ${-days} day${days === -1 ? '' : 's'}`, tone: 'danger' };
  if (days === 0) return { text: 'Due today', tone: 'warning' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'warning' };
  return { text: `Due in ${days} days`, tone: '' };
}
export const PRIORITY_COLOR: Record<string, string> = { Critical: 'danger', High: 'warning', Medium: 'medium', Low: 'medium' };
