import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Contract, Contractor } from '../../core/models';
import { CONTRACT_SERVICES, monthsText, TERM_MONTHS } from '../../shared/contract-services';
import { fmtDate, today } from '../../shared/format';
import { Ui } from '../../shared/ui';

const plus = (n: number, from = Date.now()) => new Date(from + n * 864e5).toISOString().slice(0, 10);
const HEADS = ['Cleaning and grounds', 'Repairs and maintenance', 'Lifts', 'Utilities', 'Insurance', 'Fire and safety', 'Management fee'];
/** What the form starts from: a contract to replace or renew, or a contractor's own request. */
export interface ContractSeed { contract?: Contract | null; ask?: any | null; }

/** V23.4: ask contractors to price a contract by the year (cleaning, lifts, fire and so on). */
@Component({
  selector: 'app-contract-quote-form',
  imports: [FormsModule, IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <div class="card-pad cqf">
    <h3>{{ old() ? 'Get quotes to renew or replace: ' + old()!.service : 'Get quotes for a contract' }}</h3>
    @if (old(); as o) { <p class="small muted">Held by {{ name(o.contractor_id) }}{{ o.end_date ? ', ends ' + fmtDate(o.end_date) : ', rolling' }}, {{ o.notice_days }} days notice{{ o.annual_value != null ? ', ' + gbp(+o.annual_value) + ' a year now' : '' }}. Contractors are not shown this price.</p> }
    @if (!old()) { <div class="svcs" role="group" aria-label="Service">@for (s of services; track s.t) { <button type="button" [class.on]="d.service === s.t" (click)="choose(s)">{{ s.t }}</button> }</div> }
    <div class="grid2">
      <ion-input fill="outline" label="Service" labelPlacement="stacked" placeholder="e.g. Cleaning" [(ngModel)]="d.service" maxlength="120" />
      <ion-select fill="outline" label="Paid from" labelPlacement="stacked" interface="popover" [(ngModel)]="d.heading">@for (h of headsAll(); track h) { <ion-select-option [value]="h">{{ h }}</ion-select-option> }</ion-select>
      <ion-input fill="outline" label="Quotes due by" labelPlacement="stacked" type="date" [min]="today" [(ngModel)]="d.due_by" />
      <ion-input fill="outline" label="Contract starts" labelPlacement="stacked" type="date" [min]="d.due_by || today" [(ngModel)]="d.start" />
      <ion-select fill="outline" label="Length" labelPlacement="stacked" interface="popover" [(ngModel)]="d.months">@for (m of terms; track m[0]) { <ion-select-option [value]="m[0]">{{ m[1] }}</ion-select-option> }</ion-select>
      <ion-select fill="outline" label="At the end" labelPlacement="stacked" interface="popover" [(ngModel)]="d.renewal"><ion-select-option value="Fixed term">It ends</ion-select-option><ion-select-option value="Rolls yearly">Rolls yearly</ion-select-option><ion-select-option value="Rolls monthly">Rolls monthly</ion-select-option></ion-select>
      <ion-input fill="outline" label="Notice (days)" labelPlacement="stacked" type="number" min="0" max="365" [(ngModel)]="d.notice_days" />
      <ion-input fill="outline" label="How often" labelPlacement="stacked" placeholder="e.g. Twice a week" [(ngModel)]="d.visits" maxlength="80" />
    </div>
    <ion-textarea fill="outline" label="What to price" labelPlacement="stacked" placeholder="What is included, hours, access, anything they must provide" [(ngModel)]="d.scope" [autoGrow]="true" maxlength="2000" />
    @if (+d.months > 12) { <p class="warnbox small">Longer than 12 months: if any leaseholder would pay more than £100 a year towards this contract, a section 20 consultation is needed before you sign.</p> }
    <h3 class="sub">Ask these contractors</h3>
    <div class="cons">
      @for (c of sorted(); track c.id) {
        <label [class.off]="expired(c)"><ion-checkbox [(ngModel)]="d.cons[c.id]" [disabled]="expired(c) || c.id === ask()?.contractor_id" labelPlacement="end">{{ c.name }}<span class="muted">{{ c.trade ? ' · ' + c.trade : '' }}{{ c.id === old()?.contractor_id ? ' · has it now' : '' }}{{ c.id === ask()?.contractor_id ? ' · asked to quote' : '' }}{{ expired(c) ? ' · insurance expired' : '' }}</span></ion-checkbox></label>
      } @empty { <p class="muted">Add a contractor first.</p> }
    </div>
    <p class="small muted">Three quotes is good practice. Each contractor gives one price a year, and you see them side by side.</p>
    <div class="actions"><ion-button (click)="send()">Send request{{ n() > 1 ? 's to ' + n() : '' }}</ion-button><ion-button fill="clear" (click)="closed.emit()">Cancel</ion-button></div>
  </div>`,
  styles: [`
    .cqf { margin-bottom: 12px; } h3 { margin: 0 0 6px; } .sub { margin: 14px 0 6px; font-size: 15px; } .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 16px 12px; margin: 14px 0 16px; }
    .svcs { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 12px; } .svcs button { border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 999px; padding: 8px 13px; min-height: 38px; font: 13.5px var(--body); cursor: pointer; }
    .svcs button.on { background: var(--brand); border-color: var(--brand); color: var(--on-brand, #fff); font-weight: 600; }
    .cons { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr)); gap: 4px 16px; } .cons label.off { opacity: .55; } .cons ion-checkbox { width: 100%; } .cons ion-checkbox::part(label) { white-space: normal; overflow: visible; margin-inline-end: 0; }
    .warnbox { background: var(--warn-bg); color: var(--ink); border-left: 3px solid var(--warn); border-radius: 8px; padding: 8px 12px; }
  `],
})
export class ContractQuoteFormComponent {
  private api = inject(DataApi); private ui = inject(Ui);
  readonly b = input.required<Building>(); readonly heads = input<string[]>([]); readonly cons = input<Contractor[]>([]); readonly seed = input<ContractSeed>({});
  readonly sent = output<any>(); readonly closed = output<void>();
  readonly services = CONTRACT_SERVICES; readonly terms = TERM_MONTHS; readonly today = today(); readonly fmtDate = fmtDate;
  readonly ask = computed(() => this.seed().ask ?? null); readonly old = signal<Contract | null>(null);
  readonly headsAll = computed(() => [...new Set([...this.heads(), ...(this.heads().length ? [] : HEADS), ...(this.old()?.heading ? [this.old()!.heading!] : [])])]);
  /** The one who holds it and the same trade first. */
  readonly sorted = computed(() => { const o = this.old(), t = this.cons().find(c => c.id === (o?.contractor_id ?? this.ask()?.contractor_id))?.trade ?? '', r = (c: Contractor) => c.id === this.ask()?.contractor_id || c.id === o?.contractor_id ? 0 : t && c.trade === t ? 1 : 2;
    return this.cons().slice().sort((a, z) => r(a) - r(z) || a.name.localeCompare(z.name)); });
  d: { service: string; scope: string; heading: string; start: string; months: number; visits: string; renewal: string; notice_days: number; due_by: string; cons: Record<string, boolean> } = this.blank();
  private blank() { return { service: '', scope: '', heading: '', start: plus(45), months: 12, visits: '', renewal: 'Fixed term', notice_days: 90, due_by: plus(14), cons: {} as Record<string, boolean> }; }
  constructor() {
    effect(() => {
      const s = this.seed(), a = s.ask, b = this.b().id; this.d = this.blank(); this.old.set(null);
      if (a) { this.d.service = a.service; this.d.cons = { [a.contractor_id]: true }; this.preset(a.service); }
      if (s.contract) this.from(s.contract);
      else if (a?.contract_id) this.api.list<Contract>('contracts', b).then(L => { const c = L.find(x => x.id === a.contract_id); if (c) this.from(c); }).catch(() => undefined);
      if (!this.d.heading) this.d.heading = this.heads()[0] ?? HEADS[1];
    });
  }
  private from(c: Contract) {
    this.old.set(c); const d = this.d; d.service = c.service; d.cons = { ...d.cons, [c.contractor_id]: true }; this.preset(c.service); if (c.heading) d.heading = c.heading; d.notice_days = c.notice_days; d.renewal = c.renewal;
    if (c.end_date && plus(1, Date.parse(c.end_date + 'T12:00:00Z')) > plus(3)) { d.start = plus(1, Date.parse(c.end_date + 'T12:00:00Z')); if (d.due_by > d.start) d.due_by = plus(Math.max(1, Math.floor((Date.parse(d.start) - Date.now()) / 864e5 / 2))); }
  }
  private preset(t: string) { const w = t.toLowerCase(), s = CONTRACT_SERVICES.find(x => x.t.toLowerCase() === w) ?? CONTRACT_SERVICES.find(x => x.t.toLowerCase().split(' ')[0] === w.split(' ')[0]); if (s) { if (!this.d.scope) this.d.scope = s.scope; this.d.visits ||= s.visits; this.d.heading = this.headsAll().find(h => s.head.test(h)) ?? this.d.heading; } }
  choose(s: { t: string; scope: string }) { const mine = this.d.scope && !CONTRACT_SERVICES.some(x => x.scope === this.d.scope); this.d.service = s.t; if (!mine) this.d.scope = ''; this.d.visits = ''; this.preset(s.t); }
  gbp(n: number) { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(n); }
  name(id: string) { return this.cons().find(c => c.id === id)?.name ?? 'a contractor'; }
  expired(c: Contractor) { return !!c.insurance_expiry && c.insurance_expiry < this.today; }
  private picked() { return this.cons().filter(c => this.d.cons[c.id] && !this.expired(c)); }
  n() { return this.picked().length; }
  async send() {
    const d = this.d, P = this.picked();
    if (d.service.trim().length < 3) return this.ui.say('Choose or type the service.', true); if (d.scope.trim().length < 3) return this.ui.say('Describe what to price.', true);
    if (!d.due_by || !d.start) return this.ui.say('Give the date quotes are due and the date the contract starts.', true); if (d.start < d.due_by) return this.ui.say('The contract cannot start before the quotes are due.', true);
    if (!P.length) return this.ui.say('Choose at least one contractor to ask.', true);
    if (!await this.ui.sure(`Ask ${P.length} contractor${P.length === 1 ? '' : 's'} to quote?`, [['Contract', d.service.trim()], ['Runs', `${monthsText(d.months)} from ${fmtDate(d.start)}`], ['Contractors', P.map(c => c.name).join(', ')], ['Due by', fmtDate(d.due_by)],
      ['Then', `Each gets an alert and gives a price a year in their account.${this.ask()?.price ? ' The price already offered is put in for them.' : ''}`]], 'Yes, send')) return;
    const r = await this.ui.run(() => this.api.contractQuote(this.b().id, { service: d.service.trim(), scope: d.scope.trim(), heading: d.heading, start: d.start, months: +d.months, visits: d.visits.trim(), renewal: d.renewal, notice_days: Math.round(+d.notice_days || 0), due_by: d.due_by, contractors: P.map(c => c.id), contract_id: this.old()?.id ?? null, ask_id: this.ask()?.id ?? null }), 'Sent. You are alerted as prices come in');
    if (r) this.sent.emit(r);
  }
}
