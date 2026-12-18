import { Component, computed, effect, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonButtons, IonCheckbox, IonContent, IonHeader, IonInput, IonSelect, IonSelectOption, IonTitle, IonToolbar, ModalController } from '@ionic/angular';
import { DataApi } from '../core/api';
import { UnitFunds, ChargeLine, Frequency, FREQUENCIES, Schedule } from '../core/models';
import { fmtDate } from './format';
import { Ui } from './ui';

const m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const pc = (p: number) => (Math.round(p * 10000) / 10000).toLocaleString('en-GB', { minimumFractionDigits: 4, maximumFractionDigits: 4 }) + '%';

/** V14.5: a flat's lease schedules as MyBlockman shows them: name, method, frequency, status, lease, yearly charge and Q1 to Q4.
 *  Schedules the flat belongs to but is not charged for are shown greyed out as "Unit not charged". Staff can edit them. */
@Component({
  selector: 'app-charge',
  imports: [IonButton],
  template: `
  @if (lines().length || (loaded() && showEmpty())) {
    <div class="card-pad charge">
      <div class="hd"><h2>{{ title() }}</h2>@if (canEdit()) { <ion-button size="small" (click)="edit()">Edit unit lease schedules</ion-button> }</div>
      <p class="muted small">Year ending {{ fmtDate(yearEnd()) }}@if (code()) { · unit code <b>{{ code() }}</b> } · Q1 to Q4 are the quarters of the service charge year.</p>
      @if (lines().length) {
        <div class="scroll"><table>
          <thead><tr><th>Name</th><th>Method</th><th>Frequency</th><th>Status</th><th class="n">Lease</th><th class="n">Yearly charge</th><th class="n">Q1</th><th class="n">Q2</th><th class="n">Q3</th><th class="n">Q4</th></tr></thead>
          <tbody>@for (l of lines(); track l.schedule_id) {
            <tr [class.off]="!l.charged"><td><b>Sch. {{ l.no }}</b> · {{ l.name }}</td><td>{{ l.method }}</td><td>{{ l.frequency }}</td><td>{{ l.charged ? 'Charged' : 'Not charged' }}</td>
              <td class="n">{{ lease(l) }}</td><td class="n"><b>{{ l.charged ? m2(l.share) : '' }}</b></td>
              <td class="n">{{ q(l.q1, l) }}</td><td class="n">{{ q(l.q2, l) }}</td><td class="n">{{ q(l.q3, l) }}</td><td class="n">{{ q(l.q4, l) }}</td></tr>
          }</tbody>
          <tfoot><tr><td colspan="5">{{ mine() ? 'Your' : 'Flat\\'s' }} service charge for the year</td><td class="n">{{ m2(total()) }}</td>
            <td class="n">{{ m2(qt(1)) }}</td><td class="n">{{ m2(qt(2)) }}</td><td class="n">{{ m2(qt(3)) }}</td><td class="n">{{ m2(qt(4)) }}</td></tr>
            @if (reserve() > 0) { <tr class="muted"><td colspan="5">Of which towards the reserve funds</td><td class="n">{{ m2(reserve()) }}</td><td colspan="4"></td></tr> }</tfoot>
        </table></div>
      } @else { <p class="muted small">No lease schedules are set for this flat yet.@if (canEdit()) { Use Edit unit lease schedules, or the budget upload on Accounts. }</p> }
      @if (funds(); as F) { @if (F.SC || F.RF || F.GR) {
        <p class="small funds"><b>{{ mine() ? 'What you owe' : 'Owed' }}, by fund:</b> Service charge {{ m2(F.SC) }} · Reserve fund {{ m2(F.RF) }} · Ground rent {{ m2(F.GR) }}<span class="muted"> (a minus figure is in credit)</span></p>
      } }
    </div>
  }`,
  styles: [`
    .hd { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; } .hd h2 { margin: 0; }
    .scroll { overflow-x: auto; } table { width: 100%; min-width: 760px; border-collapse: collapse; font-size: 13.5px; font-variant-numeric: tabular-nums; }
    th { text-align: left; font-size: 12px; color: #fff; background: var(--charcoal, #3a3e42); font-weight: 700; padding: 7px 8px; white-space: nowrap; border-right: 2px solid var(--surface); }
    td { padding: 7px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; } .n { text-align: right; }
    tbody tr:nth-child(even) td { background: var(--accent-soft); }
    tr.off td { color: var(--muted); font-style: italic; }
    .funds { margin: 10px 0 0; }
    tfoot td { font-weight: 700; border-bottom: 0; border-top: 2px solid var(--ink); } tfoot tr.muted td { font-weight: 400; color: var(--muted); border-top: 0; }
  `],
})
export class ChargeBreakdownComponent {
  private api = inject(DataApi); private modal = inject(ModalController);
  readonly unitId = input.required<string>(); readonly yearEnd = input.required<string>(); readonly code = input<string | null | undefined>(null);
  readonly mine = input(false); readonly showEmpty = input(false); readonly canEdit = input(false); readonly buildingId = input<string | null>(null);
  readonly changed = output<void>();
  readonly title = computed(() => this.mine() ? 'How your service charge is worked out' : 'Lease schedules');
  readonly m2 = m2; readonly fmtDate = fmtDate;
  readonly lines = signal<ChargeLine[]>([]); readonly loaded = signal(false); readonly funds = signal<UnitFunds | null>(null); private tick = signal(0);
  readonly total = computed(() => Math.round(this.lines().reduce((n, l) => n + l.share, 0) * 100) / 100);
  readonly reserve = computed(() => Math.round(this.lines().reduce((n, l) => n + (l.charged && l.budget ? l.share * l.reserve / l.budget : 0), 0) * 100) / 100);
  qt(k: 1 | 2 | 3 | 4) { return Math.round(this.lines().reduce((n, l) => n + (l as any)['q' + k], 0) * 100) / 100; }
  q(v: number, l: ChargeLine) { return l.charged && v ? m2(v) : ''; }
  lease(l: ChargeLine) {
    if (!l.charged) return 'Unit not charged';
    if (l.method === 'Fixed') return `Fixed ${m2(l.fixed ?? 0)} a year`;
    if (l.method === 'Equal') return `Equal share of ${m2(l.budget)}`;
    return `${pc(l.pct)} of ${m2(l.budget)}`;
  }
  constructor() { effect(() => { const u = this.unitId(), ye = this.yearEnd(); this.tick(); this.loaded.set(false); this.api.unitCharge(u, ye).then(l => { this.lines.set(l); this.loaded.set(true); }).catch(() => this.loaded.set(true)); this.api.unitFunds(u).then(f => this.funds.set(f)).catch(() => this.funds.set(null)); }); }
  async edit() {
    const b = this.buildingId(); if (!b) return;
    const m = await this.modal.create({ component: LeaseSchedulesEditorComponent, componentProps: { unitId: this.unitId(), buildingId: b, code: this.code() ?? null, current: this.lines() } });
    await m.present(); if ((await m.onDidDismiss()).role === 'saved') { this.tick.update(n => n + 1); this.changed.emit(); }
  }
}

interface Row { schedule_id: string; no: number; name: string; on: boolean; method: 'Percentage' | 'Fixed' | 'Equal'; pct: number | null; fixed: number | null; frequency: Frequency; charged: boolean; }

/** "Edit unit lease schedules": which schedules the flat belongs to, the method, percentage or fixed amount, frequency and whether it is charged. */
@Component({
  selector: 'app-lease-schedules-editor',
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonInput, IonSelect, IonSelectOption, IonCheckbox],
  template: `
  <ion-header><ion-toolbar><ion-title>Edit unit lease schedules{{ code ? ', ' + code : '' }}</ion-title><ion-buttons slot="end"><ion-button (click)="close()">Cancel</ion-button></ion-buttons></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <p class="small muted">Tick each schedule this flat belongs to. A schedule it belongs to but does not pay towards can stay ticked with Charged off, so it shows as "Unit not charged". Every change is kept in the history.</p>
    @for (r of rows(); track r.schedule_id) {
      <div class="row" [class.on]="r.on">
        <label class="nm"><ion-checkbox [(ngModel)]="r.on" /> <span><b>Sch. {{ r.no }}</b> · {{ r.name }}</span></label>
        @if (r.on) {
          <div class="grid">
            <ion-select fill="outline" label="Method" labelPlacement="stacked" interface="popover" [(ngModel)]="r.method"><ion-select-option value="Percentage">Percentage</ion-select-option><ion-select-option value="Fixed">Fixed amount</ion-select-option><ion-select-option value="Equal">Equal share</ion-select-option></ion-select>
            @if (r.method === 'Percentage') { <ion-input fill="outline" label="Percentage" labelPlacement="stacked" type="number" min="0" max="100" step="0.0001" [(ngModel)]="r.pct" /> }
            @if (r.method === 'Fixed') { <ion-input fill="outline" label="Fixed a year (£)" labelPlacement="stacked" type="number" min="0" step="0.01" [(ngModel)]="r.fixed" /> }
            <ion-select fill="outline" label="Frequency" labelPlacement="stacked" interface="popover" [(ngModel)]="r.frequency">@for (f of freqs; track f) { <ion-select-option [value]="f">{{ f }}</ion-select-option> }</ion-select>
            <label class="ch"><ion-checkbox [(ngModel)]="r.charged" /> Charged</label>
          </div>
        }
      </div>
    }
    @if (loaded() && !rows().length) { <p>This building has no schedules yet. Set them up with the budget upload on Accounts.</p> }
    <div class="actions"><ion-button (click)="save()" [disabled]="busy()">Save lease schedules</ion-button><ion-button fill="clear" (click)="close()">Cancel</ion-button></div>
  </ion-content>`,
  styles: [`
    .row { border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; margin-bottom: 10px; } .row.on { border-color: var(--brand); }
    .nm { display: flex; gap: 10px; align-items: center; cursor: pointer; } .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-top: 10px; align-items: end; }
    .ch { display: flex; gap: 8px; align-items: center; min-height: 44px; }
  `],
})
export class LeaseSchedulesEditorComponent implements OnInit {
  private api = inject(DataApi); private ui = inject(Ui); private mc = inject(ModalController);
  unitId = ''; buildingId = ''; code: string | null = null; current: ChargeLine[] = [];
  readonly rows = signal<Row[]>([]); readonly loaded = signal(false); readonly freqs = FREQUENCIES; readonly busy = signal(false);
  async ngOnInit() {
    const S: Schedule[] = await this.api.schedules(this.buildingId);
    this.rows.set(S.map(s => { const c = this.current.find(x => x.schedule_id === s.id);
      return { schedule_id: s.id, no: s.no, name: s.name, on: !!c, method: c?.method ?? 'Percentage', pct: c ? c.pct : null, fixed: c?.fixed ?? null, frequency: c?.frequency ?? 'Quarterly', charged: c ? c.charged : true }; }));
    this.loaded.set(true);
  }
  close(saved = false) { this.mc.dismiss(null, saved ? 'saved' : 'cancel'); }
  async save() {
    const on = this.rows().filter(r => r.on);
    for (const r of on) {
      if (r.method === 'Percentage' && r.charged && !(+(r.pct ?? 0) > 0)) return this.ui.say(`Enter the percentage for schedule ${r.no}.`, true);
      if (r.method === 'Percentage' && +(r.pct ?? 0) > 100) return this.ui.say(`Schedule ${r.no}: a percentage cannot be over 100.`, true);
      if (r.method === 'Fixed' && !(+(r.fixed ?? -1) >= 0)) return this.ui.say(`Enter the fixed yearly amount for schedule ${r.no}.`, true);
    }
    const desc = (r: { method: string; pct: number | null; fixed: number | null; frequency: string; charged: boolean }) =>
      !r.charged ? 'not charged' : `${r.method === 'Fixed' ? 'fixed ' + m2(+(r.fixed ?? 0)) : r.method === 'Equal' ? 'equal share' : pc(+(r.pct ?? 0))}, ${r.frequency.toLowerCase()}`;
    const changes: [string, string][] = [];
    for (const r of this.rows()) {
      const c = this.current.find(x => x.schedule_id === r.schedule_id), was = c ? desc(c) : 'not on this flat', now = r.on ? desc(r) : 'not on this flat';
      if (was !== now) changes.push([`Sch. ${r.no} ${r.name}`, `${was} → ${now}`]);
    }
    if (!changes.length) return this.ui.say('Nothing has changed.');
    if (!await this.ui.sure('Save these lease schedules?', [...changes.slice(0, 10), ['What happens', 'The flat\'s yearly charge and quarters change straight away. The leaseholder sees the new breakdown, and the change is kept in the history.']], 'Yes, save')) return;
    this.busy.set(true);
    try {
      const n = await this.ui.run(() => this.api.saveUnitSchedules(this.unitId, on.map(r => ({ schedule_id: r.schedule_id, method: r.method, pct: r.method === 'Percentage' ? +(r.pct ?? 0) : 0, fixed: r.method === 'Fixed' ? +(r.fixed ?? 0) : null, frequency: r.frequency, charged: r.charged }))), 'Lease schedules saved');
      if (n != null) this.close(true);
    } finally { this.busy.set(false); }
  }
}
