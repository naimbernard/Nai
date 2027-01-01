import { SetupStatus } from '../core/models';
/** V23: the standard. The same steps, in the same order, for every company and every building. */
export interface Step { k: string; n: string; why: string; who: 'CEO' | 'Building manager' | 'Accounts' | 'CEO or account manager'; link?: string; tab?: string; spot?: string; btn: string; }
export const COMPANY_STEPS: Step[] = [
  { k: 'details', n: 'Company details', why: 'On every letter, works order, demand and official form.', who: 'CEO', btn: 'Fill in' },
  { k: 'logo', n: 'Logo', why: 'At the top of works orders.', who: 'CEO', btn: 'Add' },
  { k: 'ceo', n: 'Your team', why: 'A CEO and the building managers, so each building can have one.', who: 'CEO', link: '/team', btn: 'Open Team' },
  { k: 'buildings', n: 'Buildings and flats', why: 'One Excel workbook brings in buildings, flats, leaseholders, bank accounts and opening balances.', who: 'CEO', btn: 'Add' },
  { k: 'summary', n: "Summary of tenants' rights", why: 'No residential demand can be issued without it.', who: 'CEO', link: '/settings?sec=demands', btn: 'Paste it' },
  { k: 'ground_rent', n: 'Ground rent notes', why: 'Only needed if any flat pays ground rent.', who: 'CEO', link: '/settings?sec=demands', btn: 'Paste them' },
  { k: 'privacy', n: 'Privacy notice checked', why: 'Your data protection lead checks the draft before real residents use the platform.', who: 'CEO', link: '/settings?sec=privacy', btn: 'Check it' },
  { k: 'alerts', n: 'Alerts on phones and computers', why: 'So alerts arrive with the platform closed. A master admin switches them on once.', who: 'CEO', link: '/settings?sec=app', btn: 'Switch on' },
];
export const BUILDING_STEPS: Step[] = [
  { k: 'address', n: 'Address', why: 'On demands, works orders and contractor maps.', who: 'Building manager', tab: 'site', btn: 'Add' },
  { k: 'lead', n: 'Manager', why: 'Who leads the building and gets its alerts.', who: 'CEO', link: '/team', btn: 'Choose' },
  { k: 'flats', n: 'Flats and leaseholders', why: 'Every flat, each with a leaseholder.', who: 'Building manager', tab: 'people', btn: 'Check' },
  { k: 'landlord', n: 'Landlord', why: 'The law needs the name and address on every demand.', who: 'Building manager', tab: 'accounts', spot: 'landlord', btn: 'Add' },
  { k: 'bank', n: 'Client bank account', why: 'Where leaseholders pay.', who: 'Accounts', tab: 'client', btn: 'Add' },
  { k: 'budget', n: 'Service charge schedules and budget', why: 'Which schedules the lease sets, and this year\'s budget for each. Demands are worked out from them.', who: 'CEO or account manager', tab: 'accounts', spot: 'schedules', btn: 'Upload' },
  { k: 'shares', n: 'Each flat\'s share adds up to 100%', why: 'The percentage each flat pays of every schedule, from its lease.', who: 'CEO or account manager', tab: 'accounts', spot: 'schedules', btn: 'Check' },
  { k: 'compliance', n: 'Compliance dates', why: 'Every item on the register has its next due date.', who: 'Building manager', tab: 'compliance', btn: 'Fill in' },
  { k: 'residents', n: 'Information for residents', why: 'Emergencies, bins, parking: what residents see.', who: 'Building manager', tab: 'site', btn: 'Write' },
  { k: 'forms', n: 'Official forms', why: 'Landlord type, budget categories and administration charges. The law needs them from 1 November 2027.', who: 'Building manager', tab: 'accounts', spot: 'forms', btn: 'Set up' },
];
export const left = (S: Step[], done: Record<string, boolean>) => S.filter(s => !done[s.k]);
export const ready = (s: SetupStatus) => s.buildings.filter(b => !left(BUILDING_STEPS, b.steps).length).length;
export const stepUrl = (s: Step, b: string) => s.link ?? `/buildings/${b}?tab=${s.tab}${s.spot ? '&spot=' + s.spot : ''}`;
