import { CO } from '../../shared/company';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Complaint, COMPLAINT_TYPES, STAGES, Task } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, when } from '../../shared/format';
import { Ui } from '../../shared/ui';

export const COMPLAINT_STEPS = ['Received', 'Acknowledged', 'In progress', 'Resolved'] as const;

/** A resident's side of the notice board: raise a maintenance issue and follow it, and see the works JFM has shared with residents. */
@Component({
  selector: 'app-resident-board',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Raise a maintenance issue</h2>@if (!open()) { <ion-button size="small" (click)="open.set(true)">Raise a maintenance issue</ion-button> }</div>
    <p class="muted small">It goes to the {{ b().name }} team at {{ co.short }}, and you can follow its progress here. For emergencies like a flood or fire, phone the out of hours number.</p>
    @if (open()) {
      <div class="grid2">
        <ion-select fill="outline" label="What is it about?" labelPlacement="stacked" interface="popover" [(ngModel)]="f.category">@for (c of types; track c) { <ion-select-option [value]="c">{{ c }}</ion-select-option> }</ion-select>
        <ion-input fill="outline" label="In a few words" labelPlacement="stacked" [(ngModel)]="f.subject" maxlength="120" placeholder="e.g. Bin store door left open" />
      </div>
      <ion-textarea fill="outline" label="Details" labelPlacement="stacked" [(ngModel)]="f.details" [autoGrow]="true" rows="3" maxlength="2000" placeholder="Where, when, and what you have seen" />
      <div class="actions"><ion-button (click)="raise()">Send</ion-button><ion-button fill="clear" (click)="open.set(false)">Cancel</ion-button></div>
    }
  </div>

  <div class="card-pad">
    <h2>Your maintenance issues</h2>
    @for (c of mine(); track c.id) {
      <div class="cp" [attr.data-spot]="c.id">
        <div class="top"><b>{{ c.subject }}</b><span [class]="'pill ' + tone(c.status)">{{ c.status }}</span></div>
        <p class="small muted">{{ c.category }} · raised {{ when(c.created_at) }}</p>
        <div class="steps">@for (s of steps; track s; let i = $index) { <span class="st" [class.on]="reached(c, i)"><i></i>{{ s }}</span> }</div>
        <ol class="tl">@for (h of c.history.slice().reverse(); track $index) { <li><b>{{ h.status }}</b> · {{ when(h.at) }} · {{ h.by }}@if (h.note && h.note !== 'Complaint received' && h.note !== 'Maintenance issue raised' && h.note !== 'Status changed') { <div>{{ h.note }}</div> }</li> }</ol>
        @if (work(c); as t) { <p class="small">Linked to the work <b>{{ t.title }}</b>: {{ stages[t.stage] }}</p> }
      </div>
    } @empty { <p class="muted small">You have not raised any maintenance issues.</p> }
  </div>

  <div class="card-pad">
    <h2>Works progress</h2>
    <p class="muted small">Works the {{ co.short }} team has shared with residents of {{ b().name }}, with their latest update.</p>
    @for (t of works(); track t.id) {
      <div class="wk">
        <div class="top"><b>{{ t.title }}</b><span class="pill" [class.success]="t.stage === 4">{{ stages[t.stage] }}</span></div>
        <div class="bar" role="progressbar" [attr.aria-valuenow]="t.stage" aria-valuemin="0" aria-valuemax="4" [attr.aria-label]="t.title + ', ' + stages[t.stage]"><span [style.width.%]="(t.stage / 4) * 100"></span></div>
        @if (t.description) { <p>{{ t.description }}</p> }
        <p class="small muted">Updated by the {{ co.short }} team {{ when(t.updated_at) }}{{ t.due && t.stage < 4 ? ' · expected by ' + fmtDate(t.due) : '' }}</p>
      </div>
    } @empty { <p class="muted small">No works shared with residents at the moment.</p> }
  </div>`,
  styles: [`
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin-bottom: 10px; }
    .cp, .wk { border-top: 1px solid var(--line); padding: 12px 0; } .top { display: flex; justify-content: space-between; gap: 10px; align-items: center; }
    .steps { display: flex; gap: 4px; margin: 8px 0; flex-wrap: wrap; } .st { display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); padding: 3px 8px; border-radius: 999px; background: var(--surface-2, rgba(127,127,127,.08)); }
    .st i { width: 8px; height: 8px; border-radius: 50%; background: var(--line); } .st.on { color: var(--ink); font-weight: 600; } .st.on i { background: var(--accent); }
    .tl { margin: 6px 0 0; padding-left: 18px; font-size: 13px; } .tl li { margin: 4px 0; } .tl div { color: var(--ink); margin-top: 2px; }
    .bar { height: 8px; border-radius: 999px; background: var(--line); overflow: hidden; margin: 8px 0; } .bar span { display: block; height: 100%; background: var(--accent); border-radius: 999px; }
  `],
})
export class ResidentBoardComponent implements OnDestroy {
  readonly co = CO;
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly b = input.required<Building>();
  readonly tasks = input<Task[]>([]);
  readonly types = COMPLAINT_TYPES; readonly steps = COMPLAINT_STEPS; readonly stages = STAGES; readonly when = when; readonly fmtDate = fmtDate;
  readonly list = signal<Complaint[]>([]); readonly open = signal(false);
  f = { category: 'Repairs', subject: '', details: '' };
  readonly mine = computed(() => this.list().filter(c => c.raised_by === this.session.me()?.id).sort((a, z) => z.created_at.localeCompare(a.created_at)));
  readonly works = computed(() => this.tasks().filter(t => t.visibility === 'Residents').sort((a, z) => (+(a.stage === 4) - +(z.stage === 4)) || z.updated_at.localeCompare(a.updated_at)));
  private off = this.api.onChange(t => { if (['complaints', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { this.list.set(await this.api.list<Complaint>('complaints', this.b().id).catch(() => [])); }
  tone(s: string) { return s === 'Resolved' || s === 'Closed' ? 'success' : s === 'Received' ? 'warning' : ''; }
  reached(c: Complaint, i: number) { const k = c.status === 'Closed' ? 3 : COMPLAINT_STEPS.indexOf(c.status as any); return i <= k; }
  work(c: Complaint) { return c.task_id ? this.tasks().find(t => t.id === c.task_id) ?? null : null; }
  async raise() {
    const f = this.f;
    if (f.subject.trim().length < 3) return this.ui.say('Say in a few words what the issue is.', true);
    if (f.details.trim().length < 3) return this.ui.say('Add some details, so the team can act on it.', true);
    if (!await this.ui.sure('Send this maintenance issue?', [['Building', this.b().name], ['About', f.category], ['Issue', f.subject.trim()], ['Details', f.details.trim()], ['What happens', 'The ' + CO.short + ' team for your building is told straight away. You can follow its progress here and are notified at each step.']], 'Yes, send')) return;
    if (await this.ui.run(() => this.api.raiseComplaint({ category: f.category, subject: f.subject.trim(), details: f.details.trim() }), 'Maintenance issue sent. The building team has been told.')) {
      this.f = { category: 'Repairs', subject: '', details: '' }; this.open.set(false); this.load();
    }
  }
}
