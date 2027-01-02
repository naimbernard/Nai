// @ts-nocheck
/* V19: the demo side of RMC accounts, with the same rules as the database (migration 0030). */
import { isStaff, RMC_DEFAULT } from './models';

const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const KEYS = ['works', 'works_comment', 'works_request', 'compliance', 'budget', 'reports', 'invoices', 'arrears'];

export function seedBlocks(s) {
  if (s.blocks) return;
  s.blocks = [{ id: 'blk-a', building_id: 'b0', name: 'Block A', sort: 1 }, { id: 'blk-b', building_id: 'b0', name: 'Block B', sort: 2 }, { id: 'blk-c', building_id: 'b0', name: 'Block C', sort: 3 }];
  const u0 = s.units.filter(u => u.building_id === 'b0').sort((a, z) => String(a.unit).localeCompare(String(z.unit), undefined, { numeric: true }));
  u0.forEach((u, i) => { u.block_id = ['blk-a', 'blk-b', 'blk-c'][Math.min(2, Math.floor((i * 3) / Math.max(1, u0.length)))]; });
  const f42 = s.units.find(u => u.id === 'b0-u42'), f18 = s.units.find(u => u.id === 'b0-u18'); if (f42) f42.block_id = 'blk-a'; if (f18) f18.block_id = 'blk-b';
}
export function seedRmc19(s) {
  seedBlocks(s);
  if (s.rmc_members) return;
  s.rmc_access = [{ building_id: 'b0', company: 'Saffron Square RMC Ltd', perms: { ...RMC_DEFAULT }, updated_by: 'u-dana', updated_at: new Date().toISOString() }];
  if (!s.people.some(p => p.id === 'u-helen'))
    s.people.push({ id: 'u-helen', org_id: s.people[0]?.org_id, full_name: 'Helen Ward', short_name: 'Helen', role: 'leaseholder', title: 'Director, RMC', sees_all: false, away: false, building_id: 'b0', unit_id: null, email: 'helen.ward@saffron-rmc.example', rmc: 'b0' });
  s.rmc_members = [{ profile_id: 'u-helen', building_id: 'b0', position: 'Director', active: true, added_by: 'u-dana', added_at: new Date().toISOString() }];
  s.rmc_comments = [];
  s.logins = { ...(s.logins ?? {}), 'saffron.rmc': 'u-helen' };
}

export const rmc19 = {
  rmcOf() { seedRmc19(this.s); const m = this.s.rmc_members.find(x => x.profile_id === this.me?.id && x.active); return m?.building_id ?? null; },
  rmcCan(k) { const b = this.rmcOf(); const a = this.s.rmc_access.find(x => x.building_id === b); return !!a?.perms?.[k]; },
  ceoLevel() { return ['ceo', 'admin'].includes(this.me?.role); },
  rmcSettings(b) {
    seedRmc19(this.s); const bl = this.s.buildings.find(x => x.id === b); if (!isStaff(this.me) || !bl || !this.seesBuilding(bl)) return null;
    const a = this.s.rmc_access.find(x => x.building_id === b);
    return this.clone({ company: a?.company ?? null, perms: a?.perms ?? { ...RMC_DEFAULT }, set_up: !!a, can_edit: this.ceoLevel(),
      members: this.s.rmc_members.filter(m => m.building_id === b).map(m => { const p = this.s.people.find(x => x.id === m.profile_id); return { id: m.profile_id, name: p?.full_name, email: p?.email, position: m.position, active: m.active, added_at: m.added_at }; }) });
  },
  rmcSetAccess(b, co, perms) {
    seedRmc19(this.s); if (!this.ceoLevel()) throw new Error('Only the CEO can set RMC access.');
    const clean = {}; KEYS.forEach(k => clean[k] = !!perms?.[k]); if (!clean.works) clean.works_comment = false;
    let a = this.s.rmc_access.find(x => x.building_id === b);
    if (!a) { a = { building_id: b }; this.s.rmc_access.push(a); }
    Object.assign(a, { company: String(co ?? '').trim(), perms: clean, updated_by: this.me.id, updated_at: new Date().toISOString() });
    const bn = this.s.buildings.find(x => x.id === b)?.name;
    for (const m of this.s.rmc_members.filter(x => x.building_id === b && x.active))
      this.s.notifications.unshift({ id: this.id('nt'), to_id: m.profile_id, body: `JFM updated what your RMC account can see for ${bn}.`, urgent: false, task_id: null, link: '/rmc', created_at: new Date().toISOString(), read_at: null });
    this.log('rmc_access', { id: b, building_id: b }, 'update', null, { summary: `RMC access for ${bn} set` }, b);
    this.save('buildings'); this.save('notifications');
  },
  rmcAdd(b, f) {
    seedRmc19(this.s); if (!this.ceoLevel()) throw new Error('Only the CEO can add an RMC account.');
    if (String(f.full_name ?? '').trim().length < 2 || !/^\S+@\S+\.\S+$/.test(String(f.email ?? ''))) throw new Error('Give the name and a valid email address.');
    if (this.s.people.some(p => (p.email ?? '').toLowerCase() === f.email.trim().toLowerCase())) throw new Error('Someone already uses that email address.');
    const id = this.id('u'), short = String(f.short_name || f.full_name.split(' ')[0]).trim();
    this.s.people.push({ id, org_id: this.me.org_id, full_name: f.full_name.trim(), short_name: short, role: 'leaseholder', title: `${f.position || 'Director'}, RMC`, sees_all: false, away: false, building_id: b, unit_id: null, email: f.email.trim(), rmc: b });
    this.s.rmc_members.push({ profile_id: id, building_id: b, position: f.position || 'Director', active: true, added_by: this.me.id, added_at: new Date().toISOString() });
    if (!this.s.rmc_access.some(x => x.building_id === b)) this.s.rmc_access.push({ building_id: b, company: '', perms: { ...RMC_DEFAULT }, updated_by: this.me.id, updated_at: new Date().toISOString() });
    const login = short.toLowerCase().replace(/\s+/g, '') + '.rmc'; this.s.logins = { ...(this.s.logins ?? {}), [login]: id };
    this.log('rmc_members', { id, building_id: b }, 'insert', null, { summary: `RMC account added: ${f.full_name} (${f.position || 'Director'}). Demo sign in: ${login}` }, b);
    this.save('people');
  },
  rmcActive(pid, on) {
    seedRmc19(this.s); if (!this.ceoLevel()) throw new Error('Only the CEO can change RMC accounts.');
    const m = this.s.rmc_members.find(x => x.profile_id === pid); if (!m) throw new Error('Not found.'); m.active = !!on; this.save('people');
  },
  rmcPortal() {
    const b = this.rmcOf(); if (!b) return null;
    const a = this.s.rmc_access.find(x => x.building_id === b), P = a?.perms ?? {}, bl = this.s.buildings.find(x => x.id === b), m = this.s.rmc_members.find(x => x.profile_id === this.me.id);
    const lead = this.s.people.find(p => p.id === bl.lead_id);
    const r: any = { building: { id: b, name: bl.name, address: bl.address || bl.site?.address || '', units: bl.units_count }, company: a?.company ?? '', position: m.position, perms: P,
      manager: lead ? { name: lead.full_name, title: lead.title, phone: lead.phone ?? '020 7946 0100', email: lead.email ?? 'kadri@jfm.example' } : null };
    if (P.works) this.sortKinds();
    if (P.works) r.works = this.s.tasks.filter(t => t.building_id === b && (t.kind === 'Work' || t.visibility === 'Residents' || (this.s.rmc_comments ?? []).some(c => c.task_id === t.id)) && (t.stage < 4 || t.updated_at > new Date(Date.now() - 30 * 864e5).toISOString()))
      .map(t => ({ id: t.id, ref: t.ref, title: t.title, category: t.category, priority: t.priority, stage: t.stage, due: t.due, description: t.description, updated_at: t.updated_at, comments: (this.s.rmc_comments ?? []).filter(c => c.task_id === t.id).length }))
      .sort((x, z) => (+(x.stage === 4) - +(z.stage === 4)) || String(x.due ?? '9').localeCompare(String(z.due ?? '9')));
    if (P.compliance) {
      r.compliance = (this.s.compliance ?? []).filter(c => c.building_id === b).map(c => ({ item: c.item, due: c.due, last_done: c.last_done, status: !c.due ? 'Missing' : c.due < day(0) ? 'Overdue' : c.due < day(30) ? 'Due soon' : 'OK' }))
        .sort((x, z) => String(x.due ?? '').localeCompare(String(z.due ?? '')));
      r.inspections = (this.s.inspections ?? []).filter(i => i.building_id === b && i.status === 'Completed').sort((x, z) => String(z.completed_at).localeCompare(String(x.completed_at))).slice(0, 6)
        .map(i => ({ completed_at: i.completed_at, issues: Object.values(i.items ?? {}).filter((v: any) => v?.st === 'issue').length, checks: Object.keys(i.items ?? {}).length }));
    }
    if (P.budget) { const lines = (this.s.budget ?? []).filter(l => l.building_id === b); const ye = lines.map(l => l.year_end).sort().pop();
      r.budget = { year_end: ye, lines: lines.filter(l => l.year_end === ye).map(l => ({ heading: l.heading, budget: l.budget, spent: l.actual })).sort((x, z) => x.heading.localeCompare(z.heading)), reserve: bl.reserve }; }
    if (P.reports) r.reports = (this.s.resident_reports ?? []).filter(x => x.building_id === b && (!['Resolved', 'Closed'].includes(x.status) || x.updated_at > new Date(Date.now() - 60 * 864e5).toISOString()))
      .map(x => ({ ref: x.ref, category: x.category, location: x.location, subject: x.subject, urgency: x.urgency, status: x.status, created_at: x.created_at, from_rmc: this.s.rmc_members.some(m2 => m2.profile_id === x.raised_by) }));
    if (P.invoices) r.invoices = (this.s.invoices ?? []).filter(i => i.building_id === b && i.date > day(-365)).map(i => ({ date: i.date, supplier: i.supplier, heading: i.heading, amount: i.amount, status: i.status, paid_on: i.paid_on ?? null })).sort((x, z) => z.date.localeCompare(x.date));
    if (P.arrears) { const owed = this.s.units.filter(u => u.building_id === b && u.balance > 0); r.arrears = { total: owed.reduce((n, u) => n + +u.balance, 0), flats: owed.length }; }
    if (P.works_request) r.my_requests = (this.s.resident_reports ?? []).filter(x => x.raised_by === this.me.id).map(x => ({ id: x.id, ref: x.ref, subject: x.subject, status: x.status, response: x.response, created_at: x.created_at }));
    return this.clone(r);
  },
  rmcThread(tid) {
    seedRmc19(this.s); const t = this.s.tasks.find(x => x.id === tid); if (!t) return [];
    const ok = (isStaff(this.me) && this.seesBuilding(this.s.buildings.find(b => b.id === t.building_id))) || (this.rmcOf() === t.building_id && this.rmcCan('works'));
    if (!ok) return [];
    return this.clone(this.s.rmc_comments.filter(c => c.task_id === tid).sort((a, z) => a.at.localeCompare(z.at)).map(c => {
      const a = this.s.people.find(p => p.id === c.author_id), m = this.s.rmc_members.find(x => x.profile_id === c.author_id), st = isStaff(a);
      return { id: c.id, body: c.body, at: c.at, mine: c.author_id === this.me.id, staff: st, who: `${a?.short_name ?? 'JFM'} (${m ? m.position + ', RMC' : a?.title ?? 'JFM'})` };
    }));
  },
  rmcComment(tid, body) {
    seedRmc19(this.s); const t = this.s.tasks.find(x => x.id === tid); if (!t) throw new Error('Work not found.');
    const msg = String(body ?? '').trim(); if (!msg) throw new Error('Write a comment.'); if (msg.length > 1000) throw new Error('Keep a comment under 1000 characters.');
    if (this.rmcOf() === t.building_id) {
      if (!(this.rmcCan('works') && this.rmcCan('works_comment'))) throw new Error('Comments on works are not part of your RMC access. Contact your property manager.');
      const co = this.s.rmc_access.find(x => x.building_id === t.building_id)?.company || 'The RMC', b = this.s.buildings.find(x => x.id === t.building_id);
      const ids = new Set([t.owner_id, b?.lead_id, ...this.s.staff.filter(x => x.building_id === t.building_id).map(x => x.profile_id)]);
      for (const id of ids) if (id) this.s.notifications.unshift({ id: this.id('nt'), to_id: id, body: `${this.me.full_name} (${co}) commented on "${t.title}": ${msg.slice(0, 120)}`, urgent: false, task_id: tid, created_at: new Date().toISOString(), read_at: null });
    } else if (isStaff(this.me)) {
      this.mustEdit(t.building_id);
      for (const m of this.s.rmc_members.filter(x => x.building_id === t.building_id && x.active))
        this.s.notifications.unshift({ id: this.id('nt'), to_id: m.profile_id, body: `JFM replied on "${t.title}": ${msg.slice(0, 120)}`, urgent: false, task_id: null, link: '/rmc', created_at: new Date().toISOString(), read_at: null });
    } else throw new Error('You cannot comment on this work.');
    this.s.rmc_comments.push({ id: this.id('rc'), task_id: tid, author_id: this.me.id, body: msg, at: new Date().toISOString() });
    this.save('tasks'); this.save('notifications');
  },
};

/* V19: shared calendar events (migration 0031). */
const fdl = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const MONEY = /(£|\bservice charge\b|\bbalance\b|\barrears\b|\binvoice\b|\bpayment\b|\bbudget\b)/i;
export const cal19 = {
  kdCheck(r) {
    if (r.ends && r.ends < r.date) throw new Error('An event cannot end before it starts.');
    r.audience ??= 'Staff';
    if (r.audience === 'All residents' && MONEY.test(`${r.what} ${r.details ?? ''}`)) throw new Error('Events for all residents cannot mention money, because tenants see them. Choose Leaseholders only.');
    if (r.audience === 'Staff' || !r.blocks?.length) r.blocks = null;
    if (r.po_id) { const o = (this.s.purchase_orders ?? []).find(x => x.id === r.po_id);
      if (!o || o.building_id !== r.building_id || !['Issued', 'Invoiced'].includes(o.status) || ['New', 'Declined', null, undefined].includes(o.cx_status)) throw new Error('Only a job the contractor has accepted can be put on the calendar.');
      if ((this.s.key_dates ?? []).some(k => k.po_id === r.po_id && k.id !== r.id)) throw new Error('This job is already on the calendar. Edit it there.'); }
    const old = (this.s.key_dates ?? []).find(k => k.id === r.id);
    if (r.audience !== 'Staff' && (!old || (old.audience ?? 'Staff') === 'Staff')) {
      const bn = this.s.buildings.find(x => x.id === r.building_id)?.name, sched = this.s.apportionments ?? [];
      for (const p of this.s.people.filter(x => x.building_id === r.building_id && x.unit_id && (x.role === 'leaseholder' || (r.audience === 'All residents' && x.role === 'tenant'))
        && (!r.blocks || r.blocks.includes(this.s.units.find(u => u.id === x.unit_id)?.block_id))))
        this.s.notifications.unshift({ id: this.id('nt'), to_id: p.id, body: `New on the ${bn} calendar: ${r.what}, ${fdl(r.date)}${r.ends ? ' to ' + fdl(r.ends) : ''}.`, urgent: false, task_id: null, link: `/buildings/${r.building_id}?tab=calendar`, created_at: new Date().toISOString(), read_at: null });
    }
  },
  residentCalendar(b) {
    const me = this.me; if (!me || me.building_id !== b || !['leaseholder', 'tenant'].includes(me.role)) return [];
    const names = (this.s.blocks ?? []), myBlock = this.s.units.find(u => u.id === me.unit_id)?.block_id;
    const ev = (this.s.key_dates ?? []).filter(k => k.building_id === b && (k.audience ?? 'Staff') !== 'Staff' && (k.audience === 'All residents' || me.role === 'leaseholder')
      && (!k.blocks || (myBlock && k.blocks.includes(myBlock)) || this.s.rmc_members?.some(m => m.profile_id === me.id && m.active))
      && (k.ends ?? k.date) >= day(-60))
      .map(k => ({ id: k.id, kind: k.kind, title: k.what, details: k.details ?? null, date: k.date, ends: k.ends ?? null, every: k.every, blocks: k.blocks ? names.filter(s2 => k.blocks.includes(s2.id)).map(s2 => s2.name).join(', ') : null }));
    const works = this.resWorks ? this.resWorks(b).filter(w => w.due && w.stage < 4).map(w => ({ id: w.id, kind: 'Works', title: w.title, details: w.description, date: w.due, ends: null, every: null, blocks: null, work: true })) : [];
    return this.clone([...ev, ...works].sort((a, z) => String(a.date).localeCompare(String(z.date))));
  },
};
