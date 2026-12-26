import { concerns, serial } from '../../shared/fresh';
import { TopComponent } from '../../shared/top.component';
import { confirmFx } from '../../shared/feel';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonListHeader, IonMenuButton, IonTitle, IonToolbar, ModalController, ToastController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { add } from 'ionicons/icons';
import { DataApi } from '../../core/api';
import { Session } from '../../core/session';
import { Profile, Task } from '../../core/models';
import { today } from '../../shared/format';
import { newTask, openTask } from '../../shared/open-task';
import { TaskCardComponent } from '../../shared/task-card.component';

@Component({
  selector: 'app-my-tasks',
  imports: [TopComponent, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton, IonContent, IonList, IonListHeader, IonItem, IonLabel, IonFab, IonFabButton, IonIcon, TaskCardComponent],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="My tasks" sub="Only you see your personal tasks. Building works live in each building." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      @if (assigned().length) {
        <ion-list lines="full" class="card"><ion-list-header>Assigned to me ({{ assigned().length }})</ion-list-header>
          @for (t of assigned(); track t.id) { <app-task-card [task]="t" [canTick]="t.assign?.status === 'Accepted'" (open)="open1(t)" (tick)="tick(t)" /> }
        </ion-list>
      }
      @if (sentByMe().length) {
        <ion-list lines="full" class="card"><ion-list-header>Sent to colleagues ({{ sentByMe().length }})</ion-list-header>
          @for (t of sentByMe(); track t.id) { <app-task-card [task]="t" [canTick]="false" (open)="open1(t)" (tick)="tick(t)" /> }
        </ion-list>
      }
      <p class="muted">Personal tasks below: only you see these. Building works live in each building.</p>
      @for (g of groups(); track g.name) {
        @if (g.list.length) {
          <ion-list lines="full" class="card"><ion-list-header>{{ g.name }} ({{ g.list.length }})</ion-list-header>
            @for (t of g.list; track t.id) { <app-task-card [task]="t" [canTick]="true" (open)="open1(t)" (tick)="tick(t)" /> }
          </ion-list>
        }
      }
      @if (!mine().length) { <ion-list class="card"><ion-item><ion-label>No personal tasks yet. Add one with the + button.</ion-label></ion-item></ion-list> }
    </div>
    <ion-fab slot="fixed" vertical="bottom" horizontal="end"><ion-fab-button (click)="add()" aria-label="New personal task"><ion-icon name="add" /></ion-fab-button></ion-fab>
  </ion-content>`,
})
export class MyTasksPage implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private modal = inject(ModalController);
  private toast = inject(ToastController);
  readonly mine = signal<Task[]>([]);
  readonly assigned = signal<Task[]>([]);
  private session = inject(Session);
  readonly sentByMe = signal<Task[]>([]);
  readonly people = signal<Profile[]>([]);
  readonly groups = computed(() => {
    const t = today(), wk = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10), open = this.mine().filter(x => x.stage < 4);
    return [
      { name: 'Overdue', list: open.filter(x => x.due && x.due < t) }, { name: 'Today', list: open.filter(x => x.due === t) },
      { name: 'This week', list: open.filter(x => x.due && x.due > t && x.due <= wk) }, { name: 'Later', list: open.filter(x => !x.due || x.due > wk) },
      { name: 'Done', list: this.mine().filter(x => x.stage === 4) },
    ];
  });
  private off?: () => void;
  constructor() { addIcons({ add }); }
  async ngOnInit() { await this.load(); this.off = this.api.onChange(t => { if (['all', 'tasks', 'task_steps', 'task_notes', 'profiles'].includes(t)) this.load(); }); }
  ngOnDestroy() { this.off?.(); }
  async load() {
    const [m, p, a, all] = await Promise.all([this.api.tasks({ personal: true }), this.api.people(), this.api.tasks({ assigned: true }), this.api.tasks({})]);
    this.mine.set(m); this.people.set(p);
    this.assigned.set(a.filter(t => t.stage < 4 && ['Sent', 'Accepted'].includes(t.assign?.status ?? '')));
    const me = this.session.me()?.id; this.sentByMe.set(all.filter(t => t.stage < 4 && t.assign?.from === me && ['Sent', 'Accepted', 'Declined', 'Escalated'].includes(t.assign!.status)));
  }
  async add() { const t = await newTask(this.modal, null); if (t) { await this.load(); confirmFx('created'); } }
  open1(t: Task) { openTask(this.modal, t, this.people()); }
  async tick(t: Task) {
    /* V20.6: shown at once; undone with the reason if the server refuses. */
    const to = t.stage === 4 ? 0 : 4, flip = (l: Task[]) => l.map(x => x.id === t.id ? { ...x, stage: to } : x);
    const b1 = this.mine(), b2 = this.assigned(); this.mine.update(flip); this.assigned.update(flip); if (to === 4) confirmFx('done');
    try {
      await this.api.updateTask(t.id, { stage: to });
      if (t.assign?.status === 'Accepted' && t.assign.from && to === 4) this.api.notify(t.assign.from, `${this.session.label()} finished ${t.title}`, t.id).catch(() => undefined);
      this.load();
    } catch (e: any) { this.mine.set(b1); this.assigned.set(b2); alert('Not saved: ' + e.message); }
  }
}
