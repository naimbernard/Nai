import { today } from './format';
/** Adds months on the calendar, landing on the last day of a shorter month (31 Jan + 1 month = 28 Feb). */
export function addMonths(d: string, m: number) {
  const t = new Date(d + 'T00:00:00Z'), dd = t.getUTCDate(); t.setUTCMonth(t.getUTCMonth() + m);
  if (t.getUTCDate() !== dd) t.setUTCDate(0); return t.toISOString().slice(0, 10);
}
export const addDays = (d: string, n: number) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
/** "3 months ago", "this month", "2 years ago". */
export function ago(d: string | null | undefined) {
  if (!d) return '';
  const m = Math.round((Date.parse(today()) - Date.parse(d)) / (30.4 * 864e5));
  return m < 1 ? 'this month' : m === 1 ? '1 month ago' : m < 24 ? `${m} months ago` : `${Math.round(m / 12)} years ago`;
}
