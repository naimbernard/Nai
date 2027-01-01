import { arrival, linkParam } from '../../shared/goto';
import { CO, limitText } from '../../shared/company';
import { Component, computed, effect, inject, input, OnDestroy, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, ContractorBank, Invoice, LIMIT, PaymentRun, Profile } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, today } from '../../shared/format';
import { serial } from '../../shared/fresh';
import { fileSafe, newDoc, pageNumbers, save } from '../../shared/pdf';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
const sc = (s: string) => s.replace(/(\d{2})(?=\d)/g, '$1-');

/** V21.1: pay suppliers in one go. Made by one person, approved by another, only to bank details a second person has checked. */
@Component({
  selector: 'app-payment-runs',
  imports: [FormsModule, IonButton, IonInput],
  template: `
  @if (session.finance() || session.auditor()) {
  <div class="card-pad">
    <div class="row-head"><h2>Pay suppliers</h2>@if (due().length) { <span class="pill">{{ due().length }} approved, {{ gbp(sum(due())) }}</span> }</div>
    <p class="small muted">1. Tick the invoices. 2. Someone else approves the run. 3. Download the bank file, pay it in online banking, then press Mark paid.</p>
    @for (v of due(); track v.id) {
      <div class="pr">
        <label class="tick"><input type="checkbox" [checked]="picked().has(v.id)" [disabled]="!!stop(v)" (change)="toggle(v.id)" [attr.aria-label]="'Pay ' + v.supplier + ' invoice ' + (v.inv_no || '')"><span><b>{{ v.supplier }}</b> · {{ v.inv_no || 'no number' }} · {{ fmtDate(v.date) }}
          <span class="small muted">@if (stop(v); as s) { <span class="bad">{{ s }}</span> } @else { {{ sc(bankOf(v)!.sort_code) }} · {{ bankOf(v)!.account_no }} · {{ bankOf(v)!.account_name }} }</span></span></label>
        <div class="rt"><b>{{ gbp(+v.amount) }}</b>
          @if (session.finance() && v.contractor_id) {
            @if (bankOf(v); as k) { @if (!k.checked_by) { @if (k.set_by !== me()) { <ion-button size="small" (click)="check(v, k)">Check details</ion-button> } } <ion-button size="small" fill="clear" (click)="edit(v)">Change bank details</ion-button> }
            @else { <ion-button size="small" fill="outline" (click)="edit(v)">Add bank details</ion-button> }
          }
        </div>
        @if (bk()?.id === v.contractor_id && bk()?.inv === v.id) {
          <div class="bkf">
            <p class="warnbox small"><b>Stop fraud:</b> copy these from the supplier's invoice. If they changed, ring the supplier on a number you already had, never one from the email.</p>
            <div class="grid2 fm"><ion-input fill="outline" label="Name on the account" labelPlacement="stacked" [(ngModel)]="bk()!.name" maxlength="60" /><ion-input fill="outline" label="Sort code" labelPlacement="stacked" [(ngModel)]="bk()!.sort" placeholder="00-00-00" inputmode="numeric" /><ion-input fill="outline" label="Account number" labelPlacement="stacked" [(ngModel)]="bk()!.no" maxlength="8" inputmode="numeric" /></div>
            <div class="actions"><ion-button size="small" (click)="saveBank(v)">Save details</ion-button><ion-button size="small" fill="clear" (click)="bk.set(null)">Cancel</ion-button></div>
          </div>
        }
      </div>
    } @empty { <p class="muted small">No approved invoices waiting to be paid.</p> }
    @if (picked().size) {
      <div class="mk"><ion-input fill="outline" type="date" label="Pay on" labelPlacement="stacked" [min]="today()" [(ngModel)]="payOn" /><div><b class="big">{{ gbp(pickedSum()) }}</b><br><span class="small muted">{{ picked().size }} invoice{{ picked().size === 1 ? '' : 's' }}. {{ pickedSum() > limit ? 'Over ' + limitText() + ': the CEO or a senior manager approves it.' : 'Someone else approves it.' }}</span></div><ion-button (click)="make()" [disabled]="busy()">Make payment run</ion-button></div>
    }
    @if (runs().length) { <h3>Payment runs</h3> }
    @for (p of shown(); track p.id) {
      <div class="run" [attr.data-spot]="p.id">
        <div class="row-head"><div><b>{{ p.ref }}</b> · {{ gbp(+p.total) }} · {{ p.items.length }} invoice{{ p.items.length === 1 ? '' : 's' }} · {{ p.status === 'Paid' ? 'paid ' + fmtDate(p.paid_on!) : 'pay on ' + fmtDate(p.pay_on) }}</div><span [class]="'pill ' + tone(p)">{{ p.status }}</span></div>
        <p class="small muted">Made by {{ who(p.created_by) }}@if (p.decided_by) { · {{ p.status === 'Rejected' ? 'rejected' : 'approved' }} by {{ who(p.decided_by) }} }@if (p.reason) { · {{ p.reason }} }</p>
        <details><summary>Who is paid</summary><table>@for (i of p.items; track i.invoice_id) { <tr><td>{{ i.supplier }}</td><td>{{ i.inv_no }}</td><td>{{ sc(i.sort_code) }} {{ i.account_no }}</td><td class="n">{{ gbp(+i.amount) }}</td></tr> }</table></details>
        <div class="actions">
          @if (p.status === 'Awaiting approval' && session.finance()) {
            @if (p.created_by !== me() && (+p.total <= limit || session.top())) { <ion-button size="small" (click)="decide(p, true)">Approve</ion-button><ion-button size="small" fill="outline" color="danger" (click)="decide(p, false)">Reject</ion-button> }
            @else { <span class="small muted">{{ +p.total > limit ? 'Waiting for the CEO or a senior manager' : 'Waiting for someone else to approve' }}</span> }
          }
          @if (p.status === 'Approved' && session.finance()) { <ion-button size="small" (click)="csv(p)">Bank file</ion-button><ion-button size="small" fill="outline" (click)="paid(p)">Mark paid</ion-button> }
          @if (p.status === 'Approved' || p.status === 'Paid') { <ion-button class="vw" size="small" fill="outline" (click)="remit(p)">Remittances, PDF</ion-button> }
          @if ((p.status === 'Awaiting approval' || p.status === 'Approved') && session.finance()) { <ion-button size="small" fill="clear" (click)="cancel(p)">Cancel run</ion-button> }
        </div>
      </div>
    }
    @if (runs().length > shown().length) { <ion-button class="vw" size="small" fill="clear" (click)="more.set(more() + 20)">Show older runs</ion-button> }
  </div>
  }`,
  styles: [`.pr { display: flex; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--line); } .tick { display: flex; gap: 10px; align-items: flex-start; flex: 1 1 280px; min-width: 0; cursor: pointer; } .tick input { width: 22px; height: 22px; flex: none; accent-color: #6d8f22; } .tick .small { display: block; }
    .rt { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; } .bad { color: var(--crit); } .bkf { flex: 1 1 100%; } .fm { gap: 16px 12px; margin: 14px 0; } .warnbox { background: var(--warn-bg); color: var(--ink); border-radius: 10px; padding: 8px 12px; }
    .mk { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; background: var(--accent-soft); border-radius: 12px; padding: 12px 14px; margin: 12px 0; } .mk ion-input { max-width: 190px; } .mk > div { flex: 1 1 200px; } .big { font-size: 20px; }
    h3 { margin: 18px 0 6px; font: 700 15px var(--display); } .run { border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; margin: 8px 0; } .run p { margin: 4px 0; } summary { cursor: pointer; font-weight: 600; font-size: 13px; min-height: 28px; } table { width: 100%; font-size: 13px; border-collapse: collapse; } td { padding: 5px 6px 5px 0; border-top: 1px solid var(--line); } .n { text-align: right; white-space: nowrap; }`],
})
export class PaymentRunsComponent implements OnDestroy {
  private readonly _serial = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); readonly session = inject(Session);
  readonly b = input.required<Building>(); readonly invoices = input.required<Invoice[]>(); readonly people = input<Profile[]>([]);
  readonly changed = output<void>();
  readonly gbp = gbp; readonly sc = sc; readonly fmtDate = fmtDate; readonly today = today; readonly limit = LIMIT; readonly limitText = limitText;
  readonly runs = signal<PaymentRun[]>([]); readonly banks = signal<ContractorBank[]>([]); readonly picked = signal(new Set<string>()); readonly busy = signal(false); readonly more = signal(5);
  readonly bk = signal<{ id: string; inv: string; name: string; sort: string; no: string } | null>(null);
  payOn = today();
  readonly me = computed(() => this.session.me()?.id);
  readonly shown = computed(() => this.runs().slice(0, this.more()));
  private inRun = computed(() => new Map(this.runs().filter(p => p.status === 'Awaiting approval' || p.status === 'Approved').flatMap(p => p.items.map(i => [i.invoice_id, p.ref] as [string, string]))));
  readonly due = computed(() => this.invoices().filter(v => v.status === 'Approved' && !this.inRun().has(v.id)).sort((a, z) => a.date.localeCompare(z.date)));
  readonly pickedSum = computed(() => r2(this.due().filter(v => this.picked().has(v.id)).reduce((n, v) => n + +v.amount, 0)));
  private off = this.api.onChange(t => { if (['payment_runs', 'contractors', 'invoices', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { arrival(); const s = linkParam('spot'), i = this.runs().findIndex(r => r.id === s); if (i >= untracked(() => this.more())) this.more.set(i + 1); });
    effect(() => { this.b().id; this.picked.set(new Set()); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { if (!this.session.finance() && !this.session.auditor()) return; const [r, k] = await Promise.all([this.api.paymentRuns(this.b().id).catch(() => []), this.api.contractorBank().catch(() => [])]); this.runs.set(r); this.banks.set(k); }
  sum(L: Invoice[]) { return r2(L.reduce((n, v) => n + +v.amount, 0)); }
  who(id: string | null) { return this.people().find(p => p.id === id)?.short_name ?? 'someone'; }
  tone(p: PaymentRun) { return p.status === 'Paid' ? 'success' : p.status === 'Awaiting approval' ? 'warning' : p.status === 'Approved' ? '' : 'danger'; }
  bankOf(v: Invoice) { return this.banks().find(k => k.contractor_id === v.contractor_id) ?? null; }
  /** Why this invoice cannot be ticked yet. */
  stop(v: Invoice) {
    if (v.from_contractor && v.vat == null) return 'Sent before VAT was recorded. Check the total and pay it by hand.';
    if (!v.contractor_id) return 'Not on the contractors list, so pay it by hand.';
    const k = this.bankOf(v); return !k ? 'No bank details yet.' : !k.checked_by ? (k.set_by === this.me() ? 'You entered the bank details. Someone else must check them.' : 'Bank details need checking.') : '';
  }
  toggle(id: string) { this.picked.update(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }); }
  edit(v: Invoice) { const k = this.bankOf(v); this.bk.set({ id: v.contractor_id!, inv: v.id, name: k?.account_name ?? v.supplier, sort: k ? sc(k.sort_code) : '', no: k?.account_no ?? '' }); }
  async saveBank(v: Invoice) {
    const f = this.bk()!; if (!/^\D*(\d\D*){6}$/.test(f.sort)) return this.ui.say('A sort code is 6 digits, like 20-45-10.', true); if (!/^\d{8}$/.test(String(f.no).trim())) return this.ui.say('An account number is 8 digits.', true);
    if (!await this.ui.sure('Save these bank details?', [['Supplier', v.supplier], ['Account', `${f.name}, ${f.sort}, ${f.no}`], ['What happens', 'Nothing can be paid to them until a different person has checked them.']], 'Yes, save')) return;
    if (await this.ui.run(() => this.api.setContractorBank(f.id, f.name, f.sort, String(f.no)).then(() => true), 'Saved. Ask someone else to check them.')) { this.bk.set(null); this.load(); }
  }
  async check(v: Invoice, k: ContractorBank) {
    const how = await this.ui.ask(`Are these right for ${v.supplier}?`, `${k.account_name}, sort code ${sc(k.sort_code)}, account ${k.account_no}. Ring the supplier on a number ${CO.short} already had. Say who confirmed them.`, { placeholder: 'e.g. Rang the office, spoke to Jo' }, 'Yes, checked');
    if (how === null) return; if (!how) return this.ui.say('Say how you checked.', true);
    if (await this.ui.run(() => this.api.checkContractorBank(k.contractor_id, how).then(() => true), 'Bank details checked')) this.load();
  }
  async make() {
    const L = this.due().filter(v => this.picked().has(v.id)), sup = [...new Set(L.map(v => v.supplier))];
    if (!this.payOn || this.payOn < today()) return this.ui.say('The payment date cannot be in the past.', true);
    if (!await this.ui.sure('Make this payment run?', [['Total', gbp(this.pickedSum())], ['Suppliers', sup.join(', ')], ['Pay on', fmtDate(this.payOn)], ['What happens', this.pickedSum() > LIMIT ? 'It goes to the CEO or a senior manager to approve. No money moves yet.' : 'It goes to someone else to approve. No money moves yet.']], 'Yes, make it')) return;
    this.busy.set(true); const ref = await this.ui.run(() => this.api.runCreate(this.b().id, L.map(v => v.id), this.payOn)); this.busy.set(false);
    if (ref) { this.ui.say(`${ref} sent for approval`); this.picked.set(new Set()); this.load(); }
  }
  async decide(p: PaymentRun, yes: boolean) {
    let why = '';
    if (yes) { if (!await this.ui.sure(`Approve ${p.ref}?`, [['Total', gbp(+p.total)], ['Paid to', p.items.map(i => `${i.supplier} ${gbp(+i.amount)}`).join('; ')], ['What happens', `${this.who(p.created_by)} can download the bank file and pay it.`]], 'Yes, approve')) return; }
    else { const w = await this.ui.ask(`Reject ${p.ref}?`, 'Say why. The person who made it sees this.', { placeholder: 'Reason' }, 'Reject'); if (w === null) return; if (!w) return this.ui.say('Give a reason for rejecting.', true); why = w; }
    if (await this.ui.run(() => this.api.runDecide(p.id, yes, why).then(() => true), yes ? `Approved ${p.ref}` : `${p.ref} rejected`)) this.load();
  }
  async paid(p: PaymentRun) {
    const d = await this.ui.ask(`Has the bank paid ${p.ref}?`, `${gbp(+p.total)} to ${new Set(p.items.map(i => i.supplier)).size} suppliers. Enter the day it left the account. Every invoice is marked paid and the contractors are told.`, { type: 'date', value: today(), max: today() }, 'Yes, paid');
    if (!d) return; if (await this.ui.run(() => this.api.runPaid(p.id, d).then(() => true), `${p.ref} recorded as paid`)) { this.load(); this.changed.emit(); }
  }
  async cancel(p: PaymentRun) {
    const why = await this.ui.ask(`Cancel ${p.ref}?`, p.status === 'Approved' ? 'Only cancel it if the bank file has not been paid. The invoices go back to the list above.' : 'The invoices go back to the list above.', { placeholder: 'Reason' }, 'Cancel run');
    if (why === null) return; if (!why) return this.ui.say('Give a reason for cancelling.', true); if (await this.ui.run(() => this.api.runCancel(p.id, why).then(() => true), `${p.ref} cancelled`)) this.load();
  }
  /** One line per invoice: name, sort code, account, amount, reference. Most banks' bulk upload lets you map these columns. */
  csv(p: PaymentRun) {
    const q = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`, clean = (s: string, n: number) => s.replace(/[^A-Za-z0-9 &.\-\/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
    const t = [['Payee name', 'Sort code', 'Account number', 'Amount', 'Reference'].join(','), ...p.items.map(i => [q(clean(i.account_name, 35)), q(sc(i.sort_code)), q(i.account_no), (+i.amount).toFixed(2), q(clean(i.inv_no || p.ref, 18))].join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob([t], { type: 'text/csv' })), a = document.createElement('a'); a.href = url; a.download = `Payment_run_${p.ref}_${fileSafe(this.b().name)}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    this.ui.say('Bank file downloaded. Check the total in your bank before you pay.');
  }
  async remit(p: PaymentRun) {
    const doc = await newDoc(), S = [...new Set(p.items.map(i => i.supplier))];
    S.forEach((s, k) => {
      if (k) doc.addPage(); const L = p.items.filter(i => i.supplier === s);
      doc.setFillColor(58, 62, 66); doc.rect(0, 0, 595, 64, 'F'); doc.setFillColor(157, 195, 60); doc.rect(0, 64, 595, 4, 'F');
      doc.setTextColor(255); doc.setFontSize(16); doc.text(CO.trading, 40, 30); doc.setFontSize(11); doc.text('Remittance advice', 40, 48);
      doc.setTextColor(30); doc.setFontSize(11); doc.text(s, 40, 100); doc.setFontSize(10); doc.text(`Payment run ${p.ref}, ${p.paid_on ? 'paid on ' + fmtDate(p.paid_on) : 'to be paid on ' + fmtDate(p.pay_on)}`, 40, 118); doc.text(`For work at ${this.b().name}`, 40, 133);
      doc.text(`To ${L[0].account_name}, account ending ${L[0].account_no.slice(-4)}`, 40, 148);
      (doc as any).autoTable({ startY: 166, margin: { left: 40, right: 40 }, head: [['Your invoice', 'Amount paid']], body: L.map(i => [i.inv_no || 'No number', gbp(+i.amount)]), foot: [['Total', gbp(r2(L.reduce((n, i) => n + +i.amount, 0)))]], styles: { fontSize: 10, cellPadding: 6 }, headStyles: { fillColor: [58, 62, 66] }, footStyles: { fillColor: [237, 243, 224], textColor: [30, 30, 30], fontStyle: 'bold' }, columnStyles: { 1: { halign: 'right' } },
        didParseCell: (d: any) => { if (d.column.index === 1) d.cell.styles.halign = 'right'; } });
    });
    pageNumbers(doc); save(doc, `Remittances_${p.ref}_${fileSafe(this.b().name)}`);
  }
}
