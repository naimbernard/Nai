// @ts-nocheck
/* V17: the demo side of the contractor job flow, with the same rules as the database (migration 0026). */
import { isStaff, vatText, LIMIT } from './models';

const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fd = (d) => new Date(String(d).length <= 10 ? d + 'T12:00:00Z' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const ft = (d) => new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0);

export const cx17 = {
  cxTell(po, msg, urgent = false, link = '/contractors') {
    const ids = new Set(this.s.people.filter(p => ['ceo', 'senior'].includes(p.role)).map(p => p.id)), b = this.s.buildings.find(x => x.id === po.building_id);
    if (po.raised_by) ids.add(po.raised_by); if (b?.lead_id) ids.add(b.lead_id);
    this.s.staff.filter(x => x.building_id === po.building_id).forEach(x => ids.add(x.profile_id)); ids.delete(this.me?.id);
    ids.forEach(id => { this.s.notifications.unshift({ id: this.id('nt'), to_id: id, body: msg, urgent, link, task_id: null, created_at: new Date().toISOString(), read_at: null }); });
  },
  cxTellCon(cid, msg, urgent = false) {
    this.s.people.filter(p => p.role === 'contractor' && p.contractor_id === cid).forEach(p => this.s.notifications.unshift({ id: this.id('nt'), to_id: p.id, body: msg, urgent, link: '/contractor', task_id: null, created_at: new Date().toISOString(), read_at: null }));
  },
  cxWho() { const c = this.s.contractors.find(x => x.id === this.me?.contractor_id); return `${this.me?.short_name ?? 'Contractor'}, ${c?.name ?? ''}`; },
  cxOpen(id) {
    const [c, p] = this.cxOrder(id);
    if (p.cx_status === 'Declined') throw new Error('You declined this job. JFM will send it to someone else.');
    return [c, p];
  },
  cxStep(p, status, note, pct) { p.cx_updates ??= []; p.cx_updates.push({ at: new Date().toISOString(), by: this.cxWho(), status, note: String(note ?? '').trim().slice(0, 500), pct }); },
  cxCommit(p, before) { if (p.cx_offer?.status === 'Waiting' && before.cx_status !== p.cx_status) p.cx_offer.status = 'Withdrawn'; this.log('purchase_orders', p, 'update', before, this.clone(p)); this.save('purchase_orders'); this.save('notifications'); return this.clone(p); },
  cxProgress(id, status, note, pct) {
    const [c, p] = this.cxOpen(id), before = this.clone(p);
    if (!['Accepted', 'Scheduled', 'On site', 'In progress', 'Waiting for parts'].includes(status)) throw new Error('Choose a status.');
    p.cx_status = status; p.cx_pct = Math.max(0, Math.min(99, +pct || 0)); this.cxStep(p, status, note, p.cx_pct);
    this.cxTell(p, `${c.name} ${status === 'Accepted' ? 'accepted' : 'updated'} works order ${p.ref}${status === 'Accepted' ? '' : ': ' + status}${note && note !== 'Job accepted' ? ' · ' + String(note).trim().slice(0, 80) : ''}`);
    return this.cxCommit(p, before);
  },
  cxOffer(id, f) {
    const [c, p] = this.cxOpen(id), before = this.clone(p), note = String(f.note ?? '').trim(), tot = lineTotal(f.lines) ?? Math.round(+f.amount * 100) / 100;
    if (!['New', 'Accepted', 'Scheduled'].includes(p.cx_status ?? 'New')) throw new Error('This job has started. Message JFM about the price instead.');
    if (!(tot > 0)) throw new Error('Enter your price.'); if (tot === +p.amount) throw new Error('That is the same as the order. Accept the job instead.'); if (note.length < 3) throw new Error('Add a comment saying why, so JFM can decide.');
    const again = p.cx_offer?.status === 'Waiting'; p.cx_offer = { amount: tot, lines: f.lines ?? [], note: note.slice(0, 500), at: new Date().toISOString(), by: this.cxWho(), was: +p.amount, status: 'Waiting' };
    this.cxStep(p, 'New price sent', `${gbp(tot)} + VAT instead of ${gbp(p.amount)}: ${note}`, p.cx_pct ?? 0);
    this.cxTell(p, `${c.name} ${again ? 'changed their price for' : 'sent back a price for'} works order ${p.ref}: ${gbp(tot)} + VAT instead of ${gbp(p.amount)}. "${note.slice(0, 120)}"`, false, `/buildings/${p.building_id}?tab=accounts&spot=${p.id}`);
    return this.cxCommit(p, before);
  },
  offerReply(id, ok, msg) {
    const p = (this.s.purchase_orders ?? []).find(x => x.id === id); if (!p) throw new Error('Works order not found.'); this.qStaff(p.building_id); const f = p.cx_offer, m = String(msg ?? '').trim(), before = this.clone(p), now = new Date().toISOString();
    if (p.status !== 'Issued' || f?.status !== 'Waiting') throw new Error('There is no price waiting for an answer on this order.');
    const b = this.s.buildings.find(x => x.id === p.building_id), c = this.s.contractors.find(x => x.id === p.contractor_id), me = this.me, step = (status, note) => (p.cx_updates ??= []).push({ at: now, by: `${me.short_name} (JFM)`, status, note });
    if (!ok) { if (m.length < 3) throw new Error('Say why, so the contractor knows.'); Object.assign(f, { status: 'Declined', reply: m, replied_at: now, replied_by: me.short_name }); p.cx_nudged_at = null; step('Price not agreed', m);
      this.cxTellCon(p.contractor_id, `JFM cannot agree ${gbp(f.amount)} for works order ${p.ref} at ${b?.name}: ${m.slice(0, 160)}. Accept it at ${gbp(p.amount)}, send another price, or decline.`, true); return this.cxCommit(p, before); }
    if (f.amount > p.amount && f.amount > LIMIT && !['ceo', 'senior', 'admin'].includes(me.role)) { f.asked_by = me.short_name;
      this.s.people.filter(x => ['ceo', 'senior'].includes(x.role)).forEach(x => this.s.notifications.unshift({ id: this.id('nt'), to_id: x.id, body: `${me.short_name} needs approval for a new price on works order ${p.ref}: ${c?.name} at ${b?.name}, ${gbp(f.amount)} + VAT instead of ${gbp(p.amount)}.`, urgent: false, link: `/buildings/${p.building_id}?tab=accounts&spot=${p.id}`, task_id: null, created_at: now, read_at: null })); this.cxCommit(p, before); return { waiting: true }; }
    p.lines = f.lines?.length ? f.lines : [{ d: p.lines?.length === 1 ? p.lines[0].d : p.scope.slice(0, 200), qty: 1, price: f.amount }]; p.amount = f.amount; if ((p.cx_status ?? 'New') === 'New') p.cx_status = 'Accepted'; p.decided_by = me.id; p.decided_at = now;
    Object.assign(f, { status: 'Agreed', reply: m || null, replied_at: now, replied_by: me.short_name }); step('Price agreed', `${gbp(f.amount)} + VAT${m ? '. ' + m : ''}`);
    this.cxTellCon(p.contractor_id, `Price agreed: works order ${p.ref} at ${b?.name} is now ${gbp(f.amount)} + VAT. Book the visit next.`); return this.cxCommit(p, before);
  },
  cxDecline(id, why) {
    const [c, p] = this.cxOpen(id), before = this.clone(p), w = String(why ?? '').trim();
    if (w.length < 3) throw new Error('Say why you cannot take this job.');
    if (!['New', 'Accepted', 'Scheduled'].includes(p.cx_status)) throw new Error('This job has started. Message JFM instead.');
    Object.assign(p, { cx_status: 'Declined', cx_declined: w.slice(0, 300), cx_declined_at: new Date().toISOString(), cx_visit: null }); this.cxStep(p, 'Declined', w, 0);
    this.cxTell(p, `${c.name} declined works order ${p.ref}: ${w.slice(0, 120)}. Send it to another contractor.`, true);
    return this.cxCommit(p, before);
  },
  cxBook(id, at, note) {
    const [c, p] = this.cxOpen(id), before = this.clone(p), t = Date.parse(at);
    if (!t || t < Date.now() - 300e3) throw new Error('Choose a date and time from now on.');
    if (t > Date.now() + 366 * 864e5) throw new Error('Choose a date within the next year.');
    p.cx_visit = new Date(t).toISOString(); p.cx_visit_note = String(note ?? '').trim().slice(0, 300) || null;
    if (['New', 'Accepted', 'Scheduled'].includes(p.cx_status)) p.cx_status = 'Scheduled';
    this.cxStep(p, 'Scheduled', `Visit booked for ${ft(p.cx_visit)}${p.cx_visit_note ? '. ' + p.cx_visit_note : ''}`, p.cx_pct ?? 0);
    this.cxTell(p, `${c.name} booked a visit for works order ${p.ref}: ${ft(p.cx_visit)}`);
    return this.cxCommit(p, before);
  },
  async cxAddFile(id, kind, file) {
    const [c, p] = this.cxOpen(id), before = this.clone(p);
    if (!['before', 'after', 'certificate', 'other'].includes(kind)) throw new Error('Choose what the file is.');
    if (!file) throw new Error('Choose a file.');
    if ((p.cx_photos ?? []).length >= 40) throw new Error('A job can have up to 40 files.');
    const data = file.size <= 700e3 ? await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = () => r(null); f.readAsDataURL(file); }) : null;
    p.cx_photos = [...(p.cx_photos ?? []), { kind, name: file.name.slice(0, 120), path: `${c.id}/jobs/${p.id}/${Date.now()}`, data, at: new Date().toISOString(), by: this.cxWho() }];
    return this.cxCommit(p, before);
  },
  cxDone(id, signed, note) {
    const [c, p] = this.cxOpen(id), before = this.clone(p), s = String(signed ?? '').trim();
    if (p.cx_status === 'New') throw new Error('Accept the job first.');
    if (!(p.cx_photos ?? []).some(x => x.kind === 'after')) throw new Error('Add at least one photo of the finished work.');
    if (s.length < 2) throw new Error('Say who signed the job off on site (for example the concierge), or your own name.');
    p.cx_status = 'Completed'; p.cx_pct = 100; p.cx_signoff = { name: s.slice(0, 80), note: String(note ?? '').trim().slice(0, 300) || null, at: new Date().toISOString(), by: this.cxWho() };
    this.cxStep(p, 'Completed', `Job done, signed off by ${s}${note ? '. ' + String(note).trim() : ''}`, 100);
    this.cxTell(p, `${c.name} finished works order ${p.ref}, signed off by ${s}. The invoice follows.`);
    return this.cxCommit(p, before);
  },
  cxInvoice17(id, f) {
    const [c, p] = this.cxOpen(id), no = String(f.inv_no ?? '').trim();
    if (no && this.s.invoices.some(v => v.contractor_id === c.id && String(v.inv_no ?? '').trim().toLowerCase() === no.toLowerCase())) throw new Error(`You have already sent an invoice numbered ${no}.`);
    const v = this.cxInvoiceOld(id, f), amt = +f.amount;
    if (amt > p.amount * 1.1) { const n = this.s.notifications.filter(x => x.body.includes(`invoice ${no}.`) && x.created_at >= v.created_at); n.forEach(x => { x.body = `${c.name} sent invoice ${no} for works order ${p.ref}, ${Math.round((amt / p.amount - 1) * 100)}% over the order. It is waiting in Invoice approvals.`; x.urgent = true; x.link = '/approvals'; }); this.save('notifications'); }
    return v;
  },
  async cxCompliance(ins, certs, files) {
    const rd = (f) => f.size <= 700e3 ? new Promise(r => { const x = new FileReader(); x.onload = () => r(x.result); x.onerror = () => r(null); x.readAsDataURL(f); }) : Promise.resolve(null);
    files = await Promise.all((files ?? []).map(async x => ({ kind: x.kind, name: x.file?.name ?? x.name, data: x.file ? await rd(x.file) : x.data ?? null })));
    const c = this.cxMe(), before = this.clone(c), d = { ...(c.details ?? {}) }, what = [];
    if (ins) { d.ins = { ...(d.ins ?? {}) }; for (const k of ['insurer', 'policy', 'pl_expiry', 'el_expiry']) if (ins[k]) d.ins[k] = String(ins[k]).trim(); for (const k of ['pl_cover', 'el_cover']) if (+ins[k]) d.ins[k] = +ins[k]; what.push('insurance'); }
    if (certs) { d.certs = certs.filter(x => String(x.name ?? '').trim()).map(x => ({ name: String(x.name).trim().slice(0, 80), number: String(x.number ?? '').trim().slice(0, 40), expiry: x.expiry || null })); what.push('certificates'); }
    if (files?.length) { d.docs = [...(d.docs ?? []), ...files.map(x => ({ kind: x.kind || 'Other', name: x.name, path: `${c.id}/docs/${Date.now()}`, data: x.data ?? null, at: new Date().toISOString(), by: this.cxWho() }))]; what.push('documents'); }
    d.self_updated_at = new Date().toISOString(); c.details = d; if (d.ins?.pl_expiry) c.insurance_expiry = d.ins.pl_expiry;
    this.s.people.filter(p => ['ceo', 'senior'].includes(p.role)).forEach(p => this.s.notifications.unshift({ id: this.id('nt'), to_id: p.id, body: `${c.name} updated their ${what.join(' and ')}.`, urgent: false, link: '/contractors', task_id: null, created_at: new Date().toISOString(), read_at: null }));
    this.log('contractors', c, 'update', before, this.clone(c), null); this.save('contractors'); this.save('notifications'); return this.clone(c);
  },
  cxReassign(id, cid) {
    if (!isStaff(this.me)) throw new Error('Only staff on this building can do this.');
    const p = (this.s.purchase_orders ?? []).find(x => x.id === id); if (!p) throw new Error('Works order not found.');
    if (p.status !== 'Issued') throw new Error('This works order is closed.');
    if (!['New', 'Declined', undefined, null].includes(p.cx_status)) throw new Error('The contractor has accepted this job. Message them first.');
    if (cid === p.contractor_id) throw new Error('Choose a different contractor.');
    const n = this.s.contractors.find(x => x.id === cid), o = this.s.contractors.find(x => x.id === p.contractor_id); if (!n) throw new Error('Contractor not found.');
    if (n.insurance_expiry && n.insurance_expiry < day(0)) throw new Error(`${n.name}'s insurance expired on ${fd(n.insurance_expiry)}. Update it before sending them work.`);
    const before = this.clone(p);
    Object.assign(p, { contractor_id: cid, cx_sent: null, cx_status: null, cx_pct: null, cx_declined: null, cx_declined_at: null, cx_visit: null, cx_visit_note: null, cx_photos: [], cx_signoff: null, cx_nudged_at: null, cx_offer: null });
    p.cx_updates = [...(p.cx_updates ?? []), { at: new Date().toISOString(), by: `${this.me.short_name} (JFM)`, status: 'Reassigned', note: `Sent to ${n.name} instead of ${o?.name ?? 'the first contractor'}` }];
    this.log('purchase_orders', p, 'update', before, this.clone(p)); this.save('purchase_orders'); this.save('notifications'); return this.clone(p);
  },
  cxChecks() {
    let n = 0; const now = Date.now();
    for (const p of this.s.purchase_orders ?? []) if (p.status === 'Issued' && p.cx_status === 'New' && p.cx_offer?.status !== 'Waiting' && p.cx_sent && Date.parse(p.cx_sent) < now - 24 * 36e5 && !p.cx_nudged_at) {
      const b = this.s.buildings.find(x => x.id === p.building_id), c = this.s.contractors.find(x => x.id === p.contractor_id);
      this.cxTellCon(p.contractor_id, `Reminder: works order ${p.ref} at ${b?.name ?? 'a building'} is waiting for you to accept or decline.`, true);
      this.cxTell(p, `${c?.name ?? 'The contractor'} has not accepted works order ${p.ref} after 24 hours. Chase them or send it to someone else.`); p.cx_nudged_at = new Date().toISOString(); n++;
    }
    for (const c of this.s.contractors) {
      const w = { ...(c.details?.warned ?? {}) }, items = [['Public liability insurance', c.details?.ins?.pl_expiry ?? c.insurance_expiry], ['Employers liability insurance', c.details?.ins?.el_expiry],
        ...(c.details?.certs ?? []).map(x => [x.name, x.expiry]), ...(c.workers ?? []).map(x => ['Site card for ' + x.name, x.card_expiry])];
      for (const [what, d] of items) {
        if (!d || d > day(30)) continue; const st = d < day(0) ? 'expired' : 'soon', k = `${what}|${d}`; if (w[k] === st) continue;
        this.cxTellCon(c.id, st === 'expired' ? `${what} expired on ${fd(d)}. Upload the new one in your account: JFM cannot send you work until it is in date.` : `${what} expires on ${fd(d)}. Upload the renewal in your account before then.`, st === 'expired');
        this.s.people.filter(p => ['ceo', 'senior'].includes(p.role)).forEach(p => this.s.notifications.unshift({ id: this.id('nt'), to_id: p.id, body: `${c.name}: ${what} ${st === 'expired' ? 'expired on' : 'expires on'} ${fd(d)}.`, urgent: false, link: '/contractors', task_id: null, created_at: new Date().toISOString(), read_at: null }));
        w[k] = st; n++;
      }
      c.details = { ...(c.details ?? {}), warned: w };
    }
    if (n) { this.save('notifications'); this.save('contractors'); }
    return n;
  },
  cxInvoiceNews(v) {
    if (!v?.from_contractor || !v.contractor_id) return;
    const msg = v.status === 'Approved' ? `Invoice ${v.inv_no} for ${gbp(v.amount)} ${vatText(v)} was approved. Payment follows.`
      : v.status === 'Rejected' ? `Invoice ${v.inv_no} was not approved: ${v.reason ?? 'no reason given'}. Message JFM if you have questions.`
      : v.status === 'Paid' ? `Invoice ${v.inv_no} for ${gbp(v.amount)} ${vatText(v)} was paid${v.paid_on ? ' on ' + fd(v.paid_on) : ''}.` : `Invoice ${v.inv_no} is now: ${v.status}.`;
    this.cxTellCon(v.contractor_id, msg, v.status === 'Rejected');
  },
  cxFileData(path) {
    for (const p of this.s.purchase_orders ?? []) for (const f of p.cx_photos ?? []) if (f.path === path) return f.data ?? null;
    for (const c of this.s.contractors) for (const f of c.details?.docs ?? []) if (f.path === path) return f.data ?? null;
    for (const q of this.s.quotes ?? []) if (q.file_path === path) return q.file_data ?? null;
    return null;
  },
  cxPortal17() {
    const r = this.cxPortalOld(), ids = new Set(r.orders.map(o => o.id));
    r.orders = r.orders.map(o => {
      const b = this.s.buildings.find(x => x.id === o.building_id), by = this.s.people.find(x => x.id === (o.decided_by ?? o.raised_by));
      const open = o.status === 'Issued' && o.cx_status !== 'Declined', s = b?.site ?? {};
      return { ...o, cx_photos: (o.cx_photos ?? []).map(f => ({ ...f, data: undefined })), b_site: open ? Object.fromEntries(['access', 'parking', 'contacts', 'notes'].filter(k => s[k]).map(k => [k, s[k]])) : null,
        issued_by: by ? { name: by.full_name, phone: by.phone ?? null, email: by.email ?? null } : null };
    });
    r.invoices = (this.s.invoices ?? []).filter(v => v.contractor_id === r.c.id && v.from_contractor).map(v => ({ id: v.id, po_id: v.po_id, inv_no: v.inv_no, amount: v.amount, date: v.date, status: v.status, reason: v.reason, decided_at: v.decided_at, paid_on: v.paid_on, file_name: v.file_name, created_at: v.created_at }));
    r.c = { ...r.c, details: { ...(r.c.details ?? {}), warned: undefined, docs: (r.c.details?.docs ?? []).map(f => ({ ...f, data: undefined })) } };
    r.notes = (this.s.notifications ?? []).filter(n => n.to_id === this.me.id).slice(0, 40);
    r.alerts = !!this.me?.prefs?.phoneAlerts;
    void ids; return this.clone(r);
  },
};

/* V17.1: quote requests, with the same rules as migration 0027. */
const lineTotal = (lines) => { if (!lines?.length) return null; if (lines.some(l => !String(l.d ?? '').trim() || !(+l.qty > 0) || !(+l.price >= 0))) throw new Error('Every line needs a description, a quantity above 0 and a price.'); return Math.round(lines.reduce((n, l) => n + +l.qty * +l.price, 0) * 100) / 100; };
export const quotes17 = {
  qStaff(b) { if (!isStaff(this.me) || this.me.role === 'contractor') throw new Error('Only staff on this building can do this.'); const bl = this.s.buildings.find(x => x.id === b); if (!bl || !this.seesBuilding(bl)) throw new Error('Only staff on this building can do this.'); return bl; },
  qInvite(r, cid) {
    const c = this.s.contractors.find(x => x.id === cid); if (!c) throw new Error('Contractor not found.');
    if (c.insurance_expiry && c.insurance_expiry < day(0)) throw new Error(`${c.name}'s insurance expired on ${fd(c.insurance_expiry)}. Choose another contractor or update it first.`);
    this.s.quotes ??= []; if (this.s.quotes.some(q => q.request_id === r.id && q.contractor_id === cid)) return false;
    this.s.quotes.push({ id: this.id('qt'), request_id: r.id, contractor_id: cid, status: 'Invited', amount: null, lines: [], note: null, valid_until: null, start_by: null, file_name: null, file_path: null, file_data: null, reason: null, invited_at: new Date().toISOString(), submitted_at: null, decided_at: null });
    const b = this.s.buildings.find(x => x.id === r.building_id); this.cxTellCon(cid, `Quote request ${r.ref} at ${b?.name}: ${r.title}. Quotes due by ${fd(r.due_by)}.`); return true;
  },
  quoteRequest(b, f) {
    const bl = this.qStaff(b);
    if (String(f.title ?? '').trim().length < 3) throw new Error('Give the job a short title.');
    if (String(f.scope ?? '').trim().length < 3) throw new Error('Describe the work to be quoted.');
    if (!f.due_by || f.due_by < day(0)) throw new Error('Choose the date quotes are due, today or later.');
    if (f.needed_by && f.needed_by < f.due_by) throw new Error('The job cannot be needed before the quotes are due.');
    if (!f.contractors?.length) throw new Error('Choose at least one contractor to ask.');
    this.s.quote_requests ??= []; this.s.quote_no = (this.s.quote_no ?? 1000) + 1;
    const r = { id: this.id('qr'), building_id: b, ref: 'Q' + this.s.quote_no, title: f.title.trim(), scope: f.scope.trim(), heading: f.heading || 'Repairs and maintenance', schedule: f.schedule || null, task_id: f.task_id ?? null, needed_by: f.needed_by || null, due_by: f.due_by, status: 'Open', reason: null, po_id: null, created_by: this.me.id, created_at: new Date().toISOString(), closed_at: null };
    for (const c of f.contractors) { const x = this.s.contractors.find(y => y.id === c); if (!x) throw new Error('Contractor not found.'); if (x.insurance_expiry && x.insurance_expiry < day(0)) throw new Error(`${x.name}'s insurance expired on ${fd(x.insurance_expiry)}. Choose another contractor or update it first.`); }
    this.s.quote_requests.unshift(r); f.contractors.forEach(c => this.qInvite(r, c));
    this.log('quote_requests', { id: r.id, building_id: b }, 'insert', null, { summary: `Asked ${f.contractors.length} contractor${f.contractors.length === 1 ? '' : 's'} to quote for ${r.title} (${r.ref}), due ${fd(r.due_by)}` }, b);
    this.save('quote_requests'); this.save('quotes'); this.save('notifications'); void bl; return this.clone(r);
  },
  quoteInviteMore(req, cons) { const r = (this.s.quote_requests ?? []).find(x => x.id === req); if (!r) throw new Error('Quote request not found.'); this.qStaff(r.building_id); if (r.status !== 'Open') throw new Error('This quote request is closed.'); const n = (cons ?? []).filter(c => this.qInvite(r, c)).length; this.save('quotes'); this.save('notifications'); return n; },
  quoteList(b) {
    if (!isStaff(this.me) || this.me.role === 'contractor') return [];
    return this.clone((this.s.quote_requests ?? []).filter(r => r.building_id === b).map(r => ({ ...r, by: this.s.people.find(p => p.id === r.created_by)?.short_name ?? null, po_ref: (this.s.purchase_orders ?? []).find(p => p.id === r.po_id)?.ref ?? null,
      old: (k => k && { service: k.service, who: this.s.contractors.find(c => c.id === k.contractor_id)?.name, contractor_id: k.contractor_id, end_date: k.end_date, annual_value: k.annual_value, notice_days: k.notice_days })((this.s.contracts ?? []).find(k => k.id === r.contract_id)) ?? null, chosen_by_name: this.s.people.find(p => p.id === r.chosen_by)?.short_name ?? null,
      quotes: (this.s.quotes ?? []).filter(q => q.request_id === r.id).map(q => { const c = this.s.contractors.find(x => x.id === q.contractor_id); return { ...q, file_data: undefined, contractor: c?.name, trade: c?.trade, insurance_expiry: c?.insurance_expiry }; })
        .sort((a, z) => (a.amount ?? 1e12) - (z.amount ?? 1e12) || String(a.contractor).localeCompare(String(z.contractor))) })));
  },
  quoteAccept(qid) {
    const q = (this.s.quotes ?? []).find(x => x.id === qid); if (!q) throw new Error('Quote not found.');
    const r = this.s.quote_requests.find(x => x.id === q.request_id); this.qStaff(r.building_id);
    if (r.status !== 'Open') throw new Error('This quote request is closed.');
    if (q.status !== 'Submitted') throw new Error('Only a quote that has been sent can be accepted.');
    if (q.valid_until && q.valid_until < day(0)) throw new Error(`This quote expired on ${fd(q.valid_until)}. Ask the contractor to send it again.`);
    const c = this.s.contractors.find(x => x.id === q.contractor_id), b = this.s.buildings.find(x => x.id === r.building_id), limit = 5000, now = new Date().toISOString();
    this.s.purchase_orders ??= []; this.s.po_no = Math.max(this.s.po_no ?? 23600, ...this.s.purchase_orders.map(p => +p.ref || 0)) + 1;
    const lines = q.lines?.length ? q.lines : [{ d: r.title, qty: 1, price: q.amount }], issued = q.amount <= limit;
    const p = { id: this.id('po'), building_id: r.building_id, ref: String(this.s.po_no), lines, quote_ref: r.ref, invoice_to: this.s.clients?.find(x => x.id === b?.client_id)?.name ?? b?.name ?? null, task_id: r.task_id, contractor_id: q.contractor_id, scope: `${r.title}: ${r.scope}`.slice(0, 500), schedule: r.schedule, heading: r.heading, amount: q.amount, needed_by: r.needed_by,
      status: issued ? 'Issued' : 'Awaiting approval', raised_by: this.me.id, decided_by: issued ? this.me.id : null, decided_at: issued ? now : null, reason: null, created_at: now, cx_sent: issued ? now : null, cx_status: issued ? 'New' : null, cx_pct: null, cx_updates: issued ? [{ at: now, by: 'JFM', status: 'New', note: `Works order issued to you from your quote ${r.ref}` }] : [], cx_photos: [] };
    /* V19.5: every accepted quote has a work, which moves on as when a works order is raised by hand. */
    let t = r.task_id ? this.s.tasks.find(x => x.id === r.task_id) : null, made = false;
    if (!t) { t = { id: this.id('t'), org_id: b.org_id, building_id: r.building_id, ref: null, title: r.title.slice(0, 200), category: 'Maintenance', priority: 'Medium', stage: 0, due: r.needed_by, visibility: 'Internal', owner_id: this.me.id, description: null, internal_note: `From quote request ${r.ref}: ${r.scope}`.slice(0, 500), repeat: null, created_by: this.me.id, created_at: now, updated_at: now, updated_by: this.me.id };
      this.s.tasks.unshift(t); r.task_id = t.id; p.task_id = t.id; made = true; }
    if (t.stage < 4) { t.stage = Math.max(t.stage, issued ? 3 : 2); t.updated_at = now; }
    this.s.task_notes ??= []; this.s.task_notes.push({ id: this.id('tn'), task_id: t.id, author_id: this.me.id, body: `Quote ${r.ref} accepted: ${c?.name}, ${gbp(q.amount)} + VAT. Works order ${p.ref} ${issued ? 'issued' : 'waiting for approval'}.`.slice(0, 140), created_at: now });
    this.s.purchase_orders.push(p);
    q.status = 'Accepted'; q.decided_at = now;
    for (const y of this.s.quotes.filter(x => x.request_id === r.id && x.id !== qid && ['Invited', 'Submitted'].includes(x.status))) { y.status = 'Not chosen'; y.decided_at = now; this.cxTellCon(y.contractor_id, `Thank you for quoting for ${r.title} at ${b.name} (${r.ref}). JFM chose another quote this time.`); }
    Object.assign(r, { status: 'Awarded', po_id: p.id, closed_at: now });
    this.cxTellCon(q.contractor_id, issued ? `New works order ${p.ref} at ${b.name}: ${r.title}. ${gbp(p.amount)} + VAT. Your quote ${r.ref} was accepted.` : `Your quote for ${r.title} (${r.ref}) was chosen. The works order follows once it is approved.`);
    this.log('quote_requests', { id: r.id, building_id: r.building_id }, 'update', null, { summary: `Accepted ${c?.name}'s quote for ${r.title} (${r.ref}), ${gbp(q.amount)} + VAT: works order ${p.ref} ${p.status.toLowerCase()}` }, r.building_id);
    this.save('purchase_orders'); this.save('tasks'); this.save('quotes'); this.save('quote_requests'); this.save('notifications'); return this.clone({ po: p, request: r.id, task: t.id, made_work: made });
  },
  quoteCancel(req, why) {
    const r = (this.s.quote_requests ?? []).find(x => x.id === req); if (!r) throw new Error('Quote request not found.'); this.qStaff(r.building_id);
    if (r.status !== 'Open') throw new Error('This quote request is closed.');
    if (String(why ?? '').trim().length < 3) throw new Error('Say why the request is cancelled.');
    const b = this.s.buildings.find(x => x.id === r.building_id); Object.assign(r, { status: 'Cancelled', reason: why.trim(), closed_at: new Date().toISOString() });
    for (const y of this.s.quotes.filter(x => x.request_id === req && ['Invited', 'Submitted'].includes(x.status))) { y.status = 'Not chosen'; y.reason = 'Request cancelled'; this.cxTellCon(y.contractor_id, `Quote request ${r.ref} at ${b.name} (${r.title}) was cancelled: ${why.trim().slice(0, 100)}`); }
    this.save('quote_requests'); this.save('quotes'); this.save('notifications');
  },
  cxQuotes() {
    const c = this.cxMe();
    return this.clone((this.s.quotes ?? []).filter(q => q.contractor_id === c.id).map(q => { const r = this.s.quote_requests.find(x => x.id === q.request_id), b = this.s.buildings.find(x => x.id === r.building_id);
      return { ...q, file_data: undefined, ref: r.ref, title: r.title, scope: r.scope, due_by: r.due_by, needed_by: r.needed_by, req_status: r.status, kind: r.kind ?? 'Job', terms: r.terms ?? null, b_name: b?.name, b_addr: b?.site?.address ?? b?.address ?? '', by: this.s.people.find(p => p.id === r.created_by)?.full_name }; })
      .sort((a, z) => String(z.invited_at).localeCompare(String(a.invited_at))));
  },
  async cxQuoteSubmit(qid, f) {
    const c = this.cxMe(), q = (this.s.quotes ?? []).find(x => x.id === qid && x.contractor_id === c.id); if (!q) throw new Error('Quote request not found.');
    const r = this.s.quote_requests.find(x => x.id === q.request_id);
    if (r.status !== 'Open') throw new Error('This quote request is closed.');
    if (!['Invited', 'Submitted', 'Declined'].includes(q.status)) throw new Error('JFM has already decided on this quote.');
    const tot = lineTotal(f.lines) ?? Math.round(+f.amount * 100) / 100; if (!(tot > 0)) throw new Error('Enter your price.');
    if (f.valid_until && f.valid_until < day(0)) throw new Error('The quote cannot already have expired.');
    const again = q.status === 'Submitted';
    const data = f.file && f.file.size <= 700e3 ? await new Promise(res => { const x = new FileReader(); x.onload = () => res(x.result); x.onerror = () => res(null); x.readAsDataURL(f.file); }) : null;
    Object.assign(q, { status: 'Submitted', amount: tot, lines: f.lines ?? [], note: String(f.note ?? '').trim() || null, valid_until: f.valid_until || null, start_by: f.start_by || null, duration: String(f.takes ?? '').trim().slice(0, 60) || null, reason: null, submitted_at: new Date().toISOString() });
    if (f.file) Object.assign(q, { file_name: f.file.name, file_path: `${c.id}/quotes/${Date.now()}`, file_data: data });
    this.cxTell({ building_id: r.building_id, raised_by: r.created_by }, `${c.name} ${again ? 'sent an updated' : 'sent a'} quote for ${r.title} (${r.ref}): ${gbp(tot)} + VAT${r.kind === 'Contract' ? ' a year' : ''}${f.start_by ? ', can start ' + fd(f.start_by) : ''}${String(f.takes ?? '').trim() ? ', takes ' + String(f.takes).trim() : ''}${String(f.note ?? '').trim() ? '. "' + String(f.note).trim().slice(0, 120) + '"' : ''}`, false, `/buildings/${r.building_id}`);
    this.save('quotes'); this.save('notifications'); return this.clone({ ...q, file_data: undefined });
  },
  cxQuoteVisit(qid, at, note) {
    const c = this.cxMe(), q = (this.s.quotes ?? []).find(x => x.id === qid && x.contractor_id === c.id); if (!q) throw new Error('Quote request not found.');
    const r = this.s.quote_requests.find(x => x.id === q.request_id);
    if (r.status !== 'Open' || !['Invited', 'Submitted'].includes(q.status)) throw new Error('This quote request is closed.');
    const t = new Date(at); if (!at || isNaN(+t) || +t < Date.now()) throw new Error('Choose a date and time in the future.');
    if (+t > Date.now() + 120 * 864e5) throw new Error('Choose a visit within the next 4 months.');
    Object.assign(q, { visit_at: t.toISOString(), visit_note: String(note ?? '').trim().slice(0, 500) || null, visit_ok: false });
    const when = t.toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    this.cxTell({ building_id: r.building_id, raised_by: r.created_by }, `${c.name} needs to see ${r.title} (${r.ref}) before quoting. Proposed visit: ${when}${q.visit_note ? '. ' + q.visit_note : ''}`, false, `/buildings/${r.building_id}?tab=quotes`);
    this.save('quotes'); this.save('notifications'); return this.clone({ ...q, file_data: undefined });
  },
  quoteVisitReply(qid, ok, msg) {
    const q = (this.s.quotes ?? []).find(x => x.id === qid); if (!q) throw new Error('Quote not found.');
    const r = this.s.quote_requests.find(x => x.id === q.request_id); this.qStaff(r.building_id);
    if (!q.visit_at) throw new Error('No visit has been proposed.');
    const bn = this.s.buildings.find(x => x.id === r.building_id)?.name, when = new Date(q.visit_at).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    if (ok) { q.visit_ok = true; this.cxTellCon(q.contractor_id, `Visit confirmed: ${bn}, ${when}, for ${r.title} (${r.ref})${String(msg ?? '').trim() ? '. ' + msg.trim() : ''}`); }
    else { if (String(msg ?? '').trim().length < 3) throw new Error('Say what time would suit instead.'); Object.assign(q, { visit_at: null, visit_ok: false }); this.cxTellCon(q.contractor_id, `Please propose another visit time for ${r.title} at ${bn} (${r.ref}): ${msg.trim().slice(0, 200)}`); }
    this.save('quotes'); this.save('notifications');
  },
  cxQuoteDecline(qid, why) {
    const c = this.cxMe(), q = (this.s.quotes ?? []).find(x => x.id === qid && x.contractor_id === c.id); if (!q) throw new Error('Quote request not found.');
    const r = this.s.quote_requests.find(x => x.id === q.request_id);
    if (r.status !== 'Open' || !['Invited', 'Submitted'].includes(q.status)) throw new Error('This quote request is closed.');
    if (String(why ?? '').trim().length < 3) throw new Error('Say why you cannot quote.');
    Object.assign(q, { status: 'Declined', reason: why.trim(), decided_at: new Date().toISOString() });
    this.cxTell({ building_id: r.building_id, raised_by: r.created_by }, `${c.name} will not quote for ${r.title} (${r.ref}): ${why.trim().slice(0, 100)}`, false, `/buildings/${r.building_id}`);
    this.save('quotes'); this.save('notifications'); return this.clone({ ...q, file_data: undefined });
  },
  quoteFileData(path) { for (const q of this.s.quotes ?? []) if (q.file_path === path) return q.file_data ?? null; return null; },
};
