import { concerns, serial } from '../../shared/fresh';
import { Component, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Poll } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, today, when } from '../../shared/format';
import { Ui } from '../../shared/ui';

const plus = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

/** V18: polls on a building's notice board. Staff ask; residents vote and see the results once they have voted. */
@Component({
  selector: 'app-polls',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Polls</h2>@if (staff()) { <ion-button size="small" [fill]="f() ? 'clear' : 'solid'" (click)="toggle()">{{ f() ? 'Cancel' : 'Add a poll' }}</ion-button> }</div>
    <p class="muted small">@if (staff()) { Ask the residents of {{ b().name }} a question. They are told straight away and vote from their account. } @else { Have your say on decisions for {{ b().name }}. You can change your vote until the poll closes. }</p>

    @if (f(); as d) {
      <div class="pform">
        <ion-input fill="outline" label="Question" labelPlacement="stacked" [(ngModel)]="d.question" maxlength="200" placeholder="e.g. Which colour should the lobby be?" />
        <ion-textarea fill="outline" label="More detail (optional)" labelPlacement="stacked" [(ngModel)]="d.details" [autoGrow]="true" maxlength="1000" />
        <div class="answers">
          @for (o of d.options; track $index; let i = $index) {
            <div class="ans"><ion-input fill="outline" [label]="'Answer ' + (i + 1)" labelPlacement="stacked" [(ngModel)]="d.options[i]" maxlength="80" />@if (d.options.length > 2) { <ion-button fill="clear" size="small" (click)="d.options.splice(i, 1)">Remove</ion-button> }</div>
          }
          @if (d.options.length < 6) { <ion-button size="small" fill="outline" (click)="d.options.push('')">Add an answer</ion-button> }
        </div>
        <div class="grid2">
          <p class="small who"><b>Who can vote:</b> leaseholders only, one vote each. Tenants do not see polls.</p>
          <ion-input fill="outline" label="Closes on" labelPlacement="stacked" type="date" [min]="today" [(ngModel)]="d.closes_on" />
        </div>
        <div class="actions"><ion-button (click)="create()">Post poll</ion-button></div>
      </div>
    }

    @for (p of list(); track p.id) {
      <div class="poll" [attr.data-spot]="p.id" [class.closed]="!p.open">
        <div class="top"><b>{{ p.question }}</b><span [class]="'pill ' + (p.open ? 'info' : 'muted')">{{ p.open ? 'Open' : 'Closed' }}</span></div>
        @if (p.details) { <p class="small">{{ p.details }}</p> }
        <p class="small muted">Leaseholders only · {{ p.open ? 'closes ' + fmtDate(p.closes_on) : 'closed' }}{{ p.by ? ' · asked by ' + p.by : '' }}</p>

        @if (!staff() && p.open && (p.mine === null || changing()[p.id])) {
          <div class="vote">
            @for (o of p.options; track $index; let i = $index) { <button class="opt" [class.sel]="p.mine === i" (click)="vote(p, i)">{{ o }}</button> }
          </div>
          @if (p.mine === null) { <p class="small muted">Results show once you have voted.</p> }
        } @else if (p.counts) {
          <div class="res">
            @for (o of p.options; track $index; let i = $index) {
              <div class="bar" [class.me]="p.mine === i" [class.win]="isTop(p, i)">
                <div class="lab"><span>{{ o }}@if (p.mine === i) { <em> · your vote</em> }</span><b>{{ pc(p, i) }}% <span class="muted">({{ p.counts[i] }})</span></b></div>
                <div class="track"><span [style.width.%]="pc(p, i)"></span></div>
              </div>
            }
          </div>
          <p class="small muted">{{ p.votes }} vote{{ p.votes === 1 ? '' : 's' }}@if (staff() && p.eligible) { · turnout {{ turnout(p) }}% of {{ p.eligible }} residents who can vote }</p>
          @if (!staff() && p.open) { <ion-button size="small" fill="clear" (click)="change(p.id)">Change my vote</ion-button> }
        }
        @if (staff() && p.open) { <div class="actions"><ion-button size="small" fill="clear" (click)="close(p)">Close poll now</ion-button></div> }
      </div>
    } @empty { <p class="muted small">{{ staff() ? 'No polls yet. Add one to ask residents a question.' : 'No polls at the moment.' }}</p> }
  </div>`,
  styles: [`
    .who { align-self: center; margin: 0; }
    .pform { border: 1px solid var(--line); border-radius: 12px; padding: 14px; margin: 10px 0 14px; } .pform ion-input, .pform ion-textarea { margin-bottom: 10px; }
    .answers { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; } .ans { display: flex; align-items: center; gap: 6px; } .ans ion-input { flex: 1; margin: 0; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
    .poll { border-top: 1px solid var(--line); padding: 14px 0; } .poll.closed { opacity: .85; } .top { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; } .poll p { margin: 4px 0; }
    .vote { display: flex; flex-direction: column; gap: 8px; margin: 10px 0 4px; }
    .opt { text-align: left; border: 1.5px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 10px; padding: 12px 14px; font: 15px var(--body); cursor: pointer; min-height: 46px; transition: border-color .15s, background .15s; }
    .opt:hover { border-color: var(--accent); } .opt.sel { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); font-weight: 600; }
    .res { display: flex; flex-direction: column; gap: 10px; margin: 10px 0 6px; } .lab { display: flex; justify-content: space-between; gap: 10px; font-size: 14px; margin-bottom: 4px; } .lab em { color: var(--accent); font-style: normal; font-weight: 600; }
    .track { height: 10px; border-radius: 999px; background: var(--line); overflow: hidden; } .track span { display: block; height: 100%; background: color-mix(in srgb, var(--accent) 55%, var(--line)); border-radius: 999px; transition: width .5s; }
    .bar.win .track span, .bar.me .track span { background: var(--accent); }
  `],
})
export class PollsComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly b = input.required<Building>();
  readonly staff = this.session.staff;
  readonly list = signal<Poll[]>([]); readonly f = signal<{ question: string; details: string; options: string[]; audience: string; closes_on: string } | null>(null);
  readonly changing = signal<Record<string, boolean>>({});
  readonly today = today(); fmtDate = fmtDate; when = when;
  private off = this.api.onChange(t => { if (['polls', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { this.list.set(await this.api.polls(this.b().id).catch(() => [])); }
  pc(p: Poll, i: number) { const t = (p.counts ?? []).reduce((a, n) => a + n, 0); return t ? Math.round((p.counts![i] / t) * 100) : 0; }
  isTop(p: Poll, i: number) { const c = p.counts ?? []; const m = Math.max(...c); return m > 0 && c[i] === m; }
  turnout(p: Poll) { return p.eligible ? Math.min(100, Math.round((p.votes / p.eligible) * 100)) : 0; }
  change(id: string) { this.changing.set({ ...this.changing(), [id]: true }); }
  toggle() { this.f.set(this.f() ? null : { question: '', details: '', options: ['', ''], audience: 'Leaseholders', closes_on: plus(14) }); }
  async create() {
    const d = this.f()!; const opts = d.options.map(x => x.trim()).filter(Boolean);
    if (!await this.ui.sure('Post this poll?', [['Question', d.question.trim()], ['Answers', opts.join(', ')], ['Who can vote', 'Leaseholders only (tenants do not see polls)'], ['Closes', fmtDate(d.closes_on)], ['What happens', 'Every leaseholder is told and sees it on the notice board.']], 'Yes, post')) return;
    if (await this.ui.run(() => this.api.pollCreate(this.b().id, { ...d, options: opts }).then(() => true), 'Poll posted')) { this.f.set(null); await this.load(); }
  }
  async vote(p: Poll, i: number) {
    const was = p.mine;
    if (await this.ui.run(() => this.api.pollVote(p.id, i).then(() => true), was === null ? 'Vote counted' : 'Vote changed')) { this.changing.set({ ...this.changing(), [p.id]: false }); await this.load(); }
  }
  async close(p: Poll) {
    if (!await this.ui.sure('Close this poll now?', [['Question', p.question], ['Votes so far', String(p.votes)], ['What happens', 'No more votes. Everyone who voted is told the results are ready.']], 'Yes, close')) return;
    if (await this.ui.run(() => this.api.pollClose(p.id).then(() => true), 'Poll closed')) await this.load();
  }
}
