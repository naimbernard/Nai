import { limitText } from '../../shared/company';
import { concerns, serial } from '../../shared/fresh';
import { TopComponent } from '../../shared/top.component';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonButtons, IonCheckbox, IonContent, IonHeader, IonInput, IonMenuButton, IonSearchbar, IonSegment, IonSegmentButton, IonLabel, IonSelect, IonSelectOption, IonTitle, IonToolbar } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Client, isStaff, POSITIONS, Profile, StaffLink, Task } from '../../core/models';
import { Session } from '../../core/session';
import { Ui } from '../../shared/ui';
import { TaOption, TypeaheadComponent } from '../../shared/typeahead.component';

/** Team: who leads and works on each building, every employee's load, add employees, hand over buildings. CEO and senior managers. */
@Component({
  selector: 'app-team',
  imports: [TopComponent, FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton, IonContent, IonSegment, IonSegmentButton, IonLabel, IonSearchbar, IonButton, IonInput, IonSelect, IonSelectOption, IonCheckbox, TypeaheadComponent],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="Team" sub="Who works on which building." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      @if (!top()) { <p>Only the CEO and senior managers manage the team.</p> } @else {
      <div class="actions sumrow">
        <span class="pill">{{ staff().length }} employees</span><span class="pill">{{ buildings().length }} buildings</span>
        @if (noLead().length) { <span class="pill danger">{{ noLead().length }} buildings with no lead</span> }
        @if (idle().length) { <span class="pill warning">{{ idle().length }} people with no buildings</span> }
      </div>
      <div class="row-head viewrow">
        <ion-segment [value]="view()" (ionChange)="view.set($any($event.detail.value))" style="max-width:360px"><ion-segment-button value="b"><ion-label>By building</ion-label></ion-segment-button><ion-segment-button value="p"><ion-label>By employee</ion-label></ion-segment-button></ion-segment>
        <ion-button size="small" (click)="adding.set(!adding())">{{ adding() ? 'Cancel' : 'Add employee' }}</ion-button>
      </div>
      @if (adding()) {
        <div class="card-pad">
          <div class="grid2">
            <ion-input label="Full name" labelPlacement="stacked" [(ngModel)]="nf.full_name" /><ion-input label="First name (shown to colleagues)" labelPlacement="stacked" [(ngModel)]="nf.short_name" />
            <ion-input label="Work email (their sign in)" labelPlacement="stacked" type="email" [(ngModel)]="nf.email" />
            <ion-select label="Position" labelPlacement="stacked" interface="popover" [(ngModel)]="nf.title">@for (p of positions; track p) { <ion-select-option [value]="p">{{ p }}</ion-select-option> }</ion-select>
          </div>
          <ion-checkbox labelPlacement="end" [(ngModel)]="nf.sees_all">Sees every building (otherwise only buildings they are put on)</ion-checkbox>
          <div class="actions"><ion-button (click)="add()">Add and send invitation</ion-button></div>
        </div>
      }
      <ion-searchbar placeholder="Filter buildings, clients or people" [value]="q()" (ionInput)="q.set($any($event.target).value || '')" />
      @if (view() === 'b') {
        @for (b of fb(); track b.id) {
          <div class="card-pad" [class.gap]="!b.lead_id">
            <div class="row-head"><div><b>{{ b.name }}</b><br><span class="small muted">{{ clientName(b.client_id) }} · {{ b.units_count }} units · {{ openIn(b.id) }} open works</span></div>
              <ion-select interface="popover" label="Lead" labelPlacement="start" [value]="b.lead_id" placeholder="No lead" (ionChange)="setLead(b, $event.detail.value)" style="max-width:260px">
                @for (p of kcms(); track p.id) { <ion-select-option [value]="p.id">{{ p.short_name }} ({{ p.title }})</ion-select-option> }
              </ion-select>
            </div>
            <div class="chips">
              @for (p of on(b.id); track p.id) { <span class="chip">{{ p.short_name }} · {{ p.title }}<button (click)="off(b, p)" [attr.aria-label]="'Take ' + p.short_name + ' off ' + b.name">×</button></span> }
              <app-typeahead placeholder="+ Add person" [options]="personOpts(b)" (chosen)="addTo(b, $event)" />
            </div>
          </div>
        }
      } @else {
        @for (p of fp(); track p.id) {
          <div class="card-pad" [class.gap]="!mine(p).length && !p.sees_all">
            <div class="row-head"><div><b>{{ p.full_name }}</b> · {{ p.title }}@if (p.away) { <span class="pill warning">Away</span> }@if (p.finance) { <span class="pill success">{{ p.finance === 'auditor' ? 'Auditor, view only' : 'Accountant' }}</span> }@if (p.sees_all) { <span class="pill">Sees every building</span> }<br>
              <span class="small muted">{{ mine(p).length }} buildings · {{ units(p) }} units · {{ openBy(p.id) }} open works{{ openBy(p.id) >= 5 ? ' · busy' : '' }}</span></div>
              <div class="actions" style="margin:0">
                <ion-select interface="popover" placeholder="Position" [value]="p.title" (ionChange)="setTitle(p, $event.detail.value)" aria-label="Position" style="max-width:200px">@for (x of positions; track x) { <ion-select-option [value]="x">{{ x }}</ion-select-option> }</ion-select>
                <ion-button size="small" fill="outline" (click)="toggleAway(p)">{{ p.away ? 'Back from leave' : 'Mark away' }}</ion-button>
                @if (ceo() && (p.role === 'kcm' || p.role === 'staff')) { <ion-select interface="popover" [value]="p.finance ?? 'none'" (ionChange)="setFinance(p, $event.detail.value)" aria-label="Accounts access" style="max-width:230px"><ion-select-option value="none">Normal access</ion-select-option><ion-select-option value="accountant">Accountant access</ion-select-option><ion-select-option value="auditor">Auditor, view only</ion-select-option></ion-select> }
              </div>
            </div>
            <div class="chips">
              @for (b of mine(p); track b.id) { <span class="chip">{{ b.name }}{{ b.lead_id === p.id ? ' (lead)' : '' }}</span> }
              <app-typeahead placeholder="+ Add building or client" [options]="placeOpts(p)" (chosen)="addBuildingOrClient(p, $event)" />
            </div>
            @if (mine(p).length) {
              <div class="actions"><ion-select interface="popover" placeholder="Hand all buildings to" [value]="null" (ionChange)="handOver(p, $event.detail.value)" aria-label="Hand all buildings to" style="max-width:260px">
                @for (x of staff(); track x.id) { @if (x.id !== p.id) { <ion-select-option [value]="x.id">{{ x.short_name }} ({{ x.title }})</ion-select-option> } }
              </ion-select></div>
            }
          </div>
        }
      }
      }
    </div>
  </ion-content>`,
  styles: [`.page { max-width: 1000px; margin: 0 auto; }
    .sumrow { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 4px 0 16px; } .sumrow .pill { margin: 0; }
    .viewrow { margin: 0 0 16px; } .viewrow ion-segment { flex: 1 1 280px; } ion-searchbar { padding: 0; margin: 0 0 16px; } .gap { border-color: var(--ion-color-warning); background: var(--warn-bg); }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 8px; } .chip { background: var(--ion-color-light); border-radius: 999px; padding: 4px 6px 4px 12px; font-size: 13px; display: inline-flex; align-items: center; gap: 4px; }
    .chip button { border: 0; background: none; font-size: 18px; cursor: pointer; color: var(--muted); min-width: 32px; min-height: 32px; margin: -6px -8px -6px 0; border-radius: 50%; } .chip button:hover, .chip button:focus-visible { background: var(--accent-soft); color: var(--ink); } .addp { max-width: 220px; font-size: 13px; }`],
})
export class TeamPage implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly top = computed(() => !!this.session.me() && ['admin', 'ceo', 'senior'].includes(this.session.me()!.role));
  readonly positions = POSITIONS;
  readonly people = signal<Profile[]>([]); readonly buildings = signal<Building[]>([]); readonly links = signal<StaffLink[]>([]); readonly clients = signal<Client[]>([]); readonly tasks = signal<Task[]>([]);
  readonly view = signal<'b' | 'p'>('b'); readonly q = signal(''); readonly adding = signal(false);
  nf = { full_name: '', short_name: '', email: '', title: 'Key Client Manager', sees_all: false };
  readonly staff = computed(() => this.people().filter(p => isStaff(p) && p.role !== 'admin' && p.active !== false));
  readonly kcms = computed(() => this.staff().filter(p => p.role === 'kcm' || p.title === 'Key Client Manager'));
  readonly noLead = computed(() => this.buildings().filter(b => !b.lead_id));
  readonly idle = computed(() => this.staff().filter(p => !p.sees_all && !['ceo', 'senior'].includes(p.role) && !this.mine(p).length));
  readonly fb = computed(() => { const q = this.q().toLowerCase(); return this.buildings().filter(b => !q || `${b.name} ${this.clientName(b.client_id)} ${this.on(b.id).map(p => p.full_name + ' ' + p.title).join(' ')} ${this.nameOf(b.lead_id)}`.toLowerCase().includes(q)); });
  readonly fp = computed(() => { const q = this.q().toLowerCase(); return this.staff().filter(p => !q || `${p.full_name} ${p.title} ${this.mine(p).map(b => b.name).join(' ')}`.toLowerCase().includes(q)); });
  private offChange?: () => void;
  async ngOnInit() { await this.load(); this.offChange = this.api.onChange(t => { if (['profiles', 'buildings', 'building_staff', 'clients', 'all'].includes(t)) this.load(); }); }
  ngOnDestroy() { this.offChange?.(); }
  async load() {
    const [p, b, l, c, t] = await Promise.all([this.api.people(), this.api.buildings(), this.api.staffLinks(), this.api.clients(), this.api.tasks({})]);
    this.people.set(p); this.buildings.set(b); this.links.set(l); this.clients.set(c); this.tasks.set(t);
  }
  nameOf(id: string | null) { return this.people().find(p => p.id === id)?.short_name ?? ''; }
  clientName(id: string | null) { return this.clients().find(c => c.id === id)?.name ?? 'No client'; }
  on(bid: string) { return this.links().filter(l => l.building_id === bid).map(l => this.people().find(p => p.id === l.profile_id)).filter((p): p is Profile => !!p); }
  notOn(b: Building) { const ids = new Set(this.links().filter(l => l.building_id === b.id).map(l => l.profile_id)); return this.staff().filter(p => !ids.has(p.id) && p.id !== b.lead_id && !p.sees_all && !['ceo', 'senior'].includes(p.role)); }
  mine(p: Profile) { return this.buildings().filter(b => b.lead_id === p.id || this.links().some(l => l.building_id === b.id && l.profile_id === p.id)); }
  units(p: Profile) { return this.mine(p).reduce((s, b) => s + b.units_count, 0); }
  /** Everyone who could join this building; people already on it, or who see every building, are shown greyed out. */
  personOpts(b: Building): TaOption[] {
    const free = new Set(this.notOn(b).map(p => p.id));
    return this.staff().map(p => ({ value: p.id, label: p.short_name, hint: p.title + (p.sees_all ? ', sees every building' : !free.has(p.id) ? ', already on it' : ''), disabled: !free.has(p.id) }));
  }
  placeOpts(p: Profile): TaOption[] {
    const mine = new Set(this.mine(p).map(b => b.id));
    return [...this.clients().map(c => ({ value: 'c:' + c.id, label: 'All of ' + c.name, hint: 'client' })), ...this.buildings().map(b => ({ value: 'b:' + b.id, label: b.name, hint: mine.has(b.id) ? 'already on it' : this.clientName(b.client_id), disabled: mine.has(b.id) }))];
  }
  openIn(bid: string) { return this.tasks().filter(t => t.building_id === bid && t.stage < 4).length; }
  openBy(pid: string) { return this.tasks().filter(t => t.owner_id === pid && t.stage < 4).length; }
  private async tell(pid: string | null | undefined, body: string) { if (pid && pid !== this.session.me()?.id) await this.api.notify(pid, body).catch(() => undefined); }

  async setLead(b: Building, id: string) {
    if ((id || null) === b.lead_id) return; const was = b.lead_id;
    if (await this.ui.run(() => this.api.updateBuilding(b.id, { lead_id: id || null }))) {
      await this.tell(id, `${this.session.label()} made you lead of ${b.name}`); await this.tell(was, `${this.session.label()} moved the lead of ${b.name} to ${this.nameOf(id)}`); this.load();
      this.ui.undo(`${this.nameOf(id) || 'Nobody'} now leads ${b.name}`, async () => { await this.api.updateBuilding(b.id, { lead_id: was }); await this.tell(was, `${this.session.label()} gave you back the lead of ${b.name}`); this.load(); }, `${this.nameOf(was) || 'Nobody'} leads ${b.name} again`);
    }
  }
  async addTo(b: Building, pid: string) {
    if (!pid) return;
    if (await this.ui.run(() => this.api.setStaff(b.id, pid, true).then(() => true))) {
      await this.tell(pid, `${this.session.label()} added you to ${b.name}`); this.load();
      this.ui.undo(`${this.nameOf(pid)} added to ${b.name}`, async () => { await this.api.setStaff(b.id, pid, false); this.load(); }, `${this.nameOf(pid)} taken off ${b.name} again`);
    }
  }
  /** Saves straight away; Undo for 6 seconds puts them back. */
  async off(b: Building, p: Profile) {
    if (await this.ui.run(() => this.api.setStaff(b.id, p.id, false).then(() => true))) {
      await this.tell(p.id, `${this.session.label()} took you off ${b.name}`); this.load();
      this.ui.undo(`${p.short_name} taken off ${b.name}`, async () => { await this.api.setStaff(b.id, p.id, true); await this.tell(p.id, `${this.session.label()} put you back on ${b.name}`); this.load(); }, `${p.short_name} is back on ${b.name}`);
    }
  }
  async addBuildingOrClient(p: Profile, v: string) {
    if (!v) return; const ids = v.startsWith('c:') ? this.buildings().filter(b => b.client_id === v.slice(2)).map(b => b.id) : [v.slice(2)];
    const todo = ids.filter(id => !this.mine(p).some(b => b.id === id)); if (!todo.length) return this.ui.say('Already on those buildings.');
    if (await this.ui.run(async () => { for (const id of todo) await this.api.setStaff(id, p.id, true); return true; })) {
      await this.tell(p.id, `${this.session.label()} added you to ${todo.length} building${todo.length === 1 ? '' : 's'}`); this.load();
      this.ui.undo(`${todo.length} building${todo.length === 1 ? '' : 's'} added for ${p.short_name}`, async () => { for (const id of todo) await this.api.setStaff(id, p.id, false); this.load(); }, `${todo.length === 1 ? 'Building' : 'Buildings'} taken off ${p.short_name} again`);
    }
  }
  async handOver(p: Profile, to: string) {
    if (!to) return; const L = this.mine(p), t = this.people().find(x => x.id === to)!;
    if (!await this.ui.sure(`Hand all of ${p.short_name}'s buildings to ${t.short_name}?`, [['Buildings', L.map(b => b.name).join(', ')], ['What happens', `${t.short_name} leads or joins each one, ${p.short_name} comes off them. Both are told.`]], 'Yes, hand over')) { this.load(); return; }
    const ok = await this.ui.run(async () => {
      for (const b of L) { if (b.lead_id === p.id) await this.api.updateBuilding(b.id, { lead_id: to }); else await this.api.setStaff(b.id, to, true); await this.api.setStaff(b.id, p.id, false); }
      return true;
    }, `${L.length} buildings handed to ${t.short_name}`);
    if (ok) { await this.tell(to, `${this.session.label()} handed you ${L.length} buildings from ${p.short_name}`); await this.tell(p.id, `${this.session.label()} handed your buildings to ${t.short_name}`); this.load(); }
  }
  readonly ceo = computed(() => ['ceo', 'admin'].includes(this.session.me()?.role ?? ''));
  async setFinance(p: Profile, v: string) {
    const kind = v === 'none' ? null : v as 'accountant' | 'auditor'; if ((p.finance ?? null) === kind) return;
    const what = kind === 'accountant' ? 'Journals, accruals, payment runs, approving credit notes and closing a year, on every building' : kind === 'auditor' ? `Reads and downloads the accounts of the buildings you put them on. Changes nothing, and sees no residents' details, emails or works` : 'Back to normal staff access';
    if (!await this.ui.sure(kind === 'accountant' ? 'Give accountant access?' : kind === 'auditor' ? 'Make this a view only auditor?' : `End ${p.finance} access?`, [['Person', p.full_name], ['What it means', what], ...(kind === 'accountant' ? [['What stays the same', 'Anything over ' + limitText() + ' still goes to the CEO or a senior manager'] as [string, string]] : [])], 'Yes, change it')) { this.load(); return; }
    await this.ui.run(() => this.api.setFinance(p.id, kind).then(() => true), kind ? `${p.short_name} has ${kind} access` : `${p.short_name} has normal access`); this.load();
  }
  async setTitle(p: Profile, title: string) { if (title && title !== p.title && await this.ui.run(() => this.api.updateProfile(p.id, { title, role: title === 'Key Client Manager' ? 'kcm' : title === 'Senior Manager' ? 'senior' : p.role === 'kcm' || p.role === 'senior' ? 'staff' : p.role }), `${p.short_name} is now ${title}`)) this.load(); }
  async toggleAway(p: Profile) {
    let cover: string | null = null;
    if (!p.away) { const c = await this.ui.ask(`Mark ${p.short_name} away?`, `Work cannot be sent to ${p.short_name} while away. Type the first name of their cover, or leave blank.`, { placeholder: 'Cover, e.g. Maya' }, 'Mark away'); if (c === null) return; cover = this.staff().find(x => x.short_name.toLowerCase() === c.toLowerCase())?.id ?? null; }
    if (await this.ui.run(() => this.api.updateProfile(p.id, { away: !p.away, cover_id: p.away ? null : cover }), p.away ? `${p.short_name} is back` : `${p.short_name} is away${cover ? ', cover ' + this.nameOf(cover) : ''}`)) this.load();
  }
  async add() {
    const n = this.nf; if (!n.full_name.trim() || !n.short_name.trim()) return this.ui.say('Give their name.', true); if (!/^\S+@\S+\.\S+$/.test(n.email)) return this.ui.say('Give their work email.', true);
    const role = n.title === 'Key Client Manager' ? 'kcm' : n.title === 'Senior Manager' ? 'senior' : 'staff';
    if (await this.ui.run(() => this.api.addEmployee({ ...n, role }), `${n.short_name} added. ${this.api.demo ? 'Demo sign in: ' + n.short_name.toLowerCase() + ', password jfm2026.' : 'An invitation email is on its way.'}`)) { this.adding.set(false); this.nf = { full_name: '', short_name: '', email: '', title: 'Key Client Manager', sees_all: false }; this.load(); }
  }
}
