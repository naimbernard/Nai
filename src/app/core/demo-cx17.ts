// @ts-nocheck
/* V17: the demo side of the contractor job flow, with the same rules as the database (migration 0026). */
import { isStaff } from './models';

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
  cxCommit(p, before) { this.log('purchase_orders', p, 'update', before, this.clone(p)); this.save('purchase_orders'); this.save('notifications'); return this.clone(p); },
  cxProgress(id, status, note, pct) {
    const [c, p] = this.cxOpen(id), before = this.clone(p);
    if (!['Accepted', 'Scheduled', 'On site', 'In progress', 'Waiting for parts'].includes(status)) throw new Error('Choose a status.');
    p.cx_status = status; p.cx_pct = Math.max(0, Math.min(99, +pct || 0)); this.cxStep(p, status, note, p.cx_pct);
    this.cxTell(p, `${c.name} ${status === 'Accepted' ? 'accepted' : 'updated'} works order ${p.ref}${status === 'Accepted' ? '' : ': ' + status}${note && note !== 'Job accepted' ? ' · ' + String(note).trim().slice(0, 80) : ''}`);
    return this.cxCommit(p, before);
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
    Object.assign(p, { contractor_id: cid, cx_sent: null, cx_status: null, cx_pct: null, cx_declined: null, cx_declined_at: null, cx_visit: null, cx_visit_note: null, cx_photos: [], cx_signoff: null, cx_nudged_at: null });
    p.cx_updates = [...(p.cx_updates ?? []), { at: new Date().toISOString(), by: `${this.me.short_name} (JFM)`, status: 'Reassigned', note: `Sent to ${n.name} instead of ${o?.name ?? 'the first contractor'}` }];
    this.log('purchase_orders', p, 'update', before, this.clone(p)); this.save('purchase_orders'); this.save('notifications'); return this.clone(p);
  },
  cxChecks() {
    let n = 0; const now = Date.now();
    for (const p of this.s.purchase_orders ?? []) if (p.status === 'Issued' && p.cx_status === 'New' && p.cx_sent && Date.parse(p.cx_sent) < now - 24 * 36e5 && !p.cx_nudged_at) {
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
    const msg = v.status === 'Approved' ? `Invoice ${v.inv_no} for ${gbp(v.amount)} + VAT was approved. Payment follows.`
      : v.status === 'Rejected' ? `Invoice ${v.inv_no} was not approved: ${v.reason ?? 'no reason given'}. Message JFM if you have questions.`
      : v.status === 'Paid' ? `Invoice ${v.inv_no} for ${gbp(v.amount)} + VAT was paid${v.paid_on ? ' on ' + fd(v.paid_on) : ''}.` : `Invoice ${v.inv_no} is now: ${v.status}.`;
    this.cxTellCon(v.contractor_id, msg, v.status === 'Rejected');
  },
  cxFileData(path) {
    for (const p of this.s.purchase_orders ?? []) for (const f of p.cx_photos ?? []) if (f.path === path) return f.data ?? null;
    for (const c of this.s.contractors) for (const f of c.details?.docs ?? []) if (f.path === path) return f.data ?? null;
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
