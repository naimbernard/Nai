import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonToggle } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, RMC_PERMS } from '../../core/models';
import { fmtDate } from '../../shared/format';
import { Ui } from '../../shared/ui';

/** V19: the building's resident management company. Staff see who has an RMC account and what it can see; only the
 * CEO (or a master admin) adds accounts and changes the access. */
@Component({
  selector: 'app-rmc-settings',
  imports: [FormsModule, IonButton, IonCheckbox, IonInput, IonToggle],
  template: `
  @if (s(); as x) {
    <div class="card-pad">
      <div class="row-head"><h2>Resident management company (RMC)</h2>@if (x.can_edit) { <ion-button size="small" fill="outline" (click)="adding.set(!adding())">{{ adding() ? 'Cancel' : 'Add RMC account' }}</ion-button> }</div>
      <p class="muted small">On request, the RMC can have its own account for {{ b().name }}: more than a leaseholder sees, limited to what you allow below. Never residents' personal details, individual balances, staff notes or bank details.@if (!x.can_edit) { Only the CEO can add RMC accounts or change their access. }</p>

      @if (adding()) {
        <div class="add">
          <ion-input fill="outline" label="Full name" labelPlacement="stacked" [(ngModel)]="f.full_name" maxlength="80" />
          <ion-input fill="outline" label="Email (their sign in)" labelPlacement="stacked" type="email" [(ngModel)]="f.email" maxlength="120" />
          <ion-input fill="outline" label="Position" labelPlacement="stacked" [(ngModel)]="f.position" maxlength="60" placeholder="Director, Company secretary, Chair" />
          <ion-button (click)="add()">Add and send invitation</ion-button>
        </div>
      }

      <h3>Accounts</h3>
      @for (m of x.members; track m.id) {
        <div class="mem" [class.off]="!m.active"><div><b>{{ m.name }}</b> <span class="muted small">{{ m.position }} · {{ m.email }} · added {{ fmtDate(m.added_at?.slice(0, 10)) }}</span>@if (!m.active) { <span class="pill">Switched off</span> }</div>
          @if (x.can_edit) { <ion-button size="small" fill="clear" (click)="active(m)">{{ m.active ? 'Switch off' : 'Switch on' }}</ion-button> }</div>
      } @empty { <p class="muted small">No RMC accounts yet.</p> }

      <h3>What the RMC can see and do</h3>
      @if (x.can_edit) { <ion-input fill="outline" label="Company name" labelPlacement="stacked" [(ngModel)]="company" maxlength="120" placeholder="e.g. Saffron Square RMC Ltd" /> }
      @else if (x.company) { <p><b>{{ x.company }}</b></p> }
      <div class="perms">
        @for (p of perms; track p.key) {
          <label class="perm" [class.dis]="p.key === 'works_comment' && !draft['works']">
            <ion-toggle [(ngModel)]="draft[p.key]" [disabled]="!x.can_edit || (p.key === 'works_comment' && !draft['works'])" />
            <span><b>{{ p.label }}</b><span class="muted small">{{ p.hint }}</span></span>
          </label>
        }
      </div>
      @if (x.can_edit) { <div class="actions"><ion-button (click)="save()">Save access</ion-button><span class="muted small">The RMC is told when their access changes.</span></div> }
    </div>
  }`,
  styles: [`
    h3 { font-size: 15px; margin: 16px 0 6px; }
    .add { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; align-items: end; margin: 10px 0; border: 1px dashed var(--accent); border-radius: 10px; padding: 12px; }
    .mem { display: flex; justify-content: space-between; align-items: center; gap: 8px; border-top: 1px solid var(--line); padding: 8px 0; } .mem.off { opacity: .6; } .mem .pill { margin-left: 6px; }
    .perms { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 6px 16px; margin-top: 8px; }
    .perm { display: flex; gap: 10px; align-items: flex-start; padding: 8px 0; border-top: 1px solid var(--line); } .perm > span { display: flex; flex-direction: column; gap: 2px; } .perm.dis { opacity: .55; }
    ion-input { margin-bottom: 8px; }
  `],
})
export class RmcSettingsComponent {
  private api = inject(DataApi); private ui = inject(Ui);
  readonly b = input.required<Building>();
  readonly s = signal<any>(null); readonly adding = signal(false);
  readonly perms = RMC_PERMS; fmtDate = fmtDate;
  draft: Record<string, boolean> = {}; company = '';
  f = { full_name: '', email: '', position: 'Director' };
  constructor() { effect(() => { this.b(); this.load(); }); }
  async load() {
    const s = await this.api.rmcSettings(this.b().id).catch(() => null);
    this.s.set(s); if (s) { this.draft = { ...s.perms }; this.company = s.company ?? ''; }
  }
  async save() {
    const on = this.perms.filter(p => this.draft[p.key]).map(p => p.label), off = this.perms.filter(p => !this.draft[p.key]).map(p => p.label);
    if (!await this.ui.sure('Save RMC access?', [['Building', this.b().name], ['Company', this.company.trim() || 'Not named'], ['Can see and do', on.join(', ') || 'Nothing'], ['Cannot', off.join(', ') || 'Everything allowed'], ['Always hidden', "Residents' personal details, individual balances, staff notes, bank details"]], 'Yes, save')) return;
    if (await this.ui.run(() => this.api.rmcSetAccess(this.b().id, this.company, this.draft).then(() => true), 'RMC access saved')) await this.load();
  }
  async add() {
    const f = this.f; const short = f.full_name.trim().split(/\s+/)[0] ?? '';
    if (!await this.ui.sure('Add this RMC account?', [['Name', f.full_name.trim()], ['Position', f.position.trim() || 'Director'], ['Sign in', f.email.trim()], ['Building', this.b().name], ['Then', 'They get an invitation by email and see only what the RMC access below allows.']], 'Yes, add')) return;
    if (await this.ui.run(() => this.api.rmcAdd(this.b().id, { full_name: f.full_name.trim(), short_name: short, email: f.email.trim(), position: f.position.trim() || 'Director' }).then(() => true), 'RMC account added')) {
      this.f = { full_name: '', email: '', position: 'Director' }; this.adding.set(false); await this.load();
    }
  }
  async active(m: any) {
    if (!await this.ui.sure(`${m.active ? 'Switch off' : 'Switch on'} ${m.name}'s RMC account?`, [['Then', m.active ? 'They can no longer see anything for this building. You can switch them back on.' : 'They see the building again, as the access allows.']], 'Yes')) return;
    if (await this.ui.run(() => this.api.rmcActive(m.id, !m.active).then(() => true), m.active ? 'Account switched off' : 'Account switched on')) await this.load();
  }
}
