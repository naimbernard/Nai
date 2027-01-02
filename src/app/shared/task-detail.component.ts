import { concerns, serial } from './fresh';
import { RmcThreadComponent } from './rmc-thread.component';
import { WorkFlatsComponent } from './work-flats.component';
import { Component, computed, inject, Input, OnDestroy, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AlertController, IonBadge, IonButton, IonButtons, IonCheckbox, IonContent, IonDatetime, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonNote, IonProgressBar, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonTextarea, IonTitle, IonToolbar, ModalController, ToastController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { closeOutline } from 'ionicons/icons';
import { DataApi } from '../core/api';
import { Activity, Assign, MONEY, DECLINE_REASONS, isStaff, Profile, STAGES, Task, TaskFile, TaskNote, TaskStep } from '../core/models';
import { Assigner } from './assign';
import { Session } from '../core/session';
import { dueText, fmtDate, PRIORITY_COLOR, today, when } from './format';
import { stamp } from './changes';
import { addDays } from './dates';
import { confirmFx } from './feel';

import { kindOf, WorkKind } from './work-kind';
import { raiseOrder } from './raise-order.component';
@Component({
  selector: 'app-task-detail',
  imports: [RmcThreadComponent, WorkFlatsComponent, FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonBadge, IonSegment, IonSegmentButton, IonLabel, IonList, IonItem, IonCheckbox, IonInput, IonNote, IonIcon, IonProgressBar, IonSelect, IonSelectOption, IonTextarea, IonDatetime],
  template: `
  <ion-header><ion-toolbar><ion-title>{{ t().ref || (t().building_id && !isTask() ? 'Work' : 'Task') }}</ion-title><ion-buttons slot="end"><ion-button (click)="modalCtrl.dismiss()">Close</ion-button></ion-buttons></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="wrap">
      <div class="tags">
        @if (t().building_id) { <ion-badge color="light">{{ isTask() ? 'Task' : 'Work' }}</ion-badge> }
        @if (!isTask()) { <ion-badge color="light">{{ t().category }}</ion-badge> }
        @if (t().priority !== 'Medium') { <ion-badge [color]="pcolor()">{{ t().priority }} priority</ion-badge> }
        <ion-badge [color]="t().visibility === 'Residents' ? 'primary' : 'medium'">{{ t().visibility === 'Residents' ? 'Residents can see' : 'Staff only' }}</ion-badge>
      </div>
      <h1>{{ t().title }}</h1>
      <p [class]="'due ' + due().tone">{{ due().text }}@if (t().due) { · {{ fmtDate(t().due) }} }</p>
      @if (!t().building_id && t().stage < 4) {
        <div class="mine">
          <p class="small"><b>Move the due date</b></p>
          <div class="actions" style="margin:0">
            <ion-button size="small" fill="outline" (click)="moveDue(1)">+1 day</ion-button><ion-button size="small" fill="outline" (click)="moveDue(3)">+3 days</ion-button><ion-button size="small" fill="outline" (click)="moveDue(7)">+1 week</ion-button>
            <ion-button size="small" fill="outline" (click)="cal.set(!cal())">{{ cal() ? 'Close calendar' : 'Pick a date' }}</ion-button>
          </div>
          @if (cal()) { <ion-datetime presentation="date" [min]="today" [value]="t().due ?? today" [firstDayOfWeek]="1" locale="en-GB" (ionChange)="pickDue(String($event.detail.value).slice(0, 10)); cal.set(false)" /> }
          <p class="small"><b>Reminder</b> {{ t().remind ? (t().reminded ? '· sent ' : '· ') + remText(t().remind!) : '· none' }}</p>
          <div class="actions" style="margin:0">
            @for (o of remindOpts(); track o[0]) { <ion-button size="small" [fill]="t().remind === o[2] ? 'solid' : 'outline'" (click)="setRemind(o[2])">{{ o[1] }}</ion-button> }
            <ion-input type="datetime-local" fill="outline" aria-label="Pick a reminder time" (ionChange)="pickRemind($event.detail.value)" style="max-width:210px" />
            @if (t().remind) { <ion-button size="small" fill="clear" color="danger" (click)="setRemind(null)">Remove reminder</ion-button> }
          </div>
        </div>
      }
      @if (staff()) {
        <div class="pair">
          <ion-input fill="outline" label="Reference" labelPlacement="stacked" [value]="t().ref" (ionChange)="setRef($event.detail.value)" [disabled]="!canEdit()" maxlength="40" />
          <ion-select fill="outline" label="Repeats" labelPlacement="stacked" interface="popover" [value]="t().repeat" (ionChange)="setRepeat($event.detail.value)" [disabled]="!canEdit()">
            <ion-select-option [value]="null">Does not repeat</ion-select-option><ion-select-option value="week">Every week</ion-select-option><ion-select-option value="month">Every month</ion-select-option><ion-select-option value="quarter">Every 3 months</ion-select-option><ion-select-option value="year">Every year</ion-select-option>
          </ion-select>
        </div>
        @if (t().repeat) { <p class="muted">When this is completed, the next one is created automatically with the checklist reset.</p> }
      }

      <h3>Progress</h3>
      <ion-segment [value]="t().stage" (ionChange)="setStage($event.detail.value)" [disabled]="!canEdit()" scrollable>
        @for (s of stages; track $index) { <ion-segment-button [value]="$index"><ion-label>{{ s }}</ion-label></ion-segment-button> }
      </ion-segment>

      @if (t().description) { <p class="desc"><b>For residents:</b> {{ t().description }}</p> }
      @if (staff() && t().internal_note) { <p class="note"><b>Internal:</b> {{ t().internal_note }}</p> }
      @if (t().building_id && (!isTask() || t().visibility === 'Residents')) { <app-work-flats [task]="t()" />@if (staff()) { <app-rmc-thread [task]="t()" /> } }
      @if (staff() && t().building_id && canEdit() && (!isTask() || t().visibility === 'Residents')) {
        <details class="upd" [open]="updOpen()" (toggle)="updOpen.set($any($event.target).open)"><summary>Update everywhere</summary>
          <p class="small muted">One update: the stage, what residents read on their building page, and an email to every leaseholder if you choose.</p>
          <ion-select label="Stage" labelPlacement="stacked" interface="popover" [(ngModel)]="u.stage">@for (s of stages; track $index) { <ion-select-option [value]="$index">{{ s }}</ion-select-option> }</ion-select>
          <ion-textarea label="Message residents will read" labelPlacement="stacked" fill="outline" rows="3" [(ngModel)]="u.msg" maxlength="600" />
          <ion-select label="Show on the resident page to" labelPlacement="stacked" interface="popover" [(ngModel)]="u.vis"><ion-select-option value="Internal">Nobody, keep it internal</ion-select-option><ion-select-option value="Residents">All residents, leaseholders and tenants</ion-select-option></ion-select>
          <ion-checkbox labelPlacement="end" [(ngModel)]="u.mail">Email all leaseholders from the building inbox</ion-checkbox>
          @if (u.vis === 'Residents' && moneyIn(u.msg)) { <p class="bad small">Tenants see this and it mentions money. Keep it internal and email leaseholders instead, or take the cost out.</p> }
          <div class="actions"><ion-button (click)="updateAll()" [disabled]="u.vis === 'Residents' && moneyIn(u.msg)">Update everywhere</ion-button></div>
        </details>
      }
      @if (staff() && t().source) { <p class="muted">{{ t().source }}</p> }
      @if (staff()) {
        @if (orders().length) {
          <h3>Works orders</h3>
          @for (o of orders(); track o.id) { <div class="po" role="button" tabindex="0" (click)="openPo(o)" (keydown.enter)="openPo(o)"><div><b class="polink">{{ o.ref }}</b> · {{ o.con }} · £{{ (+o.amount).toFixed(2) }} + VAT@if (o.quote_ref) { <span class="muted small"> · from quote {{ o.quote_ref }}</span> }</div><div class="small muted">{{ o.status }}{{ o.cx_status ? ' · contractor: ' + o.cx_status : '' }}{{ o.cx_visit ? ' · visit ' + fmtDate(o.cx_visit.slice(0, 10)) : '' }}</div></div> }
        }
        @if (t().building_id && isTask() && canEdit()) {
          <div class="actions qa"><ion-button size="small" fill="outline" (click)="move('Work')">Move to Works</ion-button></div>
          <p class="small muted">If this needs a contractor, a quote or a works order, move it to Works first.</p>
        } @else if (t().building_id && t().stage < 4) {
          <div class="actions qa"><ion-button size="small" (click)="getQuotes()">Get quotes</ion-button>@if (canEdit()) { <ion-button size="small" fill="outline" (click)="order()">Raise works order</ion-button> }</div>
          <p class="small muted">Get quotes: ask contractors to price it, compare, accept one and the works order is raised for you. Raise works order: when you already know the contractor and price.</p>
          @if (canEdit() && !ordered()) { <div class="actions qa"><ion-button size="small" fill="clear" (click)="move('Task')">Not a job for a contractor? Move to Tasks</ion-button></div> }
        }
        <h3>Responsible</h3>
        <ion-select interface="popover" placeholder="Nobody yet" [value]="t().owner_id" (ionChange)="setOwner($event.detail.value)" [disabled]="!canEdit()" aria-label="Responsible">
          @for (p of colleagues(); track p.id) { <ion-select-option [value]="p.id">{{ p.short_name }} ({{ p.title }})</ion-select-option> }
        </ion-select>
        <div class="asg">
          @if (t().assign; as a) {
            <p class="small"><b>{{ asgLine(a) }}</b>@if (a.note) { · "{{ a.note }}" }@if (a.reason) { · reason: {{ a.reason }} }@if (a.status === 'Sent') { · {{ a.seen_at ? 'seen ' + when(a.seen_at) : 'not seen yet' }} }</p>
          }
          @if (r().toMe) {
            <div class="actions">
              <ion-button size="small" (click)="acceptIt()">Accept</ion-button>
              <ion-input type="date" fill="outline" [min]="today" [(ngModel)]="newDue" aria-label="Ask for a later date" placeholder="Need more time?" style="max-width:170px" />
            </div>
            <div class="actions">@for (q of reasons; track q) { <button class="chip" (click)="declineIt(q)">{{ q }}</button> }<ion-input fill="outline" [(ngModel)]="declineWhy" placeholder="Or type why you are declining" style="max-width:260px" /><ion-button size="small" fill="outline" color="danger" (click)="declineIt(declineWhy)">Decline</ion-button></div>
          }
          @if (r().mineAccepted) { <div class="actions"><ion-input fill="outline" [(ngModel)]="handWhy" placeholder="Why you are handing it back" style="max-width:260px" /><ion-button size="small" fill="outline" (click)="handBack()">Hand back</ion-button></div> }
          @if (r().dateAsk) { <div class="actions"><span class="small">Asked for a new date: {{ fmtDate(t().assign?.new_due) }}</span><ion-button size="small" (click)="date(true)">Agree new date</ion-button><ion-button size="small" fill="outline" (click)="date(false)">Keep {{ fmtDate(t().due) }}</ion-button></div> }
          @if (r().declinedToMe) { <div class="actions"><span class="small">What next?</span><ion-button size="small" fill="outline" (click)="takeBack()">Take it back</ion-button><ion-button size="small" fill="outline" color="danger" (click)="escalate()">Not my job, send to manager</ion-button><span class="small">or send to someone else below</span></div> }
          @if (canSend()) {
            <h3>{{ r().escalated ? 'Choose who takes it' : 'Send to a colleague' }}</h3>
            <div class="add send">
              <ion-select interface="popover" placeholder="Choose a colleague" [(ngModel)]="sendTo" aria-label="Send to a colleague">
                @for (p of sendable(); track p.id) { <ion-select-option [value]="p.id" [disabled]="p.away">{{ p.short_name }} ({{ p.title }}) · {{ open(p.id) }} open{{ open(p.id) >= 5 ? ', busy' : '' }}{{ p.away ? ', away' : '' }}</ion-select-option> }
              </ion-select>
              <ion-input fill="outline" [(ngModel)]="sendNote" [placeholder]="r().escalated ? 'Note (needed)' : 'Note (optional)'" maxlength="140" />
              <ion-button fill="outline" (click)="sendIt()">Send</ion-button>
            </div>
          }
        </div>
      }

      @if (staff()) {
        <h3>Checklist @if (steps().length) { <span class="muted">{{ doneCount() }} of {{ steps().length }} done</span> }</h3>
        @if (steps().length) { <ion-progress-bar [value]="doneCount() / steps().length" /> }
        <ion-list lines="full">
          @for (s of steps(); track s.id) {
            <ion-item>
              <ion-checkbox slot="start" [checked]="s.done" (ionChange)="tickStep(s, $event.detail.checked)" [disabled]="!canEdit()" [attr.aria-label]="s.body" />
              <ion-label [class.struck]="s.done" class="ion-text-wrap">{{ s.body }}
                @if (s.owner_id || s.due) { <p>@if (s.owner_id) { {{ name(s.owner_id) }} }@if (s.owner_id && s.due) { · }@if (s.due) { <span [class.late]="!s.done && s.due < today">Due {{ fmtDate(s.due) }}</span> }</p> }
                @if (s.done && s.done_by) { <p>Done by {{ name(s.done_by) }}</p> }</ion-label>
              @if (canEdit()) { <ion-button fill="clear" slot="end" (click)="removeStep(s)" [attr.aria-label]="'Remove ' + s.body"><ion-icon name="close-outline" /></ion-button> }
            </ion-item>
          } @empty { <ion-item><ion-label class="muted">Break the job into steps. Each one can be ticked off.</ion-label></ion-item> }
        </ion-list>
        @if (canEdit()) {
          <form class="add" (ngSubmit)="addStep()"><ion-input fill="outline" placeholder="Add a step, then press Enter" [(ngModel)]="newStep" name="step" maxlength="120" /><ion-button type="submit" fill="outline">Add</ion-button></form>
          <div class="add">
            <ion-select interface="popover" placeholder="Anyone" [(ngModel)]="stepOwner" aria-label="Who does this step">@for (p of colleagues(); track p.id) { <ion-select-option [value]="p.id">{{ p.short_name }}</ion-select-option> }</ion-select>
            <ion-input type="date" fill="outline" [min]="today" [(ngModel)]="stepDue" aria-label="Step due date" />
          </div>
        }

        <h3>Notes</h3>
        @for (n of notes(); track n.id) { <div class="nt"><b>{{ name(n.author_id) }}</b> @for (part of parts(n.body); track $index) { @if (part.m) { <span class="mention">{{ part.t }}</span> } @else { {{ part.t }} } }@if (fileOf(n.file_id); as f) { <ion-button size="small" fill="clear" (click)="openFile(f)">📎 {{ f.name }}</ion-button> }<br><ion-note>{{ when(n.created_at) }}</ion-note></div> }
        @empty { <p class="muted">No notes yet.</p> }
        @if (canEdit()) {
          <form class="add" (ngSubmit)="addNote()"><ion-input fill="outline" placeholder="Short note for colleagues" [(ngModel)]="newNote" (ionInput)="mentionQ()" name="note" maxlength="140" [counter]="true" />
            <label class="att">📎 Attach<input type="file" (change)="attach($event)"></label><ion-button type="submit" fill="outline">Add</ion-button></form>
          @if (msugg().length) { <div class="msugg">@for (p of msugg(); track p.id) { <button type="button" (click)="pickMention(p)">@{{ p.short_name }} <small>{{ p.title }}</small></button> }</div> }
          <p class="muted">Type @ and a name to tell a colleague.</p>
          @if (noteFile()) { <p class="muted">Attached: {{ noteFile()!.name }}</p> }
        }

        <h3>Files @if (files().length) { <span class="muted">{{ files().length }}</span> }</h3>
        @for (f of files(); track f.id) { <div class="nt"><ion-button size="small" fill="clear" (click)="openFile(f)">{{ f.name }}</ion-button><ion-note>{{ kb(f.size_bytes) }} · {{ name(f.uploaded_by) }} · {{ when(f.created_at) }}</ion-note></div> }
        @empty { <p class="muted">No files yet.</p> }
        @if (canEdit()) { <label class="att">Add files<input type="file" multiple (change)="addFiles($event)"></label> }

        <h3>History <span class="muted">confirmed by the database, to the second</span></h3>
        @for (a of history(); track a.id) { <div class="hist"><span>{{ describe(a) }}</span><ion-note>{{ name(a.actor_id) }} · {{ stamp(a.at) }}{{ a.seq ? ' · record ' + a.seq : '' }}</ion-note></div> }
        @empty { <p class="muted">No changes recorded yet.</p> }
      }
    </div>
  </ion-content>`,
  styles: [`
    .po { cursor: pointer; } .polink { text-decoration: underline; text-decoration-color: var(--brand); text-underline-offset: 3px; }
    .po { border-top: 1px solid var(--line); padding: 8px 0; }
    .wrap { max-width: 720px; margin: 0 auto; } h1 { font: 700 24px var(--jfm-display); margin: 8px 0 4px; } h3 { margin: 22px 0 8px; font-size: 16px; }
    .tags { display: flex; gap: 6px; flex-wrap: wrap; } .muted { color: var(--ion-color-medium); font-weight: 400; font-size: 14px; }
    .mine { border: 1px solid var(--ion-color-light-shade); border-radius: 12px; padding: 8px 12px; margin: 8px 0; } .mine p { margin: 6px 0 4px; }
    .upd { border: 1px solid var(--ion-color-light-shade); border-radius: 12px; padding: 8px 12px; margin: 10px 0; } .upd summary { cursor: pointer; font-weight: 700; }
    .due.danger { color: var(--ion-color-danger); font-weight: 600; } .due.warning { color: var(--ion-color-warning-shade); font-weight: 600; }
    .desc, .note { background: var(--ion-color-light); border-radius: 10px; padding: 10px 12px; } .note { border-left: 3px solid var(--ion-color-warning); }
    .struck { text-decoration: line-through; opacity: .6; } .add { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; } .add ion-input { flex: 1 1 180px; } .send ion-select { flex: 1 1 100%; } .pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; margin-top: 8px; }
    .asg { margin-top: 8px; } .mention { color: var(--ion-color-primary-shade); font-weight: 700; } .msugg { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; } .msugg button { border: 1px solid var(--ion-color-light-shade); background: var(--ion-background-color, #fff); border-radius: 999px; padding: 4px 10px; font: inherit; cursor: pointer; color: var(--ion-text-color); } .msugg small { color: var(--ion-color-medium); } .chip { border: 1px solid var(--ion-color-light-shade); background: none; border-radius: 999px; padding: 4px 10px; font: inherit; font-size: 13px; cursor: pointer; color: var(--ion-text-color); } .att { border: 1px solid var(--ion-color-light-shade); border-radius: 8px; padding: 6px 10px; font-size: 13px; cursor: pointer; white-space: nowrap; } .att input { display: none; } .late { color: var(--ion-color-danger); font-weight: 600; } .nt { padding: 8px 0; border-bottom: 1px solid var(--ion-color-light); } .hist { display: flex; flex-direction: column; padding: 6px 0; border-bottom: 1px solid var(--ion-color-light); }`],
})
export class TaskDetailComponent implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  readonly modalCtrl = inject(ModalController);
  private router = inject(Router);
  /** V19.2: to the building's Quotes tab, ready to ask for quotes for this work. */
  async getQuotes() { const t = this.t(); await this.modalCtrl.dismiss(); this.router.navigate(['/buildings', t.building_id], { queryParams: { tab: 'quotes', quote: t.id } }); }
  async order() { const t = this.t(); await raiseOrder(this.modalCtrl, { buildingId: t.building_id, taskId: t.id, scope: t.title, heading: t.category === 'Safety' ? 'Fire and safety' : t.category === 'Cleaning' ? 'Cleaning and grounds' : t.category === 'Finance' ? 'Management fee' : 'Repairs and maintenance', source: `For work: ${t.ref ? t.ref + ' · ' : ''}${t.title}` }); }
  private api = inject(DataApi);
  private alert = inject(AlertController);
  private toast = inject(ToastController);
  private session = inject(Session);
  /** Set by the modal. */
  @Input() task!: Task;
  @Input() people: Profile[] = [];
  readonly t = signal<Task>(null as unknown as Task);
  readonly steps = signal<TaskStep[]>([]);
  readonly notes = signal<TaskNote[]>([]);
  /** V19.5: works orders raised for this work (by hand or from an accepted quote). */
  readonly orders = signal<any[]>([]);
  private cons: any[] = [];
  /** V20.6: this work's own changes from the live feed show straight away; the reload that follows only confirms them. */
  private applyRows(table: string, rows: any[]) {
    const id = this.t().id;
    if (table === 'tasks') { const r = rows.find(x => x.id === id && !x._deleted); if (r) this.t.set({ ...this.t(), ...r }); return; }
    const mine = rows.filter(r => r.task_id === id || r._deleted);
    if (!mine.length) return;
    if (table === 'task_steps') { let l = this.steps(); for (const r of mine) { if (r._deleted) l = l.filter(x => x.id !== r.id); else if (r.task_id === id) l = l.some(x => x.id === r.id) ? l.map(x => x.id === r.id ? { ...x, ...r } : x) : [...l, r]; } this.steps.set(l); }
    if (table === 'task_notes') { let l = this.notes(); for (const r of mine) { if (r._deleted) { l = l.filter(x => x.id !== r.id); continue; } if (r.task_id !== id || l.some(x => x.id === r.id)) continue; l = l.filter(x => !(String(x.id).startsWith('temp-') && x.body === r.body)); l = [...l, r]; } this.notes.set(l); }
  }
  /** Any works order, open or closed, opens its full detail with the contractor's photos, files and invoices. */
  async openPo(o: any) {
    const b = this.t().building_id!; const [bs, inv, po] = await Promise.all([this.api.buildings().catch(() => []), this.api.list<any>('invoices', b).catch(() => []), this.api.list<any>('purchase_orders', b).catch(() => [])]);
    const { openApproval } = await import('./approval-detail.component');
    if (await openApproval(this.modalCtrl, { po: po.find((x: any) => x.id === o.id) ?? o, b: (bs as any[]).find(x => x.id === b) ?? null, orders: po, contractors: this.cons, people: this.people, invoices: inv })) this.load();
  }
  readonly history = signal<Activity[]>([]);
  readonly files = signal<TaskFile[]>([]);
  readonly noteFile = signal<File | null>(null);
  readonly colleagues = computed(() => this.people.filter(p => isStaff(p) && p.role !== 'admin' && p.active !== false));
  readonly sendable = computed(() => this.colleagues().filter(p => p.id !== this.session.me()?.id));
  private asg = inject(Assigner);
  readonly r = computed(() => { this.t(); return this.asg.role(this.t()); });
  readonly canSend = computed(() => { const a = this.t().assign, r = this.r(); return this.canEdit() && !!this.t().building_id && this.t().stage < 4 && (!a || ['Taken back', 'Handed back', 'Accepted'].includes(a.status) && !r.mineAccepted || r.declinedToMe || (r.escalated && r.top)); });
  readonly openCount = signal<Record<string, number>>({});
  readonly reasons = DECLINE_REASONS;
  newDue = ''; declineWhy = ''; handWhy = ''; sendTo: string | null = null; sendNote = '';
  readonly today = today();
  stepOwner: string | null = null; stepDue = '';
  readonly stages = STAGES; readonly fmtDate = fmtDate; readonly when = when; readonly stamp = stamp;
  readonly staff = this.session.staff;
  readonly canEdit = computed(() => this.staff());
  readonly due = computed(() => dueText(this.t().due, this.t().stage === 4));
  readonly pcolor = computed(() => PRIORITY_COLOR[this.t().priority]);
  readonly doneCount = computed(() => this.steps().filter(s => s.done).length);
  newStep = ''; newNote = '';
  /** V23.11: under Works or Tasks on the building's Works tab. */
  readonly isTask = computed(() => !!this.t().building_id && kindOf(this.t()) === 'Task');
  readonly ordered = computed(() => this.orders().some(o => !['Rejected', 'Cancelled'].includes(o.status)));
  async move(kind: WorkKind) { try { this.t.set(await this.api.updateTask(this.t().id, { kind })); this.say(kind === 'Work' ? 'Moved to Works' : 'Moved to Tasks'); await this.load(); } catch (e: any) { this.say(e.message); } }
  readonly msugg = signal<Profile[]>([]);
  mentionQ() { const m = this.newNote.match(/@(\w*)$/); this.msugg.set(m ? this.colleagues().filter(p => p.id !== this.session.me()?.id && p.short_name.toLowerCase().startsWith(m[1].toLowerCase())).slice(0, 6) : []); }
  pickMention(p: Profile) { this.newNote = this.newNote.replace(/@(\w*)$/, '@' + p.short_name + ' '); this.msugg.set([]); }
  mentioned(body: string) { return this.colleagues().filter(p => new RegExp('@' + p.short_name + '\\b', 'i').test(body) && p.id !== this.session.me()?.id); }
  parts(body: string) { return body.split(/(@[A-Za-z]+)/).filter(Boolean).map(t => ({ t, m: /^@/.test(t) && this.people.some(p => '@' + p.short_name.toLowerCase() === t.toLowerCase()) })); }
  /** Personal tasks: quick due date moves and reminders, as on V12's My tasks. */
  remindOpts(): [string, string, string][] {
    const now = new Date(), at = (d: Date, h: number) => { const x = new Date(d); x.setHours(h, 0, 0, 0); return x.toISOString(); };
    const o: [string, string, string][] = [['h1', 'In 1 hour', new Date(Math.round((Date.now() + 36e5) / 6e4) * 6e4).toISOString()]];
    if (now.getHours() < 17) o.push(['eve', 'This evening', at(now, 18)]);
    o.push(['tom', 'Tomorrow morning', at(new Date(Date.now() + 864e5), 9)]);
    const due = this.t().due; if (due && due > addDays(today(), 1)) o.push(['due', 'On the due date', at(new Date(due + 'T00:00:00'), 9)]);
    return o;
  }
  remText(iso: string) { const d = new Date(iso); return d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  async setRemind(at: string | null) {
    if (at && Date.parse(at) < Date.now() + 20000) return this.say('Pick a time in the future.');
    try { this.t.set(await this.api.updateTask(this.t().id, { remind: at })); this.say(at ? 'Reminder set for ' + this.remText(at) : 'Reminder removed'); } catch (e: any) { this.say(e.message); }
  }
  pickRemind(v: any) { if (v) this.setRemind(new Date(String(v)).toISOString()); }
  async moveDue(days: number) { const base = this.t().due && this.t().due! > today() ? this.t().due! : today(); await this.setDue(addDays(base, days)); }
  pickDue(v: any) { const d = String(v ?? ''); if (d) this.setDue(d < today() ? today() : d); }
  private async setDue(d: string) { try { this.t.set(await this.api.updateTask(this.t().id, { due: d })); this.say('Due ' + fmtDate(d)); } catch (e: any) { this.say(e.message); } }
  async setRef(v: any) { const r = String(v ?? '').trim() || null; if (r === this.t().ref) return; try { this.t.set(await this.api.updateTask(this.t().id, { ref: r })); await this.load(); } catch (e: any) { this.say(e.message); } }
  async setRepeat(v: any) { if ((v || null) === this.t().repeat) return; try { this.t.set(await this.api.updateTask(this.t().id, { repeat: v || null })); this.say(v ? 'Repeats every ' + v : 'No longer repeats'); await this.load(); } catch (e: any) { this.say(e.message); } }
  private off?: () => void;
  constructor() { addIcons({ closeOutline }); }

  async ngOnInit() { this.t.set(this.task); this.u = { stage: this.task.stage, msg: this.task.description ?? '', vis: this.task.visibility, mail: false }; await this.load(); this.off = this.api.onChange((t, i) => { if (i?.rows?.length) this.applyRows(t, i.rows); if (t === 'all' || (['tasks', 'task_steps', 'task_notes', 'task_files', 'purchase_orders', 'work_flats', 'work_comments', 'rmc_comments'].includes(t) && (!i || !i.ids.length || i.ids.includes(this.t().id) || t === 'purchase_orders'))) this.load(); }); }
  ngOnDestroy() { this.off?.(); }
  private async load() {
    const all = await this.api.tasks({ buildingId: this.t().building_id ?? undefined, personal: !this.t().building_id });
    const fresh = all.find(x => x.id === this.t().id); if (fresh) this.t.set(fresh);
    if (!this.staff()) return;
    const [s, n, h, f] = await Promise.all([this.api.steps(this.t().id), this.api.notes(this.t().id), this.api.activity({ rowId: this.t().id, limit: 30 }), this.api.files(this.t().id)]);
    this.steps.set(s); this.notes.set(n); this.history.set(h); this.files.set(f);
    if (this.t().building_id) { const [po, cn] = await Promise.all([this.api.list<any>('purchase_orders', this.t().building_id!).catch(() => []), this.api.contractors().catch(() => [])]);
      this.cons = cn; this.orders.set(po.filter((x: any) => x.task_id === this.t().id).sort((a: any, z: any) => String(z.created_at).localeCompare(String(a.created_at))).map((x: any) => ({ ...x, con: cn.find(c => c.id === x.contractor_id)?.name ?? 'Contractor' }))); }
    const all2 = await this.api.tasks({}); const c: Record<string, number> = {}; all2.filter(x => x.stage < 4 && x.owner_id).forEach(x => c[x.owner_id!] = (c[x.owner_id!] ?? 0) + 1); this.openCount.set(c);
    if (this.t().assign?.status === 'Sent') this.asg.seen(this.t());
  }
  open(id: string) { return this.openCount()[id] ?? 0; }
  asgLine(a: Assign) {
    const f = this.name(a.from ?? null), to = this.name(a.to ?? null);
    return a.status === 'Sent' ? `Sent by ${f} to ${to}` : a.status === 'Accepted' ? `${to} accepted it from ${f}` : a.status === 'Declined' ? `${to} declined it` : a.status === 'Escalated' ? 'Urgent: waiting for a manager to choose who takes it' : a.status === 'Taken back' ? `${f} took it back` : `Handed back to ${f}`;
  }
  private async after(r: unknown) { if (r) { this.sendTo = null; this.sendNote = ''; this.declineWhy = ''; this.handWhy = ''; this.newDue = ''; await this.load(); } }
  async sendIt() { if (!this.sendTo) return this.say('Choose a colleague.'); await this.after(await this.asg.send(this.t(), this.sendTo, this.sendNote, this.people)); }
  async acceptIt() { await this.after(await this.asg.accept(this.t(), this.newDue || null)); }
  async declineIt(q: string) { await this.after(await this.asg.decline(this.t(), q)); }
  async escalate() { await this.after(await this.asg.escalate(this.t(), this.people)); }
  async takeBack() { await this.after(await this.asg.takeBack(this.t())); }
  async handBack() { await this.after(await this.asg.handBack(this.t(), this.handWhy)); }
  async date(ok: boolean) { await this.after(await this.asg.agreeDate(this.t(), ok)); }
  name(id: string | null) { const p = this.people.find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'Someone'; }
  private async say(m: string) { (await this.toast.create({ message: m, duration: 2500, position: 'bottom' })).present(); }

  readonly updOpen = signal(false); readonly cal = signal(false); readonly String = String;
  u = { stage: 0, msg: '', vis: 'Internal' as Task['visibility'], mail: false };
  moneyIn(s: string) { return MONEY.test(this.t().title + ' ' + s); }
  /** Update everywhere: stage, the resident message and who sees it, and an email to every leaseholder, in one confirmed step. */
  async updateAll() {
    const t = this.t(), u = this.u; if (!u.msg.trim()) return this.say('Add the message residents will read.');
    const units = u.mail ? await this.api.units(t.building_id!) : [], to = units.filter(x => x.leaseholder).map(x => ({ name: x.leaseholder!, email: x.details?.lh_email ?? null, kind: 'leaseholder' as const, unit: x.unit }));
    const a = await this.alert.create({ header: 'Update everywhere?', subHeader: 'Check your work', cssClass: 'sure',
      message: [`Work: ${t.title}`, `Stage: ${u.stage === t.stage ? STAGES[t.stage] + ' (no change)' : STAGES[t.stage] + ' to ' + STAGES[u.stage]}`, `Message: "${u.msg.trim()}"`, `Resident page: ${u.vis === 'Residents' ? 'shown to all residents' : t.visibility === 'Residents' ? 'taken off' : 'not shown'}`, `Email: ${u.mail ? 'to ' + to.length + ' leaseholders' : 'none'}`].join('\n'),
      buttons: [{ text: 'Go back', role: 'cancel' }, { text: 'Yes, update everywhere', role: 'confirm' }] });
    await a.present(); if ((await a.onDidDismiss()).role !== 'confirm') return;
    try {
      this.t.set(await this.api.updateTask(t.id, { stage: u.stage, description: u.msg.trim(), visibility: u.vis }));
      await this.api.addNote(t.id, ('Update: ' + u.msg.trim()).slice(0, 140));
      if (u.mail && to.length) await this.api.sendEmail({ building_id: t.building_id, to_text: 'All leaseholders', rcpts: to, subject: 'Update: ' + t.title, body: u.msg.trim() });
      this.updOpen.set(false); await this.load(); this.say(`Updated everywhere${u.mail ? ', emailed ' + to.length + ' leaseholders' : ''}`);
    } catch (e: any) { this.say(e.message); }
  }
  async setStage(v: any) {
    const stage = Number(v); if (stage === this.t().stage) return;
    let done = false;
    /* V20.6: the stage changes the instant "Yes" is tapped; undone with the reason if the server refuses. */
    const go = () => {
      done = true; const before = this.t(); this.t.set({ ...before, stage }); if (stage === 4) confirmFx('done'); else this.say(`Updated to ${STAGES[stage]}`);
      this.api.updateTask(before.id, { stage }).then(r => { this.t.set(r); this.load(); }).catch((e: any) => { this.t.set(before); this.say('Not saved: ' + e.message); });
    };
    const a = await this.alert.create({
      header: 'Check your work', message: `Move "${this.t().title}" from ${STAGES[this.t().stage]} to ${STAGES[stage]}?`,
      buttons: [{ text: 'Go back', role: 'cancel' }, { text: 'Yes, update', role: 'confirm', handler: () => { go(); } }],
    });
    await a.present();
    await a.onDidDismiss(); if (!done) this.t.set({ ...this.t() });
  }
  async addStep() {
    const body = this.newStep.trim(); if (!body) return;
    if (this.stepDue && this.stepDue < today()) return this.say('The step due date cannot be in the past.');
    try {
      await this.api.addStep(this.t().id, body, this.steps().length, { owner_id: this.stepOwner, due: this.stepDue || null });
      if (this.stepOwner && this.stepOwner !== this.session.me()?.id) await this.api.notify(this.stepOwner, `${this.session.label()} gave you a step on ${this.t().title}: ${body}${this.stepDue ? ', due ' + fmtDate(this.stepDue) : ''}`, this.t().id).catch(() => undefined);
      this.newStep = ''; this.stepOwner = null; this.stepDue = ''; await this.load();
    } catch (e: any) { this.say(e.message); }
  }
  async tickStep(s: TaskStep, done: boolean) {
    const before = this.steps(); this.steps.update(l => l.map(x => x.id === s.id ? { ...x, done } : x));
    if (done && this.steps().every(x => x.done) && this.t().stage < 4) this.say('All steps done. Move it to Completed when ready.');
    try { await this.api.setStep(s.id, done); this.load(); }
    catch (e: any) { this.steps.set(before); this.say('Not saved: ' + e.message); }
  }
  async removeStep(s: TaskStep) { try { await this.api.deleteStep(s.id); await this.load(); } catch (e: any) { this.say(e.message); } }
  async addNote() {
    const file = this.noteFile(), body = this.newNote.trim() || (file ? ('Attached ' + file.name).slice(0, 140) : ''); if (!body) return;
    try {
      /* V20.6: a note without a file shows at once, before the server confirms. */
      const temp: any = { id: 'temp-' + Date.now(), task_id: this.t().id, author_id: this.session.me()?.id ?? '', body, created_at: new Date().toISOString(), file_id: null };
      if (!file) { this.notes.update(l => [...l, temp]); this.newNote = ''; }
      const f = file ? await this.api.addFile(this.t().id, file) : null;
      try { await this.api.addNote(this.t().id, body, f?.id ?? null); } catch (e) { this.notes.update(l => l.filter(x => x.id !== temp.id)); this.newNote = body; throw e; }
      for (const p of this.mentioned(body)) await this.api.notify(p.id, `${this.session.label()} mentioned you on ${this.t().title}: ${body}`, this.t().id).catch(() => undefined);
      this.newNote = ''; this.noteFile.set(null); this.msugg.set([]); await this.load();
    } catch (e: any) { this.say(e.message); }
  }
  attach(e: Event) { const el = e.target as HTMLInputElement, f = el.files?.[0]; el.value = ''; if (!f) return; if (f.size > 10 * 1024 * 1024) { this.say('Files can be up to 10 MB.'); return; } this.noteFile.set(f); }
  async addFiles(e: Event) {
    const el = e.target as HTMLInputElement, list = [...(el.files ?? [])]; el.value = '';
    try { for (const f of list) await this.api.addFile(this.t().id, f); this.say(`${list.length} file${list.length === 1 ? '' : 's'} added`); await this.load(); } catch (e: any) { this.say(e.message); }
  }
  fileOf(id: string | null | undefined) { return id ? this.files().find(f => f.id === id) ?? null : null; }
  kb(n: number) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  async openFile(f: TaskFile) { const url = await this.api.fileUrl(f); if (url) window.open(url, '_blank'); else this.say('This file is on the device that added it until the live database is connected.'); }
  async setOwner(id: string) {
    if (!id || id === this.t().owner_id) return;
    try {
      this.t.set(await this.api.updateTask(this.t().id, { owner_id: id }));
      if (id !== this.session.me()?.id) await this.api.notify(id, `${this.session.label()} made you responsible for ${this.t().title}`, this.t().id).catch(() => undefined);
      this.say(`${this.people.find(p => p.id === id)?.short_name} is now responsible`); await this.load();
    } catch (e: any) { this.say(e.message); }
  }
  describe(a: Activity) {
    if (a.table_name === 'tasks' && a.action === 'insert') return 'Created';
    if (a.table_name === 'tasks' && a.action === 'update') {
      const ch: string[] = [], b = a.before || {}, n = a.after || {};
      if (b.stage !== n.stage) ch.push(`Moved to ${STAGES[n.stage]}`);
      if (b.due !== n.due) ch.push(`Due date ${fmtDate(n.due)}`);
      if (b.priority !== n.priority) ch.push(`Priority ${n.priority}`);
      if (b.title !== n.title) ch.push('Title changed');
      if (b.kind && b.kind !== n.kind) ch.push(n.kind === 'Task' ? 'Moved to Tasks' : 'Moved to Works');
      if (b.owner_id !== n.owner_id) ch.push(`Responsible: ${this.name(n.owner_id)}`);
      return ch.join(', ') || 'Details updated';
    }
    if (a.table_name === 'task_steps') return a.action === 'insert' ? `Step added: ${a.after?.body}` : a.action === 'delete' ? `Step removed: ${a.before?.body}` : `${a.after?.done ? 'Step done' : 'Step reopened'}: ${a.after?.body}`;
    if (a.table_name === 'task_notes') return a.after?.file_id ? 'Note added with a file' : 'Note added';
    if (a.table_name === 'task_files') return `File added: ${a.after?.name}`;
    return a.action;
  }
}
