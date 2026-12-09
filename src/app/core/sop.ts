/** The standard site inspection, the same for every building (from V13). */
export const SOP_NAME = 'Standard site inspection SOP, version 1';
type Sec = [string, string, [string, string, string][]];
const SOP: Sec[] = [
  ['Arrival and access', 'Maintenance', [
    ['entry', 'Main entrance and door entry', 'Door closes and locks fully. Entry phone and fobs work.'],
    ['signage', 'Notices and signage', 'Fire action notices, managing agent details and the out of hours number are displayed and current.']]],
  ['External areas', 'Maintenance', [
    ['paths', 'Paths, steps and car park', 'No trip hazards, potholes or loose slabs. External lighting works.'],
    ['grounds', 'Gardens and grounds', 'Grass, hedges and planting tidy. No fly tipping.'],
    ['roof', 'Roof, gutters and downpipes, seen from the ground', 'No visible damage, blockages or overflowing gutters.'],
    ['walls', 'External walls, windows and doors', 'No cracks, damp patches, broken glass or graffiti.'],
    ['bins', 'Bin store', 'Clean, doors secure, bins not overflowing, no pests.']]],
  ['Communal areas', 'Maintenance', [
    ['halls', 'Entrance hall, corridors and stairs', 'Clean and clear. Flooring safe. Handrails secure.'],
    ['lighting', 'Communal and emergency lighting', 'All lights work. Emergency lights show a green charging light.'],
    ['damp', 'Leaks, damp and mould', 'No water ingress, staining or mould on walls and ceilings.'],
    ['decor', 'Decoration and fixtures', 'Walls, ceilings and doors in reasonable condition.']]],
  ['Fire safety', 'Safety', [
    ['escape', 'Escape routes', 'All routes clear. Nothing stored in corridors or stairwells.'],
    ['firedoors', 'Fire doors', 'Close fully on their own. Seals and closers intact. Not wedged open.'],
    ['alarm', 'Fire alarm and detection', 'Panel shows no faults. Log book up to date.'],
    ['extinguishers', 'Extinguishers and fire blankets', 'In place, in date and seals intact.'],
    ['fra', 'Fire risk assessment actions', 'Open actions from the latest fire risk assessment checked.']]],
  ['Lifts', 'Maintenance', [
    ['liftrun', 'Lift operation', 'Lift arrives, levels correctly, doors and alarm work.'],
    ['liftcert', 'Lift certificate', 'Thorough examination certificate in date and displayed.']]],
  ['Plant and utilities', 'Maintenance', [
    ['plant', 'Plant and meter rooms', 'Locked, clean, nothing stored, no leaks.'],
    ['water', 'Water tanks and pumps', 'No leaks or unusual noise. Water hygiene checks recorded.'],
    ['electric', 'Electrical cupboards', 'Locked. No exposed wiring. Nothing stored.']]],
  ['Cleaning and security', 'Cleaning', [
    ['clean', 'Cleaning standard', 'Cleaning schedule followed and standard acceptable.'],
    ['cctv', 'CCTV, gates and security', 'Cameras working. Gates and doors secure.'],
    ['pests', 'Pests', 'No signs of rodents, birds or insects.']]],
  ['Residents', 'Other', [
    ['residents', 'Issues raised by residents on site', 'Any concerns raised during the visit are recorded.']]]];
export interface SopItem { key: string; label: string; guide: string; sec: string; cat: string; }
export const SOP_SECTIONS = SOP.map(([sec]) => sec);
export const SOP_ITEMS: SopItem[] = SOP.flatMap(([sec, cat, items]) => items.map(([key, label, guide]) => ({ key, label, guide, sec, cat })));
export const HIGH_KEYS = ['escape', 'firedoors', 'alarm', 'extinguishers', 'fra', 'damp', 'liftrun'];
