/** V23.4: the usual contracts of a building, with a starting point for the budget heading and what to price. Everything can be changed. */
export interface ContractService { t: string; head: RegExp; visits: string; scope: string; }
export const CONTRACT_SERVICES: ContractService[] = [
  { t: 'Cleaning', head: /clean/i, visits: 'Weekly', scope: 'Clean all communal entrances, stairs, corridors, lifts and glass. Bin store swept and washed down each month. Materials and equipment included.' },
  { t: 'Window cleaning', head: /clean/i, visits: 'Every 3 months', scope: 'Clean all communal windows and entrance glass, inside and out. Access equipment included.' },
  { t: 'Gardening and grounds', head: /ground|garden|clean/i, visits: 'Every 2 weeks, monthly in winter', scope: 'Mow, weed, prune and clear leaves and litter in all communal grounds. Green waste taken away.' },
  { t: 'Lift maintenance', head: /lift/i, visits: 'Monthly', scope: 'Planned maintenance of every passenger lift, with callouts for breakdowns and release of trapped passengers. State what is included and what is charged as extra.' },
  { t: 'Fire alarm and emergency lighting', head: /fire/i, visits: 'Every 6 months', scope: 'Service the fire alarm, emergency lighting, smoke vents and dry risers, with certificates after each visit and a 24 hour callout line.' },
  { t: 'Door entry and CCTV', head: /secur|fire|repair/i, visits: 'Every 6 months', scope: 'Service the door entry, access control, gates and CCTV, with callouts for faults.' },
  { t: 'Plant and heating maintenance', head: /heat|plant|repair/i, visits: 'Every 3 months', scope: 'Planned maintenance of boilers, pumps, tanks and ventilation, with a report after each visit and callouts for faults.' },
  { t: 'Drainage and water hygiene', head: /drain|water|repair/i, visits: 'Monthly', scope: 'Monthly water temperature checks, yearly tank inspection and a planned drain clean, with records kept for compliance.' },
  { t: 'General maintenance', head: /repair/i, visits: 'As needed', scope: 'Reactive and planned repairs in the communal areas. Give your hourly rate, callout charge and response times in the notes.' },
  { t: 'Pest control', head: /clean|repair/i, visits: '8 visits a year', scope: 'Routine pest inspections and treatment of communal areas and bin stores, with a report after each visit.' },
  { t: 'Waste and bulky collections', head: /clean|util/i, visits: 'Weekly', scope: 'Collect waste and recycling from the bin store, with a price for bulky items.' },
  { t: 'Concierge and security', head: /secur|concierge|management/i, visits: 'Daily', scope: 'Staffed front desk. State the hours covered, holiday and sickness cover, and the hourly rate for extra cover.' },
];
export const TERM_MONTHS: [number, string][] = [[6, '6 months'], [12, '1 year'], [24, '2 years'], [36, '3 years'], [60, '5 years']];
export const monthsText = (m: number) => TERM_MONTHS.find(x => x[0] === +m)?.[1] ?? `${m} months`;
