import { CO } from './company';
import { Injectable, signal } from '@angular/core';
import { Building, Rcpt, Unit } from '../core/models';
import { Pick } from './recipients.component';

/** Email templates for the building inbox, as on V13. {b} is the building, {me} the person sending. */
export const EMAIL_TPL: Record<string, { subject: string; body: string; to?: 'owners' | 'arrears' | 'residents' }> = {
  'Blank': { subject: '', body: '' },
  'Works update': { subject: 'Update on works at {b}', body: 'Dear residents,\n\nWe are writing with an update on works at {b}.\n\n[Add update]\n\nWe will write again when the next stage is confirmed.\n\nKind regards,\n{me}\n{co}', to: 'residents' },
  'Arrears reminder': { subject: 'Service charge balance, {b}', body: 'Dear leaseholder,\n\nOur records show an outstanding service charge balance on your account. Please arrange payment within 14 days or contact us to discuss.\n\nKind regards,\n{me}\n{co}', to: 'arrears' },
  'Section 20 notice': { subject: 'Notice of intention to carry out works, {b}', body: 'Dear leaseholder,\n\nPlease find enclosed a notice under Section 20 of the Landlord and Tenant Act 1985. You are invited to send written observations within 30 days of this notice.\n\nKind regards,\n{me}\n{co}', to: 'owners' },
  'General notice': { subject: 'Notice for residents of {b}', body: 'Dear residents,\n\n[Add notice]\n\nKind regards,\n{me}\n{co}', to: 'residents' },
};
export const fillTpl = (t: string, b: Building, me: string) => t.replace(/\{b\}/g, b.name).replace(/\{me\}/g, me).replace(/\{co\}/g, CO.short);

/** Ready made To lists for one building. */
export function groupPick(b: Building, units: Unit[], which: 'owners' | 'arrears' | 'residents'): Pick {
  const lh = (u: Unit): Rcpt => ({ name: u.leaseholder!, email: u.details?.lh_email ?? null, kind: 'leaseholder', unit: u.unit });
  const owners = units.filter(u => u.leaseholder), owing = owners.filter(u => u.balance > 0);
  if (which === 'arrears') return { key: 'a:' + b.id, label: `Leaseholders in arrears, ${b.name} · ${owing.length} people`, people: owing.map(lh), group: true };
  if (which === 'owners') return { key: 'o:' + b.id, label: `All owners, ${b.name} · ${owners.length} people`, people: owners.map(lh), group: true };
  const people: Rcpt[] = [...owners.map(lh), ...units.filter(u => u.tenant).map(u => ({ name: u.tenant!, email: u.details?.t_email ?? null, kind: 'tenant' as const, unit: u.unit }))];
  return { key: 'r:' + b.id, label: `All residents, ${b.name} · ${people.length} people`, people, group: true };
}

/** Lets other tabs (Legal, Accounts) open a ready made email in the building inbox. */
@Injectable({ providedIn: 'root' })
export class ComposeBus {
  readonly request = signal<{ building_id: string; template: string; subject?: string } | null>(null);
}
