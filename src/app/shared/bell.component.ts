import { CO } from './company';
import { concerns, serial } from './fresh';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonBadge, IonButton, IonIcon, ModalController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { notificationsOutline } from 'ionicons/icons';
import { DataApi } from '../core/api';
import { DECLINE_REASONS, Notice, Profile, Task } from '../core/models';
import { Session } from '../core/session';
import { Assigner } from './assign';
import { when } from './format';
import { openTask } from './open-task';
import { openLink } from './goto';
import { Ui } from './ui';
import { alertNow } from './native';
import { buzz, chime } from './feel';

/** The bell (always visible) and pop ups in the corner for work sent to you and anything urgent. */
@Component({
  selector: 'app-bell',
  imports: [FormsModule, IonButton, IonIcon, IonBadge],
  template: `
  <button class="bell" (click)="toggle()" [attr.aria-label]="'Notifications, ' + unread().length + ' unread'">
    <ion-icon name="notifications-outline" />@if (unread().length) { <ion-badge [color]="urgent() ? 'danger' : 'primary'">{{ unread().length }}</ion-badge> }
  </button>
  @if (open()) {
    <div class="panel" role="dialog" aria-label="Notifications">
      <div class="ph"><b>Notifications</b>@if (unread().length) { <ion-button size="small" fill="clear" (click)="readAll()">Mark all read</ion-button> }</div>
      @for (n of sorted(); track n.id) {
        <button class="n" [class.unread]="!n.read_at" [class.urgent]="n.urgent && !n.read_at" (click)="go(n)">{{ n.urgent ? 'Urgent: ' : '' }}{{ n.body }}<small>{{ when(n.created_at) }}</small></button>
      } @empty { <p class="muted small">Nothing yet.</p> }
    </div>
  }
  <div class="pops">
    @for (t of incoming(); track t.id) {
      <div class="pop" role="alert">
        <b>{{ name(t.assign?.from) }} sent you a work</b><p>{{ t.title }}@if (t.assign?.note) { · "{{ t.assign?.note }}" }</p>
        <div class="row"><ion-button size="small" (click)="accept(t)">Accept</ion-button><ion-button size="small" fill="outline" (click)="openT(t)">Open</ion-button></div>
        <div class="row">@for (q of reasons; track q) { <button class="chip" (click)="decline(t, q)">{{ q }}</button> }</div>
      </div>
    }
    @for (n of popNotes(); track n.id) {
      <div class="pop" [class.red]="n.urgent" role="status"><p>{{ n.body }}</p><div class="row">@if (n.link) { <ion-button size="small" (click)="go(n)">{{ todo(n) ? 'Do it now' : 'Open' }}</ion-button> } @else if (n.task_id) { <ion-button size="small" fill="outline" (click)="go(n)">Open</ion-button> }<ion-button size="small" fill="clear" (click)="dismiss(n)">{{ n.link ? 'Later' : 'OK' }}</ion-button></div></div>
    }
  </div>`,
  styles: [`.bell { position: fixed; top: 14px; right: 16px; z-index: 1000; width: 46px; height: 46px; border-radius: 50%; border: 1px solid var(--line); background: var(--surface); color: var(--ink); font-size: 22px; display: grid; place-items: center; cursor: pointer; box-shadow: 0 4px 14px rgba(20,22,24,.16); }
    .bell:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .bell ion-badge { position: absolute; top: -3px; right: -3px; min-width: 21px; height: 21px; border-radius: 11px; --background: #c9414f; --color: #fff; font: 700 11px/17px var(--body); border: 2px solid var(--surface); }
    .panel { position: fixed; top: 68px; right: 16px; z-index: 1001; width: min(370px, calc(100vw - 32px)); max-height: 72vh; overflow: auto; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 18px 44px rgba(20,22,24,.24); padding: 10px; }
    .ph { display: flex; justify-content: space-between; align-items: center; padding: 4px 6px 8px; }
    .n { display: block; width: 100%; text-align: left; border: 0; background: none; padding: 10px; border-radius: 10px; font: inherit; font-size: 14px; color: var(--ion-text-color); cursor: pointer; } .n small { display: block; color: var(--ion-color-medium); margin-top: 2px; }
    .n.unread { background: var(--accent-soft); font-weight: 600; } .n.urgent { background: var(--crit-bg); color: var(--crit); } .n:hover { background: var(--ion-color-light); }
    .pops { position: fixed; right: 14px; bottom: 14px; z-index: 1002; display: flex; flex-direction: column; gap: 8px; width: min(360px, calc(100vw - 28px)); }
    .pop { background: var(--ion-background-color, #fff); border-left: 5px solid var(--ion-color-primary); border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,.22); padding: 12px 14px; animation: up .25s ease-out; } .pop.red { border-left-color: var(--ion-color-danger); }
    .pop p { margin: 4px 0 8px; font-size: 14px; } .row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 4px; }
    .chip { border: 1px solid var(--ion-color-light-shade); background: none; border-radius: 999px; padding: 3px 9px; font: inherit; font-size: 12px; cursor: pointer; color: var(--ion-text-color); }
    @keyframes up { from { transform: translateY(12px); opacity: 0; } } @media (prefers-reduced-motion: reduce) { .pop { animation: none; } }`],
})
export class BellComponent implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private router = inject(Router);
  private session = inject(Session);
  private asg = inject(Assigner);
  private modal = inject(ModalController); private ui = inject(Ui);
  readonly when = when; readonly reasons = DECLINE_REASONS;
  readonly notes = signal<Notice[]>([]); readonly mine = signal<Task[]>([]); readonly people = signal<Profile[]>([]);
  readonly open = signal(false); readonly dismissed = signal<string[]>([]); private shownAt = Date.now();
  readonly sorted = computed(() => this.notes().slice().sort((a, z) => (+!!(z.urgent && !z.read_at) - +!!(a.urgent && !a.read_at)) || z.created_at.localeCompare(a.created_at)));
  readonly unread = computed(() => this.notes().filter(n => !n.read_at));
  readonly urgent = computed(() => this.unread().some(n => n.urgent));
  readonly incoming = computed(() => this.mine().filter(t => t.assign?.status === 'Sent' && t.assign.to === this.session.me()?.id).slice(0, 3));
  /** Pop ups for new unread notices that arrive while the app is open, plus anything urgent. Work sent to you has its own pop up. */
  readonly popNotes = computed(() => this.unread().filter(n => !this.dismissed().includes(n.id) && (n.urgent || Date.parse(n.created_at) > this.shownAt - 5000) && !/ sent you /.test(n.body)).slice(0, 3));
  private off?: () => void;
  constructor() { addIcons({ notificationsOutline }); }
  async ngOnInit() { await this.load(); this.off = this.api.onChange(t => { if (['notifications', 'tasks', 'all'].includes(t)) this.load(); }); }
  ngOnDestroy() { this.off?.(); }
  async load() {
    if (!this.session.staff()) return;
    const [n, t, p] = await Promise.all([this.api.notices(), this.api.tasks({ assigned: true }), this.people().length ? Promise.resolve(this.people()) : this.api.people()]);
    const known = new Set(this.notes().map(x => x.id)), fresh = this.notes().length ? n.filter(x => !known.has(x.id) && !x.read_at) : [];
    this.notes.set(n); this.mine.set(t); this.people.set(p);
    if (fresh.length) { chime(); buzz([30, 60, 30]); }
    fresh.slice(0, 3).forEach(x => alertNow(this.session.me()?.prefs, x.urgent ? CO.short + ': urgent' : CO.short, x.body));
    t.filter(x => x.assign?.status === 'Sent' && !x.assign.seen_at).forEach(x => this.asg.seen(x));
  }
  name(id?: string | null) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'A colleague'; }
  toggle() { this.open.set(!this.open()); }
  async readAll() { await this.api.markRead(this.unread().map(n => n.id)); this.load(); }
  async dismiss(n: Notice) { this.dismissed.set([...this.dismissed(), n.id]); if (this.todo(n)) return; await this.api.markRead([n.id]); this.load(); } // a set up reminder comes back next time until it is done
  /** A set up reminder: it stays until the job is done. */
  todo(n: Notice) { return /^\/settings|spot=forms/.test(n.link ?? ''); }
  async go(n: Notice) {
    this.open.set(false);
    if (n.link) {
      /* V19.5: go to the item and highlight it. A set up reminder (to Settings) stays unread until the job is done. */
      this.dismissed.set([...this.dismissed(), n.id]);
      let link = n.link; if (/^\/buildings\/[^?]+$/.test(link) && /\(Q\d+\)/.test(n.body)) link += '?tab=quotes';
      if (!link.startsWith('/settings')) { await this.api.markRead([n.id]).catch(() => 0); this.load(); }
      await openLink(this.router, link);
      return;
    }
    await this.api.markRead([n.id]);
    if (n.task_id) { const t = (await this.api.tasks({})).find(x => x.id === n.task_id) ?? this.mine().find(x => x.id === n.task_id); if (t) openTask(this.modal, t, this.people()); else this.ui.say('This work has been deleted, or it is no longer one of yours.'); }
    else this.ui.say('There is nothing to open for this one.');
    this.load();
  }
  openT(t: Task) { openTask(this.modal, t, this.people()); }
  async accept(t: Task) { if (await this.asg.accept(t, null)) this.load(); }
  async decline(t: Task, q: string) { if (await this.asg.decline(t, q)) this.load(); }
}
