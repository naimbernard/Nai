import { arrival, linkParam } from '../../shared/goto';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, signal, untracked } from '@angular/core';
import { IonButton, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Complaint, ComplaintStatus, Profile, STAGES, Task, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { addDays } from '../../shared/dates';
import { today, when } from '../../shared/format';
import { openTask } from '../../shared/open-task';
import { Ui } from '../../shared/ui';
import { NoticesComponent } from './notices.component';

/** One building's notice board for the JFM team: notices, residents' complaints, and the works residents can see. */
@Component({
  selector: 'app-staff-board',
  imports: [IonButton, NoticesComponent],
  template: `
  <app-notices [b]="b()" [units]="units()" />
  <div class="card-pad">
    <div class="row-head"><h2>Maintenance issues from residents ({{ openList().length }} open)</h2>
      <div class="chips"><button class="chip" [class.on]="!showAll()" (click)="showAll.set(false)">Open</button><button class="chip" [class.on]="showAll()" (click)="showAll.set(true)">All</button></div></div>
    @for (c of shown(); track c.id) {
      <div class="cp" [attr.data-spot]="c.id" [class.new]="c.status === 'Received'">
        <div class="top"><b>{{ c.subject }}</b><span [class]="'pill ' + tone(c.status)">{{ c.status }}</span></div>
        <p class="small muted">{{ c.category }} · {{ who(c) }} · raised {{ when(c.created_at) }}</p>
        <p>{{ c.details }}</p>
        @if (c.response) { <p class="small"><b>Last update to the resident:</b> {{ c.response }}</p> }
        @if (work(c); as t) { <p class="small">Work: <a (click)="openT(t)">{{ t.title }}</a> · {{ stages[t.stage] }}</p> }
        @if (c.status !== 'Resolved' && c.status !== 'Closed') {
          <div class="actions">
            @if (c.status === 'Received') { <ion-button size="small" (click)="move(c, 'Acknowledged')">Acknowledge</ion-button> }
            @if (c.status !== 'In progress') { <ion-button size="small" fill="outline" (click)="move(c, 'In progress')">In progress</ion-button> } @else { <ion-button size="small" fill="outline" (click)="move(c, 'In progress')">Post an update</ion-button> }
            @if (!c.task_id) { <ion-button size="small" fill="outline" (click)="makeWork(c)">Create a work</ion-button> }
            <ion-button size="small" fill="outline" (click)="move(c, 'Resolved')">Resolved</ion-button>
            <ion-button size="small" fill="clear" (click)="move(c, 'Closed')">Close</ion-button>
          </div>
        }
      </div>
    } @empty { <p class="muted small">{{ showAll() ? 'No maintenance issues yet.' : 'No open maintenance issues.' }}</p> }
  </div>
  <div class="card-pad">
    <h2>Works residents can see ({{ resWorks().length }})</h2>
    <p class="muted small">Residents see these works, their stage and the latest update you post with Update everywhere. Nothing else.</p>
    @for (t of resWorks(); track t.id) { <p class="wk"><a (click)="openT(t)"><b>{{ t.title }}</b></a> · {{ stages[t.stage] }}@if (t.description) { · <span class="muted">{{ t.description }}</span> }</p> }
    @empty { <p class="muted small">No works shared with residents.</p> }
  </div>`,
  styles: [`
    .cp { border-top: 1px solid var(--line); padding: 12px 0; } .cp.new { border-left: 3px solid var(--warn); padding-left: 10px; } .top { display: flex; justify-content: space-between; gap: 10px; align-items: center; }
    .chips { display: flex; gap: 6px; } .chip { border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 999px; padding: 6px 12px; font: 13px var(--body); cursor: pointer; min-height: 36px; } .chip.on { background: var(--brand); border-color: var(--brand); color: var(--on-brand, #fff); }
    a { color: var(--accent); cursor: pointer; text-decoration: underline; } .wk { margin: 6px 0; }
  `],
})
export class StaffBoardComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session); private modal = inject(ModalController);
  readonly b = input.required<Building>();
  readonly units = input<Unit[]>([]);
  readonly stages = STAGES; readonly when = when;
  readonly list = signal<Complaint[]>([]); readonly tasks = signal<Task[]>([]); readonly people = signal<Profile[]>([]); readonly showAll = signal(false);
  readonly openList = computed(() => this.list().filter(c => c.status !== 'Resolved' && c.status !== 'Closed'));
  readonly shown = computed(() => (this.showAll() ? this.list() : this.openList()).slice().sort((a, z) => (+(z.status === 'Received') - +(a.status === 'Received')) || z.updated_at.localeCompare(a.updated_at)));
  readonly resWorks = computed(() => this.tasks().filter(t => t.visibility === 'Residents' && t.stage < 4));
  private off = this.api.onChange(t => { if (['complaints', 'tasks', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); arrival(); this.load(); });
    effect(() => { arrival(); const s = linkParam('spot'); if (s && this.list().some(c => c.id === s) && !untracked(() => this.openList()).some(c => c.id === s)) this.showAll.set(true); }); }
  ngOnDestroy() { this.off(); }
  async load() {
    const id = this.b().id;
    const [c, t, p] = await Promise.all([this.api.list<Complaint>('complaints', id).catch(() => []), this.api.tasks({ buildingId: id }).catch(() => []), this.api.people().catch(() => [])]);
    this.list.set(c); this.tasks.set(t); this.people.set(p);
  }
  tone(s: string) { return s === 'Resolved' || s === 'Closed' ? 'success' : s === 'Received' ? 'warning' : ''; }
  who(c: Complaint) { const p = this.people().find(x => x.id === c.raised_by), u = this.units().find(x => x.id === c.unit_id); return `${p?.full_name ?? 'Resident'}${u ? ', flat ' + u.unit : ''}`; }
  work(c: Complaint) { return c.task_id ? this.tasks().find(t => t.id === c.task_id) ?? null : null; }
  openT(t: Task) { openTask(this.modal, t, this.people()); }
  async move(c: Complaint, to: ComplaintStatus) {
    const need = to === 'Resolved' || to === 'Closed';
    const ask = to === 'Acknowledged' ? 'A short note for the resident (optional), for example "Thank you, we are looking into it."' : to === 'In progress' ? 'What is happening now? The resident sees this.' : `Say what was done. The resident sees this.`;
    const note = await this.ui.ask(`${to === 'In progress' && c.status === 'In progress' ? 'Post an update' : 'Mark as ' + to.toLowerCase()}?`, ask, { placeholder: need ? 'What was done (needed)' : 'Note to the resident' }, 'Next');
    if (note === null) return;
    if ((need || to === 'In progress') && !note.trim()) return this.ui.say(need ? 'Say what was done before closing it.' : 'Say what is happening, so the resident can see progress.', true);
    if (!await this.ui.sure('Send this to the resident?', [['Issue', c.subject], ['Resident', this.who(c)], ['Status', `${c.status} to ${to}`], ['Note they will see', note.trim() || (to === 'Acknowledged' ? 'Thank you, we have received your maintenance issue and are looking into it.' : '')]], 'Yes, update')) return;
    const response = note.trim() || (to === 'Acknowledged' ? 'Thank you, we have received your maintenance issue and are looking into it.' : c.response);
    if (await this.ui.run(() => this.api.update<Complaint>('complaints', c.id, { status: to, response }), 'Resident updated')) this.load();
  }
  async makeWork(c: Complaint) {
    if (!await this.ui.sure('Create a work from this maintenance issue?', [['Work', c.subject], ['Residents see it', 'Yes, its stage and your updates'], ['What happens', 'The complaint is linked to the work and marked in progress.']], 'Yes, create')) return;
    const t = await this.ui.run(() => this.api.createTask({ building_id: this.b().id, title: c.subject, category: c.category === 'Cleaning' ? 'Cleaning' : c.category === 'Security' ? 'Safety' : 'Maintenance', priority: 'Medium', due: addDays(today(), 14), visibility: 'Residents',
      description: 'We have received reports about this and are dealing with it.', internal_note: `From a resident's maintenance issue: ${c.details}`.slice(0, 500), owner_id: this.session.me()?.id ?? null }), 'Work created');
    if (!t) return;
    await this.ui.run(() => this.api.update<Complaint>('complaints', c.id, { task_id: t.id, status: 'In progress', response: 'A work has been raised and the team is dealing with it. You can follow it under Works progress.' }));
    this.load();
  }
}
