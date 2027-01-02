import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, ComplianceItem, Contract, contractState, Contractor, Invoice, yearEndOf, yearStartOf, yeMonth } from '../../core/models';
import { Session } from '../../core/session';
import { addDays } from '../../shared/dates';
import { fmtDate, today } from '../../shared/format';
import { Ui } from '../../shared/ui';
import { compStatus } from './compliance.component';
import { contractsExcel, contractsPdf } from '../../shared/contracts-export';

const m0 = (n: number | null) => n == null ? 'Not recorded' : new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(n);
const HEADS = ['Cleaning and grounds', 'Repairs and maintenance', 'Lifts', 'Utilities', 'Insurance', 'Fire and safety', 'Management fee'];

/** Live contracts for the building: who holds each one, until when, what it costs, and the compliance items it covers. */
@Component({
  selector: 'app-contracts',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea, IonCheckbox],
  template: `
  <div class="tiles three">
    <div class="tile"><span>Live contracts</span><b>{{ live().length }}</b></div>
    <div class="tile" [class.alert]="notice().length"><span>Notice or renewal due</span><b>{{ notice().length }}</b></div>
    <div class="tile"><span>Value a year</span><b>{{ m0(value()) }}</b></div>
  </div>
  <div class="card-pad">
    <div class="row-head"><h2>Contracts</h2>
      <div class="actions" style="margin:0">
        <ion-button class="vw" size="small" fill="outline" (click)="dl('pdf', false)">Contracts, PDF</ion-button><ion-button class="vw" size="small" fill="outline" (click)="dl('xlsx', false)">Contracts, Excel</ion-button>
        <ion-button class="vw" size="small" fill="clear" (click)="dl('pdf', true)">All buildings, PDF</ion-button><ion-button class="vw" size="small" fill="clear" (click)="dl('xlsx', true)">All buildings, Excel</ion-button>
        @if (session.staff()) { <ion-button size="small" (click)="quotes.emit(null)">Get quotes</ion-button> }
        @if (session.staff()) { <ion-button size="small" fill="outline" (click)="edit(null)">{{ form() && !form().id ? 'Cancel' : 'Add contract' }}</ion-button> }
      </div>
    </div>
    <p class="muted small">Every service contract on {{ b().name }}: who holds it, until when, the notice to give, and the compliance items it covers. Contracts are ended with a reason, never deleted.</p>
    @if (form(); as f) { @if (!f.id) { <div class="form">
      <h3>New contract</h3>
      <div class="grid2">
        <ion-select fill="outline" label="Contractor" labelPlacement="stacked" interface="popover" [(ngModel)]="f.contractor_id">@for (k of cons(); track k.id) { <ion-select-option [value]="k.id">{{ k.name }}{{ k.trade ? ' · ' + k.trade : '' }}</ion-select-option> }</ion-select>
        <ion-input fill="outline" label="Service" labelPlacement="stacked" [(ngModel)]="f.service" maxlength="120" placeholder="e.g. Lift maintenance" />
        <ion-input fill="outline" label="Contract ref" labelPlacement="stacked" [(ngModel)]="f.ref" maxlength="40" />
        <ion-select fill="outline" label="Paid from" labelPlacement="stacked" interface="popover" [(ngModel)]="f.heading">@for (h of heads; track h) { <ion-select-option [value]="h">{{ h }}</ion-select-option> }</ion-select>
        <ion-input fill="outline" label="Starts" labelPlacement="stacked" type="date" [(ngModel)]="f.start_date" />
        <ion-input fill="outline" label="Ends (blank if rolling)" labelPlacement="stacked" type="date" [(ngModel)]="f.end_date" />
        <ion-select fill="outline" label="Renewal" labelPlacement="stacked" interface="popover" [(ngModel)]="f.renewal"><ion-select-option value="Fixed term">Fixed term</ion-select-option><ion-select-option value="Rolls yearly">Rolls yearly</ion-select-option><ion-select-option value="Rolls monthly">Rolls monthly</ion-select-option></ion-select>
        <ion-input fill="outline" label="Notice (days)" labelPlacement="stacked" type="number" min="0" max="365" [(ngModel)]="f.notice_days" />
        <ion-input fill="outline" label="Value a year (£)" labelPlacement="stacked" type="number" min="0" [(ngModel)]="f.annual_value" />
        <ion-input fill="outline" label="Contact name" labelPlacement="stacked" [(ngModel)]="f.contact_name" />
        <ion-input fill="outline" label="Contact phone" labelPlacement="stacked" [(ngModel)]="f.contact_phone" />
        <ion-input fill="outline" label="Contact email" labelPlacement="stacked" type="email" [(ngModel)]="f.contact_email" />
      </div>
      <ion-textarea fill="outline" label="Notes" labelPlacement="stacked" [(ngModel)]="f.notes" maxlength="500" [autoGrow]="true" />
      <p class="small"><b>Compliance items it covers</b></p>
      <div class="links">@for (c of comp(); track c.id) { <ion-checkbox labelPlacement="end" [checked]="f.links.includes(c.id)" (ionChange)="toggle(f, c.id)">{{ c.item }}</ion-checkbox> }</div>
      <div class="actions"><ion-button (click)="save()">Save contract</ion-button><ion-button fill="clear" (click)="form.set(null)">Cancel</ion-button></div>
    </div> } }

    @for (k of sorted(); track k.c.id) {
      <div class="item" [id]="'ct-' + k.c.id" [attr.data-spot]="k.c.id" [class.focus]="focus() === k.c.id" [class.warnb]="k.s.state === 'Give notice'" [class.badb]="k.s.state === 'Expired'" [class.ended]="k.c.ended_on">
        <div class="top"><div><b class="svc">{{ k.c.service }}</b> <span class="muted small">{{ k.c.ref }}</span></div><span [class]="'pill ' + tone(k.s.state)">{{ label(k) }}</span></div>
        <div class="grid">
          <div><span>Held by</span><b>{{ k.who?.name ?? 'Contractor' }}</b>@if (k.who?.trade) { <small>{{ k.who!.trade }}</small> }@if (insWarn(k.who); as w) { <small class="bad">{{ w }}</small> }</div>
          <div><span>Contact</span><b>{{ k.c.contact_name || 'Not recorded' }}</b>@if (k.c.contact_phone) { <small>{{ k.c.contact_phone }}</small> }@if (k.c.contact_email) { <small>{{ k.c.contact_email }}</small> }</div>
          <div><span>Term</span><b>{{ fmtDate(k.c.start_date) }} to {{ k.c.end_date ? fmtDate(k.c.end_date) : 'rolling' }}</b><small>{{ k.c.renewal }}, {{ k.c.notice_days }} days notice</small></div>
          <div><span>Value a year</span><b>{{ m0(k.c.annual_value) }}</b>@if (k.c.heading) { <small>Paid from {{ k.c.heading }}</small> }</div>
          <div><span>Paid this year</span><b>{{ m0(k.paid) }}</b><small>{{ k.invN }} invoice{{ k.invN === 1 ? '' : 's' }}</small></div>
          @if (k.s.noticeBy && !k.c.ended_on) { <div><span>Give notice or renew by</span><b [class.bad]="k.s.noticeBy <= today">{{ fmtDate(k.s.noticeBy) }}</b></div> }
        </div>
        <div class="covers"><span class="small muted">Covers in compliance:</span>
          @for (c of k.links; track c.id) { <span [class]="'pill ' + cst(c)[1]">{{ c.item }} · {{ cst(c)[0] }}{{ c.due ? ' ' + fmtDate(c.due) : '' }}</span> } @empty { <span class="small muted">Nothing linked</span> }
          @if (k.links.length) { <a (click)="openCompliance.emit()">Open compliance</a> }
        </div>
        @if (k.c.notes) { <p class="small">{{ k.c.notes }}</p> }
        @if (next(k.c); as n) { <p class="small"><b>{{ n.contractor_id === k.c.contractor_id ? 'Renewed' : 'Taken over' }} from {{ fmtDate(n.start_date) }}</b> by {{ who(n) }}, {{ m0(n.annual_value) }} a year.</p> }
        @if (k.c.ended_on) { <p class="small bad">Ended {{ fmtDate(k.c.ended_on) }}: {{ k.c.ended_reason }}</p> }
        @if (session.staff() && !k.c.ended_on) {
          <div class="actions">@if (!k.c.replaced_by && !policy(k.c)) { <ion-button size="small" [fill]="k.s.state === 'Give notice' || k.s.state === 'Expired' ? 'solid' : 'outline'" (click)="quotes.emit(k.c)">Get quotes</ion-button> }<ion-button size="small" fill="outline" (click)="edit(k.c)">Edit</ion-button><ion-button size="small" fill="outline" (click)="task(k.c)">Renewal task</ion-button><ion-button size="small" fill="clear" color="danger" (click)="end(k.c)">End contract</ion-button></div>
        }
        @if (form()?.id === k.c.id && form(); as f) {
          <div class="form">
            <h3>Edit contract</h3>
            <div class="grid2">
              <ion-select fill="outline" label="Contractor" labelPlacement="stacked" interface="popover" [(ngModel)]="f.contractor_id">@for (x of cons(); track x.id) { <ion-select-option [value]="x.id">{{ x.name }}</ion-select-option> }</ion-select>
              <ion-input fill="outline" label="Service" labelPlacement="stacked" [(ngModel)]="f.service" maxlength="120" />
              <ion-input fill="outline" label="Contract ref" labelPlacement="stacked" [(ngModel)]="f.ref" maxlength="40" />
              <ion-input fill="outline" label="Starts" labelPlacement="stacked" type="date" [(ngModel)]="f.start_date" />
              <ion-input fill="outline" label="Ends (blank if rolling)" labelPlacement="stacked" type="date" [(ngModel)]="f.end_date" />
              <ion-input fill="outline" label="Notice (days)" labelPlacement="stacked" type="number" [(ngModel)]="f.notice_days" />
              <ion-input fill="outline" label="Value a year (£)" labelPlacement="stacked" type="number" [(ngModel)]="f.annual_value" />
              <ion-input fill="outline" label="Contact name" labelPlacement="stacked" [(ngModel)]="f.contact_name" />
              <ion-input fill="outline" label="Contact phone" labelPlacement="stacked" [(ngModel)]="f.contact_phone" />
              <ion-input fill="outline" label="Contact email" labelPlacement="stacked" [(ngModel)]="f.contact_email" />
            </div>
            <p class="small"><b>Compliance items it covers</b></p>
            <div class="links">@for (c of comp(); track c.id) { <ion-checkbox labelPlacement="end" [checked]="f.links.includes(c.id)" (ionChange)="toggle(f, c.id)">{{ c.item }}</ion-checkbox> }</div>
            <div class="actions"><ion-button (click)="save()">Save changes</ion-button><ion-button fill="clear" (click)="form.set(null)">Cancel</ion-button></div>
          </div>
        }
      </div>
    } @empty { <p class="muted">No contracts recorded yet.</p> }
  </div>`,
  styles: [`
    .item { padding: 14px 0; border-top: 1px solid var(--line); } .item.focus { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 8px; }
    .item.warnb { border-left: 3px solid var(--warn); padding-left: 10px; } .item.badb { border-left: 3px solid var(--crit); padding-left: 10px; } .item.ended { opacity: .65; }
    .top { display: flex; justify-content: space-between; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; } .svc { font: 700 15px var(--display); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px 14px; }
    .grid span { display: block; font-size: 12px; color: var(--muted); } .grid b { font-weight: 600; } .grid small { display: block; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; } .grid small.bad, b.bad, p.bad { color: var(--crit); }
    .covers { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 10px; } .covers a { color: var(--accent); font-weight: 600; cursor: pointer; text-decoration: underline; font-size: 13px; }
    .form { padding: 12px; border: 1px solid var(--line); border-radius: 12px; margin: 10px 0; } .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin-bottom: 10px; }
    .links { display: flex; flex-wrap: wrap; gap: 4px 18px; }
  `],
})
export class ContractsComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  readonly session = inject(Session);
  readonly b = input.required<Building>();
  readonly focus = input<string | null>(null);
  readonly openCompliance = output<void>();
  /** V23.4: get prices for a new contract (null) or to renew or replace this one. */
  readonly quotes = output<Contract | null>();
  next(c: Contract) { return c.replaced_by ? this.contracts().find(x => x.id === c.replaced_by) ?? null : null; }
  /** A policy is renewed through the broker, on Insurance renewals. */
  policy(c: Contract) { return /insur/i.test(c.service); }
  who(c: Contract) { return this.cons().find(k => k.id === c.contractor_id)?.name ?? 'a contractor'; }
  readonly m0 = m0; readonly fmtDate = fmtDate; readonly heads = HEADS; readonly cst = compStatus; readonly today = today();
  readonly contracts = signal<Contract[]>([]); readonly comp = signal<ComplianceItem[]>([]); readonly cons = signal<Contractor[]>([]); readonly inv = signal<Invoice[]>([]);
  readonly form = signal<any>(null);
  readonly rows = computed(() => {
    const t = today(), from = addDays(yearStartOf(yearEndOf(t, yeMonth(this.b()))), -1);
    return this.contracts().map(c => {
      const paidL = this.inv().filter(v => v.contractor_id === c.contractor_id && (v.status === 'Approved' || v.status === 'Paid') && v.date > from && (!c.heading || v.heading === c.heading));
      return { c, s: contractState(c, t), who: this.cons().find(k => k.id === c.contractor_id) ?? null, links: this.comp().filter(x => x.contract_id === c.id), paid: paidL.reduce((s, v) => s + +v.amount, 0), invN: paidL.length };
    });
  });
  readonly sorted = computed(() => { const order = { 'Give notice': 0, 'Expired': 1, 'Live': 2, 'Starts soon': 3, 'Ended': 4 } as const;
    return this.rows().slice().sort((a, z) => order[a.s.state] - order[z.s.state] || (a.c.end_date ?? '9').localeCompare(z.c.end_date ?? '9')); });
  readonly live = computed(() => this.rows().filter(r => r.s.state === 'Live' || r.s.state === 'Give notice'));
  readonly notice = computed(() => this.rows().filter(r => r.s.state === 'Give notice' || r.s.state === 'Expired'));
  readonly value = computed(() => this.live().reduce((s, r) => s + +(r.c.annual_value ?? 0), 0));
  private off = this.api.onChange(t => { if (['contracts', 'compliance', 'contractors', 'invoices', 'all'].includes(t)) this.load(); });
  constructor() {
    effect(() => { this.b(); this.load(); });
    effect(() => { const id = this.focus(); if (id && this.contracts().length) setTimeout(() => document.getElementById('ct-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200); });
  }
  ngOnDestroy() { this.off(); }
  /** Download this building's contracts, or every building you work on, as PDF or Excel. */
  async dl(kind: 'pdf' | 'xlsx', all: boolean) {
    const B = all ? await this.api.buildings() : [this.b()];
    await this.ui.run(() => kind === 'pdf' ? contractsPdf(this.api, B, this.session.label()) : contractsExcel(this.api, B, this.session.label()));
  }
  async load() {
    const b = this.b().id;
    const [c, x, k, v] = await Promise.all([this.api.list<Contract>('contracts', b), this.api.list<ComplianceItem>('compliance', b), this.api.contractors(), this.api.list<Invoice>('invoices', b)]);
    this.contracts.set(c); this.comp.set(x); this.cons.set(k); this.inv.set(v);
  }
  label(k: { c: Contract; s: ReturnType<typeof contractState> }) {
    const s = k.s; if (s.state === 'Give notice') return `Ends in ${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'}`; if (s.state === 'Expired') return 'Expired ' + fmtDate(k.c.end_date);
    if (s.state === 'Live') return k.c.end_date && s.daysLeft != null && s.daysLeft >= 0 ? 'Live' : k.c.end_date ? 'Live, rolled over' : 'Live, rolling'; return s.state;
  }
  tone(s: string) { return s === 'Live' ? 'success' : s === 'Give notice' || s === 'Starts soon' ? 'warning' : 'danger'; }
  insWarn(k: Contractor | null) { if (!k || /insur/i.test(k.trade ?? '') || !k.insurance_expiry) return ''; return k.insurance_expiry < today() ? 'Their insurance expired ' + fmtDate(k.insurance_expiry) : k.insurance_expiry <= addDays(today(), 30) ? 'Their insurance ends ' + fmtDate(k.insurance_expiry) : ''; }
  edit(c: Contract | null) {
    if (!c && this.form() && !this.form().id) return this.form.set(null);
    this.form.set(c ? { ...c, links: this.comp().filter(x => x.contract_id === c.id).map(x => x.id) }
      : { id: null, contractor_id: null, service: '', ref: '', heading: 'Repairs and maintenance', start_date: today(), end_date: addDays(today(), 365), renewal: 'Fixed term', notice_days: 90, annual_value: null, contact_name: '', contact_phone: '', contact_email: '', notes: '', links: [] });
  }
  toggle(f: any, id: string) { f.links = f.links.includes(id) ? f.links.filter((x: string) => x !== id) : [...f.links, id]; }
  async save() {
    const f = this.form(); if (!f) return;
    if (!f.contractor_id) return this.ui.say('Choose the contractor.', true);
    if (!(f.service ?? '').trim()) return this.ui.say('Say what the contract covers.', true);
    if (!f.start_date) return this.ui.say('Give the start date.', true);
    if (f.end_date && f.end_date < f.start_date) return this.ui.say('The end date cannot be before the start date.', true);
    const who = this.cons().find(k => k.id === f.contractor_id)?.name ?? '', val = f.annual_value === null || f.annual_value === '' ? null : Math.round(+f.annual_value * 100) / 100;
    const links = this.comp().filter(c => f.links.includes(c.id)).map(c => c.item);
    if (!await this.ui.sure(f.id ? 'Save changes to this contract?' : 'Add this contract?', [['Service', f.service.trim()], ['Held by', who], ['Term', `${fmtDate(f.start_date)} to ${f.end_date ? fmtDate(f.end_date) : 'rolling'}`], ['Value a year', m0(val)], ['Covers in compliance', links.join(', ') || 'Nothing']], 'Yes, save')) return;
    const row: Partial<Contract> = { contractor_id: f.contractor_id, service: f.service.trim(), ref: (f.ref ?? '').trim() || null, heading: f.heading ?? null, start_date: f.start_date, end_date: f.end_date || null, renewal: f.renewal ?? 'Fixed term',
      notice_days: Math.max(0, Math.min(365, Math.round(+f.notice_days || 0))), annual_value: val, contact_name: (f.contact_name ?? '').trim() || null, contact_phone: (f.contact_phone ?? '').trim() || null, contact_email: (f.contact_email ?? '').trim() || null, notes: (f.notes ?? '').trim() || null };
    const c = await this.ui.run(() => f.id ? this.api.update<Contract>('contracts', f.id, row) : this.api.insert<Contract>('contracts', { ...row, building_id: this.b().id }), f.id ? 'Contract saved' : 'Contract added');
    if (!c) return;
    for (const x of this.comp()) {
      const want = f.links.includes(x.id);
      if (want && x.contract_id !== c.id) await this.api.update<ComplianceItem>('compliance', x.id, { contract_id: c.id }).catch(() => undefined);
      if (!want && x.contract_id === c.id) await this.api.update<ComplianceItem>('compliance', x.id, { contract_id: null }).catch(() => undefined);
    }
    this.form.set(null); this.load();
  }
  async end(c: Contract) {
    const reason = await this.ui.ask('End this contract?', `${c.service}. Say why it is ending (for example retendered, or the contractor gave notice). It stays on record.`, { placeholder: 'Reason' }, 'Next'); if (reason === null) return;
    if (!reason.trim()) return this.ui.say('Give a reason for ending the contract.', true);
    if (!await this.ui.sure('End this contract?', [['Service', c.service], ['Held by', this.cons().find(k => k.id === c.contractor_id)?.name ?? ''], ['Ends', 'Today, ' + fmtDate(today())], ['Reason', reason.trim()], ['What happens', 'It is marked ended and kept on record. Linked compliance items show no contract until you link a new one.']], 'Yes, end it')) return;
    if (await this.ui.run(() => this.api.update<Contract>('contracts', c.id, { ended_on: today(), ended_reason: reason.trim() }), 'Contract ended')) {
      for (const x of this.comp().filter(x => x.contract_id === c.id)) await this.api.update<ComplianceItem>('compliance', x.id, { contract_id: null }).catch(() => undefined);
      this.load();
    }
  }
  async task(c: Contract) {
    const s = contractState(c, today()), due = s.noticeBy && s.noticeBy > today() ? s.noticeBy : addDays(today(), 7), who = this.cons().find(k => k.id === c.contractor_id)?.name ?? 'the contractor';
    if (!await this.ui.sure('Create a renewal task?', [['Work', `Renew or retender: ${c.service}`], ['Due', fmtDate(due)]], 'Yes, create')) return;
    await this.ui.run(() => this.api.createTask({ building_id: this.b().id, title: `Renew or retender: ${c.service}`, category: 'Finance', priority: s.state === 'Give notice' || s.state === 'Expired' ? 'High' : 'Medium', due, visibility: 'Internal', description: null,
      internal_note: `${c.ref ?? ''} held by ${who}, ${c.end_date ? 'ends ' + fmtDate(c.end_date) : 'rolling'}, ${c.notice_days} days notice. Value ${m0(c.annual_value)} a year.`.trim(), owner_id: this.session.me()?.id ?? null }), 'Task created. It is under Works, Tasks, and on the calendar');
  }
}
