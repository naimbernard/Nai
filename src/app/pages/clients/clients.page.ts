import { concerns, serial } from '../../shared/fresh';
import { TopComponent } from '../../shared/top.component';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonButton, IonButtons, IonContent, IonHeader, IonInput, IonMenuButton, IonSelect, IonSelectOption, IonTextarea, IonTitle, IonToolbar } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, BudgetLine, Client, isStaff, Profile, Task, Unit, yearEndOf, yeMonth } from '../../core/models';
import { Session } from '../../core/session';
import { addDays } from '../../shared/dates';
import { styledExcel } from '../../shared/excel';
import { fmtDate, money, today } from '../../shared/format';
import { fileSafe } from '../../shared/pdf';
import { Ui } from '../../shared/ui';

interface Row { b: Building; budget: number; spent: number; arrears: number; open: number; overdue: number; }

/** My clients: freeholders, residents management companies and housing associations, with their buildings. CEO and senior managers. */
@Component({
  selector: 'app-clients',
  imports: [TopComponent, FormsModule, RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton, IonContent, IonButton, IonInput, IonTextarea, IonSelect, IonSelectOption],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="My clients" sub="Freeholders, residents management companies and the buildings they own." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      <div class="row-head"><div class="actions" style="margin:0"><span class="pill">{{ clients().length }} clients</span>@if (renewing().length) { <span class="pill warning">{{ renewing().length }} contracts renew within 60 days</span> }</div>
        <div class="actions" style="margin:0"><ion-button size="small" fill="outline" (click)="excelAll()">All clients, Excel</ion-button><ion-button size="small" (click)="edit({})">Add client</ion-button></div></div>
      @if (form(); as f) {
        <div class="card-pad">
          <div class="grid2">
            <ion-input label="Name" labelPlacement="stacked" [(ngModel)]="f.name" /><ion-select label="Type" labelPlacement="stacked" interface="popover" [(ngModel)]="f.kind">@for (k of kinds; track k) { <ion-select-option [value]="k">{{ k }}</ion-select-option> }</ion-select>
            <ion-input label="Contact" labelPlacement="stacked" [(ngModel)]="f.contact" /><ion-input label="Email" labelPlacement="stacked" type="email" [(ngModel)]="f.email" />
            <ion-input label="Phone" labelPlacement="stacked" [(ngModel)]="f.phone" /><ion-input label="Company number" labelPlacement="stacked" [(ngModel)]="f.company_no" />
            <ion-input label="Client since" labelPlacement="stacked" type="date" [(ngModel)]="f.client_since" /><ion-input label="Contract renewal" labelPlacement="stacked" type="date" [(ngModel)]="f.renewal" />
            <ion-input label="Management fee per unit (£)" labelPlacement="stacked" type="number" [(ngModel)]="f.fee" />
            <ion-select label="Relationship manager" labelPlacement="stacked" interface="popover" [(ngModel)]="f.manager_id">@for (p of staff(); track p.id) { <ion-select-option [value]="p.id">{{ p.short_name }} ({{ p.title }})</ion-select-option> }</ion-select>
          </div>
          <ion-textarea label="Address" labelPlacement="stacked" [(ngModel)]="f.address" [autoGrow]="true" /><ion-textarea label="Notes" labelPlacement="stacked" [(ngModel)]="f.notes" [autoGrow]="true" />
          <div class="actions"><ion-button (click)="save()">Save client</ion-button><ion-button fill="clear" (click)="form.set(null)">Cancel</ion-button></div>
        </div>
      }
      @for (c of clients(); track c.id) {
        <div class="card-pad">
          <div class="row-head"><div><h2>{{ c.name }}</h2><span class="small muted">{{ c.kind }}@if (c.contact) { · {{ c.contact }} }@if (c.email) { · {{ c.email }} }@if (c.phone) { · {{ c.phone }} }</span></div>
            <div class="actions" style="margin:0">@if (c.renewal) { <span [class]="'pill ' + (c.renewal <= soon ? 'warning' : '')">Renews {{ fmtDate(c.renewal) }}</span> }<ion-button size="small" fill="outline" (click)="pack(c)">Client pack, Excel</ion-button><ion-button size="small" fill="clear" (click)="edit(c)">Edit</ion-button></div></div>
          <div class="tiles">
            <div class="tile"><span>Buildings</span><b>{{ rows(c).length }}</b></div><div class="tile"><span>Units</span><b>{{ sum(c, 'units') }}</b></div>
            <div class="tile"><span>Budget this year</span><b>{{ money(sum(c, 'budget')) }}</b></div><div class="tile"><span>Spent</span><b>{{ money(sum(c, 'spent')) }}</b></div>
            <div class="tile" [class.alert]="sum(c, 'arrears') > 0"><span>Arrears</span><b>{{ money(sum(c, 'arrears')) }}</b></div><div class="tile"><span>Open works</span><b>{{ sum(c, 'open') }}</b></div>
          </div>
          <div class="tablewrap"><table><thead><tr><th>Building</th><th>Lead</th><th class="n">Units</th><th class="n">Budget</th><th class="n">Spent</th><th class="n">Arrears</th><th class="n">Open works</th></tr></thead><tbody>
            @for (r of rows(c); track r.b.id) { <tr><td><a [routerLink]="['/buildings', r.b.id]">{{ r.b.name }}</a></td><td>{{ nameOf(r.b.lead_id) || 'No lead' }}</td><td class="n">{{ r.b.units_count }}</td><td class="n">{{ money(r.budget) }}</td><td class="n">{{ money(r.spent) }}</td><td class="n" [class.bad]="r.arrears > 0">{{ money(r.arrears) }}</td><td class="n">{{ r.open }}@if (r.overdue) { <span class="bad"> ({{ r.overdue }} overdue)</span> }</td></tr> }
          </tbody></table></div>
          <p class="small muted">Fee {{ c.fee ? money(+c.fee) + ' per unit a year' : 'not recorded' }} · relationship manager {{ nameOf(c.manager_id) || 'not set' }} · client since {{ fmtDate(c.client_since) }}</p>
        </div>
      }
    </div>
  </ion-content>`,
  styles: [`.page { max-width: 1100px; margin: 0 auto; } h2 { margin: 0; } .tiles { margin: 10px 0; } .tablewrap { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th { text-align: left; color: var(--ion-color-medium); font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--ion-color-light-shade); } td { padding: 8px; border-bottom: 1px solid var(--ion-color-light); } .n { text-align: right; } .bad { color: var(--crit); font-weight: 600; }`],
})
export class ClientsPage implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly money = money; readonly fmtDate = fmtDate; readonly soon = addDays(today(), 60);
  readonly kinds = ['Residents management company', 'Right to manage company', 'Freeholder', 'Housing association', 'Developer', 'Other'];
  readonly clients = signal<Client[]>([]); readonly buildings = signal<Building[]>([]); readonly people = signal<Profile[]>([]); readonly tasks = signal<Task[]>([]);
  readonly units = signal<Record<string, Unit[]>>({}); readonly budget = signal<Record<string, BudgetLine[]>>({});
  readonly form = signal<Partial<Client> | null>(null);
  readonly staff = computed(() => this.people().filter(p => isStaff(p) && p.role !== 'admin'));
  readonly renewing = computed(() => this.clients().filter(c => c.renewal && c.renewal <= this.soon));
  private off?: () => void;
  async ngOnInit() { await this.load(); this.off = this.api.onChange(t => { if (['clients', 'buildings', 'tasks', 'units', 'all'].includes(t)) this.load(); }); }
  ngOnDestroy() { this.off?.(); }
  async load() {
    const [c, b, p, t] = await Promise.all([this.api.clients(), this.api.buildings(), this.api.people(), this.api.tasks({})]);
    const u: Record<string, Unit[]> = {}, bl: Record<string, BudgetLine[]> = {};
    await Promise.all(b.map(async x => { u[x.id] = await this.api.units(x.id); bl[x.id] = (await this.api.budget(x.id)).filter(h => h.year_end === yearEndOf(today(), yeMonth(x))); }));
    this.clients.set(c); this.buildings.set(b); this.people.set(p); this.tasks.set(t); this.units.set(u); this.budget.set(bl);
  }
  nameOf(id: string | null) { return this.people().find(p => p.id === id)?.short_name ?? ''; }
  rows(c: Client): Row[] {
    return this.buildings().filter(b => b.client_id === c.id).map(b => ({ b, budget: (this.budget()[b.id] ?? []).reduce((s, h) => s + +h.budget, 0), spent: (this.budget()[b.id] ?? []).reduce((s, h) => s + +h.actual, 0),
      arrears: (this.units()[b.id] ?? []).reduce((s, u) => s + Math.max(0, u.balance), 0), open: this.tasks().filter(t => t.building_id === b.id && t.stage < 4).length, overdue: this.tasks().filter(t => t.building_id === b.id && t.stage < 4 && t.due && t.due < today()).length }));
  }
  sum(c: Client, k: 'units' | 'budget' | 'spent' | 'arrears' | 'open') { return this.rows(c).reduce((s, r) => s + (k === 'units' ? r.b.units_count : r[k]), 0); }
  edit(c: Partial<Client>) { this.form.set({ ...c }); }
  async save() {
    const f = this.form()!; if (!(f.name ?? '').trim()) return this.ui.say('Give the client a name.', true);
    if (await this.ui.run(() => this.api.saveClient({ ...f, name: f.name!.trim(), fee: f.fee != null && (f.fee as any) !== '' ? +f.fee : null }), 'Client saved')) { this.form.set(null); this.load(); }
  }
  private sheets(list: Client[]) {
    const rows = list.flatMap(c => this.rows(c).map(r => [c.name, r.b.name, this.nameOf(r.b.lead_id), r.b.units_count, r.budget, r.spent, r.arrears, r.open, r.overdue]));
    return [
      { name: 'Clients', title: 'Clients', head: ['Client', 'Type', 'Contact', 'Email', 'Phone', 'Client since', 'Renewal', 'Fee per unit', 'Relationship manager', 'Buildings'], money: [7], rows: list.map(c => [c.name, c.kind, c.contact, c.email, c.phone, c.client_since, c.renewal, c.fee != null ? +c.fee : null, this.nameOf(c.manager_id), this.rows(c).length]) },
      { name: 'Buildings', title: 'Buildings by client', head: ['Client', 'Building', 'Lead', 'Units', 'Budget', 'Spent', 'Arrears', 'Open works', 'Overdue'], money: [4, 5, 6], total: true, rows },
      { name: 'Open works', title: 'Open works', head: ['Client', 'Building', 'Work', 'Priority', 'Due', 'Responsible'], rows: list.flatMap(c => this.rows(c).flatMap(r => this.tasks().filter(t => t.building_id === r.b.id && t.stage < 4).map(t => [c.name, r.b.name, t.title, t.priority, t.due, this.nameOf(t.owner_id)]))) },
    ];
  }
  pack(c: Client) { styledExcel(`Client_pack_${fileSafe(c.name)}_${today()}`, this.session.label(), this.sheets([c])); }
  excelAll() { styledExcel(`All_clients_${today()}`, this.session.label(), this.sheets(this.clients())); }
}
