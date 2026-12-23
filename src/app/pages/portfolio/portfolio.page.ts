import { concerns, serial } from '../../shared/fresh';
import { TopComponent } from '../../shared/top.component';
import { isMine } from '../../shared/mine';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonButtons, IonContent, IonHeader, IonItem, IonLabel, IonList, IonMenuButton, IonNote, IonTitle, IonToolbar, IonRefresher, IonRefresherContent, IonButton, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, ComplianceItem, Invoice, isTop, KeyDate, Profile, Task } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, money, now, today } from '../../shared/format';
import { addDays } from '../../shared/dates';
import { tablePdf } from '../../shared/pdf';
import { compStatus } from '../building/compliance.component';
import { openTask } from '../../shared/open-task';
import { TaskCardComponent } from '../../shared/task-card.component';
import { Ui } from '../../shared/ui';
import { Period } from '../../shared/period';
import { PeriodComponent } from '../../shared/period.component';
import { worksExcel } from '../../shared/works-excel';
import { portfolioAccountsExcel } from '../../shared/portfolio-accounts';

const monthEnd = () => { const p = new Date(today().slice(0, 8) + '01T00:00:00Z'); p.setUTCMonth(p.getUTCMonth() + 1); p.setUTCDate(0); return p.toISOString().slice(0, 10); };

@Component({
  selector: 'app-portfolio',
  imports: [TopComponent, RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton, IonContent, IonList, IonItem, IonLabel, IonNote, IonRefresher, IonRefresherContent, IonButton, TaskCardComponent, PeriodComponent],
  styles: [`.scope { display: inline-flex; gap: 4px; padding: 4px; border-radius: 10px; background: color-mix(in srgb, var(--line) 50%, transparent); margin: 0 0 12px; } .scope button { border: 0; background: transparent; color: inherit; padding: 8px 14px; border-radius: 8px; font: 600 13.5px var(--body); cursor: pointer; min-height: 38px; } .scope button.on { background: var(--surface, #fff); box-shadow: 0 1px 3px rgba(0,0,0,.12); }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin: 14px 0; } .grid .card-pad { margin: 0; }
    @media (max-width: 860px) { .grid { grid-template-columns: 1fr; } }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; border-top: 1px solid var(--line); padding: 12px 0 12px 12px; border-left: 3px solid transparent; } .row.crit { border-left-color: var(--crit); }
    .rt { min-width: 0; } .tag { display: inline-block; font: 600 11px var(--body); padding: 2px 8px; border-radius: 999px; margin-right: 4px; }
    .tag.warn { background: var(--warn-bg); color: var(--warn); } .tag.crit { background: var(--crit-bg); color: var(--crit); } .tag.good { background: var(--accent-soft); color: var(--accent); }
    .lightbtn { border: 0; background: var(--accent-soft); color: var(--accent); padding: 8px 14px; border-radius: 8px; font: 600 13px var(--body); cursor: pointer; flex: none; }
    a.bl { color: var(--accent); font-weight: 600; text-decoration: none; display: inline-flex; align-items: center; min-height: 32px; padding: 2px 0; }`],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top [title]="greeting()" [sub]="summary()" /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <ion-refresher slot="fixed" (ionRefresh)="load().then(() => $any($event.target).complete())"><ion-refresher-content /></ion-refresher>
    <div class="page">
      @if (session.staff() && mineN() && mineN() < allN()) {
        <div class="scope" role="group" aria-label="Which buildings"><button [class.on]="scope() === 'mine'" (click)="setScope('mine')">My buildings ({{ mineN() }})</button><button [class.on]="scope() === 'all'" (click)="setScope('all')">All buildings ({{ allN() }})</button></div>
      }
      <div class="tiles">
        <div class="tile"><span>Buildings</span><b>{{ buildings().length }}</b></div>
        <div class="tile"><span>Units</span><b>{{ units() }}</b></div>
        <div class="tile"><span>Open works</span><b>{{ open().length }}</b></div>
        @if (session.staff()) { <div class="tile"><span>Arrears</span><b>{{ money(arrears()) }}</b></div> }
        @if (session.staff()) { <div class="tile" [class.alert]="inspLeft().length && lateInMonth()"><span>Inspected this month</span><b>{{ buildings().length - inspLeft().length }} of {{ buildings().length }}</b></div> }
        @else { <div class="tile" [class.alert]="overdue().length"><span>Overdue</span><b>{{ overdue().length }}</b></div> }
      </div>
      <div class="grid">
        <div class="card-pad">
          <h2>Needs attention</h2>
          @for (x of items(); track x.key) {
            <div class="row" [class.crit]="x.crit">
              <div class="rt"><span [class]="'tag ' + x.tone">{{ x.tag }}</span> {{ x.text }}<br><span class="small muted">{{ x.bname }}</span></div>
              <button class="lightbtn" (click)="openItem(x)">Open</button>
            </div>
          } @empty { <p class="muted">Nothing needs attention. Well done.</p> }
        </div>
        @if (session.staff()) {
          <div class="card-pad">
            <h2>Key dates in the next 60 days</h2>
            @for (k of key60(); track k.id) {
              <div class="row"><div class="rt"><b>{{ k.what }}</b><br><a class="bl" [routerLink]="['/buildings', k.building_id]">{{ bname(k.building_id) }}</a><span class="small muted"> · {{ fmtDate(k.date) }}</span></div>
                <span [class]="'pill ' + (k.date <= soon14 ? 'warning' : 'success')">{{ k.date <= soon14 ? 'Due soon' : 'Planned' }}</span></div>
            } @empty { <p class="muted">No key dates in the next 60 days.</p> }
          </div>
        }
      </div>
      @if (session.staff()) {
        <div class="actions"><app-period /><ion-button size="small" fill="outline" (click)="worksX()">All works, Excel</ion-button><ion-button size="small" fill="outline" (click)="accountsX()">All buildings accounts, Excel</ion-button><ion-button size="small" fill="outline" (click)="compliancePdf()">Compliance, all buildings PDF</ion-button></div>
      }
      <h2>Buildings</h2>
      <ion-list lines="full" class="card">
        @for (b of buildings(); track b.id) {
          <ion-item [routerLink]="['/buildings', b.id]" detail>
            <ion-label><h3>{{ b.name }}</h3><p>{{ b.units_count }} units · {{ openIn(b.id) }} open works</p></ion-label>
            @if (overdueIn(b.id)) { <ion-note slot="end" color="danger">{{ overdueIn(b.id) }} overdue</ion-note> }
          </ion-item>
        }
      </ion-list>
    </div>
  </ion-content>`,
})
export class PortfolioPage implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private modal = inject(ModalController);
  private router = inject(Router);
  readonly session = inject(Session);
  readonly buildings = signal<Building[]>([]);
  readonly tasks = signal<Task[]>([]);
  readonly mineN = signal(0); readonly allN = signal(0);
  readonly scope = signal<'mine' | 'all'>((() => { try { return (localStorage.getItem('jfm_pf_scope') as any) || (isTop(this.session.me()) ? 'all' : 'mine'); } catch { return 'mine'; } })());
  setScope(v: 'mine' | 'all') { this.scope.set(v); try { localStorage.setItem('jfm_pf_scope', v); } catch { /* fine */ } this.load(); }
  readonly people = signal<Profile[]>([]);
  readonly units = computed(() => this.buildings().reduce((s, b) => s + b.units_count, 0));
  readonly open = computed(() => this.tasks().filter(t => t.building_id && t.stage < 4));
  readonly overdue = computed(() => this.open().filter(t => t.due && t.due < today()));
  readonly attention = computed(() => this.open().filter(t => (t.due && t.due < today()) || t.priority === 'Critical')
    .sort((a, z) => (a.priority === 'Critical' ? 0 : 1) - (z.priority === 'Critical' ? 0 : 1) || (a.due ?? '').localeCompare(z.due ?? '')).slice(0, 8));
  readonly keys = signal<KeyDate[]>([]);
  readonly inv = signal<Invoice[]>([]); readonly arrears = signal(0);
  readonly money = money; readonly soon14 = addDays(today(), 14);
  readonly greeting = computed(() => { const m = this.session.me(); return m ? `Hello ${m.short_name}! ${this.session.staff() ? 'Ready to work?' : 'Welcome home.'}` : 'Portfolio'; });
  readonly summary = computed(() => { const h = now().getHours(), n = this.items().length, b = this.buildings().length; return `${h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}. ${n ? n + ' thing' + (n === 1 ? '' : 's') + ' need' + (n === 1 ? 's' : '') + ' your attention' : 'Nothing needs your attention'} across ${b} building${b === 1 ? '' : 's'}.`; });
  /** Everything that needs attention, in one list with a tag as on V13: works, compliance, invoices to approve, key dates. */
  readonly items = computed(() => {
    const L: { key: string; tag: string; tone: string; text: string; bname: string; crit?: boolean; task?: Task; bid: string; tab?: string }[] = [];
    this.attention().forEach(t => L.push({ key: 't' + t.id, tag: 'Works', tone: 'warn', text: (t.due && t.due < today() ? 'Overdue: ' : t.priority + ': ') + t.title, bname: this.bname(t.building_id) ?? '', crit: t.priority === 'Critical', task: t, bid: t.building_id! }));
    this.comp().filter(c => compStatus(c)[1] === 'danger').forEach(c => L.push({ key: 'c' + c.id, tag: 'Compliance', tone: 'crit', text: `${compStatus(c)[0]}: ${c.item}`, bname: this.bname(c.building_id) ?? '', bid: c.building_id, tab: 'compliance' }));
    this.inv().filter(v => v.status === 'Awaiting approval').forEach(v => L.push({ key: 'i' + v.id, tag: 'Accounts', tone: 'good', text: `Invoice ${money(+v.amount)} from ${v.supplier}`, bname: this.bname(v.building_id) ?? '', bid: v.building_id, tab: 'accounts' }));
    if (this.lateInMonth()) this.inspLeft().forEach(b => L.push({ key: 'm' + b.id, tag: 'Inspection', tone: 'warn', text: `Monthly site inspection not done yet, due ${fmtDate(monthEnd())}`, bname: b.name, bid: b.id, tab: 'inspection' }));
    this.keySoon().forEach(k => L.push({ key: 'k' + k.id, tag: 'Overview', tone: 'good', text: `Due ${fmtDate(k.date)}: ${k.what}`, bname: this.bname(k.building_id) ?? '', bid: k.building_id }));
    return L;
  });
  openItem(x: { task?: Task; bid: string; tab?: string }) { if (x.task) this.open1(x.task); else this.router.navigate(['/buildings', x.bid], { queryParams: x.tab ? { tab: x.tab } : {} }); }
  readonly comp = signal<ComplianceItem[]>([]);
  // V15.3: one site inspection a month for every building
  readonly insp = signal<any[]>([]);
  readonly inspLeft = computed(() => { const m = today().slice(0, 8) + '01'; return this.buildings().filter(b => !this.insp().some(i => i.building_id === b.id && i.status === 'Completed' && (i.completed_at ?? '') >= m)); });
  readonly lateInMonth = computed(() => addDays(today(), 7) >= monthEnd());
  readonly fmtDate = fmtDate; readonly today = today; readonly compStatus = compStatus;
  readonly keySoon = computed(() => this.keys().filter(k => k.kind === 'Key date' && k.date <= addDays(today(), 14)).sort((a, z) => a.date.localeCompare(z.date)));
  readonly key60 = computed(() => this.keys().filter(k => k.kind === 'Key date' && k.date >= today() && k.date <= addDays(today(), 60)).sort((a, z) => a.date.localeCompare(z.date)));
  readonly compBad = computed(() => this.comp().filter(c => compStatus(c)[1] === 'danger').slice(0, 8));
  private off?: () => void;
  async ngOnInit() {
    const me = await this.session.restore();
    if (me && !this.session.staff() && me.building_id) { this.router.navigate(['/buildings', me.building_id], { replaceUrl: true }); return; }
    await this.load(); this.off = this.api.onChange(t => { if (['all', 'buildings', 'tasks', 'units', 'budget_lines', 'compliance', 'key_dates', 'inspections', 'building_staff', 'clients', 'bank_accounts', 'demands', 'bank_tx', 'manual_payments'].includes(t)) this.load(); });
  }
  ngOnDestroy() { this.off?.(); }
  async load() {
    const [B, t, p, L] = await Promise.all([this.api.buildings(), this.api.tasks({}), this.api.people(), this.session.staff() ? this.api.staffLinks().catch(() => []) : Promise.resolve([])]);
    /* V19.7: everyone working sees every building. Those who lead or are put on some start on their own, with All buildings one tap away. */
    const M = B.filter(x => isMine(x, this.session.me(), L)); this.mineN.set(M.length); this.allN.set(B.length);
    const b = this.scope() === 'mine' && M.length ? M : B, ids = new Set(b.map(x => x.id));
    this.buildings.set(b); this.tasks.set(t.filter(x => !x.building_id || ids.has(x.building_id))); this.people.set(p);
    if (this.session.staff()) {
      const [k, c] = await Promise.all([Promise.all(b.map(x => this.api.list<KeyDate>('key_dates', x.id))), Promise.all(b.map(x => this.api.list<ComplianceItem>('compliance', x.id)))]);
      this.keys.set(k.flat()); this.comp.set(c.flat());
      this.insp.set((await Promise.all(b.map(x => this.api.list<any>('inspections', x.id).catch(() => [])))).flat());
      const [iv, un] = await Promise.all([Promise.all(b.map(x => this.api.list<Invoice>('invoices', x.id))), Promise.all(b.map(x => this.api.units(x.id)))]);
      this.inv.set(iv.flat()); this.arrears.set(un.flat().filter(u => u.balance > 0).reduce((s2, u) => s2 + +u.balance, 0));
    }
  }
  /** Every building's compliance register in one PDF, items to fix first. */
  compliancePdf() {
    const rank = (c: ComplianceItem) => ({ danger: 0, warning: 1, success: 2, '': 3 })[compStatus(c)[1]];
    const L = this.comp(), bad = L.filter(c => compStatus(c)[1] === 'danger').length;
    tablePdf('Compliance_all_buildings_' + today(), 'Compliance register, all buildings', `${this.buildings().length} buildings · ${L.length} items · ${bad} to fix`, this.session.label(), [
      { title: 'Summary', head: ['Building', 'Items', 'To fix', 'Due soon', 'In date'], body: this.buildings().map(b => { const C = L.filter(c => c.building_id === b.id); return [b.name, String(C.length), String(C.filter(c => compStatus(c)[1] === 'danger').length), String(C.filter(c => compStatus(c)[1] === 'warning').length), String(C.filter(c => compStatus(c)[1] === 'success').length)]; }) },
      ...this.buildings().map(b => ({ title: b.name, head: ['Item', 'Last done', 'Due', 'Status'], body: L.filter(c => c.building_id === b.id).sort((a, z) => rank(a) - rank(z) || (a.due ?? '').localeCompare(z.due ?? '')).map(c => [c.item, c.last_done ? fmtDate(c.last_done) : '', c.due ? fmtDate(c.due) : 'Not recorded', compStatus(c)[0]]) }))]);
  }
  bname(id: string | null) { return this.buildings().find(b => b.id === id)?.name ?? null; }
  openIn(id: string) { return this.open().filter(t => t.building_id === id).length; }
  overdueIn(id: string) { return this.overdue().filter(t => t.building_id === id).length; }
  open1(t: Task) { openTask(this.modal, t, this.people()); }
  private ui = inject(Ui);
  private period = inject(Period);
  worksX() { return this.ui.run(() => worksExcel(this.api, this.buildings(), this.people(), this.session.label(), this.period), 'All works downloaded'); }
  accountsX() { return this.ui.run(() => portfolioAccountsExcel(this.api, this.buildings(), this.session.label()), 'Accounts for every building downloaded'); }
}
