import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonTextarea } from '@ionic/angular';
import { DataApi } from '../core/api';
import { Task } from '../core/models';
import { Session } from '../core/session';
import { when } from './format';
import { Ui } from './ui';

/** V19: the RMC's conversation on a work, for staff. Shown only when the building has an RMC account. */
@Component({
  selector: 'app-rmc-thread',
  imports: [FormsModule, IonButton, IonTextarea],
  template: `
  @if (show()) {
    <section class="rt">
      <h3>Conversation with the RMC <span class="muted small">{{ company() || 'Resident management company' }}</span></h3>
      <div class="msgs">@for (m of msgs(); track m.id) { <div class="m" [class.me]="m.staff"><div class="b">{{ m.body }}</div><div class="w">{{ m.who }} · {{ when(m.at) }}</div></div> } @empty { <p class="small muted">No comments from the RMC on this work.</p> }</div>
      @if (task().stage < 4) {
        <ion-textarea fill="outline" label="Reply to the RMC" labelPlacement="stacked" [(ngModel)]="draft" [autoGrow]="true" maxlength="1000" placeholder="The RMC's directors see this" />
        <div class="actions"><ion-button size="small" (click)="send()" [disabled]="!draft.trim()">Send to the RMC</ion-button></div>
      }
    </section>
  }`,
  styles: [`.rt { margin: 14px 0 6px; } h3 { margin: 0 0 4px; font-size: 15px; } .muted { color: var(--muted); }
    .msgs { display: flex; flex-direction: column; gap: 8px; margin: 10px 0; } .m { max-width: 85%; align-self: flex-start; } .m .b { background: var(--surface-2, rgba(127,127,127,.1)); padding: 8px 12px; border-radius: 12px 12px 12px 4px; white-space: pre-wrap; }
    .m.me { align-self: flex-end; } .m.me .b { background: color-mix(in srgb, var(--accent) 18%, transparent); border-radius: 12px 12px 4px 12px; } .m .w { font-size: 11px; color: var(--muted); margin-top: 2px; } .m.me .w { text-align: right; }`],
})
export class RmcThreadComponent {
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly task = input.required<Task>();
  readonly show = signal(false); readonly msgs = signal<any[]>([]); readonly company = signal('');
  readonly when = when; draft = '';
  constructor() { effect(() => { this.task(); this.load(); }); }
  async load() {
    const t = this.task(); if (!this.session.staff() || !t.building_id) return;
    const s = await this.api.rmcSettings(t.building_id).catch(() => null);
    const m = await this.api.rmcThread(t.id).catch(() => []);
    this.show.set(!!s?.members?.some((x: any) => x.active) || m.length > 0); this.company.set(s?.company ?? ''); this.msgs.set(m);
  }
  async send() {
    const body = this.draft.trim(); if (!body) return;
    if (await this.ui.run(() => this.api.rmcComment(this.task().id, body).then(() => true), 'Sent to the RMC')) { this.draft = ''; await this.load(); }
  }
}
