import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../core/api';
import { Task, Unit } from '../core/models';
import { Session } from '../core/session';
import { when } from './format';
import { Ui } from './ui';

interface FlatRow { unit_id: string; unit: string; can_comment: boolean; people: string | null; comments: number; last_resident: string | null; }
interface Msg { id: string; body: string; at: string; mine: boolean; staff: boolean; who: string; }

/** V18.1: flats a work directly involves. Staff link flats and choose whether they can comment; each flat has its own
 * private thread with the team. Residents of a linked flat follow the work and use their thread. */
@Component({
  selector: 'app-work-flats',
  imports: [NgTemplateOutlet, FormsModule, IonButton, IonCheckbox, IonSelect, IonSelectOption, IonTextarea],
  template: `
  @if (staff()) {
    <section class="wf">
      <h3>Flats involved <span class="muted small">private to each flat</span></h3>
      <p class="muted small">Link the flats this work directly affects. Their residents follow it, even if it is staff only, and can comment if you allow it. Each flat sees only its own conversation and never internal notes or costs.</p>
      @for (f of flats(); track f.unit_id) {
        <div class="fl">
          <div class="fh">
            <div><b>Flat {{ f.unit }}</b> <span class="muted small">{{ f.people || 'No resident account' }}</span>@if (f.comments) { <span class="pill">{{ f.comments }} comment{{ f.comments === 1 ? '' : 's' }}</span> }</div>
            <div class="fa">
              <ion-checkbox [checked]="f.can_comment" (ionChange)="setComment(f, $event.detail.checked)" labelPlacement="end">Can comment</ion-checkbox>
              <ion-button size="small" fill="clear" (click)="toggle(f.unit_id)">{{ open() === f.unit_id ? 'Hide' : 'Conversation' }}</ion-button>
              <ion-button size="small" fill="clear" color="danger" (click)="unlink(f)">Remove</ion-button>
            </div>
          </div>
          @if (open() === f.unit_id) { <ng-container *ngTemplateOutlet="thread" /> }
        </div>
      } @empty { <p class="small muted">No flats linked.</p> }
      @if (canEdit()) {
        <div class="add">
          <ion-select fill="outline" label="Add a flat" labelPlacement="stacked" interface="popover" [(ngModel)]="pick">@for (u of free(); track u.id) { <ion-select-option [value]="u.id">Flat {{ u.unit }}{{ u.leaseholder ? ' · ' + u.leaseholder : '' }}</ion-select-option> }</ion-select>
          <ion-checkbox [(ngModel)]="pickComment" labelPlacement="end">Let them comment</ion-checkbox>
          <ion-button size="small" (click)="link()" [disabled]="!pick">Link flat</ion-button>
        </div>
      }
    </section>
  } @else if (t().my_flat) {
    <section class="wf">
      <h3>Your conversation with the team</h3>
      <p class="muted small">This work involves your flat. Only you and the team see this conversation.</p>
      <ng-container *ngTemplateOutlet="thread" />
    </section>
  }

  <ng-template #thread>
    <div class="msgs">
      @for (m of msgs(); track m.id) { <div class="m" [class.st]="m.staff" [class.me]="m.mine"><div class="b">{{ m.body }}</div><div class="w">{{ m.who }} · {{ when(m.at) }}</div></div> }
      @empty { <p class="small muted">No comments yet.</p> }
    </div>
    @if (canWrite()) {
      <ion-textarea fill="outline" [label]="staff() ? 'Reply to this flat' : 'Add a comment'" labelPlacement="stacked" [(ngModel)]="draft" [autoGrow]="true" maxlength="1000" [placeholder]="staff() ? 'The residents of this flat see this' : 'For example, it is getting worse, or when you are home for access'" />
      <div class="actions"><ion-button size="small" (click)="send()" [disabled]="!draft.trim()">{{ staff() ? 'Send reply' : 'Send comment' }}</ion-button></div>
    } @else if (!staff()) { <p class="small muted">{{ t().stage >= 4 ? 'This work is complete, so comments are closed.' : 'Comments are not open on this work. Contact the team if you need to.' }}</p> }
  </ng-template>`,
  styles: [`
    .wf { margin: 14px 0 6px; } h3 { margin: 0 0 4px; font-size: 15px; font-weight: 700; } .muted { color: var(--muted); }
    .fl { border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; margin: 8px 0; }
    .fh { display: flex; justify-content: space-between; gap: 8px; align-items: center; flex-wrap: wrap; } .fh .pill { margin-left: 6px; } .fa { display: flex; align-items: center; gap: 4px; }
    .add { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; margin-top: 8px; }
    @media (max-width: 600px) { .add { grid-template-columns: 1fr; } }
    .msgs { display: flex; flex-direction: column; gap: 8px; margin: 10px 0; }
    .m { max-width: 85%; align-self: flex-start; } .m .b { background: var(--surface-2, rgba(127,127,127,.1)); padding: 8px 12px; border-radius: 12px 12px 12px 4px; white-space: pre-wrap; }
    .m.me { align-self: flex-end; } .m.me .b { background: color-mix(in srgb, var(--accent) 18%, transparent); border-radius: 12px 12px 4px 12px; }
    .m .w { font-size: 11px; color: var(--muted); margin-top: 2px; padding: 0 4px; } .m.me .w { text-align: right; }
  `],
})
export class WorkFlatsComponent {
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly task = input.required<Task>();
  readonly t = computed(() => this.task() as Task & { my_flat?: boolean; can_comment?: boolean });
  readonly staff = this.session.staff;
  readonly flats = signal<FlatRow[]>([]); readonly units = signal<(Unit & { leaseholder?: string })[]>([]); readonly msgs = signal<Msg[]>([]); readonly open = signal<string | null>(null);
  readonly when = when;
  pick: string | null = null; pickComment = true; draft = '';
  readonly canEdit = computed(() => this.staff() && this.t().stage < 4);
  readonly free = computed(() => { const on = new Set(this.flats().map(f => f.unit_id)); return this.units().filter(u => !on.has(u.id)); });
  readonly canWrite = computed(() => this.staff() ? !!this.open() : !!this.t().can_comment && this.t().stage < 4);
  constructor() { effect(() => { this.task(); this.load(); }); }
  private myUnit() { return this.session.me()?.unit_id ?? null; }
  async load() {
    const t = this.t(); if (!t.building_id) return;
    if (this.staff()) {
      const [f, u] = await Promise.all([this.api.workFlats(t.id).catch(() => []), this.units().length ? Promise.resolve(this.units()) : this.api.units(t.building_id).catch(() => [])]);
      this.flats.set(f); this.units.set((u as any[]).slice().sort((a, z) => String(a.unit).localeCompare(String(z.unit), undefined, { numeric: true })));
      if (this.open()) this.msgs.set(await this.api.workThread(t.id, this.open()!).catch(() => []));
    } else if (t.my_flat && this.myUnit()) this.msgs.set(await this.api.workThread(t.id, this.myUnit()!).catch(() => []));
  }
  async toggle(u: string) { this.open.set(this.open() === u ? null : u); this.draft = ''; this.msgs.set(this.open() ? await this.api.workThread(this.t().id, u).catch(() => []) : []); }
  async link() {
    const u = this.units().find(x => x.id === this.pick); if (!u) return;
    if (!await this.ui.sure(`Link flat ${u.unit} to this work?`, [['Work', this.t().title], ['They see', 'Its title, stage, due date and the public description. Never internal notes, costs or files.'], ['Comments', this.pickComment ? 'Yes, in a private conversation with the team' : 'No, they can follow it only'], ['Then', 'The residents of the flat are told.']], 'Yes, link')) return;
    if (await this.ui.run(() => this.api.workFlatSet(this.t().id, u.id, true, this.pickComment).then(() => true), `Flat ${u.unit} linked`)) { this.pick = null; this.pickComment = true; await this.load(); }
  }
  async setComment(f: FlatRow, on: boolean) {
    if (on === f.can_comment) return;
    if (await this.ui.run(() => this.api.workFlatSet(this.t().id, f.unit_id, true, on).then(() => true), on ? 'Comments on' : 'Comments off')) await this.load();
  }
  async unlink(f: FlatRow) {
    if (!await this.ui.sure(`Remove flat ${f.unit} from this work?`, [['Then', 'They stop seeing this work (unless it is shared with all residents). The conversation is kept.']], 'Yes, remove')) return;
    if (await this.ui.run(() => this.api.workFlatSet(this.t().id, f.unit_id, false, false).then(() => true), 'Flat removed')) { if (this.open() === f.unit_id) this.open.set(null); await this.load(); }
  }
  async send() {
    const u = this.staff() ? this.open() : this.myUnit(); if (!u || !this.draft.trim()) return;
    const body = this.draft.trim();
    if (await this.ui.run(() => this.api.workComment(this.t().id, u, body).then(() => true), this.staff() ? 'Reply sent' : 'Comment sent')) { this.draft = ''; this.msgs.set(await this.api.workThread(this.t().id, u).catch(() => [])); if (this.staff()) await this.load(); }
  }
}
