import { BudgetLine, Unit } from '../core/models';
import { today } from './format';

export interface LeaseInfo { start: string | null; term: number | null; end: string | null; left: number | null; groundRent: number; }
export function leaseOf(u: Unit): LeaseInfo {
  const start = u.lease_start, term = u.lease_term;
  if (!start || !term) return { start, term, end: null, left: null, groundRent: u.ground_rent ?? 0 };
  const d = new Date(start + 'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + term); const end = d.toISOString().slice(0, 10);
  const left = Math.max(0, Math.floor((Date.parse(end) - Date.parse(today())) / (365.25 * 864e5)));
  return { start, term, end, left, groundRent: u.ground_rent ?? 0 };
}
export const leaseTone = (l: LeaseInfo) => l.left == null ? '' : l.left < 80 ? 'danger' : l.left < 90 ? 'warning' : 'success';

/** Statement lines for a flat until the client account (bank import) moves across: two half yearly demands and payments that leave today's balance. */
export function statement(u: Unit, budget: BudgetLine[], units: number): [string, string, number, number][] {
  const yr = +today().slice(0, 4) - (today().slice(5) < '04-01' ? 1 : 0);
  const half = Math.round(budget.reduce((s, h) => s + h.budget, 0) / Math.max(1, units) / 2);
  const L: [string, string, number, number][] = [[`${yr}-04-01`, 'Service charge demand, first half', half, 0], [`${yr}-04-14`, 'Payment received, thank you', 0, half]];
  if (today() >= `${yr}-10-01`) L.push([`${yr}-10-01`, 'Service charge demand, second half', half, 0], [`${yr}-10-20`, 'Payment received, thank you', 0, half - u.balance]);
  else if (u.balance) L.push([`${yr}-04-30`, 'Balance brought forward', u.balance, 0]);
  return L.filter(l => l[2] || l[3]);
}
