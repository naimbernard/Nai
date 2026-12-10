import { TopComponent } from '../../shared/top.component';
import { Component, inject, OnInit, signal } from '@angular/core';
import { IonButton, IonButtons, IonContent, IonHeader, IonMenuButton, IonTitle, IonToolbar, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { addDays } from '../../shared/dates';
import { DraftTasksComponent } from '../../shared/draft-tasks.component';
import { today, when } from '../../shared/format';
import { InboxComponent } from '../../shared/inbox.component';
import { OlMessage, outlookBody, outlookConnected, outlookHandleRedirect, outlookMarkTasked, outlookMe, outlookMessages, outlookReady, outlookSignIn, outlookSignOut, outlookTasked } from '../../shared/outlook';
import { DraftTask } from '../../shared/survey';
import { Ui } from '../../shared/ui';

/** My inbox: my real Outlook (read only) on top, then my own messages, laid out like a building inbox. */
import { raiseOrder } from '../../shared/raise-order.component';
@Component({
  selector: 'app-inbox-page',
  imports: [TopComponent, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton, IonContent, IonButton, InboxComponent],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="Inbox" sub="Your Outlook and your own messages." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      <div class="card-pad">
        <div class="row-head"><h2>Your Outlook</h2><span class="pill success">Live · read only</span></div>
        @if (!ready) { <p class="muted">Outlook is not set up yet. Add the Microsoft app ID to outlookClientId in the environment file.</p> }
        @else if (!connected()) {
          @if (err()) { <p class="warn">{{ err() }}</p> }
          <p class="muted">Connect your Microsoft 365 or Outlook account to see your real emails here. The platform can only read your inbox. It cannot send, change or delete anything.</p>
          <ion-button (click)="connect()">Connect Outlook</ion-button>
        } @else {
          <p class="muted small">Connected as {{ me() || '…' }} · Latest 25 emails</p>
          @if (err()) { <p class="warn">{{ err() }}</p> }
          <div class="actions"><ion-button size="small" fill="outline" (click)="refresh()">{{ busy() ? 'Loading…' : 'Refresh' }}</ion-button><ion-button size="small" fill="outline" (click)="disconnect()">Disconnect</ion-button></div>
          @if (loaded()) {
            @for (m of msgs(); track m.id) {
              <div class="ol">
                <div class="row-head"><b>{{ m.subject }}</b><span>@if (!m.read) { <span class="pill warning">Unread</span> } @if (tasked().includes(m.id)) { <span class="pill success">Task created</span> }</span></div>
                <p class="muted small">From {{ m.from || m.email || 'Unknown' }}{{ m.from && m.email ? ' · ' + m.email : '' }} · {{ stamp(m.received) }}</p>
                @if (m.body == null) { <p class="small">{{ m.preview }}</p> } @else { <pre class="olbody">{{ m.body }}</pre> }
                <div class="actions">
                  @if (m.body == null) { <ion-button size="small" fill="outline" (click)="read(m)">Read full email</ion-button> }
                  @if (m.webLink) { <a class="lightbtn" [href]="m.webLink" target="_blank" rel="noopener">Open in Outlook</a> }
                  @if (!tasked().includes(m.id)) { <ion-button size="small" (click)="toTasks(m)">Create tasks from email</ion-button> }
                  <ion-button size="small" fill="outline" (click)="order(m)">Raise works order</ion-button>
                </div>
              </div>
            } @empty { <p class="muted">Your inbox is empty</p> }
          } @else { <p class="muted">Loading your emails…</p> }
        }
      </div>
      <app-inbox [b]="null" [reach]="reach()" />
    </div>
  </ion-content>`,
  styles: [`.page { max-width: 1100px; margin: 0 auto; } h2 { margin: 0; } .warn { background: var(--crit-bg); color: var(--crit); border-radius: 10px; padding: 8px 12px; }
    .ol { border-top: 1px solid var(--line); padding: 12px 0 12px 12px; } .ol p { margin: 4px 0; }
    .olbody { background: var(--bg); border-radius: 8px; padding: 10px 12px; max-height: 340px; overflow: auto; font: 13px/1.5 var(--body); white-space: pre-wrap; }
    .lightbtn { display: inline-flex; align-items: center; border: 0; background: var(--accent-soft); color: var(--accent); padding: 7px 12px; border-radius: 8px; font: 600 13px var(--body); text-decoration: none; }`],
})
export class InboxPage implements OnInit {
  private api = inject(DataApi);
  private ui = inject(Ui);
  private modal = inject(ModalController);
  /** Raise a works order from an Outlook email: choose the building in the window. */
  async order(m: { subject: string; from?: string; email?: string }) { await raiseOrder(this.modal, { scope: m.subject, contractorEmail: m.email ?? null, contractorName: m.from ?? null, source: `From your Outlook: "${m.subject}" from ${m.from || m.email || 'unknown'}` }); }
  private session = inject(Session);
  readonly when = when; readonly ready = outlookReady();
  readonly connected = signal(outlookConnected()); readonly msgs = signal<(OlMessage)[]>([]); readonly me = signal(''); readonly err = signal(''); readonly open = signal<string | null>(null);
  readonly reach = signal<{ b: Building; units: Unit[] }[]>([]);
  readonly busy = signal(false); readonly loaded = signal(false);
  readonly tasked = signal<string[]>([]);
  stamp(iso: string) { return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  async ngOnInit() {
    const e = sessionStorage.getItem('jfm_ol_err') || await outlookHandleRedirect(); sessionStorage.removeItem('jfm_ol_err'); if (e) this.err.set(e);
    this.connected.set(outlookConnected()); this.tasked.set(outlookTasked(this.session.me()?.id ?? ''));
    if (this.connected()) this.refresh();
    const bs = await this.api.buildings(); this.reach.set(await Promise.all(bs.map(async b => ({ b, units: await this.api.units(b.id) }))));
  }
  connect() { outlookSignIn(); }
  disconnect() { outlookSignOut(); this.connected.set(false); this.msgs.set([]); this.me.set(''); this.loaded.set(false); }
  async refresh() {
    if (this.busy()) return; this.busy.set(true); this.err.set('');
    try { if (!this.me()) this.me.set(await outlookMe()); this.msgs.set(await outlookMessages()); this.loaded.set(true); }
    catch (e: any) { if (e.message === 'signed-out') { this.me.set(''); this.msgs.set([]); this.loaded.set(false); this.connected.set(false); this.err.set('Your Outlook sign in has expired. Please connect again.'); } else this.err.set(e.message); }
    this.busy.set(false);
  }
  async read(m: OlMessage) { try { const body = await outlookBody(m.id); this.msgs.set(this.msgs().map(x => x.id === m.id ? { ...x, body } : x)); } catch (e: any) { this.err.set(e.message === 'signed-out' ? 'Your Outlook sign in has expired. Please connect again.' : e.message); } }
  async toTasks(m: OlMessage) {
    const body = m.body ?? await outlookBody(m.id).catch(() => m.preview);
    const { tasks, notTasks, ai } = await this.api.draftTasks(m.subject, body, { from: m.from + (m.email ? ' (' + m.email + ')' : ''), buildings: this.reach().map(r => r.b) });
    const dests = [{ id: 'me', label: 'My tasks' }, ...this.reach().map(r => ({ id: r.b.id, label: r.b.name + ' works' }))];
    const md = await this.modal.create({ component: DraftTasksComponent, componentProps: { heading: 'Create task from email', subtitle: `${m.subject} · from ${m.from}`, message: `${tasks.length} work${tasks.length === 1 ? '' : 's'} found${ai ? ' by the drafting service' : ''}.`, drafts: tasks, notTasks, destinations: dests } });
    await md.present(); const r = await md.onDidDismiss<DraftTask[]>(); if (r.role !== 'confirm' || !r.data?.length) return;
    const ok = await this.ui.run(async () => { for (const t of r.data!) { const bid = t.dest && t.dest !== 'me' ? t.dest : null;
      await this.api.createTask({ building_id: bid, title: t.title.trim(), category: t.category, priority: t.priority, due: addDays(today(), t.priority === 'Critical' ? 1 : t.priority === 'High' ? 3 : 14), visibility: 'Internal', description: null, internal_note: t.note || null, owner_id: bid ? null : this.session.me()!.id, source: `Raised from Outlook email from ${m.from}` }); } return true; });
    if (ok) { outlookMarkTasked(this.session.me()?.id ?? '', m.id); this.tasked.set(outlookTasked(this.session.me()?.id ?? '')); this.ui.fx('created', `${r.data.length} task${r.data.length === 1 ? '' : 's'} created`); }
  }
}
