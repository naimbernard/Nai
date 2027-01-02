import { concerns, serial } from '../../shared/fresh';
import { styledExcel } from '../../shared/excel';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { IonButton, IonItem, IonLabel, IonList } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, ComplianceItem, Contract, contractState, Contractor } from '../../core/models';
import { Session } from '../../core/session';
import { addDays, addMonths } from '../../shared/dates';
import { fmtDate, today } from '../../shared/format';
import { fileSafe, tablePdf } from '../../shared/pdf';
import { Ui } from '../../shared/ui';
import { Period } from '../../shared/period';
import { PeriodComponent } from '../../shared/period.component';

export function compStatus(c: ComplianceItem): [string, '' | 'danger' | 'warning' | 'success'] {
  return !c.due ? ['Missing', 'danger'] : c.due < today() ? ['Overdue', 'danger'] : c.due <= addDays(today(), 60) ? ['Due soon', 'warning'] : ['Valid', 'success'];
}

/** Compliance register: certificates and assessments, when they were done and when they are due. */
@Component({
  selector: 'app-compliance',
  imports: [IonList, IonItem, IonLabel, IonButton, PeriodComponent],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Compliance register</h2>
      <div class="actions" style="margin:0"><app-period />@if (bad()) { <span class="pill danger">{{ bad() }} to fix</span> }<ion-button class="vw" fill="outline" size="small" (click)="pdf()">Download PDF</ion-button><ion-button class="vw" fill="outline" size="small" (click)="xlsx()">Excel</ion-button></div>
    </div>
    <ion-list lines="full">
      @for (c of sorted(); track c.id) {
        <ion-item [attr.data-spot]="c.id"><ion-label class="ion-text-wrap">
          <h3>{{ c.item }}</h3>
          <p>Due {{ c.due ? fmtDate(c.due) : 'not recorded' }}@if (c.last_done) { · last done {{ fmtDate(c.last_done) }} }</p>
          @if (staff()) {
            @if (con(c); as k) {
              <p class="ct"><b>Contract:</b> {{ k.c.service }} · <b>{{ k.who?.name ?? 'Contractor' }}</b>{{ k.c.contact_phone ? ' · ' + k.c.contact_phone : '' }} · <span [class]="'pill ' + k.tone">{{ k.label }}</span> <a (click)="openContracts.emit(k.c.id)">Open contract</a></p>
            } @else { <p class="ct muted">No contract linked. <a (click)="openContracts.emit(null)">Link one on Contracts</a></p> }
          }
          <div class="actions"><span [class]="'pill ' + st(c)[1]">{{ st(c)[0] }}</span>
            @if (staff()) {
              <ion-button size="small" fill="outline" (click)="renew(c)">Record renewal</ion-button>
              @if (st(c)[1] !== 'success') { <ion-button size="small" fill="outline" (click)="task(c)">Create task</ion-button> }
            }
          </div>
        </ion-label></ion-item>
      }
    </ion-list>
  </div>`,
  styles: [`.ct { margin-top: 4px !important; font-size: 13px !important; } .ct a { color: var(--accent); font-weight: 600; cursor: pointer; margin-left: 6px; text-decoration: underline; }`],
})
export class ComplianceComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly staff = this.session.staff; readonly fmtDate = fmtDate; readonly st = compStatus;
  readonly items = signal<ComplianceItem[]>([]);
  readonly contracts = signal<Contract[]>([]); readonly cons = signal<Contractor[]>([]);
  /** Asks the building page to open the Contracts tab, at one contract or to link one. */
  readonly openContracts = output<string | null>();
  con(c: ComplianceItem) {
    const k = c.contract_id ? this.contracts().find(x => x.id === c.contract_id) : null; if (!k) return null;
    const s = contractState(k, today()), who = this.cons().find(x => x.id === k.contractor_id) ?? null;
    const label = s.state === 'Live' ? (k.end_date ? 'Live to ' + fmtDate(k.end_date) : 'Live, rolling') : s.state === 'Give notice' ? 'Ends ' + fmtDate(k.end_date) : s.state === 'Expired' ? 'Expired ' + fmtDate(k.end_date) : s.state;
    return { c: k, who, label, tone: s.state === 'Live' ? 'success' : s.state === 'Give notice' || s.state === 'Starts soon' ? 'warning' : 'danger' };
  }
  private period = inject(Period);
  /** Anything overdue or missing always shows, plus items due within the period ahead. */
  readonly sorted = computed(() => this.items().filter(c => this.period.value() === 'all' || compStatus(c)[1] === 'danger' || (c.due ?? '') <= addDays(today(), Number(this.period.value()))).slice().sort((a, z) => (a.due ?? '0').localeCompare(z.due ?? '0')));
  readonly bad = computed(() => this.items().filter(c => compStatus(c)[1] === 'danger').length);
  private off = this.api.onChange(t => { if (['compliance', 'contracts', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() {
    this.items.set(await this.api.list<ComplianceItem>('compliance', this.b().id));
    if (this.staff()) { const [c, k] = await Promise.all([this.api.list<Contract>('contracts', this.b().id).catch(() => []), this.api.contractors().catch(() => [])]); this.contracts.set(c); this.cons.set(k); }
  }
  async renew(c: ComplianceItem) {
    const due = addMonths(today(), c.interval_months || 12);
    if (!await this.ui.sure('Record this renewal?', [['Item', c.item], ['Done on', 'Today, ' + fmtDate(today())], ['Next due', `${c.due ? fmtDate(c.due) : 'Not recorded'} to ${fmtDate(due)}`], ['Check', 'Only confirm if you have the new certificate or report in hand.']], 'Yes, record renewal')) return;
    if (await this.ui.run(() => this.api.update<ComplianceItem>('compliance', c.id, { last_done: today(), due }), 'Renewal recorded')) this.load();
  }
  async task(c: ComplianceItem) {
    await this.ui.run(() => this.api.createTask({ building_id: this.b().id, title: c.item + (c.due ? ' renewal' : ' needed'), category: 'Compliance', priority: compStatus(c)[0] === 'Due soon' ? 'Medium' : 'High',
      due: c.due && c.due > today() ? c.due : addDays(today(), 7), visibility: 'Internal', description: null, internal_note: `${compStatus(c)[0]}. Due ${c.due ? fmtDate(c.due) : 'not recorded'}.`, owner_id: null, source: 'Created from the compliance register' }), 'Task created. It is under Works, Tasks, and on the calendar');
  }
  pdf() {
    tablePdf('Compliance_' + fileSafe(this.b().name) + '_' + today(), 'Compliance register, ' + this.b().name, `${this.items().length} items · ${this.bad()} to fix`, this.session.label(),
      [{ head: ['Item', 'Last done', 'Every', 'Due', 'Status', 'Contract', 'Contractor and phone'], body: this.sorted().map(c => { const k = this.con(c); return [c.item, c.last_done ? fmtDate(c.last_done) : '', c.interval_months ? c.interval_months + ' months' : '', c.due ? fmtDate(c.due) : 'Not recorded', compStatus(c)[0], k ? `${k.c.service} (${k.label})` : 'None linked', k ? [k.who?.name, k.c.contact_phone || k.who?.phone].filter(Boolean).join(', ') : '']; }) }]);
  }
  /** V20: every detail of the compliance register. */
  xlsx() {
    const t = today();
    styledExcel('Compliance_' + fileSafe(this.b().name) + '_' + t, this.session.label(), [{ name: 'Compliance', title: 'Compliance register, ' + this.b().name + ', ' + fmtDate(t),
      head: ['Item', 'Last done', 'Every (months)', 'Due', 'Days until due', 'Status', 'Contract', 'Contract status', 'Contract ref', 'Contractor', 'Contact', 'Phone', 'Email', 'Contractor insurance expires', 'Value a year'], money: [14],
      rows: this.items().slice().sort((a, z) => (a.due ?? '0').localeCompare(z.due ?? '0')).map(c => { const k = this.con(c), w = k?.who as any;
        return [c.item, c.last_done ?? '', c.interval_months ?? '', c.due ?? 'Not recorded', c.due ? Math.round((Date.parse(c.due + 'T12:00:00Z') - Date.parse(t + 'T12:00:00Z')) / 864e5) : '', compStatus(c)[0], k?.c.service ?? 'None linked', k?.label ?? '', k?.c.ref ?? '', w?.name ?? '', k?.c.contact_name ?? '', k?.c.contact_phone || w?.phone || '', k?.c.contact_email || w?.email || '', w?.insurance_expiry ?? '', k?.c.annual_value == null ? null : +k.c.annual_value]; }) }]);
  }
}
