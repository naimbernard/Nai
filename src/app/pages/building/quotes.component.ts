import { arrival } from '../../shared/goto';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Contractor, SCHEDULES, Task } from '../../core/models';
import { fmtDate, today } from '../../shared/format';
import { Ui } from '../../shared/ui';
import { Session } from '../../core/session';
import { LIMIT } from '../../core/models';
import { monthsText } from '../../shared/contract-services';
import { ContractQuoteFormComponent, ContractSeed } from './contract-quote-form.component';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0);
const plus = (n: number) => { const d = new Date(Date.now() + n * 864e5); return d.toISOString().slice(0, 10); };
interface Draft { title: string; scope: string; heading: string; schedule: string | null; needed_by: string; due_by: string; task_id: string | null; cons: Record<string, boolean>; }

/** V17.1: quote requests. Ask several contractors to price a job, see the prices side by side, accept one and the works
 * order is raised from it. The others are told politely. Contractors answer in their portal. */
@Component({
  selector: 'app-quotes',
  imports: [ContractQuoteFormComponent, FormsModule, IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Quote requests</h2><div class="actions" style="margin:0">
      @if (open().length) { <span class="pill">{{ open().length }} open</span> }
      @if (f() || cf()) { <ion-button size="small" fill="outline" (click)="f.set(null); cf.set(null)">Cancel</ion-button> }
      @else { <ion-button size="small" fill="outline" (click)="toggle()">For a job</ion-button><ion-button size="small" (click)="cf.set({})">For a contract</ion-button> }</div></div>
    <p class="small muted">Ask contractors to price a one off job, or a contract by the year such as cleaning or lift maintenance. Their quotes arrive here side by side, cheapest first. Accepting one raises the works order or sets up the contract, and the others are thanked and told.</p>

    @for (a of asks(); track a.id) {
      <div class="ask" [attr.data-spot]="a.id">
        <div><b>{{ a.contractor }}</b> {{ a.price ? 'offers to renew' : 'would like to quote for' }} <b>{{ a.service }}</b>@if (a.price) { at <b>{{ gbp(a.price) }} + VAT a year</b> }
          <p class="small muted">{{ a.trade }}{{ a.now_value != null ? ' · ' + gbp(a.now_value) + ' a year now' : '' }}{{ a.end_date ? ' · ends ' + fmtDate(a.end_date) : '' }} · asked {{ fmtDate(a.created_at.slice(0, 10)) }}{{ expired(a) ? ' · insurance expired' : '' }}</p>
          @if (a.note) { <p class="small">"{{ a.note }}"</p> }</div>
        <div class="actions" style="margin:0"><ion-button size="small" (click)="f.set(null); cf.set({ ask: a })">{{ a.price ? 'Consider it' : 'Ask for a price' }}</ion-button><ion-button size="small" fill="clear" (click)="noAsk(a)">Not now</ion-button></div>
      </div>
    }
    @if (cf(); as s) { <app-contract-quote-form [b]="b()" [heads]="heads()" [cons]="cons()" [seed]="s" (sent)="cf.set(null); load()" (closed)="cf.set(null)" /> }

    @if (f(); as d) {
      <div class="card-pad qform">
        <div class="grid2">
          <ion-input label="Job" labelPlacement="stacked" placeholder="e.g. Replace door entry panel, Block B" [(ngModel)]="d.title" maxlength="120" />
          <ion-select label="For work" labelPlacement="stacked" interface="popover" [(ngModel)]="d.task_id"><ion-select-option [value]="null">Not linked</ion-select-option>@for (t of tasks(); track t.id) { <ion-select-option [value]="t.id">{{ t.title }}</ion-select-option> }</ion-select>
          <ion-select label="Budget heading" labelPlacement="stacked" interface="popover" [(ngModel)]="d.heading">@for (h of headsAll(); track h) { <ion-select-option [value]="h">{{ h }}</ion-select-option> }</ion-select>
          <ion-select label="Schedule" labelPlacement="stacked" interface="popover" [(ngModel)]="d.schedule"><ion-select-option [value]="null">Not set</ion-select-option>@for (s of schedules; track s) { <ion-select-option [value]="s">{{ s }}</ion-select-option> }</ion-select>
          <ion-input label="Quotes due by" labelPlacement="stacked" type="date" [min]="today" [(ngModel)]="d.due_by" />
          <ion-input label="Job needed by (optional)" labelPlacement="stacked" type="date" [min]="d.due_by || today" [(ngModel)]="d.needed_by" />
        </div>
        <ion-textarea label="What to price" labelPlacement="stacked" placeholder="The work, where it is, access, anything they must include" [(ngModel)]="d.scope" [autoGrow]="true" maxlength="2000" />
        <h3 class="sub">Ask these contractors</h3>
        <div class="cons">
          @for (c of cons(); track c.id) {
            <label [class.off]="expired(c)"><ion-checkbox [(ngModel)]="d.cons[c.id]" [disabled]="expired(c)" labelPlacement="end">{{ c.name }}<span class="muted">{{ c.trade ? ' · ' + c.trade : '' }}{{ expired(c) ? ' · insurance expired' : '' }}</span></ion-checkbox></label>
          } @empty { <p class="muted">Add a contractor first.</p> }
        </div>
        <p class="small muted">Three quotes is good practice. Works over £250 a leaseholder may also need a section 20 consultation: that runs alongside this.</p>
        <div class="actions"><ion-button (click)="send()">Send request{{ picked(d) > 1 ? 's to ' + picked(d) : '' }}</ion-button></div>
      </div>
    }

    @if (list().length > 1) {
      <div class="qbar"><div class="chips">@for (x of shows(); track x.k) { <button class="chip" [class.on]="show() === x.k" (click)="show.set(x.k)">{{ x.t }} ({{ x.n }})</button> }</div>
        <div class="chips"><span class="small muted">Sort</span><button class="chip" [class.on]="sort() === 'due'" (click)="sort.set('due')">Due date</button><button class="chip" [class.on]="sort() === 'new'" (click)="sort.set('new')">Most recent</button></div></div>
    }
    @for (r of shown(); track r.id) {
      <div class="qr" [class.closed]="r.status !== 'Open'" [attr.data-spot]="r.id">
        <div class="qhead">
          <div><h3>{{ r.title }} @if (r.kind === 'Contract') { <span class="pill info">Contract</span> } <span class="muted small">{{ r.ref }}</span></h3>
            <p class="small muted">{{ r.heading }}{{ r.schedule ? ' · ' + r.schedule : '' }} · due {{ fmtDate(r.due_by) }}{{ r.kind === 'Contract' ? ' · ' + termsText(r) : r.needed_by ? ' · needed by ' + fmtDate(r.needed_by) : '' }}{{ r.by ? ' · asked by ' + r.by : '' }}</p></div>
          <span [class]="'pill ' + tone(r)">{{ label(r) }}</span>
        </div>
        <p class="scope">{{ r.scope }}</p>
        @if (r.old) { <p class="small muted">{{ r.status === 'Open' ? 'Now' : 'Before' }}: {{ r.old.who }}{{ r.old.annual_value != null ? ', ' + gbp(r.old.annual_value) + ' a year' : '' }}{{ r.old.end_date ? ', ends ' + fmtDate(r.old.end_date) : '' }}</p> }
        @if (chosen(r); as c) { <p class="wait"><b>{{ r.chosen_by_name }} recommends {{ c.contractor }}.</b> {{ top() ? 'Accept it below, or choose another.' : 'Waiting for the CEO or a senior manager to approve.' }}</p> }
        <div class="qgrid">
          @for (q of r.quotes; track q.id; let i = $index) {
            <div class="q" [class.best]="r.status === 'Open' && q.status === 'Submitted' && q.id === cheapest(r)" [class.won]="q.status === 'Accepted'">
              <div class="qn"><b>{{ q.contractor }}</b>@if (q.trade) { <span class="muted small"> {{ q.trade }}</span> }</div>
              @if (q.amount != null && q.status !== 'Declined') { <div class="amt">{{ gbp(q.amount) }} <span class="small muted">+ VAT{{ r.kind === 'Contract' ? ' a year' : '' }}</span></div> }
              @if (r.old?.annual_value && q.amount != null && q.status !== 'Declined') { <span class="small muted">{{ diff(q.amount, r.old.annual_value) }}</span> }
              <span [class]="'pill ' + qTone(q.status)">{{ q.status === 'Invited' ? (q.visit_at ? 'Visiting first' : 'Waiting') : q.status }}</span>
              @if (r.status === 'Open' && q.status === 'Submitted' && q.id === cheapest(r) && submitted(r) > 1) { <span class="pill success">Cheapest</span> }
              @if (q.lines?.length) { <ul class="lines">@for (l of q.lines; track $index) { <li>{{ l.d }} · {{ l.qty }} × {{ gbp(l.price) }}</li> }</ul> }
              @if (q.note) { <p class="small">"{{ q.note }}"</p> }
              @if (q.reason) { <p class="small muted">{{ q.status === 'Declined' ? 'Will not quote: ' : '' }}{{ q.reason }}</p> }
              @if (q.visit_at && r.status === 'Open') {
                <div class="vis"><b>{{ q.visit_ok ? 'Visit confirmed' : 'Wants to visit first' }}:</b> {{ fdt(q.visit_at) }}@if (q.visit_note) { <span class="muted"> · {{ q.visit_note }}</span> }
                  @if (!q.visit_ok) { <div class="actions"><ion-button size="small" (click)="visit(q, true)">Confirm visit</ion-button><ion-button size="small" fill="clear" (click)="visit(q, false)">Ask for another time</ion-button></div> }</div>
              }
              @if (q.duration) { <p class="small">Takes {{ q.duration }}</p> }
              <p class="small muted">@if (q.start_by) { Can start {{ fmtDate(q.start_by) }} }@if (q.valid_until) { {{ q.start_by ? ' · ' : '' }}valid to {{ fmtDate(q.valid_until) }}@if (q.valid_until < today) { <span class="danger-t"> (expired)</span> } }</p>
              <div class="actions">
                @if (q.file_path) { <ion-button size="small" fill="outline" (click)="file(q)">Quote PDF</ion-button> }
                @if (r.status === 'Open' && q.status === 'Submitted') { <ion-button size="small" (click)="accept(r, q)" [disabled]="r.chosen_quote === q.id && !top()">{{ r.chosen_quote === q.id && !top() ? 'Waiting for approval' : 'Accept' }}</ion-button> }
              </div>
            </div>
          }
        </div>
        @if (r.status === 'Open') {
          <div class="actions">
            @if (more()[r.id]) {
              <ion-select fill="outline" label="Also ask" labelPlacement="stacked" interface="popover" [multiple]="true" [(ngModel)]="extra[r.id]">@for (c of notAsked(r); track c.id) { <ion-select-option [value]="c.id">{{ c.name }}</ion-select-option> }</ion-select>
              <ion-button size="small" (click)="invite(r)">Ask them</ion-button>
            } @else if (notAsked(r).length) { <ion-button size="small" fill="outline" (click)="showMore(r.id)">Ask another contractor</ion-button> }
            <ion-button size="small" fill="clear" color="danger" (click)="cancel(r)">Cancel request</ion-button>
          </div>
        } @else if (r.new_contract_id) { <p class="small">Contract set up from this quote. <a class="lk" (click)="go.emit({ tab: 'contracts', id: r.new_contract_id })">Open the contract</a></p> }
        @else if (r.po_ref) { <p class="small">Works order {{ r.po_ref }} raised from this request.</p> }
        @else if (r.reason) { <p class="small muted">Cancelled: {{ r.reason }}</p> }
      </div>
    } @empty { @if (!f()) { <p class="muted">{{ list().length ? 'Nothing open here.' : 'No quote requests yet.' }}</p> } }
    @if (closedCount() && !showAll() && show() === 'all') { <ion-button size="small" fill="clear" (click)="showAll.set(true)">Show {{ closedCount() }} closed request{{ closedCount() === 1 ? '' : 's' }}</ion-button> }
  </div>`,
  styles: [`
    .ask { display: flex; justify-content: space-between; align-items: center; gap: 10px 16px; flex-wrap: wrap; border: 1px solid var(--line); border-left: 4px solid var(--brand); border-radius: 12px; padding: 12px 14px; margin: 10px 0; } .ask > div:first-child { flex: 1 1 300px; } .ask p { margin: 4px 0 0; } .wait { background: var(--warn-bg); border-radius: 8px; padding: 8px 12px; font-size: 14px; } .lk { color: var(--accent); font-weight: 600; cursor: pointer; text-decoration: underline; }
    .qbar { display: flex; justify-content: space-between; gap: 8px 16px; flex-wrap: wrap; margin: 12px 0 0; } .chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; } .chip { border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 999px; padding: 7px 13px; min-height: 36px; font: 13px var(--body); cursor: pointer; } .chip.on { background: var(--brand); border-color: var(--brand); color: var(--on-brand, #fff); }
    .qform { margin-bottom: 12px; } .sub { margin: 14px 0 6px; font-size: 15px; }
    .cons { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 4px 16px; }
    .cons label.off { opacity: .55; }
    .qr { border: 1px solid var(--line, #e3e6ea); border-radius: 12px; padding: 14px; margin-top: 12px; }
    .qr.closed { opacity: .8; }
    .qhead { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
    .qhead h3 { margin: 0; } .qhead p { margin: 4px 0 0; } .scope { white-space: pre-wrap; margin: 10px 0; }
    .qgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
    .q { border: 1px solid var(--line, #e3e6ea); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
    .q.best { border-color: var(--ion-color-success, #2e7d32); } .q.won { border-color: var(--ion-color-primary); background: color-mix(in srgb, var(--ion-color-primary) 6%, transparent); }
    .q p { margin: 0; } .amt { font-size: 20px; font-weight: 600; } .lines { margin: 0; padding-left: 18px; font-size: 13px; }
    .danger-t { color: var(--ion-color-danger); }
    .vis { font-size: 13px; background: color-mix(in srgb, var(--warn, #f0ad4e) 12%, transparent); border-radius: 8px; padding: 6px 8px; width: 100%; }
  `],
})
export class QuotesComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui);
  readonly b = input.required<Building>();
  readonly contractors = input<Contractor[]>([]);
  readonly heads = input<string[]>([]);
  readonly tasks = input<Task[]>([]);
  /** V19.2: open the form ready for this work (from Get quotes on a work or a resident report). */
  readonly forTask = input<string | undefined>(undefined);
  /** V19.5: the request a notification points at; a closed one is shown so it can be highlighted. */
  readonly spot = input<string | undefined>(undefined);
  private conList = signal<Contractor[]>([]);
  readonly cons = computed(() => this.contractors().length ? this.contractors() : this.conList());
  readonly changed = output<void>();
  /** V19.5: after accepting, go to the works order in Accounts or to the work. */
  readonly go = output<{ tab: string; id: string }>();
  readonly list = signal<any[]>([]);
  readonly f = signal<Draft | null>(null);
  /** V23.4: quotes for a contract, and contractors who have asked to quote. */
  readonly forContract = input<ContractSeed | null>(null); readonly formOpened = output<void>();
  readonly cf = signal<ContractSeed | null>(null); readonly asks = signal<any[]>([]);
  private session = inject(Session);
  top() { return ['ceo', 'senior', 'admin'].includes(this.session.me()?.role ?? ''); }
  chosen(r: any) { return r.status === 'Open' && r.chosen_quote ? r.quotes.find((q: any) => q.id === r.chosen_quote && q.status === 'Submitted') ?? null : null; }
  termsText(r: any) { const t = r.terms ?? {}; return `${monthsText(t.months)} from ${fmtDate(t.start)}${t.visits ? ' · ' + t.visits : ''}`; }
  diff(a: number, b: number) { const n = Math.round(+a - +b); return n === 0 ? 'Same as now' : `${gbp(Math.abs(n)).replace('.00', '')} a year ${n < 0 ? 'less' : 'more'} than now`; }
  async noAsk(a: any) { const why = await this.ui.ask('Not now?', `${a.contractor} is told. Say why in a few words.`, { placeholder: 'e.g. Under contract until June' }, 'Send'); if (!why) return; if (await this.ui.run(() => this.api.quoteAskDecline(a.id, why).then(() => true), 'Contractor told')) this.load(); }
  private async acceptContract(r: any, q: any) {
    const over = +q.amount > LIMIT && !this.top(), others = r.quotes.filter((x: any) => x.id !== q.id && ['Invited', 'Submitted'].includes(x.status)).map((x: any) => x.contractor), flats = this.b().units_count || 1, s20 = +r.terms.months > 12 && +q.amount / flats > 100;
    const rows: [string, string][] = [['Contract', `${r.title} (${r.ref})`], ['Price', `${gbp(q.amount)} + VAT a year`], ['Runs', this.termsText(r)]];
    if (s20) rows.push(['Section 20', `About ${gbp(+q.amount / flats)} a flat a year on a contract over 12 months: consult leaseholders before you sign`]);
    if (r.old && r.old.contractor_id !== q.contractor_id) rows.push(['Replaces', `${r.old.who}. You get a task to give them ${r.old.notice_days} days notice`]);
    rows.push(['Then', over ? `It is over ${gbp(LIMIT).replace('.00', '')} a year, so it goes to the CEO or a senior manager to approve` : `The contract is set up under Contracts and ${q.contractor} is told`]); if (!over && others.length) rows.push(['Told not chosen', others.join(', ')]);
    if (!await this.ui.sure(over ? `Recommend ${q.contractor}?` : `Accept ${q.contractor}'s quote?`, rows, over ? 'Yes, send for approval' : 'Yes, accept')) return;
    const x: any = await this.ui.run(() => this.api.quoteAccept(q.id), over ? 'Sent for approval' : 'Quote accepted, contract set up'); if (!x) return;
    await this.load(); this.changed.emit(); if (x.contract && await this.ui.choose('Contract set up. What next?', `${q.contractor}: ${r.title}, ${gbp(q.amount)} + VAT a year.`, [{ text: 'Open the contract', value: 'c' }]) === 'c') this.go.emit({ tab: 'contracts', id: x.contract.id });
  }
  readonly showAll = signal(false);
  readonly more = signal<Record<string, boolean>>({});
  extra: Record<string, string[]> = {};
  readonly today = today(); readonly schedules = SCHEDULES; fmtDate = fmtDate; gbp = gbp;
  readonly open = computed(() => this.list().filter(r => r.status === 'Open'));
  readonly closedCount = computed(() => this.list().length - this.open().length);
  /** V23.5: the pipeline: by due date or most recent, with what is waiting and what is ready to decide. */
  readonly show = signal<'all' | 'wait' | 'ready'>('all'); readonly sort = signal<'due' | 'new'>('due');
  private is(r: any, k: string) { return k === 'all' || (r.status === 'Open' && (k === 'ready' ? this.submitted(r) > 0 : this.submitted(r) === 0)); }
  readonly shows = computed(() => ([['all', 'All open'], ['wait', 'Waiting for quotes'], ['ready', 'Quotes in']] as const).map(([k, t]) => ({ k, t, n: this.open().filter(r => this.is(r, k)).length })));
  readonly shown = computed(() => { const by = (L: any[]) => L.slice().sort((a, z) => this.sort() === 'due' ? String(a.due_by).localeCompare(String(z.due_by)) || String(z.created_at).localeCompare(String(a.created_at)) : String(z.created_at).localeCompare(String(a.created_at)));
    const live = by(this.open().filter(r => this.is(r, this.show()))); return this.showAll() && this.show() === 'all' ? [...live, ...this.list().filter(r => r.status !== 'Open')] : live; });
  readonly headsAll = computed(() => { const h = this.heads(); return h.length ? h : ['Repairs and maintenance']; });
  private off = this.api.onChange(t => { if (['quotes', 'quote_requests', 'quote_asks', 'contractors', 'all'].includes(t)) this.load(); });
  constructor() {
    effect(() => { const s = this.forContract(); if (!s) return; this.f.set(null); this.cf.set(s); this.formOpened.emit(); setTimeout(() => document.querySelector('app-contract-quote-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); });
    effect(() => { this.b(); arrival(); this.show.set('all'); this.load(); if (!this.contractors().length) this.api.contractors().then(c => this.conList.set(c)).catch(() => {}); });
    effect(() => { const id = this.forTask(), t = this.tasks().find(x => x.id === id); if (id && t && !this.f()) {
      this.toggle(); const d = this.f()!; d.title = t.title.slice(0, 120); d.task_id = t.id; d.scope = (t.description ?? '').slice(0, 2000);
      this.f.set({ ...d }); setTimeout(() => document.querySelector('app-quotes .qform')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100); } });
  }
  ngOnDestroy() { this.off?.(); }

  async load() { const [l, k] = await Promise.all([this.api.quoteList(this.b().id).catch(() => []), this.api.quoteAsks(this.b().id).catch(() => [])]); this.list.set(l); this.asks.set(k); const sp = this.spot(); if (sp && l.some((r: any) => r.id === sp && r.status !== 'Open')) this.showAll.set(true); }
  expired(c: { insurance_expiry?: string | null }) { return !!c.insurance_expiry && c.insurance_expiry < this.today; }
  picked(d: Draft) { return Object.values(d.cons).filter(Boolean).length; }
  submitted(r: any) { return r.quotes.filter((q: any) => q.status === 'Submitted').length; }
  cheapest(r: any) { return r.quotes.filter((q: any) => q.status === 'Submitted').sort((a: any, z: any) => a.amount - z.amount)[0]?.id; }
  notAsked(r: any) { const ids = new Set(r.quotes.map((q: any) => q.contractor_id)); return this.cons().filter(c => !ids.has(c.id) && !this.expired(c)); }
  label(r: any) { if (r.status !== 'Open') return r.status; const n = this.submitted(r); return n ? `${n} of ${r.quotes.length} in` : 'Waiting for quotes'; }
  tone(r: any) { return r.status === 'Awarded' ? 'success' : r.status === 'Cancelled' ? 'muted' : r.due_by < this.today ? 'warning' : ''; }
  qTone(s: string) { return s === 'Accepted' ? 'success' : s === 'Submitted' ? 'info' : s === 'Declined' || s === 'Not chosen' ? 'muted' : 'warning'; }
  toggle() { this.f.set(this.f() ? null : { title: '', scope: '', heading: this.headsAll().find(h => /repair/i.test(h)) ?? this.headsAll()[0], schedule: null, needed_by: '', due_by: plus(7), task_id: null, cons: {} }); }

  async send() {
    const d = this.f()!; const cons = Object.keys(d.cons).filter(k => d.cons[k]);
    const names = this.cons().filter(c => cons.includes(c.id)).map(c => c.name);
    if (cons.length && !await this.ui.sure(`Ask ${cons.length} contractor${cons.length === 1 ? '' : 's'} to quote?`, [['Job', d.title], ['Contractors', names.join(', ')], ['Due by', fmtDate(d.due_by)], ['Then', 'Each gets an alert and an email with the job. They answer in their portal.']], 'Yes, send')) return;
    const r = await this.ui.run(() => this.api.quoteRequest(this.b().id, { title: d.title, scope: d.scope, heading: d.heading, schedule: d.schedule, needed_by: d.needed_by || null, due_by: d.due_by, contractors: cons, task_id: d.task_id }), 'Quote request sent');
    if (r) { this.f.set(null); await this.load(); }
  }
  async accept(r: any, q: any) {
    if (r.kind === 'Contract') return this.acceptContract(r, q);
    const others = r.quotes.filter((x: any) => x.id !== q.id && ['Invited', 'Submitted'].includes(x.status)).map((x: any) => x.contractor);
    if (!await this.ui.sure(`Accept ${q.contractor}'s quote?`, [['Job', `${r.title} (${r.ref})`], ['Price', `${gbp(q.amount)} + VAT`], ['Then', `A works order is raised for ${gbp(q.amount)} on ${r.heading}. Over the approval limit it goes to the CEO or a senior manager first.`],
      ['The work', this.workLine(r, q)], ...(others.length ? [['Told not chosen', others.join(', ')] as [string, string]] : [])], 'Yes, accept')) return;
    const x: any = await this.ui.run(() => this.api.quoteAccept(q.id), 'Quote accepted, works order raised, work updated');
    if (!x) return;
    await this.load(); this.changed.emit();
    const po = x.po, issued = po?.status === 'Issued';
    const next = await this.ui.choose('Quote accepted. What next?', `Works order ${po?.ref} ${issued ? 'issued to' : 'waiting for approval for'} ${q.contractor}: ${gbp(q.amount)} + VAT on ${r.heading}. It now counts as committed spend on that heading.`, [
      { text: 'Open in Accounts', value: 'accounts' }, { text: 'Open the work', value: 'work' }]);
    if (next === 'accounts' && po?.id) this.go.emit({ tab: 'accounts', id: po.id });
    if (next === 'work' && x.task) this.go.emit({ tab: 'works', id: x.task });
  }
  showMore(id: string) { this.more.set({ ...this.more(), [id]: true }); }
  workLine(r: any, q: any) { const t = this.tasks().find(x => x.id === r.task_id), st = +q.amount <= 5000 ? 'Underway' : 'Arranging';
    return t ? `"${t.title}" moves to ${st}, with a note of this quote and the works order` : `A work "${r.title}" is created, at ${st}, linked to the works order`; }
  fdt(d: string) { return new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  async visit(q: any, ok: boolean) {
    const msg = ok ? await this.ui.ask('Confirm the visit', `${q.contractor}, ${this.fdt(q.visit_at)}. Anything they need to know? (optional)`, { placeholder: 'e.g. Concierge has the plant room key' }, 'Confirm visit')
      : await this.ui.ask('Ask for another time', 'Say what would suit instead. The contractor is told.', { placeholder: 'e.g. Any weekday after 10am' }, 'Send');
    if (msg === null) return;
    if (await this.ui.run(() => this.api.quoteVisitReply(q.id, ok, msg).then(() => true), ok ? 'Visit confirmed, contractor told' : 'Contractor asked for another time')) await this.load();
  }
  async invite(r: any) {
    const ids = this.extra[r.id] ?? []; if (!ids.length) return;
    const n = await this.ui.run(() => this.api.quoteInviteMore(r.id, ids), 'Request sent');
    if (n != null) { this.extra[r.id] = []; this.more.set({ ...this.more(), [r.id]: false }); await this.load(); }
  }
  async cancel(r: any) {
    const why = await this.ui.ask(`Cancel ${r.ref}?`, 'Every contractor still asked is told. Say why.', { placeholder: 'e.g. Leaseholders chose to defer the work' }, 'Cancel request');
    if (!why) return;
    await this.ui.run(() => this.api.quoteCancel(r.id, why), 'Quote request cancelled'); await this.load();
  }
  async file(q: any) {
    const u = await this.api.cxFile(q.file_path).catch(() => null);
    if (!u) { this.ui.say('That file was not kept in the demo.', true); return; }
    const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; if (u.startsWith('data:')) a.download = q.file_name || 'quote.pdf';
    document.body.appendChild(a); a.click(); a.remove();
  }
}
