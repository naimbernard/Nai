import { LetterFilesComponent } from './letter-files.component';
import { CO } from './company';
import { concerns, serial } from './fresh';
import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSearchbar, IonSelect, IonSelectOption, IonTextarea, ModalController } from '@ionic/angular';
import { ComposeBus, EMAIL_TPL, fillTpl, groupPick } from './compose';
import { DataApi } from '../core/api';
import { Building, Email, MONEY, Rcpt, Unit } from '../core/models';
import { Session } from '../core/session';
import { addDays } from './dates';
import { DraftTasksComponent } from './draft-tasks.component';
import { today, when } from './format';
import { Pick, RecipientsComponent } from './recipients.component';
import { DraftTask } from './survey';
import { Ui } from './ui';
import { Period } from './period';
import { PeriodComponent } from './period.component';

/** An inbox: a building's own inbox (building set) or the signed in person's own (building null). Same layout either way. */
import { raiseOrder } from './raise-order.component';
@Component({
  selector: 'app-inbox',
  imports: [LetterFilesComponent, FormsModule, IonButton, IonInput, IonTextarea, IonSearchbar, IonSelect, IonSelectOption, RecipientsComponent, PeriodComponent],
  template: `
  <div class="card-pad">
    <div class="row-head"><div><h2>{{ b() ? b()!.name + ' inbox' : 'My inbox' }}</h2><span class="small muted">{{ b()?.inbox_email ?? 'Your own messages. Only you see these.' }}</span></div>
      <div class="actions" style="margin:0">@if (unread()) { <span class="pill">{{ unread() }} unread</span> }<ion-button size="small" (click)="compose()">New email</ion-button></div></div>
    @if (draft(); as d) {
      <div class="card-pad">
        @if (b()) { <ion-select label="Template" labelPlacement="stacked" interface="popover" [value]="tpl()" (ionChange)="useTpl($event.detail.value)">@for (t of tpls; track t) { <ion-select-option [value]="t">{{ t }}</ion-select-option> }</ion-select> }
        <app-recipients [buildings]="scope()" [(picked)]="to" />
        <ion-input label="Subject" labelPlacement="stacked" [(ngModel)]="d.subject" maxlength="200" />
        <ion-textarea label="Message" labelPlacement="stacked" fill="outline" rows="7" [(ngModel)]="d.body" />
        @if (blocked()) { <p class="warn">Tenants are on this email and it mentions money. Remove the tenants or the money details.</p> }
        <div class="actions"><ion-button (click)="send()" [disabled]="blocked()">Send</ion-button><ion-button fill="clear" (click)="draft.set(null)">Cancel</ion-button>
          @if (!api.demo) { <span class="small muted">Sends through the email service when it is connected; until then it waits as Queued.</span> }</div>
      </div>
    }
    <div class="per-row"><app-period /></div>
    <ion-searchbar placeholder="Search emails" [value]="q()" (ionInput)="q.set($any($event.target).value || '')" />
    <div class="split">
      <div class="list">
        @for (e of shown(); track e.id) {
          <button class="em" [class.unread]="!e.read_at && e.dir === 'in'" [class.on]="sel()?.id === e.id" (click)="pick(e)">
            <b>{{ e.dir === 'out' ? 'To: ' + (e.to_text || 'recipients') : e.from_name }}</b><span>{{ e.subject }}</span><small>{{ when(e.created_at) }}@if (e.task_ids.length) { · {{ e.task_ids.length }} work{{ e.task_ids.length === 1 ? '' : 's' }} raised }@if (e.status === 'Queued') { · queued }</small>
          </button>
        } @empty { <p class="muted small">No emails.</p> }
      </div>
      @if (sel(); as e) {
        <div class="read">
          <h3>{{ e.subject }}</h3>
          <p class="small muted">{{ e.dir === 'out' ? 'Sent to ' + e.to_text : 'From ' + e.from_name + (e.from_email ? ' <' + e.from_email + '>' : '') }} · {{ when(e.created_at) }}</p>
          <p class="wrap">{{ e.body }}</p>
          @if (e.files?.length) { <app-letter-files [files]="e.files" /> }
          <div class="actions">
            @if (e.dir === 'in') { <ion-button size="small" (click)="toTasks(e)">Create tasks from email</ion-button>@if (session.staff()) { <ion-button size="small" fill="outline" (click)="order(e)">Raise works order</ion-button> }<ion-button size="small" fill="outline" (click)="reply(e)">Reply</ion-button> }
          </div>
        </div>
      }
    </div>
  </div>`,
  styles: [`.split { display: grid; grid-template-columns: minmax(240px, 1fr) 2fr; gap: 12px; } @media (max-width: 760px) { .split { grid-template-columns: 1fr; } }
    .list { display: flex; flex-direction: column; gap: 4px; max-height: 70vh; overflow: auto; }
    .em { text-align: left; border: 0; background: none; border-radius: 10px; padding: 8px 10px; font: inherit; cursor: pointer; color: var(--ion-text-color); display: flex; flex-direction: column; gap: 2px; }
    .em span { font-size: 14px; } .em small { color: var(--ion-color-medium); } .em.unread { background: var(--accent-soft); } .em.unread span { font-weight: 700; } .em.on { outline: 2px solid var(--ion-color-primary); } .em:hover { background: var(--ion-color-light); }
    .read { border-left: 1px solid var(--ion-color-light-shade); padding-left: 12px; } h3 { margin: 4px 0; } .warn { background: var(--crit-bg); color: var(--crit); border-radius: 10px; padding: 8px 12px; }`],
})
export class InboxComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  readonly api = inject(DataApi);
  private ui = inject(Ui);
  private modal = inject(ModalController);
  /** Raise a works order straight from an email, with the email's building, sender and subject filled in. */
  async order(e: Email) {
    const b = this.b();
    await raiseOrder(this.modal, { buildingId: e.building_id ?? b?.id ?? null, scope: e.subject, contractorEmail: e.from_email, contractorName: e.from_name, emailId: e.building_id ? e.id : null,
      source: `From email: "${e.subject}" from ${e.from_name}${e.from_email ? ' (' + e.from_email + ')' : ''}` });
  }
  readonly session = inject(Session);
  /** The building, or null for my own inbox. */
  readonly b = input<Building | null>(null);
  readonly units = input<Unit[]>([]);
  /** Buildings whose owner and tenant lists can be added (for my own inbox: every building I manage). */
  readonly reach = input<{ b: Building; units: Unit[] }[]>([]);
  readonly when = when;
  readonly emails = signal<Email[]>([]); readonly q = signal(''); readonly sel = signal<Email | null>(null);
  readonly draft = signal<{ subject: string; body: string; reply_to: string | null } | null>(null);
  to: Pick[] = [];
  readonly scope = computed(() => this.b() ? [{ b: this.b()!, units: this.units() }] : this.reach());
  private period = inject(Period);
  readonly shown = computed(() => { const q = this.q().toLowerCase(); return this.emails().filter(e => (e.dir === 'in' && !e.read_at || this.period.in(e.created_at))).filter(e => !q || `${e.subject} ${e.body} ${e.from_name} ${e.to_text}`.toLowerCase().includes(q)); });
  readonly unread = computed(() => this.emails().filter(e => e.dir === 'in' && !e.read_at).length);
  blocked() { const d = this.draft(); return !!d && this.to.some(p => p.people.some(r => r.kind === 'tenant')) && MONEY.test(d.subject + ' ' + d.body); }
  private off = this.api.onChange(t => { if (t === 'emails' || t === 'all') this.load(); });
  readonly tpls = Object.keys(EMAIL_TPL); readonly tpl = signal('Blank');
  private bus = inject(ComposeBus);
  /** Fills the subject and message, and the To box where the template has a usual list (arrears, owners, residents). */
  useTpl(name: string, extra = '') {
    const t = EMAIL_TPL[name], b = this.b(); if (!t || !b) return; this.tpl.set(name);
    const d = this.draft() ?? { subject: '', body: '', reply_to: null };
    if (t.to) this.to = [groupPick(b, this.units(), t.to)];
    this.draft.set({ ...d, subject: fillTpl(t.subject, b, this.session.me()?.short_name ?? CO.short) + extra, body: fillTpl(t.body, b, this.session.me()?.full_name ?? CO.short) });
  }
  constructor() {
    effect(() => { this.b(); this.load(); });
    effect(() => { const r = this.bus.request(), b = this.b(); if (r && b && r.building_id === b.id && this.units().length) { this.bus.request.set(null); this.compose(); this.useTpl(r.template, r.subject ? ': ' + r.subject : ''); } });
  }
  ngOnDestroy() { this.off(); }
  async load() { this.emails.set(await this.api.emails(this.b()?.id ?? null)); const s = this.sel(); if (s) this.sel.set(this.emails().find(e => e.id === s.id) ?? null); }
  async pick(e: Email) { this.sel.set(e); if (!e.read_at && e.dir === 'in') { await this.api.markEmail(e.id, { read_at: new Date().toISOString() }).catch(() => undefined); this.load(); } }
  compose(pre?: { to?: Pick[]; subject?: string; body?: string; reply_to?: string }) { this.tpl.set('Blank'); this.to = pre?.to ?? []; this.draft.set({ subject: pre?.subject ?? '', body: pre?.body ?? '', reply_to: pre?.reply_to ?? null }); }
  reply(e: Email) {
    const who: Rcpt = { name: e.from_name ?? 'Sender', email: e.from_email, kind: 'other' };
    this.compose({ to: e.from_email || e.from_name ? [{ key: 'e:' + (e.from_email ?? e.from_name), label: e.from_name ?? e.from_email ?? '', people: [who], group: false }] : [], subject: /^re:/i.test(e.subject) ? e.subject : 'Re: ' + e.subject, body: `\n\n---\n${e.from_name} wrote:\n${e.body}`, reply_to: e.id });
  }
  async send() {
    const d = this.draft()!, people = this.to.flatMap(p => p.people);
    if (!people.length) return this.ui.say('Add who it goes to.', true); if (!d.subject.trim()) return this.ui.say('Add a subject.', true);
    const noEmail = people.filter(r => !r.email).length;
    if (!await this.ui.sure('Send this email?', [['To', `${people.length} ${people.length === 1 ? 'person' : 'people'}${noEmail ? `, ${noEmail} with no email address (they will not get it)` : ''}`], ['Subject', d.subject], ['From', this.b()?.inbox_email ?? this.session.label()]], 'Yes, send')) return;
    const to_text = this.to.map(p => p.label.replace(/ · \d+ people$/, '')).join(', ');
    if (await this.ui.run(() => this.api.sendEmail({ building_id: this.b()?.id ?? null, to_text, rcpts: people, subject: d.subject.trim(), body: d.body, reply_to: d.reply_to }), this.api.demo ? 'Sent' : 'Sending')) { this.draft.set(null); this.to = []; this.load(); }
  }
  async toTasks(e: Email) {
    const { tasks, notTasks, ai } = await this.api.draftTasks(e.subject, e.body, { from: e.from_name ?? undefined, buildings: this.b() ? [this.b()!] : this.reach().map(r => r.b) });
    const dests = this.b() ? [{ id: this.b()!.id, label: this.b()!.name + ' works' }] : [{ id: 'me', label: 'My tasks' }, ...this.reach().map(r => ({ id: r.b.id, label: r.b.name + ' works' }))];
    const m = await this.modal.create({ component: DraftTasksComponent, componentProps: { heading: 'Create task from email', subtitle: `${e.subject} · from ${e.from_name}`, message: `${tasks.length} work${tasks.length === 1 ? '' : 's'} found${ai ? ' by the drafting service' : ''}. Check each one, then confirm.`, drafts: tasks, notTasks, destinations: dests } });
    await m.present(); const r = await m.onDidDismiss<DraftTask[]>(); if (r.role !== 'confirm' || !r.data?.length) return;
    const ids: string[] = [];
    const ok = await this.ui.run(async () => {
      for (const t of r.data!) {
        const bid = t.dest && t.dest !== 'me' ? t.dest : null;
        const made = await this.api.createTask({ building_id: bid, title: t.title.trim(), category: t.category, priority: t.priority, due: addDays(today(), t.priority === 'Critical' ? 1 : t.priority === 'High' ? 3 : 14), visibility: 'Internal', description: null, internal_note: t.note || null, owner_id: bid ? null : this.session.me()!.id, source: `Raised from email from ${e.from_name}: ${e.subject}` });
        ids.push(made.id);
      }
      await this.api.markEmail(e.id, { task_ids: [...e.task_ids, ...ids] }); return true;
    });
    if (ok) {
      this.ui.say(`${ids.length} work${ids.length === 1 ? '' : 's'} created`); this.load();
      // A resident's report: tell them it is being handled (as on V9).
      if (e.dir === 'in' && e.sent_by && e.building_id) await this.api.notify(e.sent_by, `Your report "${e.subject}" is now being handled by ${this.session.me()?.short_name ?? CO.short}.`, null).catch(() => undefined);
    }
  }
}
