import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, KeyDate, Unit } from '../../core/models';
import { addDays } from '../../shared/dates';
import { fmtDate, today } from '../../shared/format';
import { leaseOf } from '../../shared/lease';
import { Ui } from '../../shared/ui';

/** Key dates on Overview (insurance renewal, budget, year end accounts, AGM and any date added), and leases under 80 years. */
@Component({
  selector: 'app-keydates',
  imports: [FormsModule, IonButton, IonInput, IonCheckbox],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Key dates</h2><ion-button size="small" fill="outline" (click)="adding.set(!adding())">{{ adding() ? 'Cancel' : 'Add a date' }}</ion-button></div>
    @if (adding()) {
      <div class="grid2">
        <ion-input label="What" labelPlacement="stacked" [(ngModel)]="what" maxlength="100" placeholder="e.g. Rent review, Section 20 deadline" />
        <ion-input label="Date" labelPlacement="stacked" type="date" [(ngModel)]="date" />
      </div>
      <ion-checkbox labelPlacement="end" [(ngModel)]="yearly">Every year</ion-checkbox>
      <div class="actions"><ion-button (click)="add()">Save date</ion-button></div>
    }
    @for (k of list(); track k.id) {
      <div class="kd" [attr.data-spot]="k.id" [class.soon]="k.date <= soon14" [class.past]="k.date < today()">
        <div><b>{{ k.what }}</b><span class="small muted"> · {{ fmtDate(k.date) }} · {{ inWords(k.date) }}{{ k.every ? ' · every year' : '' }}</span></div>
        <div class="actions" style="margin:0"><ion-button size="small" fill="clear" (click)="task(k)">Make task</ion-button><ion-button size="small" fill="clear" (click)="done(k)">{{ k.every ? 'Done, roll to next year' : 'Done' }}</ion-button></div>
      </div>
    } @empty { <p class="muted small">No key dates yet.</p> }
  </div>
  @if (shortLeases().length) {
    <div class="card-pad">
      <h2>Leases under 80 years ({{ shortLeases().length }})</h2>
      <p class="muted small">Below 80 years, extending costs the leaseholder more (marriage value). Worth raising with them.</p>
      @for (u of shortLeases(); track u.id) { <p class="kd past"><b>Flat {{ u.unit }}</b> · {{ u.leaseholder }} · <span class="bad">{{ leaseOf(u).left }} years left</span>, ends {{ fmtDate(leaseOf(u).end!) }}</p> }
    </div>
  }`,
  styles: [`.kd { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; border-top: 1px solid var(--ion-color-light); padding: 8px 0; }
    .kd.soon { border-left: 4px solid #e2a23b; padding-left: 10px; } .kd.past:not(p) { border-left-color: var(--ion-color-danger); } p.kd { display: block; margin: 0; }`],
})
export class KeyDatesComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  readonly b = input.required<Building>();
  readonly units = input<Unit[]>([]);
  readonly fmtDate = fmtDate; readonly today = today; readonly leaseOf = leaseOf;
  readonly soon14 = addDays(today(), 14);
  readonly dates = signal<KeyDate[]>([]); readonly adding = signal(false);
  what = ''; date = ''; yearly = false;
  readonly list = computed(() => this.dates().filter(k => k.kind === 'Key date').sort((a, z) => a.date.localeCompare(z.date)));
  readonly shortLeases = computed(() => this.units().filter(u => (leaseOf(u).left ?? 999) < 80).sort((a, z) => (leaseOf(a).left ?? 0) - (leaseOf(z).left ?? 0)));
  private off = this.api.onChange(t => { if (t === 'key_dates' || t === 'all') this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { this.dates.set(await this.api.list<KeyDate>('key_dates', this.b().id)); }
  inWords(d: string) { const n = Math.round((Date.parse(d) - Date.parse(today())) / 864e5); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `in ${n} days` : `${-n} days ago`; }
  async add() {
    if (!this.what.trim() || !this.date) return this.ui.say('Add what it is and the date.', true);
    if (await this.ui.run(() => this.api.insert<KeyDate>('key_dates', { building_id: this.b().id, what: this.what.trim(), date: this.date, every: this.yearly ? 'year' : null, kind: 'Key date' }), 'Key date saved')) { this.adding.set(false); this.what = ''; this.date = ''; this.yearly = false; this.load(); }
  }
  async task(k: KeyDate) {
    if (!await this.ui.sure('Make a task for this date?', [['Task', k.what], ['Due', fmtDate(k.date)], ['Where', this.b().name + ' works']], 'Yes, make task')) return;
    await this.ui.run(() => this.api.createTask({ building_id: this.b().id, title: k.what, category: 'Other', priority: k.date <= this.soon14 ? 'High' : 'Medium', due: k.date < today() ? today() : k.date, visibility: 'Internal', description: null, internal_note: `Key date, ${fmtDate(k.date)}.`, owner_id: null, source: 'Created from key dates' }), 'Task created. It is under Works, Tasks, and on the calendar');
  }
  async done(k: KeyDate) {
    if (k.every) {
      const d = new Date(k.date + 'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + 1); const next = d.toISOString().slice(0, 10);
      if (!await this.ui.sure('Mark as done?', [['Date', k.what], ['Next', fmtDate(next)]], 'Yes, roll to next year')) return;
      if (await this.ui.run(() => this.api.update<KeyDate>('key_dates', k.id, { date: next }), `${k.what} moved to ${fmtDate(next)}`)) this.load();
    } else {
      if (!await this.ui.sure('Mark as done?', [['Date', k.what], ['What happens', 'Taken off key dates']], 'Yes, done')) return;
      if (await this.ui.run(() => this.api.remove('key_dates', k.id), `${k.what} done`)) this.load();
    }
  }
}
