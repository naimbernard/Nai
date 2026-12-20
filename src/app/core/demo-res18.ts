// @ts-nocheck
/* V18: the demo side of the residents' portal, with the same rules as the database (migration 0028). */
import { isStaff } from './models';

const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fd = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const MONEY = /(£|\bservice charge\b|\bbalance\b|\barrears\b|\binvoice\b|\bpayment\b|\bbudget\b)/i;
const at = (h) => new Date(Date.now() - h * 36e5).toISOString();

export function seedRes18(s) {
  if (!s.resident_reports) {
    s.report_no = 1002;
    s.resident_reports = [
      { id: 'rr1', building_id: 'b0', unit_id: 'b0-u42', raised_by: 'u-priya', ref: 'BR1001', category: 'Leak or water', location: 'Bin store, ground floor', urgency: 'Urgent', subject: 'Water coming through the bin store ceiling', details: 'Dripping from the ceiling after rain, right above the recycling bins. Floor is slippery.', photos: [],
        status: 'In progress', response: 'Roofer booked for Tuesday morning to clear the gutter and check the flat roof above.', task_id: null,
        history: [{ at: at(50), status: 'Received', note: 'Report received', by: 'Priya' }, { at: at(46), status: 'Acknowledged', note: 'Thank you, we are arranging a roofer.', by: 'Kadri (Key Client Manager)' }, { at: at(20), status: 'In progress', note: 'Roofer booked for Tuesday morning to clear the gutter and check the flat roof above.', by: 'Kadri (Key Client Manager)' }],
        created_at: at(50), updated_at: at(20) },
      { id: 'rr2', building_id: 'b0', unit_id: 'b0-u18', raised_by: 'u-sam', ref: 'BR1002', category: 'Lights and electrics', location: 'Third floor landing', urgency: 'Normal', subject: 'Landing light out on the third floor', details: 'The light by the stairs on the third floor has been out for two nights.', photos: [],
        status: 'Received', response: null, task_id: null, history: [{ at: at(3), status: 'Received', note: 'Report received', by: 'Sam' }], created_at: at(3), updated_at: at(3) },
    ];
  }
  if (!s.polls) {
    s.polls = [{ id: 'pl1', building_id: 'b0', question: 'Which colour should the main lobby be repainted?', details: 'The lobby is repainted in March. The most popular colour will be used.', options: ['Soft grey', 'Sage green', 'Warm cream'], audience: 'All residents', closes_on: day(10), status: 'Open', created_by: 'u-kadri', created_at: at(30), closed_at: null }];
    s.poll_votes = [{ poll_id: 'pl1', profile_id: 'u-sam', unit_id: 'b0-u18', choice: 1, voted_at: at(10) }, { poll_id: 'pl1', profile_id: 'x-res1', unit_id: null, choice: 1, voted_at: at(9) }, { poll_id: 'pl1', profile_id: 'x-res2', unit_id: null, choice: 0, voted_at: at(8) }];
  }
}

export const res18 = {
  rrTeam(b, msg, urgent) {
    const bl = this.s.buildings.find(x => x.id === b); const ids = new Set([bl?.lead_id, ...this.s.staff.filter(x => x.building_id === b).map(x => x.profile_id)]);
    if (urgent) this.s.people.filter(p => ['ceo', 'senior'].includes(p.role)).forEach(p => ids.add(p.id));
    for (const id of ids) if (id && id !== this.me?.id) this.s.notifications.unshift({ id: this.id('nt'), to_id: id, body: msg, urgent, task_id: null, link: `/buildings/${b}?tab=reports`, created_at: new Date().toISOString(), read_at: null });
  },
  reports(b) {
    seedRes18(this.s); const bl = this.s.buildings.find(x => x.id === b); if (!bl || !this.seesBuilding(bl)) return [];
    return this.clone(this.s.resident_reports.filter(r => r.building_id === b && (isStaff(this.me) || r.raised_by === this.me.id)).sort((a, z) => z.created_at.localeCompare(a.created_at)));
  },
  async reportRaise(f, photos) {
    seedRes18(this.s); const me = this.me; if (!me || isStaff(me) || !me.building_id) throw new Error('Only residents report maintenance here.');
    if (String(f.subject ?? '').trim().length < 3) throw new Error('Say in a few words what the problem is.');
    if (String(f.details ?? '').trim().length < 3) throw new Error('Give some details.');
    if ((photos ?? []).length > 4) throw new Error('Up to 4 photos.');
    const ph = [];
    for (const p of photos ?? []) {
      if (p.size > 10e6) throw new Error(`${p.name} is over 10 MB.`);
      const data = p.size <= 900e3 ? await new Promise(res => { const x = new FileReader(); x.onload = () => res(x.result); x.onerror = () => res(null); x.readAsDataURL(p); }) : null;
      ph.push({ name: p.name, path: `${me.id}/${Date.now()}-${p.name}`, data });
    }
    const now = new Date().toISOString(); this.s.report_no = (this.s.report_no ?? 1000) + 1;
    const r = { id: this.id('rr'), building_id: me.building_id, unit_id: me.unit_id ?? null, raised_by: me.id, ref: 'BR' + this.s.report_no, category: f.category || 'Other', location: String(f.location ?? '').trim().slice(0, 120), urgency: f.urgency === 'Urgent' ? 'Urgent' : 'Normal',
      subject: f.subject.trim(), details: f.details.trim(), photos: ph, status: 'Received', response: null, task_id: null, history: [{ at: now, status: 'Received', note: 'Report received', by: me.short_name }], created_at: now, updated_at: now };
    this.s.resident_reports.unshift(r);
    const b = this.s.buildings.find(x => x.id === me.building_id), u = this.s.units.find(x => x.id === me.unit_id);
    this.rrTeam(me.building_id, `${r.urgency === 'Urgent' ? 'URGENT maintenance' : 'Maintenance'} reported at ${b?.name} (${r.ref}): ${r.subject}, by ${me.full_name}${u ? ', flat ' + u.unit : ''}`, r.urgency === 'Urgent');
    this.log('resident_reports', { id: r.id, building_id: r.building_id }, 'insert', null, { summary: `${me.full_name} reported ${r.subject} (${r.ref})` }, r.building_id);
    this.save('resident_reports'); this.save('notifications');
    return this.clone({ ...r, photos: r.photos.map(({ data, ...x }) => x) });
  },
  reportMove(id, patch) {
    seedRes18(this.s); const r = this.s.resident_reports.find(x => x.id === id); if (!r) throw new Error('Report not found.');
    this.mustEdit(r.building_id);
    const nx = { ...r, ...patch };
    if (['Resolved', 'Closed'].includes(nx.status) && nx.status !== r.status && !String(nx.response ?? '').trim()) throw new Error(`Say what was done before marking it ${nx.status.toLowerCase()}.`);
    if (nx.status !== r.status || nx.response !== r.response || nx.task_id !== r.task_id || nx.urgency !== r.urgency) {
      const who = `${this.me.short_name} (${this.me.title})`;
      nx.history = [...r.history, { at: new Date().toISOString(), status: nx.status, note: String(nx.response ?? '').trim() || (nx.task_id !== r.task_id && nx.task_id ? 'Linked to a work' : nx.urgency !== r.urgency ? 'Marked ' + nx.urgency.toLowerCase() : 'Status changed'), by: who }];
      nx.updated_at = new Date().toISOString();
      if (nx.status !== r.status || nx.response !== r.response)
        this.s.notifications.unshift({ id: this.id('nt'), to_id: r.raised_by, body: `Your report ${r.ref} "${r.subject}" is now ${String(nx.status).toLowerCase()}${String(nx.response ?? '').trim() ? ': ' + nx.response : ''}`, urgent: false, task_id: null, link: `/buildings/${r.building_id}?tab=board`, created_at: new Date().toISOString(), read_at: null });
    }
    Object.assign(r, nx);
    this.log('resident_reports', { id: r.id, building_id: r.building_id }, 'update', null, { summary: `${r.ref} ${r.subject}: ${r.status}` }, r.building_id);
    this.save('resident_reports'); this.save('notifications');
    return this.clone({ ...r, photos: r.photos.map(({ data, ...x }) => x) });
  },
  reportPhoto(path) { for (const r of this.s.resident_reports ?? []) for (const p of r.photos) if (p.path === path) return p.data ?? null; return null; },

  polls(b) {
    seedRes18(this.s); const me = this.me, bl = this.s.buildings.find(x => x.id === b); if (!bl || !this.seesBuilding(bl)) return [];
    const st = isStaff(me);
    for (const p of this.s.polls) if (p.building_id === b && p.status === 'Open' && p.closes_on < day(0)) { p.status = 'Closed'; p.closed_at = new Date().toISOString(); }
    const residents = this.s.people.filter(x => x.building_id === b && ['leaseholder', 'tenant'].includes(x.role));
    return this.clone(this.s.polls.filter(p => p.building_id === b && (st || p.audience === 'All residents' || me.role === 'leaseholder')).map(p => {
      const v = this.s.poll_votes.filter(x => x.poll_id === p.id), mine = v.find(x => x.profile_id === me.id)?.choice ?? null;
      const elig = Math.max(residents.filter(x => x.role === 'leaseholder' || p.audience === 'All residents').length, v.length, p.building_id === 'b0' ? 24 : 0);
      return { id: p.id, question: p.question, details: p.details, options: p.options, audience: p.audience, closes_on: p.closes_on, status: p.status, open: p.status === 'Open', created_at: p.created_at,
        by: this.s.people.find(x => x.id === p.created_by)?.short_name ?? null, mine, votes: v.length, eligible: elig,
        counts: st || p.status === 'Closed' || mine !== null ? p.options.map((_, i) => v.filter(x => x.choice === i).length) : null };
    }).sort((a, z) => (+z.open - +a.open) || z.created_at.localeCompare(a.created_at)));
  },
  pollCreate(b, f) {
    seedRes18(this.s); this.mustEdit(b);
    const o = (f.options ?? []).map(x => String(x).trim()).filter(Boolean);
    if (o.length < 2 || o.length > 6) throw new Error('Give between 2 and 6 answers.');
    if (new Set(o.map(x => x.toLowerCase())).size !== o.length) throw new Error('Each answer must be different.');
    if (o.some(x => x.length > 80)) throw new Error('Keep each answer under 80 characters.');
    if (String(f.question ?? '').trim().length < 5) throw new Error('Write the question.');
    if (!f.closes_on || f.closes_on < day(0)) throw new Error('Choose a closing date, today or later.');
    if (f.closes_on > day(90)) throw new Error('A poll can run for up to 90 days.');
    if (f.audience === 'All residents' && MONEY.test(`${f.question} ${f.details ?? ''} ${o.join(' ')}`)) throw new Error('Polls for all residents cannot mention money, because tenants see them. Choose Leaseholders only.');
    const p = { id: this.id('pl'), building_id: b, question: f.question.trim(), details: String(f.details ?? '').trim() || null, options: o, audience: f.audience === 'Leaseholders' ? 'Leaseholders' : 'All residents', closes_on: f.closes_on, status: 'Open', created_by: this.me.id, created_at: new Date().toISOString(), closed_at: null };
    this.s.polls.unshift(p);
    const bn = this.s.buildings.find(x => x.id === b)?.name;
    for (const r of this.s.people.filter(x => x.building_id === b && (x.role === 'leaseholder' || (p.audience === 'All residents' && x.role === 'tenant'))))
      this.s.notifications.unshift({ id: this.id('nt'), to_id: r.id, body: `New poll at ${bn}: ${p.question} Vote by ${fd(p.closes_on)}.`, urgent: false, task_id: null, link: `/buildings/${b}?tab=board`, created_at: new Date().toISOString(), read_at: null });
    this.log('polls', { id: p.id, building_id: b }, 'insert', null, { summary: `Poll added: ${p.question}` }, b);
    this.save('polls'); this.save('notifications');
  },
  pollVote(pid, choice) {
    seedRes18(this.s); const me = this.me, p = this.s.polls.find(x => x.id === pid);
    if (!p || isStaff(me) || me.building_id !== p.building_id || (p.audience === 'Leaseholders' && me.role !== 'leaseholder')) throw new Error('This poll is not open to you.');
    if (p.status !== 'Open' || p.closes_on < day(0)) throw new Error('This poll has closed.');
    if (!(choice >= 0 && choice < p.options.length)) throw new Error('Choose one of the answers.');
    const v = this.s.poll_votes.find(x => x.poll_id === pid && x.profile_id === me.id);
    if (v) Object.assign(v, { choice, voted_at: new Date().toISOString() }); else this.s.poll_votes.push({ poll_id: pid, profile_id: me.id, unit_id: me.unit_id ?? null, choice, voted_at: new Date().toISOString() });
    this.save('polls');
  },
  pollClose(pid) {
    seedRes18(this.s); const p = this.s.polls.find(x => x.id === pid); if (!p) throw new Error('Poll not found.'); this.mustEdit(p.building_id);
    if (p.status === 'Closed') return;
    Object.assign(p, { status: 'Closed', closed_at: new Date().toISOString() });
    for (const v of this.s.poll_votes.filter(x => x.poll_id === pid && this.s.people.some(y => y.id === x.profile_id)))
      this.s.notifications.unshift({ id: this.id('nt'), to_id: v.profile_id, body: `The poll "${p.question}" has closed. See the results on the notice board.`, urgent: false, task_id: null, link: `/buildings/${p.building_id}?tab=board`, created_at: new Date().toISOString(), read_at: null });
    this.save('polls'); this.save('notifications');
  },
};
