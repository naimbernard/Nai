import { CO } from '../../shared/company';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonTextarea, ModalController } from '@ionic/angular';
import { openTask } from '../../shared/open-task';
import { openApproval } from '../../shared/approval-detail.component';
import { EventInfo, EventPanelComponent } from './event-panel.component';
import { compStatus } from './compliance.component';
import { Profile } from '../../core/models';
import { DataApi } from '../../core/api';
import { Asset, Building, ComplianceItem, Block, Contractor, EVENT_KINDS, EventAudience, Inspection, KeyDate, Task } from '../../core/models';
import { Session } from '../../core/session';
import { kindOf } from '../../shared/work-kind';
import { fmtDate, today } from '../../shared/format';
import { Ui } from '../../shared/ui';
import { nextService } from './site.component';

const KINDS = ['Asset', 'Compliance', 'Key date', 'Works', 'Inspection', 'Tasks'] as const;
type Kind = (typeof KINDS)[number];
/** V17: a contractor visit's day in local time. */
const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
interface Ev { d: string; t: string; k: Kind; tone: '' | 'danger' | 'success'; tab: string; id: string; share?: string; }
interface Draft { id: string | null; what: string; kind: KeyDate['kind']; date: string; ends: string; details: string; yearly: boolean; audience: EventAudience; blocks: string[]; po_id: string | null; }
const addDay = (d: string, n: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** Where an event leads: the tab, and the item to highlight there (or a work to open). */
export interface CalGo { tab: string; id: string; }

/** Maintenance calendar: asset services, compliance renewals, key dates, works and tasks due, and inspections in one place. */
@Component({
  selector: 'app-calendar',
  imports: [FormsModule, IonButton, IonList, IonItem, IonLabel, IonInput, IonCheckbox, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Maintenance calendar</h2>
      <div class="actions" style="margin:0">
        <ion-button class="navb" fill="outline" size="small" (click)="move(-1)" aria-label="Previous month">‹</ion-button><b class="mt">{{ title() }}</b>
        <ion-button class="navb" fill="outline" size="small" (click)="move(1)" aria-label="Next month">›</ion-button><ion-button fill="clear" size="small" (click)="month.set(today().slice(0, 7))">Today</ion-button>
      </div>
    </div>
    <div class="chips">
      @for (k of filters; track k) { <button class="chip" [class.on]="kind() === k" (click)="kind.set(k)">{{ k }}@if (k !== 'All') { ({{ count(k) }}) }</button> }
    </div>
    <div class="cal">
      @for (d of ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']; track d) { <span class="dh">{{ d }}</span> }
      @for (c of cells(); track $index) {
        <div class="day" [class.empty]="!c" [class.now]="c?.date === today()" [class.has]="c?.ev?.length" [class.picked]="c && day() === c.date" (click)="c?.ev?.length && day.set(day() === c!.date ? null : c!.date)">
          @if (c) { <span class="n">{{ c.n }}</span>
            @for (e of c.ev.slice(0, 3); track $index) { <button [class]="'ev k' + kinds.indexOf(e.k) + ' ' + e.tone" [title]="e.k + ': ' + e.t + ', open'" (click)="$event.stopPropagation(); tap(e)">{{ e.t }}</button> }
            @if (c.ev.length > 3) { <span class="more">+{{ c.ev.length - 3 }} more</span> } }
        </div>
      }
    </div>
    @if (day(); as d) { <p class="small"><b>{{ fmtDate(d) }}</b> only. <a (click)="day.set(null)">Show the whole month</a></p> }
    <ion-list lines="full">
      @for (e of listed(); track e.k + e.id + e.d) { <ion-item button detail="true" [attr.data-spot]="e.id" (click)="tap(e)"><ion-label class="ion-text-wrap"><b>{{ fmtDate(e.d) }}</b> · {{ e.t }}@if (e.share) { <span class="shr">Residents see this: {{ e.share }}</span> }</ion-label><span slot="end" [class]="'pill ' + e.tone">{{ e.k }}</span></ion-item> }
      @empty { <ion-item><ion-label class="muted">Nothing this month.</ion-label></ion-item> }
    </ion-list>
    @if (staff()) {
      @if (jobs().length) {
        <div class="jobs">
          <h3>Accepted contractor jobs</h3>
          <p class="muted small">Put the booked date on the calendar, and choose whether residents see it.</p>
          @for (j of jobs(); track j.id) {
            <div class="job"><div><b>{{ j.scope }}</b> <span class="muted small">{{ con(j.contractor_id) }} · works order {{ j.ref }} · {{ j.cx_status }}{{ j.cx_visit ? ' · visit booked ' + fmtDate(localDay(j.cx_visit)) : '' }}</span></div>
              @if (onCal(j.id); as k) { <ion-button size="small" fill="clear" (click)="edit(k)">On the calendar {{ fmtDate(k.date) }} · Edit</ion-button> }
              @else { <ion-button size="small" (click)="fromJob(j)">Add booked date</ion-button> }</div>
          }
        </div>
      }
      @if (f(); as d) {
        <div class="add" id="cal-form">
          <h3>{{ d.id ? 'Edit event' : d.po_id ? 'Add the booked date' : 'Add an event' }}</h3>
          <div class="grid2">
            <ion-input fill="outline" label="What" labelPlacement="stacked" [(ngModel)]="d.what" maxlength="120" placeholder="e.g. Section 20 consultation: roof works" />
            <ion-select fill="outline" label="Type" labelPlacement="stacked" interface="popover" [(ngModel)]="d.kind">@for (k of eventKinds; track k) { <ion-select-option [value]="k">{{ k }}</ion-select-option> }</ion-select>
            <ion-input fill="outline" label="Date (or start)" labelPlacement="stacked" type="date" [(ngModel)]="d.date" />
            <ion-input fill="outline" label="End date (for a period, optional)" labelPlacement="stacked" type="date" [min]="d.date" [(ngModel)]="d.ends" />
          </div>
          @if (d.kind === 'Section 20 consultation' && d.date && !d.ends) { <p class="small"><a (click)="d.ends = plus30(d.date)">Set the end 30 days after the start</a> (the usual consultation period).</p> }
          <ion-textarea fill="outline" label="Note for residents (optional)" labelPlacement="stacked" [(ngModel)]="d.details" [autoGrow]="true" maxlength="500" placeholder="e.g. Please send observations to {{ co.short }} by the end date" />
          <div class="grid2">
            <ion-select fill="outline" label="Who can see it" labelPlacement="stacked" interface="popover" [(ngModel)]="d.audience">
              <ion-select-option value="Staff">Staff only</ion-select-option><ion-select-option value="All residents">All residents (leaseholders and tenants)</ion-select-option><ion-select-option value="Leaseholders">Leaseholders only</ion-select-option>
            </ion-select>
            @if (d.audience !== 'Staff' && blocks().length) {
              <ion-select fill="outline" label="Which blocks" labelPlacement="stacked" interface="popover" [multiple]="true" [(ngModel)]="d.blocks" placeholder="The whole building">@for (sc of blocks(); track sc.id) { <ion-select-option [value]="sc.id">{{ sc.name }}</ion-select-option> }</ion-select>
            }
          </div>
          @if (d.audience !== 'Staff') { <p class="small muted">{{ d.blocks.length ? 'Only residents in ' + blockNames(d.blocks) + ' see it.' : 'Everyone ' + (d.audience === 'Leaseholders' ? 'with a lease' : 'living') + ' in the building sees it.' }} They are told when it is first shared. Events for all residents cannot mention money.</p> }
          @if (!blocks().length && d.audience !== 'Staff') { <p class="small muted">To share with one block only, set up the building's blocks (People, Blocks).</p> }
          <ion-checkbox labelPlacement="end" [(ngModel)]="d.yearly">Repeats every year</ion-checkbox>
          <div class="actions"><ion-button (click)="save()">{{ d.id ? 'Save' : 'Add to calendar' }}</ion-button>@if (d.id) { <ion-button fill="clear" color="danger" (click)="remove(d)">Remove</ion-button> }<ion-button fill="clear" (click)="f.set(null)">Cancel</ion-button></div>
        </div>
      } @else { <div class="actions"><ion-button fill="outline" (click)="open()">Add an event</ion-button></div> }
      @if (shared().length) {
        <h3>Shared with residents</h3>
        @for (k of shared(); track k.id) { <div class="job"><div><b>{{ k.what }}</b> <span class="muted small">{{ fmtDate(k.date) }}{{ k.ends ? ' to ' + fmtDate(k.ends) : '' }} · {{ shareLabel(k) }}</span></div><ion-button size="small" fill="clear" (click)="edit(k)">Edit</ion-button></div> }
      }
    }
  </div>`,
  styles: [`.mt { min-width: 130px; text-align: center; } .nav ion-button, ion-button.navb { min-width: 44px; min-height: 40px; font-size: 18px; } ion-checkbox { min-height: 44px; } .chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 10px 0; }
    .chip { border: 1px solid var(--ion-color-light-shade); background: none; border-radius: 999px; padding: 4px 10px; font: inherit; font-size: 13px; color: var(--ion-text-color); }
    .chip.on { background: var(--ion-color-primary); color: var(--ion-color-primary-contrast); border-color: var(--ion-color-primary); }
    .cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; margin-bottom: 10px; } .dh { font-size: 12px; color: var(--ion-color-medium); text-align: center; }
    .day { min-height: 76px; border: 1px solid var(--ion-color-light-shade); border-radius: 8px; padding: 4px; display: flex; flex-direction: column; gap: 2px; overflow: hidden; }
    .day.empty { border: 0; } .day.has { cursor: pointer; } .day.picked { background: var(--accent-soft); } .day.now { border-color: var(--ion-color-primary); box-shadow: inset 0 0 0 1px var(--ion-color-primary); } .n { font-size: 12px; font-weight: 700; }
    .ev { display: block; width: 100%; text-align: left; border: 0; cursor: pointer; font-family: inherit; font-size: 11px; border-radius: 4px; padding: 1px 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: color-mix(in srgb, var(--accent) 16%, var(--surface)); color: var(--ink); }
    .ev.k0 { background: color-mix(in srgb, #3b82c4 18%, var(--surface)); } .ev.k1 { background: color-mix(in srgb, #e2a23b 22%, var(--surface)); } .ev.k2 { background: color-mix(in srgb, #8b5cc4 18%, var(--surface)); } .ev.k4 { background: color-mix(in srgb, #2f9e63 18%, var(--surface)); } .ev.k5 { background: color-mix(in srgb, #1f9aa5 20%, var(--surface)); } .ev.danger { background: var(--crit-bg); color: var(--crit); } .more { font-size: 11px; color: var(--ion-color-medium); }
    .add { margin-top: 12px; border: 1px solid var(--line); border-radius: 12px; padding: 12px; } .add ion-input, .add ion-select, .add ion-textarea { margin-bottom: 10px; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; } h3 { font-size: 15px; margin: 16px 0 6px; }
    .jobs { margin-top: 12px; } .job { display: flex; justify-content: space-between; align-items: center; gap: 8px; border-top: 1px solid var(--line); padding: 8px 0; flex-wrap: wrap; }
    .shr { display: block; font-size: 12px; color: var(--accent); margin-top: 2px; } a { color: var(--accent); cursor: pointer; text-decoration: underline; }
    @media (max-width: 640px) { .day { min-height: 46px; } .ev { font-size: 0; height: 6px; padding: 0; } }`],
})
export class CalendarComponent implements OnDestroy {
  readonly co = CO;
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly b = input.required<Building>();
  /** V23.11: the item a notification points at: its month and day open. */
  readonly focus = input<string | null>(null);
  readonly tasks = input<Task[]>([]); readonly people = input<Profile[]>([]);
  /** V23.6: one day picked in the grid; the list below shows that day only. */
  readonly day = signal<string | null>(null); private modal = inject(ModalController);
  /** Asked to leave the calendar for the event's own tab (from its panel). */
  readonly go = output<CalGo>();
  readonly staff = this.session.staff; readonly fmtDate = fmtDate; readonly today = today; readonly kinds = KINDS;
  readonly filters: ('All' | Kind)[] = ['All', 'Works', 'Tasks', 'Compliance', 'Asset', 'Key date', 'Inspection'];
  readonly month = signal(today().slice(0, 7));
  readonly kind = signal<'All' | Kind>('All');
  readonly assets = signal<Asset[]>([]); readonly comp = signal<ComplianceItem[]>([]); readonly dates = signal<KeyDate[]>([]); readonly insp = signal<Inspection[]>([]); readonly visits = signal<any[]>([]);
  readonly blocks = signal<Block[]>([]); readonly cons = signal<Contractor[]>([]); readonly f = signal<Draft | null>(null);
  readonly eventKinds = EVENT_KINDS; readonly localDay = localDay;
  readonly events = computed<Ev[]>(() => [
    ...this.assets().flatMap(a => { const n = nextService(a); return n ? [{ d: n, t: a.name + ' service', k: 'Asset' as Kind, tone: n < today() ? 'danger' as const : '' as const, tab: 'site', id: a.id }] : []; }),
    ...this.comp().filter(c => c.due).map(c => ({ d: c.due!, t: c.item, k: 'Compliance' as Kind, tone: c.due! < today() ? 'danger' as const : '' as const, tab: 'compliance', id: c.id })),
    ...this.dates().flatMap(k => { const days: string[] = []; for (let d = k.date, i = 0; d <= (k.ends || k.date) && i < 120; d = addDay(d, 1), i++) days.push(d);
      return days.map((d, i) => ({ d, t: (days.length > 1 ? (i === 0 ? 'Starts: ' : i === days.length - 1 ? 'Ends: ' : '') : '') + k.what, k: 'Key date' as Kind, tone: '' as const, tab: 'calendar', id: k.id, share: (k.audience ?? 'Staff') === 'Staff' ? undefined : this.shareLabel(k) })); }),
    ...this.tasks().filter(t => t.stage < 4 && t.due).map(t => ({ d: t.due!, t: t.title, k: (kindOf(t) === 'Task' ? 'Tasks' : 'Works') as Kind, tone: t.due! < today() ? 'danger' as const : '' as const, tab: 'works', id: t.id })),
    ...this.visits().filter(p => p.cx_visit && p.cx_status !== 'Declined' && !this.dates().some(k => k.po_id === p.id)).map(p => ({ d: localDay(p.cx_visit), t: `Contractor visit ${new Date(p.cx_visit).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}: ${p.scope}`, k: 'Works' as Kind, tone: '' as const, tab: 'accounts', id: p.id })),
    ...this.insp().filter(i => i.completed_at).map(i => ({ d: i.completed_at!.slice(0, 10), t: 'Site inspection', k: 'Inspection' as Kind, tone: 'success' as const, tab: 'inspection', id: i.id })),
  ]);
  readonly inMonth = computed(() => this.events().filter(e => e.d.slice(0, 7) === this.month()).sort((a, z) => a.d.localeCompare(z.d)));
  readonly shown = computed(() => this.inMonth().filter(e => this.kind() === 'All' || e.k === this.kind()));
  /** The list under the grid: a period shows once, on its first day in the month. */
  readonly listed = computed(() => { const seen = new Set<string>(); return this.shown().filter(e => !this.day() || e.d === this.day()).filter(e => { if (e.tab !== 'calendar') return true; if (seen.has(e.id)) return false; seen.add(e.id); return true; }); });
  readonly jobs = computed(() => this.visits().filter(p => ['Issued', 'Invoiced'].includes(p.status) && p.cx_status && !['New', 'Declined'].includes(p.cx_status) && (p.status === 'Issued' || this.onCal(p.id))));
  readonly shared = computed(() => this.dates().filter(k => (k.audience ?? 'Staff') !== 'Staff' && (k.ends || k.date) >= today()).sort((a, z) => a.date.localeCompare(z.date)));
  readonly title = computed(() => new Date(this.month() + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  readonly cells = computed(() => {
    const [y, m] = this.month().split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = (first.getUTCDay() + 6) % 7;
    return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, k) => { const date = `${this.month()}-${String(k + 1).padStart(2, '0')}`; return { n: k + 1, date, ev: this.shown().filter(e => e.d === date) }; })];
  });
  private off = this.api.onChange(t => { if (['assets', 'compliance', 'key_dates', 'inspections', 'purchase_orders', 'blocks', 'all'].includes(t)) this.load(); });
  private shownFocus: string | null = null;
  constructor() {
    effect(() => { this.b(); this.load(); });
    effect(() => { const id = this.focus(); if (!id) { this.shownFocus = null; return; } const e = this.events().find(x => x.id === id); if (!e || this.shownFocus === id) return; this.shownFocus = id; this.kind.set('All'); this.month.set(e.d.slice(0, 7)); this.day.set(e.d); });
  }
  ngOnDestroy() { this.off(); }
  async load() {
    const id = this.b().id;
    const [a, c, d, i, v] = await Promise.all([this.api.list<Asset>('assets', id), this.api.list<ComplianceItem>('compliance', id), this.api.list<KeyDate>('key_dates', id), this.api.list<Inspection>('inspections', id), this.api.list<any>('purchase_orders', id).catch(() => [])]);
    this.assets.set(a); this.comp.set(c); this.dates.set(d); this.insp.set(i); this.visits.set(v);
    if (this.staff()) { const [sc, cn] = await Promise.all([this.api.list<Block>('blocks', id).catch(() => []), this.cons().length ? Promise.resolve(this.cons()) : this.api.contractors().catch(() => [])]); this.blocks.set(sc.slice().sort((a, z) => a.sort - z.sort || a.name.localeCompare(z.name))); this.cons.set(cn); }
  }
  con(id: string) { return this.cons().find(c => c.id === id)?.name ?? 'Contractor'; }
  onCal(poId: string) { return this.dates().find(k => k.po_id === poId) ?? null; }
  blockNames(ids: string[]) { return this.blocks().filter(s => ids.includes(s.id)).map(s => s.name).join(', '); }
  shareLabel(k: KeyDate) { return `${k.audience === 'Leaseholders' ? 'Leaseholders' : 'All residents'}, ${k.blocks?.length ? this.blockNames(k.blocks) || 'chosen blocks' : 'whole building'}`; }
  plus30(d: string) { return addDay(d, 30); }
  /** V23.6: an event opens beside the calendar, which stays where it is, so every event can be checked one after another. */
  async tap(e: Ev) {
    if (e.tab === 'works') { const t = this.tasks().find(x => x.id === e.id); if (t) await openTask(this.modal, t, this.people()); return; }
    if (e.tab === 'accounts') { const p = this.visits().find(x => x.id === e.id); if (!p) return; const inv = await this.api.list<any>('invoices', this.b().id).catch(() => []); if (await openApproval(this.modal, { po: p, b: this.b(), orders: this.visits(), contractors: this.cons(), people: this.people(), invoices: inv })) this.load(); return; }
    const i = this.info(e); if (!i) return;
    const m = await this.modal.create({ component: EventPanelComponent, componentProps: { i }, cssClass: 'side-panel', showBackdrop: true }); await m.present(); const r = (await m.onDidDismiss()).role;
    if (r === 'open') this.go.emit({ tab: e.tab, id: e.id }); if (r === 'edit') { const k = this.dates().find(x => x.id === e.id); if (k) this.edit(k); }
  }
  private info(e: Ev): EventInfo | null {
    const n = Math.round((Date.parse(e.d) - Date.parse(today())) / 864e5), rel = n === 0 ? 'today' : n > 0 ? `in ${n} day${n === 1 ? '' : 's'}` : `${-n} day${n === -1 ? '' : 's'} ago`, base = { kind: e.k, title: e.t, when: `${fmtDate(e.d)}, ${rel}`, late: e.tone === 'danger' }, F = (L: [string, any][]) => L.filter(x => x[1]).map(x => [x[0], String(x[1])] as [string, string]);
    if (e.tab === 'site') { const a = this.assets().find(x => x.id === e.id); return a ? { ...base, title: a.name, facts: F([['Next service', fmtDate(e.d)], ['Type', a.category], ['Condition', a.condition], ['Where', a.location], ['Make and model', a.make], ['Serviced by', a.contractor], ['Last serviced', a.last_service && fmtDate(a.last_service)], ['How often', a.interval_months && `Every ${a.interval_months} months`]]), note: a.notes, openLabel: 'Open on Site' } : null; }
    if (e.tab === 'compliance') { const c = this.comp().find(x => x.id === e.id); return c ? { ...base, title: c.item, facts: F([['Due', fmtDate(c.due)], ['Status', compStatus(c)[0]], ['Last done', c.last_done && fmtDate(c.last_done)], ['How often', c.interval_months && `Every ${c.interval_months} months`]]), openLabel: 'Open in Compliance' } : null; }
    if (e.tab === 'calendar') { const k = this.dates().find(x => x.id === e.id); return k ? { ...base, title: k.what, when: k.ends ? `${fmtDate(k.date)} to ${fmtDate(k.ends)}` : base.when, facts: F([['Type', k.kind], ['Repeats', k.every === 'year' ? 'Every year' : 'No'], ['Who can see it', (k.audience ?? 'Staff') === 'Staff' ? 'Staff only' : this.shareLabel(k)]]), note: k.details, canEdit: !!this.staff() } : null; }
    const s: any = this.insp().find(x => x.id === e.id); if (!s) return null; const R = s.result ?? {}, by = this.people().find(p => p.id === s.completed_by)?.full_name, issues = Object.values(s.items ?? {}).filter((x: any) => x.st === 'issue').length;
    return { ...base, facts: F([['Completed', s.completed_at && fmtDate(s.completed_at.slice(0, 10))], ['By', by], ['Checked', `${Object.keys(s.items ?? {}).length} items`], ['Issues found', String(issues)], ['Works raised', String(R.raised?.length ?? 0)], ['Works closed', String(R.closed?.length ?? 0)]]), openLabel: 'Open the inspection' };
  }
  private show(d: Draft) { this.f.set(d); setTimeout(() => document.getElementById('cal-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); }
  open() { this.show({ id: null, what: '', kind: 'Planned maintenance', date: '', ends: '', details: '', yearly: false, audience: 'Staff', blocks: [], po_id: null }); }
  edit(k: KeyDate) { this.show({ id: k.id, what: k.what, kind: k.kind, date: k.date, ends: k.ends ?? '', details: k.details ?? '', yearly: k.every === 'year', audience: k.audience ?? 'Staff', blocks: k.blocks ?? [], po_id: k.po_id ?? null }); }
  fromJob(j: any) { this.show({ id: null, what: `Contractor visit: ${j.scope}`.slice(0, 120), kind: 'Works', date: j.cx_visit ? localDay(j.cx_visit) : '', ends: '', details: j.cx_visit_note ?? '', yearly: false, audience: 'Staff', blocks: [], po_id: j.id }); }
  async save() {
    const d = this.f()!; const what = d.what.trim();
    if (!what) return this.ui.say('Say what the event is.', true); if (!d.date) return this.ui.say('Choose the date.', true);
    if (d.ends && d.ends < d.date) return this.ui.say('The end date must be on or after the start.', true);
    const who = d.audience === 'Staff' ? 'Staff only' : `${d.audience === 'Leaseholders' ? 'Leaseholders only' : 'All residents'}, ${d.blocks.length ? this.blockNames(d.blocks) : 'the whole building'}`;
    if (d.audience !== 'Staff' && !await this.ui.sure('Share this with residents?', [['Event', what], ['When', fmtDate(d.date) + (d.ends ? ' to ' + fmtDate(d.ends) : '')], ['Who sees it', who], ['Note', d.details.trim() || 'None'], ['Then', 'It shows on their Calendar tab, and they are told the first time it is shared.']], 'Yes, share')) return;
    const row: Partial<KeyDate> = { what, kind: d.kind, date: d.date, ends: d.ends || null, details: d.details.trim() || null, every: d.yearly ? 'year' : null, audience: d.audience, blocks: d.audience === 'Staff' || !d.blocks.length ? null : d.blocks, po_id: d.po_id };
    const ok = d.id ? await this.ui.run(() => this.api.update<KeyDate>('key_dates', d.id!, row), 'Event saved') : await this.ui.run(() => this.api.insert<KeyDate>('key_dates', { building_id: this.b().id, ...row }), 'Added to the calendar');
    if (ok) { this.month.set(d.date.slice(0, 7)); this.f.set(null); this.load(); }
  }
  async remove(d: Draft) {
    if (!await this.ui.sure('Remove this event?', [['Event', d.what], ['Then', d.audience !== 'Staff' ? 'Residents no longer see it.' : 'It comes off the calendar.']], 'Yes, remove')) return;
    if (await this.ui.run(() => this.api.remove('key_dates', d.id!).then(() => true), 'Event removed')) { this.f.set(null); this.load(); }
  }
  count(k: string) { return this.inMonth().filter(e => e.k === k).length; }
  move(n: number) { const [y, m] = this.month().split('-').map(Number); this.day.set(null); this.month.set(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); }

}
