/** V20.1 demo: the contractor tells JFM an invoice is paid, in one tap. Mirrors public.cx_paid. */
import { vatText } from './models';
const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0);
const fdl = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
export const cx201 = {
  cxPaid(this: any, inv: string, d?: string | null) {
    const c = this.me?.contractor_id; if (!c || this.me?.role !== 'contractor') throw new Error('Only contractor accounts can do this.');
    const v = (this.s.invoices ?? []).find((x: any) => x.id === inv && x.contractor_id === c); if (!v) throw new Error('Invoice not found.');
    if (v.status === 'Paid') throw new Error('This invoice is already marked as paid.');
    if (v.status === 'Rejected') throw new Error('This invoice was not approved. Message JFM if you were paid for it.');
    if (v.cx_received_on) throw new Error('You have already told JFM this invoice is paid.');
    const today = new Date().toISOString().slice(0, 10), day = d || today;
    if (day > today) throw new Error('The paid date cannot be in the future.');
    if (v.date && day < v.date) throw new Error('The paid date cannot be before the invoice date.');
    const cn = this.s.contractors.find((x: any) => x.id === c)?.name ?? 'The contractor';
    const po = (this.s.purchase_orders ?? []).find((x: any) => x.id === v.po_id) ?? { building_id: v.building_id };
    v.cx_received_on = day; v.cx_received_at = new Date().toISOString();
    if (v.status === 'Approved') {
      v.status = 'Paid'; v.paid_on = day;
      this.cxTell(po, `${cn} confirmed invoice ${v.inv_no} (${gbp(v.amount)} ${vatText(v)}) was paid on ${fdl(day)}. It is now marked as paid.`, false, '/approvals');
    } else this.cxTell(po, `${cn} says invoice ${v.inv_no} (${gbp(v.amount)} ${vatText(v)}) was paid on ${fdl(day)}, but it is still waiting for approval. Approve it, then mark it as paid.`, true, '/approvals');
    this.save('invoices');
    return { id: v.id, status: v.status, paid_on: v.paid_on, cx_received_on: v.cx_received_on };
  },
};
