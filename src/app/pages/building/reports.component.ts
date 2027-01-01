import { arrival } from '../../shared/goto';
import { concerns, serial } from '../../shared/fresh';
import { WorkFlatsComponent } from '../../shared/work-flats.component';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Profile, REPORT_STEPS, REPORT_TYPES, ResidentReport, reportLabel, reportStep, STAGES, Task, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { addDays } from '../../shared/dates';
import { today, when } from '../../shared/format';
import { openTask } from '../../shared/open-task';
import { Ui } from '../../shared/ui';

/** V18: maintenance reported by residents. Staff see the building's Reports (BR) inbox; residents report an issue and
 * follow it: Reported, then once accepted a progress tracker to Fixed. */
@Component({
  selector: 'app-reports',
  imports: [WorkFlatsComponent, FormsModule, IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  @if (staff()) {
    <div class="card-pad">
      <div class="row-head"><h2>Reports (BR) <span class="tipi" tabindex="0" role="note" aria-label="Maintenance reported by residents" data-tip="Maintenance reported by residents">i</span></h2>
        <div class="chips"><button class="chip" [class.on]="!showAll()" (click)="showAll.set(false)">Open ({{ openList().length }})</button><button class="chip" [class.on]="showAll()" (click)="showAll.set(true)">All</button></div></div>
      <p class="muted small">Maintenance reported by residents of {{ b().name }}. New reports alert the building team straight away; urgent ones also alert the CEO and senior managers.</p>
      @if (newCount() || urgentCount()) { <div class="sum">@if (newCount()) { <span class="pill warning">{{ newCount() }} new</span> }@if (urgentCount()) { <span class="pill danger">{{ urgentCount() }} urgent</span> }</div> }
    </div>
    @for (r of shown(); track r.id) {
      <div class="card-pad rep" [attr.data-spot]="r.id" [class.new]="r.status === 'Received'" [class.urg]="r.urgency === 'Urgent' && open(r)">
        <div class="top">
          <div><span class="ref">{{ r.ref }}</span> <b>{{ r.subject }}</b>@if (r.urgency === 'Urgent') { <span class="pill danger">Urgent</span> }</div>
          <span [class]="'pill ' + tone(r)">{{ label(r.status) }}</span>
        </div>
        <p class="small muted">Reported by <b class="ink">{{ who(r) }}</b> · {{ r.category }}{{ r.location ? ' · ' + r.location : '' }} · {{ when(r.created_at) }}</p>
        <p>{{ r.details }}</p>
        @if (r.photos.length) { <div class="ph">@for (p of r.photos; track p.path) { <button class="thumb" (click)="photo(p)" [attr.aria-label]="'Open photo ' + p.name">@if (urls()[p.path]; as u) { <img [src]="u" alt=""> } @else { <span>Photo</span> }</button> }</div> }
        <div class="track">@for (s of steps; track s; let i = $index) { <span class="st" [class.on]="step(r) >= i"><i></i>{{ s }}</span> }</div>
        @if (r.response) { <p class="small"><b>Last update to the resident:</b> {{ r.response }}</p> }
        @if (work(r); as t) { <p class="small">Work: <a (click)="openT(t)">{{ t.title }}</a> · {{ stages[t.stage] }}@if (t.stage < 4) { · <a (click)="quotes(t)">Get quotes</a> }</p> }
        @if (open(r)) {
          <div class="actions">
            @if (r.status === 'Received') { <ion-button size="small" (click)="move(r, 'Acknowledged')">Accept</ion-button> }
            <ion-button size="small" fill="outline" (click)="move(r, 'In progress')">{{ r.status === 'In progress' ? 'Post an update' : 'In progress' }}</ion-button>
            @if (!r.task_id) { <ion-button size="small" fill="outline" (click)="makeWork(r)">Create a work</ion-button><ion-button size="small" fill="outline" (click)="startLink(r)">Already in hand</ion-button> }
            <ion-button size="small" fill="outline" (click)="move(r, 'Resolved')">Fixed</ion-button>
            <ion-button size="small" fill="clear" (click)="flip(r)">{{ r.urgency === 'Urgent' ? 'Not urgent' : 'Mark urgent' }}</ion-button>
            <ion-button size="small" fill="clear" (click)="move(r, 'Closed')">Close</ion-button>
          </div>
        }
        @if (linking() === r.id) {
          <div class="link">
            <p class="small"><b>Already in hand:</b> link this report to a work already underway. {{ who(r) }} is told and follows that work's progress here instead of a new job.</p>
            <ion-select fill="outline" label="Work already underway" labelPlacement="stacked" interface="popover" [(ngModel)]="linkTo">@for (t of openWorks(); track t.id) { <ion-select-option [value]="t.id">{{ t.title }} · {{ stages[t.stage] }}{{ t.visibility === 'Residents' ? '' : ' · staff only' }}</ion-select-option> }</ion-select>
            @if (r.unit_id) {
              <ion-select fill="outline" label="Who can follow the work" labelPlacement="stacked" interface="popover" [(ngModel)]="linkShare">
                <ion-select-option value="flat">Only this flat (private)</ion-select-option>
                <ion-select-option value="all">All residents of the building</ion-select-option>
              </ion-select>
              <ion-checkbox [(ngModel)]="linkComment" labelPlacement="end">It directly involves their flat: let them comment on the work</ion-checkbox>
            }
            @if (!openWorks().length) { <p class="small muted">No open works on this building. Use Create a work instead.</p> }
            <div class="actions"><ion-button size="small" (click)="link(r)" [disabled]="!linkTo">Link and tell the resident</ion-button><ion-button size="small" fill="clear" (click)="linking.set(null)">Cancel</ion-button></div>
          </div>
        }
        <details><summary class="small">History ({{ r.history.length }})</summary><ol class="tl">@for (h of r.history.slice().reverse(); track $index) { <li><b>{{ label(h.status) }}</b> · {{ when(h.at) }} · {{ h.by }}@if (h.note && h.note !== 'Report received' && h.note !== 'Status changed') { <div>{{ h.note }}</div> }</li> }</ol></details>
      </div>
    } @empty { <div class="card-pad"><p class="muted">{{ showAll() ? 'No reports from residents yet.' : 'No open reports. Residents report maintenance from their account.' }}</p></div> }
  } @else {
    <div class="card-pad">
      <div class="row-head"><h2>Report a maintenance issue</h2>@if (!formOpen()) { <ion-button (click)="formOpen.set(true)">Report an issue</ion-button> }</div>
      <p class="muted small">It goes straight to the {{ b().name }} team. You will see it as Reported, then once the team accepts it, you can follow its progress here until it is fixed. For emergencies like a flood, fire or gas, phone the emergency number first.</p>
      @if (formOpen()) {
        <div class="grid2">
          <ion-select fill="outline" label="What is it?" labelPlacement="stacked" interface="popover" [(ngModel)]="f.category">@for (c of types; track c) { <ion-select-option [value]="c">{{ c }}</ion-select-option> }</ion-select>
          <ion-input fill="outline" label="Where?" labelPlacement="stacked" [(ngModel)]="f.location" maxlength="120" placeholder="e.g. Third floor landing" />
        </div>
        <ion-input fill="outline" label="In a few words" labelPlacement="stacked" [(ngModel)]="f.subject" maxlength="120" placeholder="e.g. Landing light not working" />
        <ion-textarea fill="outline" label="Details" labelPlacement="stacked" [(ngModel)]="f.details" [autoGrow]="true" rows="3" maxlength="2000" placeholder="What you have seen, and since when" />
        <div class="opts">
          <ion-checkbox [(ngModel)]="urgent" labelPlacement="end">This is urgent (a risk to safety, or water or power affecting homes)</ion-checkbox>
          <label class="file">Add photos (up to 4)<input type="file" accept="image/*" multiple (change)="pick($event)"></label>
          @if (files.length) { <span class="small">{{ files.length }} photo{{ files.length === 1 ? '' : 's' }} added <a (click)="files = []">Remove</a></span> }
        </div>
        <div class="actions"><ion-button (click)="send()">Send report</ion-button><ion-button fill="clear" (click)="formOpen.set(false)">Cancel</ion-button></div>
      }
    </div>
    <div class="card-pad">
      <h2>Your reports</h2>
      @for (r of list(); track r.id) {
        <div class="mine" [attr.data-spot]="r.id">
          <div class="top"><div><span class="ref">{{ r.ref }}</span> <b>{{ r.subject }}</b></div><span [class]="'pill ' + tone(r)">{{ label(r.status) }}</span></div>
          <p class="small muted">{{ r.category }}{{ r.location ? ' · ' + r.location : '' }} · reported {{ when(r.created_at) }}{{ r.urgency === 'Urgent' ? ' · urgent' : '' }}</p>
          @if (r.status === 'Received') {
            <p class="small wait">Reported. Waiting for the team to accept it. You will be told as soon as they do.</p>
          } @else if (r.status === 'Closed') {
            <p class="small">Closed{{ r.response ? ': ' + r.response : '' }}</p>
          } @else {
            <div class="prog" role="progressbar" [attr.aria-valuenow]="step(r)" aria-valuemin="0" aria-valuemax="3" [attr.aria-label]="'Progress: ' + label(r.status)"><span [style.width.%]="pct(r)"></span></div>
            <div class="track">@for (s of steps; track s; let i = $index) { <span class="st" [class.on]="step(r) >= i"><i></i>{{ s }}</span> }</div>
            @if (r.response) { <p class="small"><b>Latest:</b> {{ r.response }}</p> }
            @if (work(r); as t) {
              <div class="wk"><div class="small">@if (inHand(r)) { <span class="pill info">Already in hand</span> } Work: <b>{{ t.title }}</b> · {{ stages[t.stage] }}</div>
                <div class="wbar" role="progressbar" [attr.aria-valuenow]="t.stage" aria-valuemin="0" aria-valuemax="4" [attr.aria-label]="'Work progress: ' + stages[t.stage]"><span [style.width.%]="(t.stage / 4) * 100"></span></div>
                @if (t.description) { <p class="small muted">{{ t.description }}</p> }
                @if (t.my_flat) { <app-work-flats [task]="t" /> }</div>
            }
          }
          <details><summary class="small">Every update ({{ r.history.length }})</summary><ol class="tl">@for (h of r.history.slice().reverse(); track $index) { <li><b>{{ label(h.status) }}</b> · {{ when(h.at) }} · {{ h.by }}@if (h.note && h.note !== 'Report received' && h.note !== 'Status changed') { <div>{{ h.note }}</div> }</li> }</ol></details>
        </div>
      } @empty { <p class="muted small">You have not reported anything yet.</p> }
    </div>
  }`,
  styles: [`
    h2 { display: flex; align-items: center; gap: 8px; }
    .tipi { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 50%; border: 1.5px solid var(--muted); color: var(--muted); font: italic 700 12px/1 Georgia, serif; cursor: help; }
    .tipi::after { content: attr(data-tip); position: absolute; left: 50%; bottom: calc(100% + 8px); transform: translateX(-50%); white-space: nowrap; background: var(--brand, #2b2f33); color: #fff; font: 500 12px/1.3 var(--body, sans-serif); padding: 6px 10px; border-radius: 8px; opacity: 0; pointer-events: none; transition: opacity .15s; z-index: 10; }
    .tipi:hover::after, .tipi:focus::after { opacity: 1; }
    .chips { display: flex; gap: 6px; } .chip { border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 999px; padding: 6px 12px; font: 13px var(--body); cursor: pointer; min-height: 36px; } .chip.on { background: var(--brand); border-color: var(--brand); color: var(--on-brand, #fff); }
    .sum { display: flex; gap: 6px; margin-top: 8px; }
    .rep.new { border-left: 4px solid var(--warn); } .rep.urg { border-left: 4px solid var(--danger, #c0392b); }
    .top { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; } .top .pill { margin-left: 6px; }
    .ref { font: 700 12px var(--body); color: var(--muted); background: var(--surface-2, rgba(127,127,127,.1)); padding: 2px 7px; border-radius: 6px; }
    .ink { color: var(--ink); }
    .ph { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; } .thumb { width: 72px; height: 72px; border-radius: 8px; border: 1px solid var(--line); overflow: hidden; padding: 0; background: var(--surface-2, #eee); cursor: zoom-in; color: var(--muted); font-size: 12px; } .thumb img { width: 100%; height: 100%; object-fit: cover; }
    .track { display: flex; gap: 4px; margin: 8px 0; flex-wrap: wrap; } .st { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--muted); padding: 3px 9px; border-radius: 999px; background: var(--surface-2, rgba(127,127,127,.08)); }
    .st i { width: 8px; height: 8px; border-radius: 50%; background: var(--line); } .st.on { color: var(--ink); font-weight: 600; } .st.on i { background: var(--accent); }
    .prog { height: 10px; border-radius: 999px; background: var(--line); overflow: hidden; margin: 10px 0 2px; } .prog span { display: block; height: 100%; background: var(--accent); border-radius: 999px; transition: width .4s; }
    .mine { border-top: 1px solid var(--line); padding: 14px 0; } .wait { border-left: 3px solid var(--warn); padding: 6px 10px; background: color-mix(in srgb, var(--warn) 10%, transparent); border-radius: 6px; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin: 10px 0; }
    ion-textarea, ion-input { margin-bottom: 10px; }
    .opts { display: flex; flex-direction: column; gap: 10px; margin: 4px 0 6px; } .file { font-size: 14px; display: flex; flex-direction: column; gap: 4px; }
    .tl { margin: 6px 0 0; padding-left: 18px; font-size: 13px; } .tl li { margin: 4px 0; } details { margin-top: 6px; } summary { cursor: pointer; color: var(--accent); }
    a { color: var(--accent); cursor: pointer; text-decoration: underline; }
    .link { border: 1px dashed var(--accent); border-radius: 10px; padding: 10px 12px; margin: 8px 0; }
    .wk { background: var(--surface-2, rgba(127,127,127,.06)); border-radius: 8px; padding: 8px 10px; margin: 8px 0; } .wk .pill { margin-right: 6px; }
    .wbar { height: 6px; border-radius: 999px; background: var(--line); overflow: hidden; margin: 6px 0 2px; } .wbar span { display: block; height: 100%; background: var(--accent); }
  `],
})
export class ReportsComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session); private modal = inject(ModalController); private router = inject(Router);
  readonly b = input.required<Building>();
  readonly units = input<Unit[]>([]);
  readonly tasks = input<Task[]>([]);
  readonly changed = output<void>();
  /** V19.5: the report a notification points at; a closed one is shown so it can be highlighted. */
  readonly spot = input<string | undefined>(undefined);
  readonly staff = this.session.staff;
  readonly types = REPORT_TYPES; readonly steps = REPORT_STEPS; readonly stages = STAGES; readonly when = when; readonly label = reportLabel;
  readonly list = signal<ResidentReport[]>([]); readonly people = signal<Profile[]>([]); readonly showAll = signal(false); readonly formOpen = signal(false);
  readonly urls = signal<Record<string, string>>({});
  f = { category: 'Other', location: '', subject: '', details: '' }; urgent = false; files: File[] = [];
  readonly linking = signal<string | null>(null); linkTo: string | null = null; linkShare: 'flat' | 'all' = 'flat'; linkComment = true;
  readonly openWorks = computed(() => this.tasks().filter(t => t.building_id === this.b().id && t.stage < 4).sort((a, z) => z.stage - a.stage || a.title.localeCompare(z.title)));
  readonly openList = computed(() => this.list().filter(r => this.open(r)));
  readonly newCount = computed(() => this.list().filter(r => r.status === 'Received').length);
  readonly urgentCount = computed(() => this.openList().filter(r => r.urgency === 'Urgent').length);
  readonly shown = computed(() => (this.showAll() ? this.list() : this.openList()).slice().sort((a, z) => (+(z.urgency === 'Urgent' && this.open(z)) - +(a.urgency === 'Urgent' && this.open(a))) || (+(z.status === 'Received') - +(a.status === 'Received')) || z.updated_at.localeCompare(a.updated_at)));
  private off = this.api.onChange(t => { if (['resident_reports', 'tasks', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); arrival(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() {
    const [r, p] = await Promise.all([this.api.reports(this.b().id).catch(() => []), this.staff() ? this.api.people().catch(() => []) : Promise.resolve([] as Profile[])]);
    this.list.set(r); this.people.set(p);
    const sp = this.spot(); if (sp && r.some(x => x.id === sp && !this.open(x))) this.showAll.set(true);
    if (this.staff()) for (const x of r) for (const ph of x.photos) if (!this.urls()[ph.path]) this.api.reportPhoto(ph.path).then(u => u && this.urls.set({ ...this.urls(), [ph.path]: u })).catch(() => {});
  }
  open(r: ResidentReport) { return r.status !== 'Resolved' && r.status !== 'Closed'; }
  step(r: ResidentReport) { return reportStep(r.status); }
  pct(r: ResidentReport) { const t = this.work(r); const base = [8, 33, 60, 100][this.step(r)]; return r.status === 'In progress' && t ? Math.max(base, Math.min(95, 33 + t.stage * 15)) : base; }
  tone(r: ResidentReport) { return r.status === 'Resolved' || r.status === 'Closed' ? 'success' : r.status === 'Received' ? 'warning' : 'info'; }
  who(r: ResidentReport) { const p = this.people().find(x => x.id === r.raised_by), u = this.units().find(x => x.id === r.unit_id); return `${p?.full_name ?? 'Resident'}${u ? ', flat ' + u.unit : ''}${p ? ' (' + (!p.unit_id && /RMC/.test(p.title ?? '') ? p.title : p.role === 'leaseholder' ? 'leaseholder' : 'tenant') + ')' : ''}`; }
  work(r: ResidentReport) { return r.task_id ? this.tasks().find(t => t.id === r.task_id) ?? null : null; }
  quotes(t: Task) { this.router.navigate(['/buildings', this.b().id], { queryParams: { tab: 'quotes', quote: t.id } }); }
  openT(t: Task) { openTask(this.modal, t, this.people()); }
  async photo(p: { name: string; path: string }) {
    const u = this.urls()[p.path] ?? await this.api.reportPhoto(p.path).catch(() => null);
    if (!u) return this.ui.say('That photo was not kept in the demo.', true);
    const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; if (u.startsWith('data:')) a.download = p.name; document.body.appendChild(a); a.click(); a.remove();
  }
  pick(e: Event) {
    const fs = Array.from((e.target as HTMLInputElement).files ?? []).filter(f => f.type.startsWith('image/'));
    this.files = [...this.files, ...fs].slice(0, 4); (e.target as HTMLInputElement).value = '';
  }
  async send() {
    const f = this.f;
    if (!await this.ui.sure('Send this report?', [['What', `${f.category}: ${f.subject.trim()}`], ['Where', f.location.trim() || 'Not given'], ['Urgent', this.urgent ? 'Yes' : 'No'], ['Photos', String(this.files.length)], ['What happens', `The ${this.b().name} team is told straight away. You can follow it here, and you are told at every step.`]], 'Yes, send')) return;
    const r = await this.ui.run(() => this.api.reportRaise({ category: f.category, location: f.location.trim(), urgency: this.urgent ? 'Urgent' : 'Normal', subject: f.subject.trim(), details: f.details.trim() }, this.files), 'Report sent');
    if (r) { this.f = { category: 'Other', location: '', subject: '', details: '' }; this.urgent = false; this.files = []; this.formOpen.set(false); await this.load(); }
  }
  async move(r: ResidentReport, to: ResidentReport['status']) {
    const need = to === 'Resolved' || to === 'Closed';
    const title = to === 'Acknowledged' ? 'Accept this report?' : to === 'In progress' ? (r.status === 'In progress' ? 'Post an update' : 'Mark in progress') : to === 'Resolved' ? 'Mark as fixed?' : 'Close this report?';
    const ask = to === 'Acknowledged' ? 'A short note for the resident (optional), for example "Thank you, a contractor is being booked."' : to === 'In progress' ? 'What is happening now? The resident sees this.' : 'Say what was done. The resident sees this.';
    const note = await this.ui.ask(title, ask, { placeholder: need ? 'What was done (needed)' : 'Note to the resident' }, 'Next');
    if (note === null) return;
    if ((need || to === 'In progress') && !note.trim()) return this.ui.say(need ? 'Say what was done before closing it.' : 'Say what is happening, so the resident can see progress.', true);
    const msg = note.trim() || (to === 'Acknowledged' ? 'Thank you, we have accepted your report and are arranging the work.' : r.response ?? '');
    if (!await this.ui.sure('Send this to the resident?', [['Report', `${r.ref} ${r.subject}`], ['Reported by', this.who(r)], ['Status', `${reportLabel(r.status)} to ${reportLabel(to)}`], ['They will see', msg]], 'Yes, update')) return;
    if (await this.ui.run(() => this.api.reportMove(r.id, { status: to, response: msg }), 'Resident updated')) { await this.load(); this.changed.emit(); }
  }
  async flip(r: ResidentReport) {
    const u = r.urgency === 'Urgent' ? 'Normal' : 'Urgent';
    if (await this.ui.run(() => this.api.reportMove(r.id, { urgency: u }), u === 'Urgent' ? 'Marked urgent' : 'Marked not urgent')) await this.load();
  }
  inHand(r: ResidentReport) { return /^Already in hand/.test(r.response ?? '') || r.history.some(h => /^Already in hand/.test(h.note)); }
  startLink(r: ResidentReport) { this.linkTo = null; this.linkShare = 'flat'; this.linkComment = true; this.linking.set(r.id); }
  /** The issue is already being dealt with: link the report to that work so the resident follows its progress. */
  async link(r: ResidentReport) {
    const t = this.tasks().find(x => x.id === this.linkTo); if (!t) return;
    const flat = r.unit_id ? this.units().find(u => u.id === r.unit_id) : null;
    const share = flat ? this.linkShare : 'all', comment = !!flat && this.linkComment;
    const msg = `Already in hand: this is being dealt with as part of works already underway (${t.title}). You can follow its progress here${comment ? ' and comment on it' : ''}.`;
    const rows: [string, string][] = [['Report', `${r.ref} ${r.subject}`], ['Reported by', this.who(r)], ['Linked work', `${t.title} · ${this.stages[t.stage]}`],
      ['Who can follow it', share === 'flat' ? `Only flat ${flat!.unit}, privately${t.visibility === 'Residents' ? ' (the work is already shared with all residents)' : ''}` : t.visibility === 'Residents' ? 'All residents (already shared)' : 'All residents: the work will be shared with them'],
      ['They see', 'Its title, stage, due date and public description. Never internal notes, costs or files.'],
      ...(flat ? [['Comments', comment ? 'Yes, a private conversation between this flat and the team' : 'No'] as [string, string]] : []), ['They will be told', msg]];
    if (!await this.ui.sure('Link to the work already underway?', rows, 'Yes, link')) return;
    if (share === 'flat') {
      if (!await this.ui.run(() => this.api.workFlatSet(t.id, r.unit_id!, true, comment).then(() => true))) return;
    } else if (t.visibility !== 'Residents') {
      if (!await this.ui.run(() => this.api.updateTask(t.id, { visibility: 'Residents', description: t.description?.trim() ? t.description : 'Works underway at the building. We will post updates here.' }))) return;
    }
    if (await this.ui.run(() => this.api.reportMove(r.id, { task_id: t.id, status: 'In progress', response: msg }), 'Linked, resident told')) { this.linking.set(null); await this.load(); this.changed.emit(); }
  }
  async makeWork(r: ResidentReport) {
    if (!await this.ui.sure('Create a work from this report?', [['Work', r.subject], ['Residents see it', 'Yes, its stage and your updates'], ['What happens', 'The report is accepted, linked to the work and marked in progress. The resident is told.']], 'Yes, create')) return;
    const cat = /Leak|Lift|Lights|Heating|Doors|Damage/.test(r.category) ? 'Maintenance' : r.category === 'Cleaning' || r.category === 'Bins and rubbish' ? 'Cleaning' : 'Maintenance';
    const t = await this.ui.run(() => this.api.createTask({ building_id: this.b().id, title: `${r.subject} (${r.ref})`, category: cat, priority: r.urgency === 'Urgent' ? 'High' : 'Medium', due: addDays(today(), r.urgency === 'Urgent' ? 2 : 14), visibility: 'Residents',
      description: 'Reported by a resident. We are dealing with it.', internal_note: `${r.ref} from ${this.who(r)}${r.location ? ', ' + r.location : ''}: ${r.details}`.slice(0, 500), owner_id: this.session.me()?.id ?? null }), 'Work created');
    if (!t) return;
    await this.ui.run(() => this.api.reportMove(r.id, { task_id: t.id, status: 'In progress', response: 'A work has been raised and the team is dealing with it.' }));
    await this.load(); this.changed.emit();
  }
}
