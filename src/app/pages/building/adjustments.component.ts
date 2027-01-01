import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Adjustment, Building, Demand, LIMIT, Profile, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { styledExcel } from '../../shared/excel';
import { fmtDate, today } from '../../shared/format';
import { serial } from '../../shared/fresh';
import { fileSafe } from '../../shared/pdf';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100 || 0;

/** V21.1: credit notes, refunds and write offs. One person raises, a different person with accounts access decides. */
@Component({
  selector: 'app-adjustments',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Credit notes, refunds and write offs</h2><div class="actions" style="margin:0">
      @if (list().length) { <ion-button class="vw" size="small" fill="outline" (click)="excel()">Excel</ion-button> }
      <ion-button size="small" (click)="open.set(!open())">{{ open() ? 'Cancel' : 'Raise one' }}</ion-button></div></div>
    <p class="small muted">A credit note reduces a demand. A refund pays back a flat in credit. A write off gives up a debt. Nothing changes until someone else approves it.</p>
    @if (open()) {
      <div class="grid2 fm">
        <ion-select fill="outline" label="What" labelPlacement="stacked" interface="popover" [(ngModel)]="f.kind" (ionChange)="f.demand_id = null">@for (k of kinds; track k) { <ion-select-option [value]="k">{{ k }}</ion-select-option> }</ion-select>
        <ion-select fill="outline" label="Flat" labelPlacement="stacked" interface="popover" [(ngModel)]="f.unit_id" (ionChange)="f.demand_id = null">@for (u of flats(); track u.id) { <ion-select-option [value]="u.id">Flat {{ u.unit }}, {{ u.leaseholder || 'no leaseholder' }} ({{ bal(u) }})</ion-select-option> }</ion-select>
        @if (f.kind === 'Credit note') { <ion-select fill="outline" label="Against demand" labelPlacement="stacked" interface="popover" [(ngModel)]="f.demand_id">@for (d of flatDemands(); track d.id) { <ion-select-option [value]="d.id">{{ d.ref }}, {{ d.kind }}, {{ gbp(d.amount) }}{{ left(d) < d.amount ? ', ' + gbp(left(d)) + ' left' : '' }}</ion-select-option> }</ion-select> }
        <ion-input fill="outline" label="Amount (£)" labelPlacement="stacked" type="number" min="0.01" step="0.01" [(ngModel)]="f.amount" />
      </div>
      <ion-textarea fill="outline" label="Why (the approver and the auditor read this)" labelPlacement="stacked" [(ngModel)]="f.why" [autoGrow]="true" maxlength="500" />
      <div class="actions"><ion-button (click)="raise()" [disabled]="busy()">Send for approval</ion-button></div>
    }
    @for (a of list(); track a.id) {
      <div class="aj" [attr.data-spot]="a.id">
        <div><b>{{ a.kind }} {{ a.ref }}</b> · {{ gbp(+a.amount) }} · Flat {{ flat(a.unit_id) }}@if (a.demand_id) { · demand {{ dem(a.demand_id) }} }
          <div class="small muted">{{ a.reason }}</div>
          <div class="small muted">Raised by {{ who(a.raised_by) }}, {{ fmtDate(a.raised_at.slice(0, 10)) }}@if (a.decided_by) { · {{ a.status === 'Rejected' ? 'rejected' : 'approved' }} by {{ who(a.decided_by) }}, {{ fmtDate(a.decided_at!.slice(0, 10)) }} }@if (a.decided_reason) { : {{ a.decided_reason }} }@if (a.reversed_reason) { · reversed {{ fmtDate(a.reversed_at!.slice(0, 10)) }}: {{ a.reversed_reason }} }</div></div>
        <div class="actions" style="margin:0"><span [class]="'pill ' + tone(a)">{{ a.status }}</span>
          @if (a.status === 'Awaiting approval' && canDecide(a)) { <ion-button size="small" (click)="decide(a, true)">Approve</ion-button><ion-button size="small" fill="outline" color="danger" (click)="decide(a, false)">Reject</ion-button> }
          @else if (a.status === 'Awaiting approval') { <span class="small muted">{{ a.raised_by === me() ? 'Waiting for someone else' : +a.amount > limit ? 'Waiting for the CEO or a senior manager' : 'Waiting for the accountant' }}</span> }
          @if (a.status === 'Approved' && session.finance()) { <ion-button size="small" fill="clear" (click)="reverse(a)">Reverse</ion-button> }
        </div>
      </div>
    } @empty { @if (!open()) { <p class="muted small">None yet.</p> } }
  </div>`,
  styles: [`.fm { gap: 16px 12px; margin: 14px 0; } .aj { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--line); } .aj > div:first-child { flex: 1 1 260px; min-width: 0; }`],
})
export class AdjustmentsComponent implements OnDestroy {
  private readonly _serial = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); readonly session = inject(Session);
  readonly b = input.required<Building>(); readonly units = input.required<Unit[]>(); readonly people = input<Profile[]>([]);
  readonly changed = output<void>();
  readonly kinds: Adjustment['kind'][] = ['Credit note', 'Refund', 'Write off']; readonly gbp = gbp; readonly fmtDate = fmtDate; readonly limit = LIMIT;
  readonly list = signal<Adjustment[]>([]); readonly demands = signal<Demand[]>([]); readonly open = signal(false); readonly busy = signal(false);
  readonly me = computed(() => this.session.me()?.id);
  f: { kind: Adjustment['kind']; unit_id: string | null; demand_id: string | null; amount: number | null; why: string } = { kind: 'Credit note', unit_id: null, demand_id: null, amount: null, why: '' };
  private off = this.api.onChange(t => { if (['adjustments', 'demands', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b().id; this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { const id = this.b().id; const [a, d] = await Promise.all([this.api.adjustments(id).catch(() => []), this.api.demands(id).catch(() => [])]); this.list.set(a); this.demands.set(d); }
  flats() { return this.units().filter(u => this.f.kind === 'Refund' ? +u.balance < 0 : this.f.kind === 'Write off' ? +u.balance > 0 : this.demands().some(d => d.unit_id === u.id && d.status === 'Issued' && +d.amount > 0)); }
  flatDemands() { return this.demands().filter(d => d.unit_id === this.f.unit_id && d.status === 'Issued' && this.left(d) > 0 && +d.amount > 0); }
  left(d: Demand) { return r2(+d.amount - this.list().filter(a => a.demand_id === d.id && a.status === 'Approved').reduce((n, a) => n + +a.amount, 0)); }
  bal(u: Unit) { return +u.balance < 0 ? gbp(-u.balance) + ' in credit' : 'owes ' + gbp(+u.balance); }
  flat(id: string) { return this.units().find(u => u.id === id)?.unit ?? '?'; }
  dem(id: string) { return this.demands().find(d => d.id === id)?.ref ?? ''; }
  who(id: string | null) { return this.people().find(p => p.id === id)?.short_name ?? 'someone'; }
  tone(a: Adjustment) { return a.status === 'Approved' ? 'success' : a.status === 'Awaiting approval' ? 'warning' : 'danger'; }
  canDecide(a: Adjustment) { return this.session.finance() && a.raised_by !== this.me() && (+a.amount <= LIMIT || this.session.top()); }
  private after(a: { kind: string; amount: number; unit_id: string }) { const u = this.units().find(x => x.id === a.unit_id), n = u ? r2(+u.balance + (a.kind === 'Refund' ? +a.amount : -a.amount)) : 0; return u ? `Balance goes from ${gbp(+u.balance)} to ${gbp(n)}.` : ''; }
  async raise() {
    const f = this.f, u = this.units().find(x => x.id === f.unit_id), amount = r2(+(f.amount ?? 0));
    if (!u) return this.ui.say('Choose the flat.', true); if (f.kind === 'Credit note' && !f.demand_id) return this.ui.say('Choose the demand.', true);
    if (!(amount > 0)) return this.ui.say('Enter the amount.', true); if (!f.why.trim()) return this.ui.say('Say why.', true);
    if (!await this.ui.sure(`Send this ${f.kind.toLowerCase()} for approval?`, [['Flat', `Flat ${u.unit}, ${u.leaseholder ?? 'no leaseholder'}`], ...(f.demand_id ? [['Demand', this.dem(f.demand_id)] as [string, string]] : []), ['Amount', gbp(amount)], ['Why', f.why.trim()], ['When approved', this.after({ kind: f.kind, amount, unit_id: u.id }) + (f.kind === 'Refund' ? ' You then pay it from the client account.' : '')]], 'Yes, send it')) return;
    this.busy.set(true); const ref = await this.ui.run(() => this.api.adjustRaise(u.id, f.kind, amount, f.why.trim(), f.demand_id)); this.busy.set(false);
    if (ref) { this.ui.say(`${ref} sent for approval`); this.open.set(false); this.f = { kind: f.kind, unit_id: null, demand_id: null, amount: null, why: '' }; this.load(); }
  }
  async decide(a: Adjustment, yes: boolean) {
    let why = '';
    if (yes) { if (!await this.ui.sure(`Approve ${a.kind.toLowerCase()} ${a.ref}?`, [['Flat', 'Flat ' + this.flat(a.unit_id)], ['Amount', gbp(+a.amount)], ['Why', a.reason], ['What happens', this.after(a) + (a.kind === 'Refund' ? ' Pay the refund from the client account, then match it when it appears on the statement.' : a.kind === 'Write off' ? ' It shows as a cost in the ledger. It is not added to the other flats.' : '')]], 'Yes, approve')) return; }
    else { const w = await this.ui.ask(`Reject ${a.ref}?`, 'Say why. The person who raised it sees this.', { placeholder: 'Reason' }, 'Reject'); if (w === null) return; if (!w) return this.ui.say('Give a reason for rejecting.', true); why = w; }
    if (await this.ui.run(() => this.api.adjustDecide(a.id, yes, why).then(() => true), yes ? `Approved ${a.ref}` : `${a.ref} rejected`)) { this.load(); this.changed.emit(); }
  }
  async reverse(a: Adjustment) {
    const why = await this.ui.ask(`Reverse ${a.ref}?`, `${gbp(+a.amount)}, flat ${this.flat(a.unit_id)}. The balance goes back to what it was. Both entries stay in the ledger.`, { placeholder: 'Reason' }, 'Reverse');
    if (why === null) return; if (!why) return this.ui.say('Give a reason for reversing.', true);
    if (await this.ui.run(() => this.api.adjustReverse(a.id, why).then(() => true), `${a.ref} reversed`)) { this.load(); this.changed.emit(); }
  }
  excel() {
    styledExcel(`Credit_notes_refunds_write_offs_${fileSafe(this.b().name)}_${today()}`, this.session.label(), [{ name: 'Adjustments', title: `Credit notes, refunds and write offs, ${this.b().name}`, head: ['Reference', 'Kind', 'Flat', 'Demand', 'Amount', 'Status', 'Why', 'Raised by', 'Raised', 'Decided by', 'Decided', 'Posted', 'Reversed', 'Reason'], money: [4],
      rows: this.list().map(a => [a.ref, a.kind, this.flat(a.unit_id), a.demand_id ? this.dem(a.demand_id) : '', +a.amount, a.status, a.reason, this.who(a.raised_by), a.raised_at.slice(0, 10), a.decided_by ? this.who(a.decided_by) : '', a.decided_at?.slice(0, 10) ?? '', a.posted_on ?? '', a.reversed_at?.slice(0, 10) ?? '', a.reversed_reason ?? a.decided_reason ?? '']) }]);
  }
}
