import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Contractor, SCHEDULES, Task } from '../../core/models';
import { fmtDate, today } from '../../shared/format';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0);
const plus = (n: number) => { const d = new Date(Date.now() + n * 864e5); return d.toISOString().slice(0, 10); };
interface Draft { title: string; scope: string; heading: string; schedule: string | null; needed_by: string; due_by: string; task_id: string | null; cons: Record<string, boolean>; }

/** V17.1: quote requests. Ask several contractors to price a job, see the prices side by side, accept one and the works
 * order is raised from it. The others are told politely. Contractors answer in their portal. */
@Component({
  selector: 'app-quotes',
  imports: [FormsModule, IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Quote requests</h2><div class="actions" style="margin:0">
      @if (open().length) { <span class="pill">{{ open().length }} open</span> }
      <ion-button size="small" fill="outline" (click)="toggle()">{{ f() ? 'Cancel' : 'Ask for quotes' }}</ion-button></div></div>
    <p class="small muted">Ask contractors to price a job. Their quotes arrive here side by side, cheapest first. Accept one and the works order is raised from it; the others are thanked and told.</p>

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

    @for (r of shown(); track r.id) {
      <div class="qr" [class.closed]="r.status !== 'Open'" [attr.data-spot]="r.id">
        <div class="qhead">
          <div><h3>{{ r.title }} <span class="muted small">{{ r.ref }}</span></h3>
            <p class="small muted">{{ r.heading }}{{ r.schedule ? ' · ' + r.schedule : '' }} · due {{ fmtDate(r.due_by) }}{{ r.needed_by ? ' · needed by ' + fmtDate(r.needed_by) : '' }}{{ r.by ? ' · asked by ' + r.by : '' }}</p></div>
          <span [class]="'pill ' + tone(r)">{{ label(r) }}</span>
        </div>
        <p class="scope">{{ r.scope }}</p>
        <div class="qgrid">
          @for (q of r.quotes; track q.id; let i = $index) {
            <div class="q" [class.best]="r.status === 'Open' && q.status === 'Submitted' && q.id === cheapest(r)" [class.won]="q.status === 'Accepted'">
              <div class="qn"><b>{{ q.contractor }}</b>@if (q.trade) { <span class="muted small"> {{ q.trade }}</span> }</div>
              @if (q.amount != null && q.status !== 'Declined') { <div class="amt">{{ gbp(q.amount) }} <span class="small muted">+ VAT</span></div> }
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
                @if (r.status === 'Open' && q.status === 'Submitted') { <ion-button size="small" (click)="accept(r, q)">Accept</ion-button> }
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
        } @else if (r.po_ref) { <p class="small">Works order {{ r.po_ref }} raised from this request.</p> }
        @else if (r.reason) { <p class="small muted">Cancelled: {{ r.reason }}</p> }
      </div>
    } @empty { @if (!f()) { <p class="muted">No quote requests yet.</p> } }
    @if (closedCount() && !showAll()) { <ion-button size="small" fill="clear" (click)="showAll.set(true)">Show {{ closedCount() }} closed request{{ closedCount() === 1 ? '' : 's' }}</ion-button> }
  </div>`,
  styles: [`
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
  readonly showAll = signal(false);
  readonly more = signal<Record<string, boolean>>({});
  extra: Record<string, string[]> = {};
  readonly today = today(); readonly schedules = SCHEDULES; fmtDate = fmtDate; gbp = gbp;
  readonly open = computed(() => this.list().filter(r => r.status === 'Open'));
  readonly closedCount = computed(() => this.list().length - this.open().length);
  readonly shown = computed(() => this.showAll() ? this.list() : this.open());
  readonly headsAll = computed(() => { const h = this.heads(); return h.length ? h : ['Repairs and maintenance']; });
  private off = this.api.onChange(t => { if (['quotes', 'quote_requests', 'contractors', 'all'].includes(t)) this.load(); });
  constructor() {
    effect(() => { this.b(); this.load(); if (!this.contractors().length) this.api.contractors().then(c => this.conList.set(c)).catch(() => {}); });
    effect(() => { const id = this.forTask(), t = this.tasks().find(x => x.id === id); if (id && t && !this.f()) {
      this.toggle(); const d = this.f()!; d.title = t.title.slice(0, 120); d.task_id = t.id; d.scope = (t.description ?? '').slice(0, 2000);
      this.f.set({ ...d }); setTimeout(() => document.querySelector('app-quotes .qform')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100); } });
  }
  ngOnDestroy() { this.off?.(); }

  async load() { const l = await this.api.quoteList(this.b().id).catch(() => []); this.list.set(l); const sp = this.spot(); if (sp && l.some((r: any) => r.id === sp && r.status !== 'Open')) this.showAll.set(true); }
  expired(c: Contractor) { return !!c.insurance_expiry && c.insurance_expiry < this.today; }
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
