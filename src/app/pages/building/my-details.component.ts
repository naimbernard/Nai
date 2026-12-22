import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { DETAIL_LABEL } from '../../core/models';
import { fmtDate } from '../../shared/format';
import { Ui } from '../../shared/ui';

/** V20: a resident sees the details JFM holds for them and asks for changes, which the building team checks. */
@Component({
  selector: 'app-my-details',
  imports: [FormsModule, IonButton, IonInput, IonTextarea],
  template: `
  @if (d(); as D) {
    <section class="card">
      <div class="row-head"><div><h2>My details</h2><p class="small muted">{{ D.name }} · Flat {{ D.unit }}, {{ D.building }}{{ D.unit_code ? ' · account ' + D.unit_code : '' }}</p></div>
        @if (!edit()) { <div class="actions" style="margin:0"><ion-button size="small" (click)="start()">Change my details</ion-button>@if (!D.pending) { <ion-button size="small" fill="outline" (click)="confirm()">They are right</ion-button> }</div> }</div>
      <p class="small muted">Your building team uses these to reach you, and in an emergency. {{ D.confirmed ? 'You last confirmed them on ' + fd(D.confirmed) + '.' : 'Please check them.' }}</p>
      @if (D.pending) {
        <div class="pend"><b>Waiting for your building team to check your changes</b> (sent {{ fd(D.pending.created_at.slice(0, 10)) }}):
          <ul>@for (c of entries(D.pending.changes); track c[0]) { <li>{{ lab(c[0]) }}: <b>{{ show(c[0], c[1]) }}</b></li> }</ul></div>
      }
      @if (!edit()) {
        <dl>@for (f of fields(); track f) { <dt>{{ lab(f) }}</dt><dd>{{ show(f, D.details[f]) || 'Not given' }}</dd> }</dl>
      } @else {
        <div class="form">
          @for (f of fields(); track f) {
            @if (f === 'help') {
              <div class="peep"><span>PEEP required <small class="muted">(a Personal Emergency Evacuation Plan, if you would need help to leave in a fire)</small></span>
                <div class="seg"><button [class.on]="draft['help'] === 'yes'" (click)="draft['help'] = 'yes'">Yes</button><button [class.on]="draft['help'] === 'no'" (click)="draft['help'] = 'no'">No</button></div></div>
            } @else if (f === 'help_note' || f.endsWith('_addr')) {
              @if (f !== 'help_note' || draft['help'] === 'yes') { <ion-textarea fill="outline" [label]="lab(f)" labelPlacement="stacked" [autoGrow]="true" [(ngModel)]="draft[f]" maxlength="300" [placeholder]="f === 'help_note' ? 'e.g. Uses a wheelchair, needs help on the stairs' : ''" /> }
            } @else {
              <ion-input fill="outline" [label]="lab(f)" labelPlacement="stacked" [type]="f === 'occ' ? 'number' : f.endsWith('email') ? 'email' : f.endsWith('phone') ? 'tel' : 'text'" [(ngModel)]="draft[f]" maxlength="300" />
            }
          }
          <ion-input fill="outline" label="Note for your building team (optional)" labelPlacement="stacked" [(ngModel)]="note" maxlength="300" />
        </div>
        <div class="actions"><ion-button (click)="send()">Send for checking</ion-button><ion-button fill="clear" (click)="edit.set(false)">Cancel</ion-button></div>
        <p class="small muted">Nothing changes until your building team approves it. You will be told either way.</p>
      }
    </section>
    @if (D.history.length) {
      <section class="card"><h3>Your requests</h3>
        @for (h of D.history; track h.id) { <div class="hrow"><span [class]="'pill ' + tone(h.status)">{{ h.status }}</span> <span class="small">{{ fd(h.created_at.slice(0, 10)) }}: {{ names(h.changes) }}</span>@if (h.reason && h.status === 'Rejected') { <div class="small muted">Reason: {{ h.reason }}</div> }</div> }
      </section>
    }
  } @else { <section class="card muted">{{ err() || 'Loading your details…' }}</section> }`,
  styles: [`
    :host { display: block; max-width: 820px; } .card { background: var(--surface, #fff); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; margin-bottom: 12px; }
    h2 { margin: 0; font-size: 18px; } h3 { font-size: 15px; margin: 0 0 8px; }
    dl { display: grid; grid-template-columns: minmax(160px, auto) 1fr; gap: 8px 14px; margin: 10px 0 0; } dt { color: var(--muted); font-size: 13.5px; } dd { margin: 0; font-weight: 600; }
    .form { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px 12px; margin-top: 10px; }
    .peep { grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; }
    .seg { display: flex; gap: 6px; } .seg button { border: 1.5px solid var(--line); background: transparent; color: inherit; border-radius: 99px; padding: 8px 18px; font: 600 14px var(--body); cursor: pointer; min-height: 40px; } .seg button.on { background: var(--charcoal, #3A3E42); color: #fff; border-color: transparent; }
    .pend { background: #fdf0d9; color: #5e3b00; border-radius: 12px; padding: 10px 14px; margin: 10px 0; font-size: 14px; } .pend ul { margin: 6px 0 0 18px; padding: 0; }
    .hrow { padding: 6px 0; border-bottom: 1px solid var(--line); } .hrow:last-child { border: 0; }
    @media (max-width: 600px) { dl { grid-template-columns: 1fr; gap: 2px; } dd { margin-bottom: 8px; } }
  `],
})
export class MyDetailsComponent {
  private api = inject(DataApi); private ui = inject(Ui);
  readonly d = signal<any>(null); readonly err = signal(''); readonly edit = signal(false);
  draft: Record<string, any> = {}; note = '';
  constructor() { this.load(); }
  async load() { try { this.d.set(await this.api.myDetails()); } catch (e: any) { this.err.set(e?.message ?? 'Your details could not be loaded.'); } }
  fields() { return this.d()?.kind === 'leaseholder' ? ['lh_phone', 'lh_email', 'lh_addr', 'occ', 'help', 'help_note', 'ec_name', 'ec_rel', 'ec_phone'] : ['t_phone', 't_email', 'occ', 'help', 'help_note', 'ec_name', 'ec_rel', 'ec_phone']; }
  lab(f: string) { return DETAIL_LABEL[f] ?? f; }
  show(f: string, v: any) { return v == null || v === '' ? '' : f === 'help' ? (v === 'yes' ? 'Yes' : 'No') : String(v); }
  entries(o: Record<string, any>) { return Object.entries(o ?? {}); }
  names(o: Record<string, any>) { return Object.keys(o ?? {}).map(k => this.lab(k)).join(', '); }
  tone(s: string) { return s === 'Approved' ? 'success' : s === 'Rejected' ? 'danger' : s === 'Pending' ? 'warning' : ''; }
  fd(d: string) { return fmtDate(d); }
  start() { const D = this.d(); this.draft = { ...(D.details ?? {}), ...(D.pending?.changes ?? {}) }; if (!this.draft['help']) this.draft['help'] = 'no'; this.note = ''; this.edit.set(true); }
  async send() {
    const D = this.d(), ch: Record<string, any> = {};
    for (const f of this.fields()) { const v = this.draft[f] == null ? '' : String(this.draft[f]).trim(); if (v !== String(D.details?.[f] ?? '')) ch[f] = f === 'occ' ? v : v; }
    if (this.draft['help'] !== 'yes' && D.details?.help_note) ch['help_note'] = '';
    if (!Object.keys(ch).length) return this.ui.say('Nothing has changed.');
    if (!await this.ui.sure('Send these changes for checking?', Object.entries(ch).map(([k, v]) => [this.lab(k), `${this.show(k, D.details?.[k]) || 'Not given'} → ${this.show(k, v) || 'Removed'}`]), 'Yes, send')) return;
    if (await this.ui.run(() => this.api.detailRequest(ch, this.note).then(() => true), 'Sent. Your building team will check it.')) { this.edit.set(false); this.load(); }
  }
  async confirm() { if (await this.ui.run(() => this.api.detailConfirm().then(() => true), 'Thank you, your details are confirmed.')) this.load(); }
}
