import { fmtDate } from '../shared/format';
import { isFinanceLead, isTop, LIMIT, r2d } from './models';

/** V21.1 demo: credit notes, refunds, write offs, supplier bank details and payment runs, with the database's rules. */
const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0), now = () => new Date().toISOString(), today = () => now().slice(0, 10);
const need = (ok: any, msg: string) => { if (!ok) throw new Error(msg); };
const LEAD = 'Only the accountant, the CEO, a senior manager or a master admin can do this.';
export const fin211 = {
  finTell(this: any, to: string | null, body: string, link: string) { if (to) this.s.notifications.unshift({ id: this.id('n'), org_id: 'org-jfm', to_id: to, body, urgent: false, task_id: null, read_at: null, link, created_at: now() }); this.save('notifications'); },
  finRef(this: any, p: string, L: any[]) { return p + (Math.max(1000, ...L.filter(x => x.ref.startsWith(p)).map(x => +x.ref.slice(p.length))) + 1); },
  async setFinance(this: any, id: string, kind: 'accountant' | 'auditor' | null) {
    need(['ceo', 'admin'].includes(this.me?.role), 'Only the CEO or a master admin can give accountant or auditor access.');
    const p = this.s.people.find((x: any) => x.id === id); need(p && ['kcm', 'staff'].includes(p.role), 'Choose a member of staff. The CEO and senior managers already have this access.');
    need(kind !== 'auditor' || !this.s.buildings.some((b: any) => b.lead_id === id), `${p.short_name} leads a building. Give it to someone else first: an auditor can only view.`);
    p.finance = kind; if (kind === 'auditor') p.sees_all = false; this.log('profiles', p, 'update', null, { summary: kind ? `${kind === 'auditor' ? 'Auditor' : 'Accountant'} access given to ${p.full_name}` : `Access ended for ${p.full_name}` }, null); this.save('profiles');
  },
  async adjustments(this: any, b: string) { const bl = this.s.buildings.find((x: any) => x.id === b); if (!bl || !this.seesBuilding(bl)) return [];
    const L = (this.s.adjustments ?? []).filter((x: any) => x.building_id === b), lh = this.me?.role === 'leaseholder'; return ['tenant', 'contractor'].includes(this.me?.role) ? [] : this.clone(lh ? L.filter((x: any) => x.unit_id === this.me.unit_id && x.status === 'Approved') : L).sort((a: any, z: any) => z.raised_at.localeCompare(a.raised_at)); },
  adjustOk(this: any, k: string, u: any, dem: string | null, amt: number, me: string | null) {
    if (k === 'Credit note') {
      const d = (this.s.demands ?? []).find((x: any) => x.id === dem && x.unit_id === u.id); need(d && d.status === 'Issued' && d.amount > 0, 'Choose the demand the credit note is for.');
      const used = r2d((this.s.adjustments ?? []).filter((x: any) => x.demand_id === dem && x.status === 'Approved' && x.id !== me).reduce((n: number, x: any) => n + x.amount, 0));
      need(!(amt >= d.amount && !used), 'That is the whole demand. Cancel the demand instead.'); need(amt <= r2d(d.amount - used), `Demand ${d.ref} is ${gbp(d.amount)}, with ${gbp(used)} already credited. The credit note is too much.`);
    } else if (k === 'Refund') need(u.balance < 0 && amt <= -u.balance, `This flat is ${gbp(Math.max(-u.balance, 0))} in credit. A refund cannot be more than that.`);
    else need(u.balance > 0 && amt <= u.balance, `This flat owes ${gbp(Math.max(u.balance, 0))}. A write off cannot be more than that.`);
  },
  async adjustRaise(this: any, uid: string, kind: string, amount: number, why: string, dem: string | null) {
    const u = this.s.units.find((x: any) => x.id === uid); need(u, 'Flat not found.'); this.mustEdit(u.building_id); const amt = r2d(+amount); need(amt > 0, 'Enter an amount above £0.'); need(why?.trim(), 'Say why. The approver and the auditor read this.');
    this.adjustOk(kind, u, dem, amt, null); this.s.adjustments ??= []; const ref = this.finRef(kind === 'Credit note' ? 'CN' : kind === 'Refund' ? 'RF' : 'WO', this.s.adjustments);
    const r = { id: this.id('adj'), building_id: u.building_id, unit_id: uid, ref, kind, demand_id: kind === 'Credit note' ? dem : null, amount: amt, reason: why.trim(), status: 'Awaiting approval', raised_by: this.me.id, raised_at: now(), decided_by: null, decided_at: null, decided_reason: null, posted_on: null, reversed_at: null, reversed_reason: null };
    this.s.adjustments.push(r); for (const p of this.s.people.filter((x: any) => x.id !== this.me.id && (x.role === 'ceo' || x.finance === 'accountant'))) this.finTell(p.id, `${kind} ${ref} of ${gbp(amt)} for flat ${u.unit} needs your approval.`, `/buildings/${u.building_id}?tab=accounts`);
    this.log('adjustments', r, 'insert', null, { summary: `${kind} ${ref} raised, ${gbp(amt)} for flat ${u.unit}: ${why.trim()}` }, u.building_id); this.save('adjustments'); return ref;
  },
  async adjustDecide(this: any, id: string, yes: boolean, why = '') {
    const r = (this.s.adjustments ?? []).find((x: any) => x.id === id); need(r && isFinanceLead(this.me), LEAD); need(r.status === 'Awaiting approval', 'This was already decided.'); need(r.raised_by !== this.me.id, 'A different person must decide this: you raised it.');
    need(r.amount <= LIMIT || isTop(this.me), 'Over £5,000 goes to the CEO or a senior manager.'); const u = this.s.units.find((x: any) => x.id === r.unit_id);
    if (!yes) { need(why.trim(), 'Give a reason for rejecting.'); Object.assign(r, { status: 'Rejected', decided_by: this.me.id, decided_at: now(), decided_reason: why.trim() }); }
    else { this.adjustOk(r.kind, u, r.demand_id, r.amount, id); Object.assign(r, { status: 'Approved', decided_by: this.me.id, decided_at: now(), posted_on: today() }); u.balance = r2d(u.balance + (r.kind === 'Refund' ? r.amount : -r.amount)); }
    this.finTell(r.raised_by, `${r.kind} ${r.ref} was ${yes ? 'approved.' : 'rejected: ' + why.trim()}`, `/buildings/${r.building_id}?tab=accounts`);
    this.log('adjustments', r, 'update', null, { summary: `${r.kind} ${r.ref} ${yes ? 'approved' : 'rejected'}, ${gbp(r.amount)}` }, r.building_id); this.save('adjustments'); this.save('units');
  },
  async adjustReverse(this: any, id: string, why: string) {
    const r = (this.s.adjustments ?? []).find((x: any) => x.id === id); need(r && isFinanceLead(this.me), LEAD); need(r.status === 'Approved', 'Only an approved one can be reversed.'); need(why?.trim(), 'Give a reason for reversing.');
    need(!this.s.bank_tx.some((t: any) => t.adj_id === id), 'This refund has left the bank. Unmatch the bank line first.'); Object.assign(r, { status: 'Reversed', reversed_at: now(), reversed_reason: why.trim() });
    const u = this.s.units.find((x: any) => x.id === r.unit_id); u.balance = r2d(u.balance - (r.kind === 'Refund' ? r.amount : -r.amount)); this.log('adjustments', r, 'update', null, { summary: `${r.kind} ${r.ref} reversed: ${why.trim()}` }, r.building_id); this.save('adjustments'); this.save('units');
  },
  async contractorBank(this: any) { return isFinanceLead(this.me) || this.me?.finance === 'auditor' ? this.clone(this.s.contractor_bank ?? []) : []; },
  async setContractorBank(this: any, c: string, name: string, sort: string, no: string) {
    need(isFinanceLead(this.me), LEAD); const s = String(sort).replace(/\D/g, ''), n = String(no).replace(/\D/g, ''); need(name?.trim(), 'Enter the name on the account.'); need(s.length === 6, 'A sort code is 6 digits.'); need(n.length === 8, 'An account number is 8 digits.');
    const L = (this.s.contractor_bank ??= []), i = L.findIndex((x: any) => x.contractor_id === c), r = { contractor_id: c, account_name: name.trim(), sort_code: s, account_no: n, set_by: this.me.id, set_at: now(), checked_by: null, checked_at: null, checked_how: null }; if (i >= 0) L[i] = r; else L.push(r); this.save('contractors');
  },
  async checkContractorBank(this: any, c: string, how: string) {
    need(isFinanceLead(this.me), LEAD); const r = (this.s.contractor_bank ?? []).find((x: any) => x.contractor_id === c); need(r, 'No bank details entered yet.'); need(r.set_by !== this.me.id, 'A different person must check them: you entered them.'); need(how?.trim(), 'Say how you checked, for example who you spoke to.');
    Object.assign(r, { checked_by: this.me.id, checked_at: now(), checked_how: how.trim() }); this.save('contractors');
  },
  async paymentRuns(this: any, b: string) { return isFinanceLead(this.me) || this.me?.finance === 'auditor' ? this.clone((this.s.payment_runs ?? []).filter((x: any) => x.building_id === b)).sort((a: any, z: any) => z.created_at.localeCompare(a.created_at)) : []; },
  runItems(this: any, b: string, ids: string[], me: string | null) {
    return ids.map(i => { const v = this.s.invoices.find((x: any) => x.id === i && x.building_id === b); need(v, 'An invoice in this run is not for this building.'); const nm = `Invoice ${v.inv_no ?? 'without a number'} from ${v.supplier}`;
      need(v.status === 'Approved', `${nm} is ${v.status.toLowerCase()}, so it cannot be paid.`); const r = (this.s.payment_runs ?? []).find((p: any) => p.id !== me && ['Awaiting approval', 'Approved'].includes(p.status) && p.items.some((z: any) => z.invoice_id === i)); need(!r, `${nm} is already in payment run ${r?.ref}.`);
      const k = (this.s.contractor_bank ?? []).find((x: any) => x.contractor_id === v.contractor_id); need(k, `There are no bank details for ${v.supplier}. Enter them first.`); need(k.checked_by, `The bank details for ${v.supplier} have not been checked by a second person yet.`);
      return { invoice_id: i, contractor_id: v.contractor_id, supplier: v.supplier, inv_no: v.inv_no ?? '', amount: +v.amount, account_name: k.account_name, sort_code: k.sort_code, account_no: k.account_no }; });
  },
  async runCreate(this: any, b: string, ids: string[], pay: string) {
    need(isFinanceLead(this.me), LEAD); need(ids.length, 'Choose at least one invoice.'); need(pay && pay >= today(), 'The payment date cannot be in the past.'); const items = this.runItems(b, ids, null), total = r2d(items.reduce((n: number, x: any) => n + x.amount, 0));
    this.s.payment_runs ??= []; const r = { id: this.id('run'), building_id: b, ref: this.finRef('PR', this.s.payment_runs), pay_on: pay, status: 'Awaiting approval', total, items, created_by: this.me.id, created_at: now(), decided_by: null, decided_at: null, reason: null, paid_on: null }; this.s.payment_runs.push(r);
    for (const p of this.s.people.filter((x: any) => x.id !== this.me.id && (['ceo', 'senior'].includes(x.role) || (x.finance === 'accountant' && total <= LIMIT)))) this.finTell(p.id, `Payment run ${r.ref}, ${gbp(total)} to ${ids.length} supplier invoice${ids.length === 1 ? '' : 's'}, needs your approval.`, `/buildings/${b}?tab=client`);
    this.log('payment_runs', r, 'insert', null, { summary: `Payment run ${r.ref} made, ${gbp(total)}` }, b); this.save('payment_runs'); return r.ref;
  },
  async runDecide(this: any, id: string, yes: boolean, why = '') {
    const p = (this.s.payment_runs ?? []).find((x: any) => x.id === id); need(p && isFinanceLead(this.me), LEAD); need(p.status === 'Awaiting approval', 'This run was already decided.'); need(p.created_by !== this.me.id, 'A different person must approve it: you made this run.'); need(p.total <= LIMIT || isTop(this.me), 'A run over £5,000 goes to the CEO or a senior manager.');
    if (yes) need(JSON.stringify(this.runItems(p.building_id, p.items.map((z: any) => z.invoice_id), id)) === JSON.stringify(p.items), 'An invoice or bank details changed since this run was made. Cancel it and make a new one.'); else need(why.trim(), 'Give a reason for rejecting.');
    Object.assign(p, { status: yes ? 'Approved' : 'Rejected', decided_by: this.me.id, decided_at: now(), reason: why.trim() || null }); this.finTell(p.created_by, `Payment run ${p.ref} was ${yes ? 'approved. Download the bank file and pay it.' : 'rejected: ' + why.trim()}`, `/buildings/${p.building_id}?tab=client`);
    this.log('payment_runs', p, 'update', null, { summary: `Payment run ${p.ref} ${yes ? 'approved' : 'rejected'}` }, p.building_id); this.save('payment_runs');
  },
  async runPaid(this: any, id: string, d: string) {
    const p = (this.s.payment_runs ?? []).find((x: any) => x.id === id); need(p && isFinanceLead(this.me), LEAD); need(p.status === 'Approved', 'Only an approved run can be marked paid.'); need(d && d <= today() && d >= p.decided_at.slice(0, 10), 'Enter the day the bank paid it: after it was approved, and not in the future.');
    for (const z of p.items) { const v = this.s.invoices.find((x: any) => x.id === z.invoice_id); if (v?.status === 'Approved') { v.status = 'Paid'; v.paid_on = d; } } Object.assign(p, { status: 'Paid', paid_on: d }); this.log('payment_runs', p, 'update', null, { summary: `Payment run ${p.ref} paid on ${fmtDate(d)}` }, p.building_id); this.save('payment_runs'); this.save('invoices');
  },
  async runCancel(this: any, id: string, why: string) { const p = (this.s.payment_runs ?? []).find((x: any) => x.id === id); need(p && isFinanceLead(this.me), LEAD); need(['Awaiting approval', 'Approved'].includes(p.status), `This run is already ${p.status.toLowerCase()}.`); need(why?.trim(), 'Give a reason for cancelling.'); Object.assign(p, { status: 'Cancelled', reason: why.trim() }); this.save('payment_runs'); },
};
