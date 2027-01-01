// @ts-nocheck
/** V23.4: quotes for contracts in the demo, with the same rules as migration 0051. */
import { isStaff, LIMIT } from './models';
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), now = () => new Date().toISOString();
const gbp = n => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0), fd = d => new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const addMonths = (d, m) => { const x = new Date(d + 'T12:00:00Z'), k = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + m); x.setUTCDate(Math.min(k, new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate())); return x.toISOString().slice(0, 10); };
const back = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10), max = (...a) => a.sort().pop(), min = (...a) => a.sort()[0];
export const cquotes = {
  contractQuote(b, f) {
    this.qStaff(b); const K = f.contract_id ? this.s.contracts.find(x => x.id === f.contract_id && x.building_id === b) : null, A = f.ask_id ? (this.s.quote_asks ?? []).find(x => x.id === f.ask_id) : null;
    if (f.contract_id && !K) throw new Error('Contract not found.'); if (K && (K.ended_on || K.replaced_by)) throw new Error('That contract has already ended or been replaced.');
    if (K && (this.s.quote_requests ?? []).some(r => r.contract_id === K.id && r.status === 'Open')) throw new Error('Quotes are already being collected for that contract.');
    if (f.ask_id && A?.status !== 'Waiting') throw new Error('That request has already been answered.'); if (f.start < f.due_by) throw new Error('The contract cannot start before the quotes are due.');
    const cons = [...new Set([...(f.contractors ?? []), ...(A ? [A.contractor_id] : [])])];
    const r0 = this.quoteRequest(b, { title: f.service, scope: f.scope, heading: f.heading, needed_by: f.start, due_by: f.due_by, contractors: cons });
    const done = x => { const r = this.s.quote_requests.find(y => y.id === x.id); Object.assign(r, { kind: 'Contract', contract_id: K?.id ?? null, terms: { start: f.start, months: +f.months, visits: f.visits || null, renewal: f.renewal, notice_days: +f.notice_days } });
      if (A) { Object.assign(A, { status: 'Asked', request_id: r.id, decided_by: this.me.id, decided_at: now() }); if (A.price) Object.assign(this.s.quotes.find(q => q.request_id === r.id && q.contractor_id === A.contractor_id), { status: 'Submitted', amount: A.price, note: A.note, start_by: f.start, submitted_at: now() }); }
      this.save('quote_requests'); this.save('quotes'); this.save('quote_asks'); return this.clone(r); };
    return r0?.then ? r0.then(done) : done(r0);
  },
  contractQuoteAccept(qid) {
    const q = this.s.quotes.find(x => x.id === qid), r = this.s.quote_requests.find(x => x.id === q.request_id), b = this.qStaff(r.building_id), c = this.s.contractors.find(x => x.id === q.contractor_id), me = this.me;
    if (r.status !== 'Open') throw new Error('This quote request is closed.'); if (q.status !== 'Submitted') throw new Error('Only a quote that has been sent can be accepted.'); if (q.valid_until && q.valid_until < day(0)) throw new Error(`This quote expired on ${fd(q.valid_until)}. Ask the contractor to send it again.`);
    const tell = (to, body, link) => this.s.notifications.unshift({ id: this.id('nt'), to_id: to, body, urgent: false, link, task_id: null, created_at: now(), read_at: null });
    if (q.amount > LIMIT && !['ceo', 'senior', 'admin'].includes(me.role)) {
      r.chosen_quote = q.id; r.chosen_by = me.id; this.s.people.filter(p => ['ceo', 'senior'].includes(p.role)).forEach(p => tell(p.id, `${me.short_name} recommends ${c.name} for the ${r.title} contract at ${b.name} (${r.ref}): ${gbp(q.amount)} + VAT a year. It needs your approval.`, `/buildings/${b.id}?tab=quotes&spot=${r.id}`));
      this.save('quote_requests'); this.save('notifications'); return { waiting: true, request: r.id };
    }
    if (c.insurance_expiry && c.insurance_expiry < day(0)) throw new Error(`${c.name}'s insurance expired on ${fd(c.insurance_expiry)}. Update it before accepting.`);
    const st = max(r.terms.start, day(0)), en = back(addMonths(st, r.terms.months), 1), old = r.contract_id ? this.s.contracts.find(x => x.id === r.contract_id) : null; let task = null;
    const k = { id: this.id('ct'), org_id: b.org_id, building_id: b.id, contractor_id: c.id, service: r.title, ref: null, heading: r.heading, start_date: st, end_date: en, renewal: r.terms.renewal, notice_days: r.terms.notice_days, annual_value: q.amount, contact_name: c.details?.contact ?? null, contact_phone: c.phone ?? null, contact_email: c.email ?? null,
      notes: `From quote ${r.ref}${r.terms.visits ? '. ' + r.terms.visits : ''}. ${r.scope}`.slice(0, 500), ended_on: null, ended_reason: null, created_by: me.id, created_at: now() };
    this.s.contracts.push(k);
    if (old && !old.ended_on) {
      old.replaced_by = k.id; if (st <= day(0)) Object.assign(old, { ended_on: day(0), ended_reason: `${old.contractor_id === c.id ? 'Renewed' : 'Replaced'} from quote ${r.ref}` }); else if (!old.end_date || old.end_date >= st) old.end_date = max(old.start_date, back(st, 1));
      this.s.compliance.filter(x => x.contract_id === old.id).forEach(x => x.contract_id = k.id);
      if (old.contractor_id !== c.id) { const due = max(day(2), back(min(old.end_date ?? back(st, 1), back(st, 1)), old.notice_days)); task = { id: this.id('t'), org_id: b.org_id, building_id: b.id, ref: null, title: `Give notice to ${this.s.contractors.find(x => x.id === old.contractor_id)?.name}: ${old.service}`.slice(0, 200), category: 'Finance', priority: 'High', stage: 0, due, visibility: 'Internal', owner_id: r.created_by ?? me.id, description: null, internal_note: `${c.name} takes over on ${fd(st)} (quote ${r.ref}). The old contract asks for ${old.notice_days} days notice.`, repeat: null, created_by: me.id, created_at: now(), updated_at: now(), updated_by: me.id }; this.s.tasks.unshift(task); }
    }
    q.status = 'Accepted'; q.decided_at = now();
    for (const y of this.s.quotes.filter(x => x.request_id === r.id && x.id !== qid && ['Invited', 'Submitted'].includes(x.status))) { y.status = 'Not chosen'; y.decided_at = now(); this.cxTellCon(y.contractor_id, `Thank you for quoting for ${r.title} at ${b.name} (${r.ref}). JFM chose another quote this time.`); }
    Object.assign(r, { status: 'Awarded', new_contract_id: k.id, closed_at: now() });
    this.cxTellCon(c.id, `You have the ${r.title} contract at ${b.name} (${r.ref}): ${gbp(q.amount)} + VAT a year, from ${fd(st)} to ${fd(en)}.`);
    if (r.chosen_by && r.chosen_by !== me.id) tell(r.chosen_by, `${me.short_name} approved ${c.name} for the ${r.title} contract at ${b.name} (${r.ref}).`, `/buildings/${b.id}?tab=contracts&spot=${k.id}`);
    this.log('quote_requests', { id: r.id, building_id: b.id }, 'update', null, { summary: `Accepted ${c.name}'s quote for the ${r.title} contract (${r.ref}), ${gbp(q.amount)} + VAT a year, from ${fd(st)}` }, b.id);
    ['contracts', 'compliance', 'tasks', 'quotes', 'quote_requests', 'notifications'].forEach(t => this.save(t)); return this.clone({ contract: k, request: r.id, notice_task: task?.id ?? null });
  },
  cxContracts() {
    const c = this.cxMe(), bn = id => this.s.buildings.find(b => b.id === id)?.name ?? '', B = new Set([...this.s.contracts.filter(k => k.contractor_id === c.id).map(k => k.building_id), ...(this.s.purchase_orders ?? []).filter(p => p.contractor_id === c.id && ['Issued', 'Invoiced'].includes(p.status)).map(p => p.building_id), ...(this.s.quotes ?? []).filter(q => q.contractor_id === c.id).map(q => this.s.quote_requests.find(r => r.id === q.request_id)?.building_id)]);
    return this.clone({ contracts: this.s.contracts.filter(k => k.contractor_id === c.id).map(({ id, building_id, service, ref, start_date, end_date, renewal, notice_days, annual_value, ended_on }) => ({ id, building_id, b_name: bn(building_id), service, ref, start_date, end_date, renewal, notice_days, annual_value, ended_on })).sort((a, z) => String(a.end_date ?? '9').localeCompare(String(z.end_date ?? '9'))),
      buildings: this.s.buildings.filter(b => B.has(b.id)).map(b => ({ id: b.id, name: b.name })).sort((a, z) => a.name.localeCompare(z.name)), asks: (this.s.quote_asks ?? []).filter(a => a.contractor_id === c.id).map(a => ({ ...a, b_name: bn(a.building_id), ref: this.s.quote_requests?.find(r => r.id === a.request_id)?.ref ?? null })) });
  },
  cxQuoteAsk(f) {
    const c = this.cxMe(), k = f.contract_id ? this.s.contracts.find(x => x.id === f.contract_id && x.contractor_id === c.id) : null; this.s.quote_asks ??= [];
    if (f.contract_id) { if (!k || k.ended_on || k.replaced_by) throw new Error('That contract has ended or has already been renewed.'); if (!(f.price > 0)) throw new Error('Enter your price a year.'); if ((this.s.quote_requests ?? []).some(r => r.contract_id === k.id && r.status === 'Open')) throw new Error('JFM is already asking for prices for this contract. If you were asked, it is on your Quotes tab.'); }
    const b = this.s.buildings.find(x => x.id === (k?.building_id ?? f.building_id)), sv = String(k?.service ?? f.service ?? '').trim().slice(0, 120); if (!b || (!k && !cquotes.cxContracts.call(this).buildings.some(x => x.id === b.id))) throw new Error('Choose one of the buildings you work at.'); if (sv.length < 3) throw new Error('Say which service you would like to quote for.');
    if (this.s.quote_asks.some(a => a.contractor_id === c.id && a.building_id === b.id && a.service.toLowerCase() === sv.toLowerCase() && a.status === 'Waiting')) throw new Error('You have already asked about this. JFM will answer you here.');
    const a = { id: this.id('qa'), org_id: b.org_id, building_id: b.id, contractor_id: c.id, service: sv, note: String(f.note ?? '').trim() || null, contract_id: k?.id ?? null, price: k ? f.price : null, status: 'Waiting', reason: null, request_id: null, created_by: this.me.id, created_at: now(), decided_by: null, decided_at: null };
    this.s.quote_asks.unshift(a); this.cxTell({ building_id: b.id, raised_by: null }, k ? `${c.name} offers to renew the ${sv} contract at ${b.name} for ${gbp(a.price)} + VAT a year.` : `${c.name} would like to quote for ${sv} at ${b.name}.`, false, `/buildings/${b.id}?tab=quotes&spot=${a.id}`);
    this.save('quote_asks'); this.save('notifications'); return this.clone(a);
  },
  quoteAsks(b) { if (!isStaff(this.me) || this.me.role === 'contractor') return []; return this.clone((this.s.quote_asks ?? []).filter(a => a.building_id === b && a.status === 'Waiting').map(a => { const c = this.s.contractors.find(x => x.id === a.contractor_id), k = this.s.contracts.find(x => x.id === a.contract_id); return { ...a, contractor: c?.name, trade: c?.trade, insurance_expiry: c?.insurance_expiry, now_value: k?.annual_value ?? null, end_date: k?.end_date ?? null }; })); },
  quoteAskDecline(id, why) {
    const a = (this.s.quote_asks ?? []).find(x => x.id === id); if (!a) throw new Error('Request not found.'); const b = this.qStaff(a.building_id); if (a.status !== 'Waiting') throw new Error('That request has already been answered.'); if (String(why ?? '').trim().length < 3) throw new Error('Say why, so the contractor knows.');
    Object.assign(a, { status: 'Declined', reason: why.trim(), decided_by: this.me.id, decided_at: now() }); this.cxTellCon(a.contractor_id, `JFM is not asking for quotes for ${a.service} at ${b.name} just now: ${why.trim().slice(0, 200)}`); this.save('quote_asks'); this.save('notifications');
  },
};
