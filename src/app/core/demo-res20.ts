// @ts-nocheck
/* V20: the demo side of the residents' portal, with the same rules as the database (migration 0037). */
import { isStaff } from './models';

const FIELDS = { leaseholder: ['lh_phone', 'lh_email', 'lh_addr', 'occ', 'help', 'help_note', 'ec_name', 'ec_rel', 'ec_phone'], tenant: ['t_phone', 't_email', 'occ', 'help', 'help_note', 'ec_name', 'ec_rel', 'ec_phone'] };
const PRIV = ['access', 'alarm', 'meters', 'stopcock', 'notes'];
const RES = ['bins', 'parking', 'assembly', 'emergency', 'out_of_hours', 'concierge', 'moving', 'useful', 'other'];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export const PRIVACY_DRAFT = "DRAFT: JFM must check this notice with its data protection lead before real residents use the platform.\n\nHow JFM Management uses your information\n\nWho we are\nJFM Management manages your building on behalf of the landlord or the resident management company. We use this platform to run the building: repairs, notices, service charges and safety.\n\nWhat we hold about you\nYour name, flat, phone, email and correspondence address; who lives in the flat; your emergency contact; whether you need a Personal Emergency Evacuation Plan (PEEP) and what help you need; for leaseholders, your service charge and ground rent account, demands, payments and letters; repairs and maintenance issues you raise, with any photos; your votes in polls; and a record of what you do on the platform.\n\nWhy we use it\nTo manage the building under your lease or tenancy; to meet our legal duties (for example service charge law and fire safety); to keep you and others safe in an emergency; and to run the building well. We hold PEEP information so the fire service and the building team can help you leave safely; we only use it for that.\n\nWho sees it\nThe JFM team. The landlord or resident management company, only what they need (never your personal details or your own balance unless the law requires it). Contractors see your flat and contact details only when they need access for a repair. Our accountants and auditors, and lawyers if there is a dispute. We never sell your information.\n\nHow long we keep it\nWhile you live in or own the flat, and then for as long as the law requires for accounts and records (usually 6 years after the end of the service charge year, 15 years for building safety records).\n\nYour rights\nYou can ask for a copy of what we hold, ask us to correct it (you can change your own details under My details), and in some cases ask us to delete it or stop using it. You can complain to the Information Commissioner's Office (ico.org.uk).\n\nContractors\nIf you work for a contractor, we hold your name, company, phone, email, insurance, certificates and site cards, the jobs you do and the photos and invoices you send, to manage the work and keep the buildings safe.\n\nContact\nEmail your building team, or JFM Management's data protection lead.";

export const res20 = {
  /** Residents never get the staff only site details. */
  async buildings() {
    const B = this.clone(this.s.buildings.filter(b => this.seesBuilding(b)));
    if (!isStaff(this.me)) for (const b of B) for (const k of PRIV) if (b.site) delete b.site[k];
    return B;
  },
  async setResidentInfo(id, info) {
    const b = this.s.buildings.find(x => x.id === id); if (!b) throw new Error('Building not found.');
    if (!isStaff(this.me)) throw new Error('Only the building team can change building information.'); this.mustEdit(id);
    for (const [k, v] of Object.entries(info)) { if (!RES.includes(k)) throw new Error(`Unknown section ${k}.`); if (String(v ?? '').length > 2000) throw new Error('Each section can be up to 2,000 characters.'); }
    if (Object.values(info).some(v => /(key ?safe|door ?code|alarm ?code|code is|pin is)/i.test(String(v ?? '')))) throw new Error('Do not put door codes, key safe or alarm codes in information residents can see.');
    const before = this.clone(b); b.resident_info = Object.fromEntries(Object.entries(info).filter(([, v]) => String(v ?? '').trim()));
    this.log('buildings', b, 'update', before, this.clone(b), b.id); this.save('buildings');
  },
  myRes() {
    const me = this.me; if (!me || !['leaseholder', 'tenant'].includes(me.role) || !me.unit_id) throw new Error('Only residents have details here.');
    return { me, u: this.s.units.find(x => x.id === me.unit_id), k: me.role };
  },
  async myDetails() {
    const { me, u, k } = this.myRes(); this.s.detail_requests ??= [];
    const mine = this.s.detail_requests.filter(r => r.unit_id === u.id && r.profile_id === me.id).sort((a, z) => z.created_at.localeCompare(a.created_at));
    return this.clone({ kind: k, unit: u.unit, unit_code: u.unit_code, building: this.s.buildings.find(b => b.id === u.building_id)?.name, name: k === 'leaseholder' ? u.leaseholder : u.tenant,
      details: Object.fromEntries(Object.entries(u.details ?? {}).filter(([f]) => FIELDS[k].includes(f))), checked: u.details?.checked ?? null, confirmed: u.details?.[k + '_confirmed'] ?? null,
      pending: mine.find(r => r.status === 'Pending') ?? null, history: mine.slice(0, 10) });
  },
  async detailRequest(changes, note) {
    const { me, u, k } = this.myRes(); this.s.detail_requests ??= [];
    const ch = {}, bf = {};
    for (const [f, v] of Object.entries(changes)) {
      if (!FIELDS[k].includes(f)) throw new Error(`You cannot change ${f}.`);
      if (String(v ?? '').length > 300) throw new Error('Each detail can be up to 300 characters.');
      if (String(v ?? '') !== String(u.details?.[f] ?? '')) { ch[f] = v; bf[f] = u.details?.[f] ?? null; }
    }
    if (!Object.keys(ch).length) throw new Error('Nothing has changed.');
    if ('help' in ch && !['yes', 'no'].includes(ch.help)) throw new Error('Say yes or no for PEEP required.');
    if ('occ' in ch && !/^[0-9]{1,2}$/.test(String(ch.occ))) throw new Error('People living in the flat must be a number.');
    const now = new Date().toISOString();
    for (const r of this.s.detail_requests) if (r.unit_id === u.id && r.profile_id === me.id && r.status === 'Pending') { r.status = 'Withdrawn'; r.decided_at = now; r.reason = 'Replaced by a newer request'; }
    this.s.detail_requests.unshift({ id: this.id('dr'), building_id: u.building_id, unit_id: u.id, profile_id: me.id, kind: k, changes: ch, before: bf, note: note?.trim() || null, status: 'Pending', reason: null, decided_by: null, decided_at: null, created_at: now });
    const b = this.s.buildings.find(x => x.id === u.building_id), team = new Set([b?.lead_id, ...this.s.staff.filter(x => x.building_id === b?.id).map(x => x.profile_id)].filter(Boolean));
    for (const t of team) this.s.notifications.push({ id: this.id('n'), org_id: b.org_id, to_id: t, body: `${me.full_name} (flat ${u.unit}, ${k}) asked to update their details at ${b.name}. Check and approve them on People.`, urgent: 'help' in ch, link: `/buildings/${b.id}?tab=people`, read_at: null, created_at: now });
    this.save('detail_requests'); this.save('notifications');
  },
  async detailDecide(id, ok, why) {
    this.s.detail_requests ??= []; const r = this.s.detail_requests.find(x => x.id === id); if (!r) throw new Error('Request not found.');
    if (!isStaff(this.me)) throw new Error('Only the building team can decide this.'); this.mustEdit(r.building_id);
    if (r.status !== 'Pending') throw new Error(`This request has already been ${r.status.toLowerCase()}.`);
    if (!ok && String(why ?? '').trim().length < 3) throw new Error('Say why, so the resident knows.');
    const now = new Date().toISOString();
    if (ok) { const u = this.s.units.find(x => x.id === r.unit_id), before = this.clone(u); u.details = { ...(u.details ?? {}), ...r.changes, checked: today() }; this.log('units', u, 'update', before, this.clone(u), u.building_id); this.save('units'); }
    r.status = ok ? 'Approved' : 'Rejected'; r.reason = String(why ?? '').trim() || null; r.decided_by = this.me.id; r.decided_at = now;
    this.s.notifications.push({ id: this.id('n'), org_id: this.me.org_id, to_id: r.profile_id, body: ok ? 'Your details have been updated. Thank you.' : 'Your request to update your details was not approved: ' + String(why).trim(), urgent: false, link: `/buildings/${r.building_id}?tab=mydetails`, read_at: null, created_at: now });
    this.save('detail_requests'); this.save('notifications');
  },
  async detailConfirm() { const { u, k } = this.myRes(); u.details = { ...(u.details ?? {}), [k + '_confirmed']: today() }; this.save('units'); },
  privacyRow() { this.s.privacy ??= { body: PRIVACY_DRAFT, version: 1, draft: true, at: new Date().toISOString(), by: null }; return this.s.privacy; },
  async privacyGet() {
    const n = this.privacyRow(), me = this.me; if (!me) return null; const ceo = ['ceo', 'admin'].includes(me.role);
    return this.clone({ body: n.body, version: n.version, draft: n.draft, at: n.at, by: n.by, accepted: (me.privacy_version ?? 0) >= n.version, accepted_at: me.privacy_at ?? null, staff: isStaff(me),
      count: ceo ? { accepted: this.s.people.filter(p => (p.privacy_version ?? 0) >= n.version).length, all: this.s.people.length } : null });
  },
  async privacyAccept(v) {
    const n = this.privacyRow(); if (v !== n.version) throw new Error('The notice has changed. Read the new version.');
    const p = this.s.people.find(x => x.id === this.me.id) ?? this.me; p.privacy_version = v; p.privacy_at = new Date().toISOString(); this.me.privacy_version = v; this.me.privacy_at = p.privacy_at; this.save('people');
  },
  async privacySet(body, askAgain, final) {
    if (!['ceo', 'admin'].includes(this.me?.role)) throw new Error('Only the CEO or a master admin can change the privacy notice.');
    if (String(body ?? '').trim().length < 50) throw new Error('The notice is too short.');
    const n = this.privacyRow(); n.body = body.trim(); if (askAgain) n.version++; n.draft = !final; n.at = new Date().toISOString(); n.by = this.me.full_name; this.save('privacy');
  },
  async privacyPublic() { return this.privacyRow().body; },
  async detailRequests(b) { if (!isStaff(this.me)) return []; return this.clone((this.s.detail_requests ?? []).filter(r => r.building_id === b)); },
};
