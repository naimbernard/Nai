import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, BuildingFacts, ComplianceItem, Inspection, Profile } from '../../core/models';
import { Session } from '../../core/session';
import { addMonths, ago } from '../../shared/dates';
import { fmtDate, today } from '../../shared/format';
import { Ui } from '../../shared/ui';

/** Building facts: last accounts issued, last health and safety assessment, last fire risk assessment, last site inspection. */
@Component({
  selector: 'app-facts',
  imports: [FormsModule, IonButton, IonInput],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Building facts</h2>@if (staff()) { <ion-button fill="outline" size="small" (click)="toggle()">{{ editing() ? 'Done' : 'Edit dates' }}</ion-button> }</div>
    <div class="facts">
      @for (f of rows(); track f.label) {
        <div class="fact">
          <span>{{ f.label }}</span><b>{{ f.value }}</b>@if (f.note) { <small>{{ f.note }}</small> }
          @if (editing() && f.key) { <ion-input type="date" [max]="today()" [value]="draft[f.key] || ''" (ionChange)="set(f.key, $event.detail.value)" [attr.aria-label]="f.label" fill="outline" /> }
        </div>
      }
    </div>
  </div>`,
  styles: [`.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin-top: 10px; }
    .fact { border: 1px solid var(--ion-color-light-shade); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
    .fact span, .fact small { color: var(--ion-color-medium); font-size: 12px; } .fact b { font-size: 16px; } .fact ion-input { margin-top: 6px; }`],
})
export class FactsComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly people = input<Profile[]>([]);
  readonly staff = this.session.staff; readonly today = today;
  readonly editing = signal(false);
  readonly comp = signal<ComplianceItem[]>([]);
  readonly insp = signal<Inspection[]>([]);
  draft: BuildingFacts = {};
  readonly rows = computed(() => {
    const f = this.b().facts ?? {}, fra = this.comp().find(c => /fire risk/i.test(c.item));
    const fraLast = f.fra ?? fra?.last_done ?? null, fraGuess = !fraLast && fra?.due ? addMonths(fra.due, -(fra.interval_months || 12)) : null;
    const li = this.insp().filter(i => i.status === 'Completed').sort((a, z) => (z.completed_at ?? '').localeCompare(a.completed_at ?? ''))[0];
    const who = li ? this.people().find(p => p.id === li.completed_by) : null;
    return [
      { label: 'Last set of accounts issued', key: 'acc_issued' as const, value: f.acc_issued ? fmtDate(f.acc_issued) : 'Not recorded', note: ago(f.acc_issued) },
      { label: 'Last health and safety assessment', key: 'hs' as const, value: f.hs ? fmtDate(f.hs) : 'Not recorded', note: ago(f.hs) },
      { label: 'Last fire risk assessment', key: 'fra' as const, value: fraLast ? fmtDate(fraLast) : fraGuess ? fmtDate(fraGuess) + ' (about)' : 'Not recorded', note: fraLast ? ago(fraLast) : fraGuess ? 'Worked out from the next due date' : '' },
      { label: 'Last site inspection', key: null, value: li ? fmtDate(li.completed_at!.slice(0, 10)) : 'None yet', note: li ? `${ago(li.completed_at!.slice(0, 10))}${who ? ' by ' + who.short_name : ''}` : '' },
    ];
  });
  private off = this.api.onChange(t => { if (['compliance', 'inspections', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() {
    if (!this.staff()) return;
    const [c, i] = await Promise.all([this.api.list<ComplianceItem>('compliance', this.b().id), this.api.list<Inspection>('inspections', this.b().id)]);
    this.comp.set(c); this.insp.set(i);
  }
  toggle() { this.draft = { ...(this.b().facts ?? {}) }; this.editing.set(!this.editing()); }
  async set(key: keyof BuildingFacts, v: any) {
    const val = (v as string) || null;
    if (val && val > today()) return this.ui.say('That date cannot be in the future.', true);
    this.draft = { ...this.draft, [key]: val };
    await this.ui.run(() => this.api.setBuildingInfo(this.b().id, null, this.draft), 'Saved');
  }
}
