import { CO } from './company';
import { inject, Injectable } from '@angular/core';
import { DataApi } from '../core/api';
import { Building, Contractor, Invoice, invParts, isTop, LIMIT, PurchaseOrder } from '../core/models';
import { Session } from '../core/session';
import { fmtDate } from './format';
import { Ui } from './ui';

const m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);

/** Approving and rejecting invoices and orders, the same way from a building's Accounts tab or from Approvals. */
@Injectable({ providedIn: 'root' })
export class Decisions {
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);

  /** Up to £5,000 any staff member on the building; above that the named approver, or any CEO or senior manager if none is named. */
  canDecideInvoice(v: Invoice) {
    const me = this.session.me();
    if (this.session.auditor()) return false;
    return +v.amount <= LIMIT ? this.session.staff() : isTop(me) && (!v.approver_id || v.approver_id === me?.id || me?.role === 'admin');
  }
  canDecideOrder(_p: PurchaseOrder) { return isTop(this.session.me()) && !this.session.auditor(); }

  async invoice(v: Invoice, yes: boolean, b: Building | null = null): Promise<boolean> {
    let reason: string | null = null;
    if (yes) {
      if (!v.po_id) { this.ui.say('This invoice has no works order. Amend it to link one, or raise one retrospectively, before approving.', true); return false; }
      const P = invParts(v), po = (await this.api.list<PurchaseOrder>('purchase_orders', v.building_id).catch(() => [])).find(x => x.id === v.po_id);
      if (!await this.ui.sure('Approve this invoice?', [['Building', b?.name ?? ''], ['Supplier', v.supplier], ['Invoice no.', v.inv_no || 'Not given'], ['Amount', m2(+v.amount)],
        ['Works order', po ? `${po.ref}${po.retro ? ' (raised retrospectively)' : ''}, ${po.scope}` : 'Linked'],
        [P.length > 1 ? 'Split' : 'Heading', P.map(p => `${p.heading}${p.schedule ? ' (' + p.schedule + ')' : ''}${P.length > 1 ? ' ' + m2(p.amount) : ''}`).join('; ')],
        ...(v.amended_at ? [['Amended', `${((v.amend_log ?? []).length || 1) === 1 ? 'Once' : (v.amend_log ?? []).length + ' times'}, last: ${v.amend_note ?? ''}`] as [string, string]] : []),
        ['What happens', P.length > 1 ? `Each part is added to its own heading's spent this year` : `${m2(+v.amount)} is added to ${v.heading} spent this year`]], 'Yes, approve')) return false;
    } else {
      reason = await this.ui.ask('Reject this invoice?', `${m2(+v.amount)} from ${v.supplier}. Say why, so the person who entered it knows what to do.`, { placeholder: 'Reason' }, 'Reject');
      if (reason === null) return false; if (!reason) { this.ui.say('Give a reason for rejecting.', true); return false; }
    }
    const r = await this.ui.run(() => this.api.update<Invoice>('invoices', v.id, { status: yes ? 'Approved' : 'Rejected', reason }), yes ? 'Approved and added to spent to date' : 'Rejected');
    if (r && v.requested_by && v.requested_by !== this.session.me()?.id)
      await this.api.notify(v.requested_by, `${this.session.label()} ${yes ? 'approved' : 'rejected'} ${m2(+v.amount)} from ${v.supplier}${b ? ' at ' + b.name : ''}${reason ? ': ' + reason : ''}`, null, false, `/buildings/${v.building_id}?tab=accounts&spot=${v.id}`).catch(() => undefined);
    return !!r;
  }

  async order(p: PurchaseOrder, yes: boolean, b: Building, c: Contractor | null): Promise<boolean> {
    let reason: string | null = null;
    if (yes) {
      if (!await this.ui.sure('Approve this order?', [['Building', b.name], ['Order', p.ref ?? ''], ['Contractor', c?.name ?? ''], ['Work', p.scope], ['Amount', m2(+p.amount) + ' + VAT'],
        ['What happens', 'It is issued and emailed to ' + (c?.email ?? 'the contractor') + ' from the building inbox']], 'Yes, approve')) return false;
    } else {
      reason = await this.ui.ask('Reject this order?', 'Say why.', { placeholder: 'Reason' }, 'Reject');
      if (reason === null) return false; if (!reason) { this.ui.say('Give a reason for rejecting.', true); return false; }
    }
    const r = await this.ui.run(() => this.api.update<PurchaseOrder>('purchase_orders', p.id, { status: yes ? 'Issued' : 'Rejected', reason }), yes ? 'Order approved and issued' : 'Order rejected');
    if (r && yes) await this.emailOrder(r, b, c);
    if (r && p.raised_by && p.raised_by !== this.session.me()?.id)
      await this.api.notify(p.raised_by, `${this.session.label()} ${yes ? 'approved' : 'rejected'} order ${p.ref} at ${b.name}${reason ? ': ' + reason : ''}`).catch(() => undefined);
    return !!r;
  }

  async emailOrder(p: PurchaseOrder, b: Building, c: Contractor | null) {
    const vat = Math.round(+p.amount * 20) / 100;
    if (!c?.email) { this.ui.say(`Order ${p.ref} issued. ${c?.name ?? 'The contractor'} has no email address, so send the order PDF yourself.`); return; }
    const lines = p.lines?.length ? p.lines : [{ d: p.scope, qty: 1, price: +p.amount }];
    const body = ['Good morning,', '', p.quote_ref ? `Thank you for your Quote Ref ${p.quote_ref}. Please may we instruct the works as follows:-` : 'Please may we instruct the works as follows:-', '',
      `WORKS ORDER: ${p.ref}`, `Block: ${b.name}${b.site?.['address'] ? ', ' + b.site['address'] : ''}`, '',
      ...lines.flatMap(l => [l.d, `${l.qty} x ${m2(l.price)} = ${m2(l.qty * l.price)}`, '']),
      `Sub total ${m2(+p.amount)}`, `VAT at 20% ${m2(vat)}`, `Grand total ${m2(+p.amount + vat)}`, '',
      `Deadline: ${p.needed_by ? fmtDate(p.needed_by) : 'as agreed'}`, ...(p.schedule ? [`Schedule: ${p.schedule}`] : []), `Budget heading: ${p.heading}`, ...(p.terms ? [`Special terms: ${p.terms}`] : []), `Invoice to: ${p.invoice_to ?? b.name}`, '',
      'Kindly provide your proposed schedule of works upon receipt of this Works Order.', `Please include the Block Name, Expense Account and Works Order Number ${p.ref} on your invoice. Failure to do so may result in your invoice being returned and payment delayed.`,
      `Please send all invoices in PDF format to ${CO.invoices || CO.email}.`, '', 'Kind regards,', this.session.me()?.full_name ?? CO.short, CO.trading].join('\n');
    await this.ui.run(() => this.api.sendEmail({ building_id: b.id, to_text: c.email, rcpts: [{ name: c.name, email: c.email!, kind: 'other' }], subject: `Works Order ${p.ref}, ${b.name}`, body }), `Works order ${p.ref} emailed to ${c.name} from the building inbox`);
  }
}
