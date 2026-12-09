import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { IonButton, IonItem, IonLabel, IonList } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, ComplianceItem } from '../../core/models';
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
      <div class="actions" style="margin:0"><app-period />@if (bad()) { <span class="pill danger">{{ bad() }} to fix</span> }<ion-button fill="outline" size="small" (click)="pdf()">Download PDF</ion-button></div>
    </div>
    <ion-list lines="full">
      @for (c of sorted(); track c.id) {
        <ion-item><ion-label class="ion-text-wrap">
          <h3>{{ c.item }}</h3>
          <p>Due {{ c.due ? fmtDate(c.due) : 'not recorded' }}@if (c.last_done) { · last done {{ fmtDate(c.last_done) }} }</p>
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
})
export class ComplianceComponent implements OnDestroy {
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly staff = this.session.staff; readonly fmtDate = fmtDate; readonly st = compStatus;
  readonly items = signal<ComplianceItem[]>([]);
  private period = inject(Period);
  /** Anything overdue or missing always shows, plus items due within the period ahead. */
  readonly sorted = computed(() => this.items().filter(c => this.period.value() === 'all' || compStatus(c)[1] === 'danger' || (c.due ?? '') <= addDays(today(), Number(this.period.value()))).slice().sort((a, z) => (a.due ?? '0').localeCompare(z.due ?? '0')));
  readonly bad = computed(() => this.items().filter(c => compStatus(c)[1] === 'danger').length);
  private off = this.api.onChange(t => { if (t === 'compliance' || t === 'all') this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { this.items.set(await this.api.list<ComplianceItem>('compliance', this.b().id)); }
  async renew(c: ComplianceItem) {
    const due = addMonths(today(), c.interval_months || 12);
    if (!await this.ui.sure('Record this renewal?', [['Item', c.item], ['Done on', 'Today, ' + fmtDate(today())], ['Next due', `${c.due ? fmtDate(c.due) : 'Not recorded'} to ${fmtDate(due)}`], ['Check', 'Only confirm if you have the new certificate or report in hand.']], 'Yes, record renewal')) return;
    if (await this.ui.run(() => this.api.update<ComplianceItem>('compliance', c.id, { last_done: today(), due }), 'Renewal recorded')) this.load();
  }
  async task(c: ComplianceItem) {
    await this.ui.run(() => this.api.createTask({ building_id: this.b().id, title: c.item + (c.due ? ' renewal' : ' needed'), category: 'Compliance', priority: compStatus(c)[0] === 'Due soon' ? 'Medium' : 'High',
      due: c.due && c.due > today() ? c.due : addDays(today(), 7), visibility: 'Internal', description: null, internal_note: `${compStatus(c)[0]}. Due ${c.due ? fmtDate(c.due) : 'not recorded'}.`, owner_id: null, source: 'Created from the compliance register' }), 'Task created in Works');
  }
  pdf() {
    tablePdf('Compliance_' + fileSafe(this.b().name) + '_' + today(), 'Compliance register, ' + this.b().name, `${this.items().length} items · ${this.bad()} to fix`, this.session.label(),
      [{ head: ['Item', 'Last done', 'Due', 'Status'], body: this.sorted().map(c => [c.item, c.last_done ? fmtDate(c.last_done) : '', c.due ? fmtDate(c.due) : 'Not recorded', compStatus(c)[0]]) }]);
  }
}
