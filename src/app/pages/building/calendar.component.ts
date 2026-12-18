import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonItem, IonLabel, IonList } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Asset, Building, ComplianceItem, Inspection, KeyDate, Task } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, today } from '../../shared/format';
import { Ui } from '../../shared/ui';
import { nextService } from './site.component';

const KINDS = ['Asset', 'Compliance', 'Key date', 'Works', 'Inspection'] as const;
type Kind = (typeof KINDS)[number];
/** V17: a contractor visit's day in local time. */
const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
interface Ev { d: string; t: string; k: Kind; tone: '' | 'danger' | 'success'; tab: string; id: string; }
/** Where an event leads: the tab, and the item to highlight there (or a work to open). */
export interface CalGo { tab: string; id: string; }

/** Maintenance calendar: asset services, compliance renewals, key dates, works due and inspections in one place. */
@Component({
  selector: 'app-calendar',
  imports: [FormsModule, IonButton, IonList, IonItem, IonLabel, IonInput, IonCheckbox],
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
        <div class="day" [class.empty]="!c" [class.now]="c?.date === today()">
          @if (c) { <span class="n">{{ c.n }}</span>
            @for (e of c.ev.slice(0, 3); track $index) { <button [class]="'ev k' + kinds.indexOf(e.k) + ' ' + e.tone" [title]="e.k + ': ' + e.t + ', open'" (click)="go.emit({ tab: e.tab, id: e.id })">{{ e.t }}</button> }
            @if (c.ev.length > 3) { <span class="more">+{{ c.ev.length - 3 }} more</span> } }
        </div>
      }
    </div>
    <ion-list lines="full">
      @for (e of shown(); track $index) { <ion-item button detail="true" (click)="go.emit({ tab: e.tab, id: e.id })"><ion-label class="ion-text-wrap"><b>{{ fmtDate(e.d) }}</b> · {{ e.t }}</ion-label><span slot="end" [class]="'pill ' + e.tone">{{ e.k }}</span></ion-item> }
      @empty { <ion-item><ion-label class="muted">Nothing this month.</ion-label></ion-item> }
    </ion-list>
    @if (staff()) {
      <details class="add"><summary>Add planned maintenance</summary>
        <div class="grid2"><ion-input label="What" labelPlacement="stacked" [(ngModel)]="what" maxlength="80" placeholder="e.g. Gutter clearance" /><ion-input label="Date" labelPlacement="stacked" type="date" [min]="today()" [(ngModel)]="date" /></div>
        <ion-checkbox labelPlacement="end" [(ngModel)]="yearly">Repeats every year</ion-checkbox>
        <div class="actions"><ion-button (click)="add()">Add to calendar</ion-button></div>
      </details>
    }
  </div>`,
  styles: [`.mt { min-width: 130px; text-align: center; } .nav ion-button, ion-button.navb { min-width: 44px; min-height: 40px; font-size: 18px; } ion-checkbox { min-height: 44px; } .chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 10px 0; }
    .chip { border: 1px solid var(--ion-color-light-shade); background: none; border-radius: 999px; padding: 4px 10px; font: inherit; font-size: 13px; color: var(--ion-text-color); }
    .chip.on { background: var(--ion-color-primary); color: var(--ion-color-primary-contrast); border-color: var(--ion-color-primary); }
    .cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; margin-bottom: 10px; } .dh { font-size: 12px; color: var(--ion-color-medium); text-align: center; }
    .day { min-height: 76px; border: 1px solid var(--ion-color-light-shade); border-radius: 8px; padding: 4px; display: flex; flex-direction: column; gap: 2px; overflow: hidden; }
    .day.empty { border: 0; } .day.now { border-color: var(--ion-color-primary); box-shadow: inset 0 0 0 1px var(--ion-color-primary); } .n { font-size: 12px; font-weight: 700; }
    .ev { display: block; width: 100%; text-align: left; border: 0; cursor: pointer; font-family: inherit; font-size: 11px; border-radius: 4px; padding: 1px 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: color-mix(in srgb, var(--accent) 16%, var(--surface)); color: var(--ink); }
    .ev.k0 { background: color-mix(in srgb, #3b82c4 18%, var(--surface)); } .ev.k1 { background: color-mix(in srgb, #e2a23b 22%, var(--surface)); } .ev.k2 { background: color-mix(in srgb, #8b5cc4 18%, var(--surface)); } .ev.k4 { background: color-mix(in srgb, #2f9e63 18%, var(--surface)); } .ev.danger { background: var(--crit-bg); color: var(--crit); } .more { font-size: 11px; color: var(--ion-color-medium); }
    .add { margin-top: 12px; } .add summary { cursor: pointer; font-weight: 600; color: var(--ion-color-primary-shade); }
    @media (max-width: 640px) { .day { min-height: 46px; } .ev { font-size: 0; height: 6px; padding: 0; } }`],
})
export class CalendarComponent implements OnDestroy {
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly tasks = input<Task[]>([]);
  /** An event was tapped: open its tab and highlight it. */
  readonly go = output<CalGo>();
  readonly staff = this.session.staff; readonly fmtDate = fmtDate; readonly today = today; readonly kinds = KINDS;
  readonly filters: ('All' | Kind)[] = ['All', ...KINDS];
  readonly month = signal(today().slice(0, 7));
  readonly kind = signal<'All' | Kind>('All');
  readonly assets = signal<Asset[]>([]); readonly comp = signal<ComplianceItem[]>([]); readonly dates = signal<KeyDate[]>([]); readonly insp = signal<Inspection[]>([]); readonly visits = signal<any[]>([]);
  what = ''; date = ''; yearly = false;
  readonly events = computed<Ev[]>(() => [
    ...this.assets().flatMap(a => { const n = nextService(a); return n ? [{ d: n, t: a.name + ' service', k: 'Asset' as Kind, tone: n < today() ? 'danger' as const : '' as const, tab: 'site', id: a.id }] : []; }),
    ...this.comp().filter(c => c.due).map(c => ({ d: c.due!, t: c.item, k: 'Compliance' as Kind, tone: c.due! < today() ? 'danger' as const : '' as const, tab: 'compliance', id: c.id })),
    ...this.dates().map(k => ({ d: k.date, t: k.what, k: 'Key date' as Kind, tone: '' as const, tab: 'overview', id: k.id })),
    ...this.tasks().filter(t => t.stage < 4 && t.due).map(t => ({ d: t.due!, t: t.title, k: 'Works' as Kind, tone: t.due! < today() ? 'danger' as const : '' as const, tab: 'works', id: t.id })),
    ...this.visits().filter(p => p.cx_visit && p.cx_status !== 'Declined').map(p => ({ d: localDay(p.cx_visit), t: `Contractor visit ${new Date(p.cx_visit).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}: ${p.scope}`, k: 'Works' as Kind, tone: '' as const, tab: 'accounts', id: p.id })),
    ...this.insp().filter(i => i.completed_at).map(i => ({ d: i.completed_at!.slice(0, 10), t: 'Site inspection', k: 'Inspection' as Kind, tone: 'success' as const, tab: 'inspection', id: i.id })),
  ]);
  readonly inMonth = computed(() => this.events().filter(e => e.d.slice(0, 7) === this.month()).sort((a, z) => a.d.localeCompare(z.d)));
  readonly shown = computed(() => this.inMonth().filter(e => this.kind() === 'All' || e.k === this.kind()));
  readonly title = computed(() => new Date(this.month() + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  readonly cells = computed(() => {
    const [y, m] = this.month().split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = (first.getUTCDay() + 6) % 7;
    return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, k) => { const date = `${this.month()}-${String(k + 1).padStart(2, '0')}`; return { n: k + 1, date, ev: this.shown().filter(e => e.d === date) }; })];
  });
  private off = this.api.onChange(t => { if (['assets', 'compliance', 'key_dates', 'inspections', 'purchase_orders', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() {
    const id = this.b().id;
    const [a, c, d, i, v] = await Promise.all([this.api.list<Asset>('assets', id), this.api.list<ComplianceItem>('compliance', id), this.api.list<KeyDate>('key_dates', id), this.api.list<Inspection>('inspections', id), this.api.list<any>('purchase_orders', id).catch(() => [])]);
    this.assets.set(a); this.comp.set(c); this.dates.set(d); this.insp.set(i); this.visits.set(v);
  }
  count(k: string) { return this.inMonth().filter(e => e.k === k).length; }
  move(n: number) { const [y, m] = this.month().split('-').map(Number); this.month.set(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); }
  async add() {
    const what = this.what.trim(); if (!what) return this.ui.say('Say what the maintenance is.', true); if (!this.date) return this.ui.say('Choose the date.', true);
    const ok = await this.ui.run(() => this.api.insert<KeyDate>('key_dates', { building_id: this.b().id, what, date: this.date, every: this.yearly ? 'year' : null, kind: 'Planned maintenance' }), 'Added to the calendar');
    if (ok) { this.month.set(this.date.slice(0, 7)); this.what = ''; this.date = ''; this.yearly = false; this.load(); }
  }
}
