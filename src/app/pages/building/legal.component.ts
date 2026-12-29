import { CO } from '../../shared/company';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Activity, Building, LEGAL_TYPES, LegalMatter, legalStages, Profile } from '../../core/models';
import { addDays } from '../../shared/dates';
import { ComposeBus } from '../../shared/compose';
import { fmtDate, today, when } from '../../shared/format';
import { Ui } from '../../shared/ui';

/** Legal tab: Section 20 consultations, arrears recovery, insurance claims, lease queries and disputes. Staff only. */
@Component({
  selector: 'app-legal',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Legal matters</h2><ion-button size="small" fill="outline" (click)="adding.set(!adding())">{{ adding() ? 'Cancel' : 'New matter' }}</ion-button></div>
    @if (adding()) {
      <div class="grid2">
        <ion-select label="Type" labelPlacement="stacked" interface="popover" [(ngModel)]="f.type">@for (t of types; track t) { <ion-select-option [value]="t">{{ t }}</ion-select-option> }</ion-select>
        <ion-input label="Title" labelPlacement="stacked" [(ngModel)]="f.title" maxlength="140" />
        <ion-input label="Next action by" labelPlacement="stacked" type="date" [min]="today()" [(ngModel)]="f.next" />
        <ion-input label="Note" labelPlacement="stacked" [(ngModel)]="f.note" maxlength="300" />
      </div>
      <div class="actions"><ion-button (click)="add()">Save matter</ion-button></div>
    }
    @for (l of sorted(); track l.id) {
      <div class="lm" [class.closed]="l.stage === 3">
        <div class="row-head"><b>{{ l.title }}</b><span><span class="pill">{{ l.type }}</span> <span [class]="'pill ' + (l.stage === 3 ? 'success' : '')">{{ stages(l.type)[l.stage] }}</span></span></div>
        @if (l.note) { <p>{{ l.note }}</p> }
        @if (l.next_action && l.stage < 3) { <p class="small" [class.bad]="l.next_action < today()">Next action by {{ fmtDate(l.next_action) }}</p> }
        <div class="actions">
          <ion-select label="Stage" labelPlacement="start" interface="popover" [value]="l.stage" (ionChange)="stage(l, $event.detail.value)" style="max-width:280px">@for (s of stages(l.type); track $index) { <ion-select-option [value]="$index">{{ s }}</ion-select-option> }</ion-select>
          @if (l.type === 'Section 20') { <ion-button size="small" fill="outline" (click)="draft(l)">Draft notice in the inbox</ion-button> }
          @if (l.type === 'Arrears recovery') { <ion-button size="small" fill="outline" (click)="arrears(l)">Draft arrears reminder</ion-button> }
          <ion-button size="small" fill="clear" (click)="noteOn(l)">Add note</ion-button>
        </div>
        <details><summary>History ({{ hist(l.id).length }})</summary>
          @for (h of hist(l.id); track h.id) { <p class="small muted">{{ when(h.at) }} · {{ name(h.actor_id) }} · {{ say(h) }}</p> }
        </details>
      </div>
    } @empty { <p class="muted">No legal matters.</p> }
  </div>`,
  styles: [`.lm { border-top: 1px solid var(--ion-color-light-shade); padding: 10px 0; } .lm.closed { opacity: .7; } .lm p { margin: 4px 0; } details summary { cursor: pointer; font-size: 13px; color: var(--ion-color-primary-shade); }`],
})
export class LegalComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private bus = inject(ComposeBus);
  readonly b = input.required<Building>();
  readonly people = input<Profile[]>([]);
  readonly toInbox = output<void>();
  readonly types = LEGAL_TYPES; readonly stages = legalStages; readonly fmtDate = fmtDate; readonly today = today; readonly when = when;
  readonly list = signal<LegalMatter[]>([]); readonly acts = signal<Activity[]>([]); readonly adding = signal(false);
  f = { type: 'Section 20' as LegalMatter['type'], title: '', next: addDays(today(), 14), note: '' };
  readonly sorted = computed(() => this.list().slice().sort((a, z) => (+(a.stage === 3) - +(z.stage === 3)) || (a.next_action ?? '9').localeCompare(z.next_action ?? '9')));
  private off = this.api.onChange(t => { if (t === 'legal_matters' || t === 'all') this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { const id = this.b().id; const [l, a] = await Promise.all([this.api.list<LegalMatter>('legal_matters', id), this.api.activity({ buildingId: id, limit: 500 })]); this.list.set(l); this.acts.set(a.filter(x => x.table_name === 'legal_matters')); }
  hist(id: string) { return this.acts().filter(a => a.row_id === id); }
  name(id: string | null) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : CO.short; }
  say(h: Activity) {
    if (h.action === 'insert') return 'Matter opened';
    const b = h.before ?? {}, a = h.after ?? {}, t = a.type ?? b.type ?? '', out: string[] = [];
    if (b.stage !== a.stage) out.push(`Stage: ${legalStages(t)[b.stage] ?? ''} to ${legalStages(t)[a.stage] ?? ''}`);
    if (b.note !== a.note) out.push('Note: ' + (a.note ?? ''));
    if (b.next_action !== a.next_action) out.push('Next action ' + fmtDate(a.next_action));
    return out.join('; ') || 'Updated';
  }
  async add() {
    const f = this.f; if (!f.title.trim()) return this.ui.say('Add a title.', true);
    if (await this.ui.run(() => this.api.insert<LegalMatter>('legal_matters', { building_id: this.b().id, type: f.type, title: f.title.trim(), stage: 0, next_action: f.next || null, note: f.note.trim() || null }), 'Matter opened')) {
      this.adding.set(false); this.f = { type: 'Section 20', title: '', next: addDays(today(), 14), note: '' }; this.load();
    }
  }
  async stage(l: LegalMatter, v: number) {
    if (+v === l.stage) return; const st = legalStages(l.type);
    if (!await this.ui.sure('Change the stage?', [['Matter', l.title], ['Stage', `${st[l.stage]} to ${st[+v]}`]], 'Yes, change stage')) { this.load(); return; }
    if (await this.ui.run(() => this.api.update<LegalMatter>('legal_matters', l.id, { stage: +v }), `Stage changed to ${st[+v]}`)) this.load();
  }
  async noteOn(l: LegalMatter) {
    const n = await this.ui.ask('Add a note', l.title, { placeholder: 'What happened or what is next', value: '' }); if (!n) return;
    const next = await this.ui.ask('Next action by', 'Leave as it is or choose a new date.', { type: 'date', value: l.next_action ?? '' });
    if (await this.ui.run(() => this.api.update<LegalMatter>('legal_matters', l.id, { note: n.slice(0, 300), ...(next ? { next_action: next } : {}) }), 'Note saved')) this.load();
  }
  /** Opens the building inbox with the Section 20 notice addressed to every leaseholder. */
  draft(l: LegalMatter) { this.bus.request.set({ building_id: this.b().id, template: 'Section 20 notice', subject: l.title }); this.toInbox.emit(); }
  arrears(l: LegalMatter) { this.bus.request.set({ building_id: this.b().id, template: 'Arrears reminder' }); this.toInbox.emit(); }
}
