import { Component, inject, Input } from '@angular/core';
import { IonButton, IonButtons, IonContent, IonHeader, IonToolbar, ModalController } from '@ionic/angular';
import { DataApi } from '../core/api';
import { vatText, Building, Contractor, Invoice, invParts, LIMIT, Profile, PurchaseOrder } from '../core/models';
import { Session } from '../core/session';
import { Decisions } from './decisions';
import { styledExcel } from './excel';
import { PriceOfferComponent } from './price-offer.component';
import { fmtDate, today } from './format';
import { editInvoice } from './invoice-edit.component';
import { fileSafe, tablePdf } from './pdf';

const m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
interface Line { d: string; qty: number; price: number; total: number; }

/** The full breakdown of an invoice or works order waiting for a decision: every detail, the line items and totals,
 *  PDF and Excel, the invoice file if the contractor uploaded one, and Amend, Approve or Reject in the same place. */
@Component({
  selector: 'app-approval-detail',
  imports: [IonHeader, IonToolbar, IonButtons, IonButton, IonContent, PriceOfferComponent],
  template: `
  <ion-header><ion-toolbar class="dk"><div class="hd"><span class="kick">{{ kicker }}</span><b>{{ title }}</b></div><ion-buttons slot="end"><ion-button (click)="close()" aria-label="Close">Close</ion-button></ion-buttons></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <table class="facts">@for (f of facts; track f[0]) { <tr><td>{{ f[0] }}</td><td [class.bad]="f[2]">{{ f[1] }}</td></tr> }</table>
    <h3>Breakdown</h3>
    <div class="scroll"><table class="bd">
      <thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Unit price</th><th class="n">Total</th></tr></thead>
      <tbody>@for (l of lines; track $index) { <tr><td>{{ l.d }}</td><td class="n">{{ l.qty }}</td><td class="n">{{ m2(l.price) }}</td><td class="n">{{ m2(l.total) }}</td></tr> }</tbody>
      <tfoot>@for (t of totals; track t[0]; let last = $last) { <tr [class.gt]="last"><td colspan="3" class="n">{{ t[0] }}</td><td class="n">{{ m2(t[1]) }}</td></tr> }</tfoot>
    </table></div>
    @if (inv && parts.length > 1) {
      <h3>Budget headings and schedules</h3>
      <table class="bd">@for (p of parts; track $index) { <tr><td>{{ p.heading }}</td><td>{{ p.schedule || 'No schedule' }}</td><td class="n">{{ m2(p.amount) }}</td></tr> }</table>
    }
    @if (po) {
      @if (po.cx_offer) { <app-price-offer [po]="po" [con]="poCon()" (done)="close(true)" /> }
      @if (pf.length) {
        <h3>Photos and files from the contractor</h3>
        <div class="files">@for (f of pf; track f.path) { <button class="fbtn" (click)="openCx(f)"><span class="fk">{{ f.kind || 'File' }}</span>{{ f.name }}<span class="fa">{{ f.at ? stamp(f.at) : '' }}</span></button> }</div>
      }
      @if (poInv.length) {
        <h3>Invoices against this order</h3>
        @for (v of poInv; track v.id) {
          <div class="ivr"><div><b>{{ v.inv_no || 'No number' }}</b> · {{ m2(+v.amount) }} {{ vatText(v) }} · {{ fmtDate(v.date) }}<div class="small muted">{{ v.status }}{{ v.paid_on ? ' on ' + fmtDate(v.paid_on) : '' }}{{ v.reason ? ' · ' + v.reason : '' }}</div></div>
            @if (v.file_name) { <ion-button size="small" fill="outline" (click)="openInv(v)">Open {{ v.file_name }}</ion-button> }</div>
        }
      }
      @if (po.cx_updates?.length) {
        <h3>Progress from the contractor</h3>
        @for (u of upd; track $index) { <p class="small"><b>{{ u.status }}</b>{{ u.pct != null ? ' · ' + u.pct + '%' : '' }} · {{ stamp(u.at) }} · {{ u.by }}{{ u.note ? ': ' + u.note : '' }}</p> }
      }
      @if (!pf.length && !poInv.length && !po.cx_updates?.length && !waiting) { <p class="small muted">No photos, files or invoices on this order yet.</p> }
    }
    @if (inv?.amend_log?.length) {
      <h3>Amendments</h3>
      @for (a of inv!.amend_log!; track a.at) { <p class="small">{{ stamp(a.at) }} · {{ who(a.by) }} · {{ a.changed.join(', ') }} · "{{ a.note }}" · was {{ m2(+(a.before.amount ?? 0)) }}</p> }
    }
    <div class="actions">
      @if (inv?.file_name) { <ion-button fill="outline" (click)="openFile()">Open invoice file</ion-button> }
      <ion-button fill="outline" (click)="pdf()">Download PDF</ion-button>
      <ion-button fill="outline" (click)="xls()">Download Excel</ion-button>
    </div>
    @if (waiting) {
      <div class="actions dec">
        @if (inv) { <ion-button fill="outline" (click)="amend()">{{ inv.po_id ? 'Amend' : 'Amend and add works order' }}</ion-button> }
        @if (canDecide) { <ion-button (click)="decide(true)" [disabled]="inv ? !inv.po_id : false">Approve</ion-button><ion-button fill="outline" color="danger" (click)="decide(false)">Reject</ion-button> }
        @else { <span class="pill warning">{{ inv ? 'Waiting for ' + (inv.approver_id ? who(inv.approver_id) : 'a manager') : 'Waiting for the CEO or a senior manager' }}</span> }
      </div>
    }
  </ion-content>`,
  styles: [`
    .dk { --background: var(--charcoal, #3a3e42); --color: #fff; border-bottom: 4px solid var(--brand); } .dk ion-button { --color: #fff; }
    .hd { display: flex; flex-direction: column; padding: 10px 16px; color: #fff; } .hd b { font: 700 17px var(--display); line-height: 1.25; } .kick { font: 500 12px var(--body); opacity: .8; }
    .facts { width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: 14px; } .facts td { padding: 7px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
    .facts td:first-child { color: var(--muted); width: 38%; padding-right: 10px; } .facts td:last-child { font-weight: 600; } .facts td.bad { color: var(--crit); }
    h3 { font: 700 15px var(--display); margin: 14px 0 8px; } .scroll { overflow-x: auto; }
    .bd { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; } .bd th { background: var(--brand); color: var(--on-brand, #1e2326); text-align: left; padding: 8px; }
    .bd td { padding: 8px; border-bottom: 1px solid var(--line); } .bd .n { text-align: right; white-space: nowrap; } .bd tbody tr:nth-child(even) { background: var(--accent-soft); } .bd .gt td { font-weight: 700; }
    .files { display: grid; gap: 8px; } .fbtn { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; text-align: left; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
    .fbtn .fk { grid-row: span 2; align-self: center; font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 99px; background: var(--accent-soft); } .fbtn .fa { font-size: 12px; color: var(--muted); }
    .ivr { display: flex; justify-content: space-between; gap: 10px; align-items: center; flex-wrap: wrap; padding: 8px 0; border-bottom: 1px solid var(--line); }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; justify-content: flex-end; } .dec { border-top: 1px solid var(--line); padding-top: 14px; }
  `],
})
export class ApprovalDetailComponent {
  private mc = inject(ModalController); private api = inject(DataApi); private session = inject(Session); private dec = inject(Decisions);
  @Input() inv: Invoice | null = null; @Input() po: PurchaseOrder | null = null; @Input() b: Building | null = null;
  @Input() orders: PurchaseOrder[] = []; @Input() contractors: Contractor[] = []; @Input() people: Profile[] = []; @Input() invoices: Invoice[] = [];
  readonly fmtDate = fmtDate;
  get pf(): { path: string; name: string; kind?: string; at?: string }[] { return ((this.po as any)?.cx_photos ?? []) as any[]; }
  get poInv() { return this.po ? this.invoices.filter(v => v.po_id === this.po!.id) : []; }
  get upd() { return [...(this.po?.cx_updates ?? [])].reverse(); }
  readonly m2 = m2; changed = false;
  get order() { return this.inv ? this.orders.find(p => p.id === this.inv!.po_id) ?? null : this.po; }
  get waiting() { return (this.inv ?? this.po)?.status === 'Awaiting approval'; }
  get canDecide() { return this.inv ? this.dec.canDecideInvoice(this.inv) : !!this.po && this.dec.canDecideOrder(this.po); }
  get parts() { return this.inv ? invParts(this.inv) : []; }
  get kicker() { return (this.inv ? 'Invoice' : 'Works order') + (this.waiting ? ' waiting for approval' : this.po ? ' · ' + this.po.status : ''); }
  get title() { return this.inv ? `${this.inv.supplier} · ${this.inv.inv_no || 'no number'}` : `Order ${this.po!.ref} · ${this.con(this.po!.contractor_id)}`; }
  who(id: string | null | undefined) { const p = this.people.find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'someone'; }
  con(id: string | null) { return this.contractors.find(c => c.id === id)?.name ?? 'Contractor'; }
  stamp(iso: string) { return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  readonly vatText = vatText;
  waited(iso: string) { const d = Math.floor((Date.parse(today() + 'T12:00:00Z') - Date.parse(iso)) / 864e5); return d <= 0 ? 'Since today' : d === 1 ? '1 day' : d + ' days'; }
  private poLines(p: PurchaseOrder): Line[] { const L = p.lines?.length ? p.lines : [{ d: p.scope, qty: 1, price: +p.amount }]; return L.map(l => ({ d: String(l.d ?? ''), qty: +l.qty || 0, price: +l.price || 0, total: Math.round((+l.qty || 0) * (+l.price || 0) * 100) / 100 })); }
  get lines(): Line[] {
    if (this.po) return this.poLines(this.po);
    const v = this.inv!, p = this.order;
    if (p?.lines?.length && Math.abs(p.lines.reduce((a, l) => a + +l.qty * +l.price, 0) - +v.amount) < 0.01) return this.poLines(p);
    return invParts(v).map(x => ({ d: `${v.description || x.heading}${invParts(v).length > 1 ? ' · ' + x.heading + (x.schedule ? ', ' + x.schedule : '') : ''}`, qty: 1, price: x.amount, total: x.amount }));
  }
  get totals(): [string, number][] {
    if (this.inv) { const v = this.inv; return v.vat == null || !+v.vat ? [['Invoice total', +v.amount]] : [['Before VAT', Math.round((+v.amount - +v.vat) * 100) / 100], ['VAT', +v.vat], ['Invoice total', +v.amount]]; }
    const net = this.lines.reduce((a, l) => a + l.total, 0), vat = Math.round(net * 20) / 100; return [['Subtotal', net], ['VAT at 20%', vat], ['Total', net + vat]];
  }
  get facts(): [string, string, boolean?][] {
    const b = this.b?.name ?? '';
    if (this.po) { const o = this.po; return [['Order', o.ref ?? ''], ['Status', o.status], ['Contractor', this.con(o.contractor_id)], ['Building', b], ...(o.schedule ? [['Schedule', o.schedule] as [string, string]] : []), ['Budget heading', o.heading],
      ['Scope', o.scope], ['Quote reference', o.quote_ref ?? ''], ['Invoice to', o.invoice_to ?? ''], ['Raised by', this.who(o.raised_by)], ['Raised on', fmtDate(o.created_at.slice(0, 10))], ['Needed by', o.needed_by ? fmtDate(o.needed_by) : ''],
      ...(this.waiting ? [['Waiting', this.waited(o.created_at)], ['Who decides', +o.amount > LIMIT ? 'The CEO or a senior manager' : 'Any staff member on the building'],
        ['What happens next', `Once approved the order is issued and emailed to the contractor. Rejected orders go back to ${this.who(o.raised_by)} with the reason.`]] as [string, string][] : []),
      ...(o.reason ? [['Reason', o.reason] as [string, string]] : []),
      ...(o.cx_status ? [['Contractor progress', `${o.cx_status}${o.cx_pct != null ? ', ' + o.cx_pct + '% done' : ''}`] as [string, string]] : []),
      ...((o as any).cx_visit ? [['Visit booked', this.stamp((o as any).cx_visit)] as [string, string]] : []),
      ...((o as any).cx_signoff ? [['Signed off on site', `${(o as any).cx_signoff.name}, ${this.stamp((o as any).cx_signoff.at)}${(o as any).cx_signoff.note ? ': ' + (o as any).cx_signoff.note : ''}`] as [string, string]] : []),
      ...(o.cx_closed ? [['Job done', this.stamp(o.cx_closed)] as [string, string]] : []),
      ...(this.poInv.length ? [['Invoiced', `${this.poInv.length} invoice${this.poInv.length > 1 ? 's' : ''}, ${m2(this.poInv.reduce((a, v) => a + +v.amount, 0))} ${vatText(this.poInv.find(v => v.vat == null) ?? { vat: this.poInv.reduce((a, v) => a + +(v.vat ?? 0), 0) })}`] as [string, string]] : [])]; }
    const v = this.inv!, p = this.order, P = invParts(v);
    return [['Supplier', v.supplier], ['Invoice number', v.inv_no || 'No number'], ['Status', v.status], ['Amount', m2(+v.amount)], ['VAT', v.vat == null ? 'Not stated: check the invoice' : +v.vat ? `${m2(+v.vat)}, in the amount above` : 'None'], ['Building', b],
      [P.length > 1 ? 'Split' : 'Budget heading', P.map(x => `${x.heading}${x.schedule ? ' (' + x.schedule + ')' : ''}${P.length > 1 ? ' ' + m2(x.amount) : ''}`).join('; ')],
      ['Description', v.description ?? ''], ['Invoice date', fmtDate(v.date)],
      ['Against works order', p ? `${p.ref}${p.retro ? ' (raised retrospectively)' : ''}, ${p.scope} (${m2(+p.amount)} + VAT)` : 'No works order: amend it to link one or raise one retrospectively', !p],
      ['Entered by', v.from_contractor ? `${v.supplier}, from their contractor account` : this.who(v.requested_by)], ['Waiting', this.waited(v.created_at)],
      ['Who decides', +v.amount > LIMIT ? (v.approver_id ? this.who(v.approver_id) : 'The CEO or a senior manager') : 'Any staff member on the building'],
      ...(v.file_name ? [['Invoice file', v.file_name + (v.from_contractor ? ' (uploaded by the contractor)' : '')] as [string, string]] : []),
      ...(v.amended_at ? [['Amended', `${(v.amend_log ?? []).length || 1} time${(v.amend_log ?? []).length > 1 ? 's' : ''}, last by ${this.who(v.amended_by)} on ${this.stamp(v.amended_at)}: ${v.amend_note ?? ''}`] as [string, string]] : []),
      ['Can you decide it', this.canDecide ? 'Yes' : 'No, it is with someone else'],
      ['What happens next', P.length > 1 ? `Once approved, each part is added to its own heading for ${b || 'the building'} and the invoice moves to payment.` : `Once approved, ${m2(+v.amount)} is added to the ${v.heading} spend for ${b || 'the building'} and the invoice moves to payment. Rejected invoices go back to ${this.who(v.requested_by)} with the reason.`]];
  }
  private file() { return this.inv ? 'Invoice_' + fileSafe(`${this.inv.supplier} ${this.inv.inv_no ?? ''}`) : `Order_${this.po!.ref}_${fileSafe(this.con(this.po!.contractor_id))}`; }
  pdf() {
    return tablePdf(this.file(), this.title, `${this.b?.name ?? ''} · ${(this.inv ?? this.po)!.status}`, this.session.label(), [
      { title: 'Details', head: ['Item', 'Detail'], body: this.facts.map(f => [f[0], f[1]]) },
      { title: 'Breakdown', head: ['Description', 'Qty', 'Unit price', 'Total'], body: [...this.lines.map(l => [l.d, String(l.qty), m2(l.price), m2(l.total)]), ...this.totals.map(t => ['', '', t[0], m2(t[1])])] }]);
  }
  xls() {
    return styledExcel(this.file(), this.session.label(), [
      { name: 'Breakdown', title: this.title, head: ['Description', 'Qty', 'Unit price', 'Total'], money: [2, 3], rows: [...this.lines.map(l => [l.d, l.qty, l.price, l.total]), ...this.totals.map(t => [t[0], '', '', t[1]])] },
      { name: 'Details', title: this.title, head: ['Item', 'Detail'], rows: this.facts.map(f => [f[0], f[1]]) }]);
  }
  async openFile() {
    const v = this.inv as any; const url = v?.file_data ?? await this.api.cxInvoiceFile(v.id).catch(() => null);
    if (!url) return; const a = document.createElement('a'); a.href = url; a.download = v.file_name || 'invoice.pdf'; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove();
  }
  async openCx(f: { path: string; name: string }) { const url = await this.api.cxFile(f.path).catch(() => null); if (url) this.go(url, f.name); }
  async openInv(v: Invoice) { const url = (v as any).file_data ?? await this.api.cxInvoiceFile(v.id).catch(() => null); if (url) this.go(url, v.file_name || 'invoice.pdf'); }
  private go(url: string, name: string) { const a = document.createElement('a'); a.href = url; a.download = name; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove(); }
  async amend() { if (await editInvoice(this.mc, { buildingId: this.inv!.building_id, inv: this.inv })) this.close(true); }
  async decide(yes: boolean) {
    const ok = this.inv ? await this.dec.invoice(this.inv, yes, this.b) : await this.dec.order(this.po!, yes, this.b!, this.contractors.find(c => c.id === this.po!.contractor_id) ?? null);
    if (ok) this.close(true);
  }
  poCon() { return this.contractors.find(c => c.id === this.po?.contractor_id)?.name ?? 'The contractor'; }
  close(changed = false) { this.mc.dismiss(null, changed ? 'changed' : 'close'); }
}

/** Opens the breakdown of an invoice or order. Resolves true if something was decided or amended. */
export async function openApproval(modal: ModalController, o: { inv?: Invoice | null; po?: PurchaseOrder | null; b: Building | null; orders: PurchaseOrder[]; contractors: Contractor[]; people: Profile[]; invoices?: Invoice[] }) {
  const m = await modal.create({ component: ApprovalDetailComponent, componentProps: { inv: o.inv ?? null, po: o.po ?? null, b: o.b, orders: o.orders, contractors: o.contractors, people: o.people, invoices: o.invoices ?? [] }, cssClass: 'side-panel', showBackdrop: true });
  await m.present(); return (await m.onDidDismiss()).role === 'changed';
}
