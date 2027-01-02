import { WorksOrdersComponent } from './works-orders.component';
import { ContractSeed } from './contract-quote-form.component';
import { Router } from '@angular/router';
import { arrival, linkParam, linkPath, openLink } from '../../shared/goto';
import { SetupCardComponent } from './setup-card.component';
import { CO } from '../../shared/company';
import { concerns, serial } from '../../shared/fresh';
import { QuotesComponent } from './quotes.component';
import { BlocksComponent } from './blocks.component';
import { ResidentCalendarComponent } from './resident-calendar.component';
import { RmcSettingsComponent } from './rmc-settings.component';
import { ReportsComponent } from './reports.component';
import { PollsComponent } from './polls.component';
import { ChargeBreakdownComponent } from '../../shared/charge-breakdown.component';
import { TopComponent } from '../../shared/top.component';
import { confirmFx } from '../../shared/feel';
import { ResidentHomeComponent } from './resident-home.component';
import { ResidentInfoComponent } from './resident-info.component';
import { MyDetailsComponent } from './my-details.component';
import { Component, computed, inject, input, OnDestroy, OnInit, signal, effect, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertController, IonButton, IonInput, IonTextarea, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonMenuButton, IonNote, IonSearchbar, IonSegment, IonSegmentButton, IonTitle, IonToolbar, ModalController, ToastController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { add } from 'ionicons/icons';
import { DataApi } from '../../core/api';
import { Demand, Apportionment, Activity, Building, BudgetLine, Complaint, ResidentReport, Notice, Profile, Spend, STAGES, legalStages, Task, Unit, yearEndOf, yeMonth, PurchaseOrder } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, money, today, when } from '../../shared/format';
import { newTask, openTask } from '../../shared/open-task';
import { TaskCardComponent } from '../../shared/task-card.component';
import { CalendarComponent } from './calendar.component';
import { ComplianceComponent } from './compliance.component';
import { ContractsComponent } from './contracts.component';
import { StaffBoardComponent } from './staff-board.component';
import { ResidentBoardComponent } from './resident-board.component';
import { spotlight } from '../../shared/spot';
import { DocumentsComponent } from './documents.component';
import { FactsComponent } from './facts.component';
import { InspectionComponent } from './inspection.component';
import { AccountsComponent } from './accounts.component';
import { NoticesComponent } from './notices.component';
import { KeyDatesComponent } from './keydates.component';
import { LegalComponent } from './legal.component';
import { InboxComponent } from '../../shared/inbox.component';
import { ClientAccountComponent } from './client-account.component';
import { payRef } from '../../shared/bank';
import { fileSafe as fileSafeD } from '../../shared/pdf';
import { adminJob, demandFiles, formOf, formsPdf } from '../../shared/official-pdf';
import { ADMIN, missing } from '../../shared/official-forms';
import { Period } from '../../shared/period';
import { PeriodComponent } from '../../shared/period.component';
import { kindOf, WorkKind } from '../../shared/work-kind';
import { worksExcel } from '../../shared/works-excel';
import { buildStatement, statementData, statementPdf } from '../../shared/statement';
import { PeopleComponent } from './people.component';
import { SiteComponent } from './site.component';

type Tab = 'info' | 'mydetails' | 'overview' | 'works' | 'inspection' | 'site' | 'calendar' | 'compliance' | 'people' | 'accounts' | 'client' | 'inbox' | 'documents' | 'history' | 'legal' | 'contracts' | 'board' | 'reports' | 'quotes';

@Component({
  selector: 'app-building',
  imports: [WorksOrdersComponent, SetupCardComponent, ResidentHomeComponent, ResidentInfoComponent, MyDetailsComponent, QuotesComponent, BlocksComponent, ResidentCalendarComponent, RmcSettingsComponent, ReportsComponent, PollsComponent, TopComponent, ChargeBreakdownComponent, ContractsComponent, StaffBoardComponent, ResidentBoardComponent, FormsModule, IonButton, IonInput, IonTextarea, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton, IonContent, IonSegment, IonSegmentButton, IonLabel, IonList, IonItem, IonNote, IonFab, IonFabButton, IonIcon, IonSearchbar, TaskCardComponent, PeriodComponent, FactsComponent, SiteComponent, CalendarComponent, ComplianceComponent, InspectionComponent, DocumentsComponent, PeopleComponent, AccountsComponent, ClientAccountComponent, NoticesComponent, KeyDatesComponent, LegalComponent, InboxComponent],
  template: `
  <ion-header>
    <ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top [title]="b()?.name || 'Building'" [sub]="bsub()" /></ion-toolbar>
    <ion-toolbar>
      <ion-segment [value]="tab()" (ionChange)="tab.set($any($event.detail.value))" scrollable>
        @if (session.auditor()) {
          <ion-segment-button value="accounts"><ion-label>Accounts</ion-label></ion-segment-button><ion-segment-button value="client"><ion-label>Client account</ion-label></ion-segment-button>
          <ion-segment-button value="contracts"><ion-label>Contracts</ion-label></ion-segment-button><ion-segment-button value="compliance"><ion-label>Compliance</ion-label></ion-segment-button>
          <ion-segment-button value="history"><ion-label>History</ion-label></ion-segment-button>
        } @else {
        @if (!staff()) { <ion-segment-button value="overview"><ion-label>Home</ion-label></ion-segment-button><ion-segment-button value="board"><ion-label>Notice board</ion-label></ion-segment-button> }
        @else { <ion-segment-button value="overview"><ion-label>Overview</ion-label></ion-segment-button> }
        @if (staff()) { <ion-segment-button value="board"><ion-label>Notice board @if (openComplaints()) { <span class="cbadge">{{ openComplaints() }}</span> }</ion-label></ion-segment-button> }
        @if (staff()) { <ion-segment-button value="reports" title="Maintenance reported by residents"><ion-label>Reports (BR) <span class="ibadge" aria-hidden="true">i</span>@if (newReports()) { <span class="cbadge">{{ newReports() }}</span> }</ion-label></ion-segment-button> }
        @else { <ion-segment-button value="reports"><ion-label>Report a repair</ion-label></ion-segment-button> }
        @if (staff()) { <ion-segment-button value="inbox"><ion-label>Inbox</ion-label></ion-segment-button> }
        <ion-segment-button value="works"><ion-label>Works</ion-label></ion-segment-button>
        @if (staff()) { <ion-segment-button value="quotes"><ion-label>Quotes</ion-label></ion-segment-button> }
        @if (staff()) {
          <ion-segment-button value="inspection"><ion-label>Site inspection</ion-label></ion-segment-button>
          <ion-segment-button value="site"><ion-label>Site</ion-label></ion-segment-button>
          <ion-segment-button value="calendar"><ion-label>Calendar</ion-label></ion-segment-button>
          <ion-segment-button value="compliance"><ion-label>Compliance</ion-label></ion-segment-button>
          <ion-segment-button value="contracts"><ion-label>Contracts</ion-label></ion-segment-button>
          <ion-segment-button value="legal"><ion-label>Legal</ion-label></ion-segment-button>
          <ion-segment-button value="people"><ion-label>People</ion-label></ion-segment-button>
        }
        @if (session.me()?.role !== 'tenant') { <ion-segment-button value="accounts"><ion-label>{{ staff() ? 'Accounts' : 'My account' }}</ion-label></ion-segment-button> }
        @if (staff()) { <ion-segment-button value="client"><ion-label>Client account</ion-label></ion-segment-button> }
        @if (!staff()) { <ion-segment-button value="calendar"><ion-label>Calendar</ion-label></ion-segment-button><ion-segment-button value="info"><ion-label>Building information</ion-label></ion-segment-button><ion-segment-button value="mydetails"><ion-label>My details</ion-label></ion-segment-button> }
        <ion-segment-button value="documents"><ion-label>Documents</ion-label></ion-segment-button>
        @if (staff()) { <ion-segment-button value="history"><ion-label>History</ion-label></ion-segment-button> }
        }
      </ion-segment>
    </ion-toolbar>
  </ion-header>
  <ion-content class="ion-padding">
    @if (b(); as bl) {
    <div class="page" [class.viewonly]="session.auditor()">
      @if (session.auditor()) { <p class="vobar"><b>View only.</b> You can read and download everything here. You cannot change it.</p> }
      @switch (tab()) {
        @case ('overview') {
          @if (!staff()) { <app-res-home [b]="bl" [unit]="myUnit()" [lead]="lead()" [works]="open()" [updates]="myNotes()" (go)="tab.set($any($event))" (readAll)="readMine()" (openNote)="openNote($event)" /> }
          @else {
          <div class="tiles">
            <div class="tile"><span>Units</span><b>{{ bl.units_count }}</b></div>
            <div class="tile"><span>{{ staff() ? 'Open works and tasks' : 'Open works' }}</span><b>{{ open().length }}</b></div>
            @if (staff()) { <div class="tile"><span>Arrears</span><b>{{ money(arrears()) }}</b></div><div class="tile"><span>Reserve fund</span><b>{{ money(bl.reserve) }}</b></div> }
            @else { <div class="tile" [class.alert]="overdue().length"><span>Overdue</span><b>{{ overdue().length }}</b></div><div class="tile"><span>Key client manager</span><b class="sm">{{ lead() || 'To confirm' }}</b></div> }
          </div>
          @if (staff()) {
            <ion-list lines="full" class="card">
              <ion-item><ion-label>Led by</ion-label><ion-note slot="end">{{ lead() || 'No lead yet' }}</ion-note></ion-item>
              <ion-item><ion-label>Building inbox</ion-label><ion-note slot="end">{{ bl.inbox_email }}</ion-note></ion-item>
              <ion-item><ion-label>Service charge year end</ion-label><ion-note slot="end">{{ bl.year_end }}</ion-note></ion-item>
            </ion-list>
            <app-setup-card [b]="bl.id" />
            <app-facts [b]="bl" [people]="people()" />
            <app-keydates [b]="bl" [units]="units()" />
          }
          <h2>{{ staff() ? 'Needs attention' : 'Works at your building' }}</h2>
          <ion-list lines="full" class="card">
            @for (t of (staff() ? attention() : open()); track t.id) { <app-task-card [task]="t" (open)="open1(t)" /> }
            @empty { <ion-item><ion-label>{{ staff() ? 'Nothing overdue or critical.' : 'No works in progress.' }}</ion-label></ion-item> }
          </ion-list>
          @if (staff()) { <app-rmc-settings [b]="bl" /> }
          }
        }
        @case ('info') { <app-res-info [b]="bl" [lead]="lead()" /> }
        @case ('mydetails') { <app-my-details /> }
        @case ('works') {
          <div class="row-head"><app-period /><div class="actions" style="margin:0">@if (staff()) { <ion-button size="small" fill="outline" (click)="worksExcel(bl)">Works and tasks, Excel</ion-button> }</div></div>
          @if (staff()) {
            <div class="wtabs" role="tablist" aria-label="Works or tasks">
              <button role="tab" [attr.aria-selected]="side() === 'Work'" [class.on]="side() === 'Work'" (click)="pickSide('Work')">Works <span>{{ countOf('Work') }}</span></button>
              <button role="tab" [attr.aria-selected]="side() === 'Task'" [class.on]="side() === 'Task'" (click)="pickSide('Task')">Tasks <span>{{ countOf('Task') }}</span></button>
            </div>
            <p class="muted small wnote">{{ side() === 'Work' ? 'Repairs and jobs that may need a contractor, a quote or a works order.' : 'Everyday jobs for the team, such as calls, checks and reminders. Only staff see these.' }}</p>
          }
          <ion-searchbar [placeholder]="!staff() ? 'Find a work by title or reference' : side() === 'Work' ? 'Find by works order number, work or contractor' : 'Find a task'" [value]="q()" (ionInput)="q.set($any($event.target).value || '')" />
          @if (staff() && orderFirst()) { <app-works-orders [b]="bl" [people]="people()" [query]="q()" (loaded)="setOrders($event)" /> }
          <ion-list lines="full" class="card">
            @for (t of sideOpen(); track t.id) { <app-task-card [attr.data-spot]="t.id" [task]="t" [order]="orderOf(t)" [canTick]="staff()" (open)="open1(t)" (tick)="tick(t)" /> }
            @empty { <ion-item><ion-label class="ion-text-wrap">No open {{ side() === 'Work' ? 'works' : 'tasks' }}{{ q() ? ' match' : '' }}.@if (staff() && q() && otherHits(); as n) { <a class="oth" role="button" tabindex="0" (click)="pickSide(side() === 'Work' ? 'Task' : 'Work')">{{ n }} under {{ side() === 'Work' ? 'Tasks' : 'Works' }}</a> }</ion-label></ion-item> }
          </ion-list>
          @if (sideDone().length) {
            <h2>Completed, {{ period.name().toLowerCase() }} ({{ sideDone().length }})</h2>
            <ion-list lines="full" class="card">@for (t of sideDone(); track t.id) { <app-task-card [attr.data-spot]="t.id" [task]="t" [order]="orderOf(t)" [canTick]="staff()" (open)="open1(t)" (tick)="tick(t)" /> }</ion-list>
          }
          @if (staff() && !orderFirst() && side() === 'Work') { <app-works-orders [b]="bl" [people]="people()" [query]="q()" (loaded)="setOrders($event)" /> }
        }
        @case ('accounts') {
          @if (staff()) { <app-accounts [b]="bl" [budget]="budget()" [units]="units()" [tasks]="tasks()" [people]="people()" [poFor]="poFor()" [focusPo]="focusPo()" (changed)="load()" /> }
          @else if (myUnit(); as u) {
            <div class="tiles">
              <div class="tile" [class.alert]="u.balance > 0"><span>{{ u.balance < 0 ? 'In credit' : 'Balance due' }}</span><b>{{ money(abs(u.balance)) }}</b></div>
              <div class="tile"><span>Flat</span><b>{{ u.unit }}</b></div>
              @if (u.unit_code) { <div class="tile"><span>Unit code</span><b>{{ u.unit_code }}</b></div> }
            </div>
            <app-charge [unitId]="u.id" [yearEnd]="ye" [code]="u.unit_code" [mine]="true" />
            <div class="actions"><ion-button (click)="myStatement(bl, u)">Download my statement of account</ion-button>@if (adminForm(); as f) { <ion-button fill="outline" (click)="myAdmin(f)">Administration charges, PDF</ion-button> }</div>
            @if (myDemands().length) {
              <div class="card-pad"><h2>My demands</h2>
                @for (d of myDemands(); track d.id) {
                  <div class="drow" [class.cancelled]="d.status === 'Cancelled'"><span><b>{{ d.ref }}</b> · {{ money2(d.amount) }} · due {{ fmtDate(d.due_date) }}@if (d.status === 'Cancelled') { · cancelled }</span>
                    <ion-button size="small" fill="outline" (click)="myDemandPdf(bl, u, d)">Download</ion-button></div>
                }
              </div>
            }
            @if (bank(); as a) {
              <div class="card-pad"><h2>How to pay</h2><p>Standing order or bank transfer to <b>{{ a.account_name }}</b>, {{ a.bank }}, sort code <b>{{ a.sort_code }}</b>, account <b>{{ a.account_no }}</b>.</p><p>Always use your reference <b>{{ ref(bl, u) }}</b> so your payment is matched to your flat straight away.</p></div>
            }
            <div class="card-pad"><h2>Direct Debit</h2>
              @if (u.wants_dd) { <p>Thank you. You asked for Direct Debit on {{ fmtD(u.wants_dd) }}. We will be in touch when it is ready.</p><ion-button size="small" fill="clear" (click)="dd(false)">I no longer want it</ion-button> }
              @else { <p>We are looking at offering Direct Debit for service charge. Would you use it?</p><ion-button size="small" (click)="dd(true)">Yes, I would like Direct Debit</ion-button> }
            </div>
            <h2>Where your service charge goes</h2>
            <p class="muted small">Tap a heading to see what has been paid from it this year.</p>
            <ion-list lines="full" class="card">
              @for (h of curBudget(); track h.id) {
                <ion-item button detail="false" (click)="lhHead.set(lhHead() === h.heading ? null : h.heading)"><ion-label class="ion-text-wrap"><h3>{{ h.heading }}</h3><p>Your share {{ money(shareOf(h, bl)) }} · {{ pct(h) }}% spent so far</p><div class="bar"><span [style.width.%]="minPct(h)" [class.over]="pct(h) > 100"></span></div>
                  @if (lhHead() === h.heading) {
                    <div class="lhd">
                      <p>Spent {{ money(h.actual) }} of {{ money(h.budget) }} ({{ pct(h) }}%). Your share of the budget is {{ money(h.budget / bl.units_count) }} and of the spend so far {{ money(h.actual / bl.units_count) }}.</p>
                      @for (v of spendOf(h.heading); track $index) { <p class="lhi"><b>{{ money2(v.amount) }}</b> · {{ v.supplier }} · {{ fmtD(v.date) }}@if (v.description) { · {{ v.description }} }</p> }
                      @empty { <p class="muted">No approved invoices on this heading yet this year. Spend brought over from earlier records is included in the total.</p> }
                    </div>
                  }
                </ion-label></ion-item>
              }
            </ion-list>
          }
        }
        @case ('inbox') { <app-inbox [b]="bl" [units]="units()" /> }
        @case ('client') { <app-client-account [b]="bl" [units]="units()" [budget]="curBudget()" [people]="people()" /> }
        @case ('inspection') { <app-inspection [b]="bl" [tasks]="tasks()" [people]="people()" (raisePo)="raisePo($event)" /> }
        @case ('site') { <app-site [b]="bl" /> }
        @case ('calendar') { @if (staff()) { <app-calendar [b]="bl" [focus]="focusCal()" [tasks]="tasks()" [people]="people()" (go)="goTo($event)" /> } @else { <app-resident-calendar [b]="bl" /> } }
        @case ('board') {
          <div class="boardhead"><span>NOTICE BOARD</span><b>{{ bl.name }}</b></div>
          @if (staff()) { <app-staff-board [b]="bl" [units]="units()" /><app-polls [b]="bl" /> }
          @else { <app-notices [b]="bl" [units]="units()" />@if (session.me()?.role === 'leaseholder') { <app-polls [b]="bl" /> }<app-resident-board [b]="bl" [tasks]="tasks()" /> }
        }
        @case ('quotes') { <app-quotes [b]="bl" [heads]="quoteHeads()" [tasks]="tasks()" [forTask]="qquote()" [spot]="qspot()" [forContract]="quoteContract()" (formOpened)="quoteContract.set(null)" (changed)="load()" (go)="goTo($event)" /> }
        @case ('reports') { <app-reports [b]="bl" [units]="units()" [tasks]="tasks()" [spot]="qspot()" (changed)="load()" /> }
        @case ('compliance') { <app-compliance [b]="bl" (openContracts)="goTo({ tab: 'contracts', id: $event ?? '' })" /> }
        @case ('contracts') { <app-contracts [b]="bl" [focus]="focusContract()" (openCompliance)="tab.set('compliance')" (quotes)="quoteContract.set({ contract: $event }); tab.set('quotes')" /> }
        @case ('people') { @if (staff()) { <app-blocks [b]="bl" (changed)="load()" /> }<app-people [b]="bl" [units]="units()" [budget]="curBudget()" [people]="people()" (changed)="load()" /> }
        @case ('documents') { <app-documents [b]="bl" [people]="people()" /> }
        @case ('legal') { <app-legal [b]="bl" [people]="people()" (toInbox)="tab.set('inbox')" /> }
        @case ('history') {
          <div class="row-head hist-head"><h2>History</h2><div class="actions" style="margin:0"><span class="small muted">{{ shownHistory().length }} change{{ shownHistory().length === 1 ? '' : 's' }}</span><app-period /></div></div>
          <ion-list lines="full" class="card">
            @for (a of shownHistory(); track a.id) { <ion-item><ion-label class="ion-text-wrap"><h3>{{ describe(a) }}</h3><p>{{ name(a.actor_id) }} · {{ when(a.at) }}</p></ion-label></ion-item> }
            @empty { <ion-item><ion-label>No changes recorded yet. They appear here as people work.</ion-label></ion-item> }
          </ion-list>
        }
      }
    </div>
    } @else if (loaded()) {
      <div class="page"><h2>You don't have access to this building</h2><p class="muted">Ask your senior manager to add you to it on the Team page.</p></div>
    }
    @if (session.canEdit() && tab() === 'works' && b()) {
      <ion-fab slot="fixed" vertical="bottom" horizontal="end"><ion-fab-button (click)="add()" [attr.aria-label]="side() === 'Work' ? 'New work' : 'New task'"><ion-icon name="add" /></ion-fab-button></ion-fab>
    }
  </ion-content>`,
  styles: [`.drow { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--ion-color-light); } .drow.cancelled { opacity: .55; } .bar { height: 6px; background: var(--ion-color-light); border-radius: 3px; margin-top: 6px; overflow: hidden; } .bar span { display: block; height: 100%; background: var(--ion-color-primary); } .bar span.over { background: var(--ion-color-danger); } .tile b.sm { font-size: 18px; } .lhd { margin-top: 10px; padding-top: 8px; border-top: 1px dashed var(--ion-color-light-shade); } .lhi { margin: 4px 0; }
    .boardhead { display: flex; flex-direction: column; gap: 2px; padding: 14px 18px; margin: 6px 0 14px; border-radius: 14px; background: var(--brand); color: var(--on-brand, #fff); } .boardhead span { font-size: 11px; letter-spacing: .12em; opacity: .8; } .boardhead b { font: 700 22px var(--display); }
    .wtabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; max-width: 420px; padding: 5px; margin: 14px 0 8px; border-radius: 14px; background: var(--surface); border: 1px solid var(--line); } .wtabs button { min-height: 44px; border: 0; border-radius: 10px; background: transparent; color: var(--ink); font: 600 16px var(--body); cursor: pointer; } .wtabs .on { background: var(--brand); color: var(--on-brand, #fff); } .wtabs span { font-weight: 500; opacity: .8; margin-left: 4px; } .wnote { margin: 0 2px 10px; } .oth { margin-left: 6px; color: var(--accent); font-weight: 600; cursor: pointer; text-decoration: underline; }
    .cbadge { display: inline-block; min-width: 18px; padding: 0 5px; margin-left: 4px; border-radius: 9px; background: var(--crit); color: #fff; font-size: 11px; line-height: 18px; text-align: center; }`],
})
export class BuildingPage implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private modal = inject(ModalController);
  private alert = inject(AlertController);
  private toast = inject(ToastController);
  readonly session = inject(Session);
  readonly id = input.required<string>();
  /** ?tab=accounts and so on, from Portfolio's Needs attention. */
  readonly qtab = input<string | undefined>(undefined, { alias: 'tab' });
  /** V19.2: ?quote=<work id> opens Quotes ready to ask for quotes for that work. */
  readonly qquote = input<string | undefined>(undefined, { alias: 'quote' });
  /** V19.5: ?spot=<id> highlights that item on the tab (from a notification). */
  readonly focusPo = signal<string | null>(null);
  readonly qspot = input<string | undefined>(undefined, { alias: 'spot' });
  readonly bsub = computed(() => { const m = this.session.me(); if (!m) return ''; return this.session.staff() ? `${m.short_name}, ${m.title || CO.short}` : `${this.myUnit() ? 'Flat ' + this.myUnit()!.unit + ' · ' : ''}${m.role === 'leaseholder' ? 'Leaseholder' : 'Resident'}`; });
  readonly tab = signal<Tab>('overview');
  readonly quoteContract = signal<ContractSeed | null>(null);
  readonly focusCal = signal<string | null>(null);
  readonly focusContract = signal<string | null>(null);
  readonly q = signal('');
  /** V23.5: typing a works order number brings the orders to the top. */
  readonly orderFirst = computed(() => /\d{3,}/.test(this.q()));
  readonly b = signal<Building | null>(null);
  readonly loaded = signal(false);
  readonly tasks = signal<Task[]>([]);
  readonly units = signal<Unit[]>([]);
  readonly budget = signal<BudgetLine[]>([]);
  readonly history = signal<Activity[]>([]);
  readonly period = inject(Period);
  readonly shownHistory = computed(() => this.history().filter(a => this.period.in(a.at)));
  readonly people = signal<Profile[]>([]);
  readonly staff = this.session.staff;
  readonly money = money; readonly when = when; readonly fmtDate = fmtDate; readonly abs = Math.abs;
  readonly complaints = signal<Complaint[]>([]);
  readonly reportsList = signal<ResidentReport[]>([]);
  readonly newReports = computed(() => this.reportsList().filter(r => r.status === 'Received').length);
  readonly openComplaints = computed(() => this.complaints().filter(c => c.status === 'Received').length);
  readonly open = computed(() => this.tasks().filter(t => t.stage < 4).sort((a, z) => (a.due ?? '9').localeCompare(z.due ?? '9')));
  readonly done = computed(() => this.tasks().filter(t => t.stage === 4 && this.period.in(t.updated_at)));
  readonly overdue = computed(() => this.open().filter(t => t.due && t.due < today()));
  readonly attention = computed(() => this.open().filter(t => (t.due && t.due < today()) || t.priority === 'Critical' || t.priority === 'High'));
  readonly shownOpen = computed(() => { const q = this.q().toLowerCase(); return q ? this.open().filter(t => (t.title + ' ' + (t.ref ?? '') + ' ' + t.category).toLowerCase().includes(q)) : this.open(); });
  /** V23.11: works on one side, the team's everyday tasks on the other. Residents see one list, as before. */
  readonly picked = signal<WorkKind>('Work');
  readonly side = computed<WorkKind>(() => !this.staff() || this.orderFirst() ? 'Work' : this.picked());
  private on(t: Task, k: WorkKind) { return !this.staff() || kindOf(t) === k; }
  readonly sideOpen = computed(() => this.shownOpen().filter(t => this.on(t, this.side())));
  readonly sideDone = computed(() => this.done().filter(t => this.on(t, this.side())));
  countOf(k: WorkKind) { return this.open().filter(t => this.on(t, k)).length; }
  readonly otherHits = computed(() => this.shownOpen().filter(t => !this.on(t, this.side())).length);
  pickSide(k: WorkKind) { if (this.orderFirst()) this.q.set(''); this.picked.set(k); }
  private readonly orders = signal<Record<string, string> | null>(null);
  setOrders(L: PurchaseOrder[]) { const o: Record<string, string> = {}; for (const p of L) if (p.task_id && !['Rejected', 'Cancelled'].includes(p.status)) o[p.task_id] = o[p.task_id] ? o[p.task_id] + ', ' + p.ref : p.ref ?? ''; this.orders.set(o); }
  orderOf(t: Task) { const o = this.orders(); return !this.staff() || !o || kindOf(t) === 'Task' ? null : o[t.id] ?? (t.stage < 4 ? '' : null); }
  /** The item a notification or the calendar points at decides which side opens. */
  private readonly wanted = signal<string | null>(null);
  readonly owing = computed(() => this.units().filter(u => u.balance > 0).sort((a, z) => z.balance - a.balance));
  readonly arrears = computed(() => this.owing().reduce((s, u) => s + u.balance, 0));
  readonly quoteHeads = computed(() => [...new Set(this.curBudget().map(h => h.heading))]);
  readonly curBudget = computed(() => this.budget().filter(h => h.year_end === yearEndOf(today(), yeMonth(this.b()))));
  readonly poFor = signal<string | null>(null);
  readonly bank = signal<any>(null);
  readonly ref = payRef;
  readonly lhHead = signal<string | null>(null);
  get ye() { return yearEndOf(today(), yeMonth(this.b())); }
  readonly myShares = signal<Apportionment[]>([]);
  /** A leaseholder's share of one budget line: their percentage of its schedule, or an equal share when no schedules are set. */
  shareOf(h: BudgetLine, bl: Building) { const a = this.myShares().find(x => x.schedule_id === h.schedule_id); return h.schedule_id ? (a ? h.budget * a.pct / 100 : 0) : h.budget / (bl.units_count || 1); }
  private router = inject(Router);
  readonly myNotes = signal<Notice[]>([]);
  async openNote(n: Notice) { await this.api.markRead([n.id]).catch(() => undefined); this.myNotes.set(this.myNotes().filter(x => x.id !== n.id)); if (n.link) openLink(this.router, n.link); }
  async readMine() { await this.api.markRead(this.myNotes().map(n => n.id)).catch(() => undefined); this.myNotes.set([]); }
  readonly spend = signal<Spend[]>([]);
  readonly money2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
  fmtD(d: string) { return fmtDate(d.slice(0, 10)); }
  spendOf(h: string) { return this.spend().filter(v => v.heading === h); }
  async dd(yes: boolean) {
    try { await this.api.wantDirectDebit(yes); await this.load(); (await this.toast.create({ message: yes ? 'Thank you. We have noted that you would like Direct Debit.' : 'Noted. You are off the Direct Debit list.', duration: 2500 })).present(); }
    catch (e: any) { (await this.toast.create({ message: e.message, duration: 3000, color: 'danger' })).present(); }
  }
  repSubject = ''; repBody = '';
  async worksExcel(b: Building) { await worksExcel(this.api, [b], this.people(), this.session.label(), this.period); }
  readonly myDemands = signal<Demand[]>([]);
  /** The administration charge schedule, once every part of it is filled in. */
  readonly adminForm = signal<Record<string, any> | null>(null);
  myAdmin(f: Record<string, any>) { return formsPdf(`Administration_charge_schedule_${fileSafeD(this.b()?.name ?? '')}`, [adminJob(f)], null, this.session.label()); }
  async myDemandPdf(b: Building, u: Unit, d: Demand) {
    const st = await this.api.demandSettings().catch(() => null);
    await demandFiles(this.api, `Demand_${fileSafeD(d.ref)}`, [{ d, b, u, bank: this.bank(), ref: payRef(b, u), summary: (u.use ?? 'Residential') === 'Residential' && d.amount > 0 ? st?.summary ?? null : null }], this.session.label());
  }
  async myStatement(b: Building, u: Unit) {
    const d = await statementData(this.api, b);
    await statementPdf([buildStatement(b, u, d.budget, d.tx, d.manual, d.bank, d.shares, d.schedules, d.demands, d.adjustments)], this.session.label());
  }
  async report(b: Building) {
    if (!this.repSubject.trim() || !this.repBody.trim()) { (await this.toast.create({ message: 'Say what the problem is and where.', duration: 2500, color: 'danger' })).present(); return; }
    try { await this.api.report(b.id, this.repSubject.trim(), this.repBody.trim()); this.repSubject = ''; this.repBody = ''; (await this.toast.create({ message: 'Sent. The team will be in touch.', duration: 2500 })).present(); }
    catch (e: any) { (await this.toast.create({ message: e.message, duration: 3000, color: 'danger' })).present(); }
  }
  readonly myUnit = computed(() => this.units().find(u => u.id === this.session.me()?.unit_id) ?? null);
  readonly lead = computed(() => { const p = this.people().find(x => x.id === this.b()?.lead_id); return p ? p.full_name : ''; });
  private off?: () => void;

  constructor() {
    addIcons({ add });
    effect(() => { this.id(); const t = (this.qtab() as Tab) ?? 'overview', s = this.qspot(); this.q.set(''); this.show(t, s ?? null); if (s) spotlight(s); this.load(); });
    /* V23.3: a notification or link opened while already here: always switch to its tab and show the item. */
    effect(() => { const a = arrival(); if (a.n === this.seen) return; this.seen = a.n; if (linkPath(a.url) === '/buildings/' + this.id()) untracked(() => { this.q.set(''); this.show((linkParam('tab', a.url) as Tab) ?? 'overview', linkParam('spot', a.url)); }); });
  }
  private seen = arrival().n;
  private readonly _side = effect(() => { const w = this.wanted(), t = w ? this.tasks().find(x => x.id === w) : null; if (t) untracked(() => { this.picked.set(kindOf(t)); this.wanted.set(null); }); });
  private show(t: Tab, spot: string | null) {
    this.tab.set(this.session.auditor() && !['accounts', 'client', 'contracts', 'compliance', 'history'].includes(t) ? 'accounts' : t);
    this.picked.set('Work'); this.wanted.set(t === 'works' ? spot : null);
    if (spot && t === 'contracts') this.focusContract.set(spot);
    this.focusCal.set(null); if (spot && t === 'calendar') setTimeout(() => this.focusCal.set(spot));
    this.focusPo.set(null); if (spot && t === 'accounts') setTimeout(() => this.focusPo.set(spot));
  }
  async ngOnInit() { this.off = this.api.onChange((t, i) => { if (t === 'tasks' && i?.rows?.length) this.applyTasks(i.rows); if (['all', 'buildings', 'tasks', 'units', 'budget_lines', 'profiles', 'notices', 'notice_reads', 'complaints', 'resident_reports', 'bank_accounts', 'demands', 'apportionments'].includes(t) && concerns(i, this.id())) this.load(); }); }
  ngOnDestroy() { this.off?.(); }
  /** V20.6: changed works from the live feed show straight away; the full reload that follows only confirms them. */
  private applyTasks(rows: any[]) {
    const id = this.id(); let l = this.tasks();
    for (const r of rows) {
      if (!r?.id) continue;
      if (r._deleted || r.building_id !== id) { l = l.filter(x => x.id !== r.id); continue; }
      const i = l.findIndex(x => x.id === r.id);
      l = i >= 0 ? l.map(x => x.id === r.id ? { ...x, ...r } : x) : [r as Task, ...l];
    }
    this.tasks.set(l);
  }
  /** V20.4: only the newest load is shown, so a slower earlier answer can never overwrite it. A building that comes back
      missing (account still loading) is asked for again before the page says so. */
  private seq = 0; private miss = 0;
  async load() {
    const id = this.id(), n = ++this.seq;
    const [bs, t, u, bud, p] = await Promise.all([this.api.buildings(), this.api.tasks({ buildingId: id }), this.api.units(id), this.api.budget(id), this.api.people()]);
    if (n !== this.seq) return;
    const found = bs.find(x => x.id === id) ?? null;
    if (!found && this.miss < 3) { this.miss++; setTimeout(() => { if (n === this.seq) this.load(); }, 600 * this.miss); return; }
    this.miss = 0;
    this.b.set(found); this.loaded.set(true); this.tasks.set(t); this.units.set(u); this.budget.set(bud); this.people.set(p);
    if (!this.session.staff()) this.myNotes.set((await this.api.notices().catch(() => [])).filter(n => !n.read_at).slice(0, 5));
    if (this.session.me()?.role === 'leaseholder') { this.api.forms(id).then(F => { const f = formOf(F, 'admin'); this.adminForm.set(Object.keys(f).length && !missing(ADMIN, f).length ? f : null); }).catch(() => {}); this.bank.set(await this.api.bankAccount(id)); this.spend.set(await this.api.buildingSpend(id)); this.myShares.set(await this.api.apportionments(id).catch(() => [])); this.myDemands.set(await this.api.demands(id).catch(() => [])); }
    if (this.session.canEdit()) { this.complaints.set(await this.api.list<Complaint>('complaints', id).catch(() => [])); this.reportsList.set(await this.api.reports(id).catch(() => [])); }
    if (this.staff()) this.history.set((await this.api.activity({ buildingId: id, limit: 150 })).filter(a => !(a.table_name === 'inspections' && a.action === 'update' && a.after?.status === a.before?.status)));
  }
  raisePo(taskId: string) { this.poFor.set(null); this.tab.set('accounts'); setTimeout(() => this.poFor.set(taskId)); }
  pct(h: BudgetLine) { return h.budget ? Math.round(h.actual / h.budget * 100) : 0; }
  minPct(h: BudgetLine) { return Math.min(100, this.pct(h)); }
  name(id: string | null) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'Someone'; }
  open1(t: Task) { openTask(this.modal, t, this.people()); }
  /** From the calendar (and other links): switch to the tab and highlight the item; a work opens straight away. */
  goTo(g: { tab: string; id: string }) {
    if (g.tab === 'works') { const t = this.tasks().find(x => x.id === g.id); this.tab.set('works'); this.q.set(''); if (t) this.picked.set(kindOf(t)); spotlight(g.id); if (t) this.open1(t); return; }
    if (g.tab === 'contracts') this.focusContract.set(g.id);
    if (g.tab === 'accounts') { this.focusPo.set(g.id); this.tab.set('accounts'); return; }
    this.tab.set(g.tab as Tab); spotlight(g.id);
  }
  async add() { const t = await newTask(this.modal, this.id(), this.side()); if (t) { this.picked.set(kindOf(t)); await this.load(); confirmFx('created');
    const side = kindOf(t) === 'Task' ? 'Tasks' : 'Works'; (await this.toast.create({ message: t.due ? `Added to ${side} and to the calendar, ${fmtDate(t.due)}. The building's team is told.` : `Added to ${side}. It has no due date, so it is not on the calendar.`, duration: 3500 })).present(); } }
  async tick(t: Task) {
    const to = t.stage === 4 ? 0 : 4;
    /* V20.6: the work moves the instant "Yes" is tapped (not after the window closes); the server confirms in the
       background and the change is undone, with the reason, if it refuses. */
    const go = () => {
      const before = this.tasks(); this.tasks.update(l => l.map(x => x.id === t.id ? { ...x, stage: to, updated_at: new Date().toISOString() } : x));
      if (to === 4) confirmFx('done'); else this.toast.create({ message: 'Reopened', duration: 2000 }).then(x => x.present());
      this.api.updateTask(t.id, { stage: to }).then(() => this.load()).catch(async (e: any) => { this.tasks.set(before); (await this.toast.create({ message: 'Not saved: ' + e.message, duration: 4000, color: 'danger' })).present(); });
    };
    const a = await this.alert.create({ header: 'Check your work', message: to === 4 ? `Mark "${t.title}" as completed?` : `Reopen "${t.title}"?`, buttons: [{ text: 'Go back', role: 'cancel' }, { text: to === 4 ? 'Yes, completed' : 'Yes, reopen', role: 'confirm', handler: () => { go(); } }] });
    await a.present();
  }
  describe(a: Activity) {
    const title = a.after?.title ?? a.before?.title ?? this.tasks().find(t => t.id === a.row_id)?.title ?? '';
    if (a.table_name === 'tasks') return a.action === 'insert' ? `${a.after?.['kind'] === 'Task' ? 'Task' : 'Work'} added: ${title}` : a.before?.stage !== a.after?.stage ? `${title}: moved to ${STAGES[a.after?.stage]}` : a.before?.['kind'] && a.before?.['kind'] !== a.after?.['kind'] ? `${title}: moved to ${a.after?.['kind'] === 'Task' ? 'Tasks' : 'Works'}` : `${title}: details updated`;
    if (a.table_name === 'task_steps') return `${title || 'Work'}: checklist ${a.action === 'insert' ? 'step added' : a.action === 'delete' ? 'step removed' : a.after?.done ? 'step done' : 'step reopened'}`;
    if (a.table_name === 'task_notes') return `${title || 'Work'}: note added`;
    const nm = a.after?.name ?? a.before?.name ?? a.after?.item ?? a.before?.item ?? a.after?.what ?? '';
    if (a.table_name === 'assets') return a.action === 'insert' ? `Asset added: ${nm}` : a.before?.last_service !== a.after?.last_service ? `${nm} serviced` : `${nm}: details updated`;
    if (a.table_name === 'compliance') return a.before?.last_done !== a.after?.last_done ? `${nm}: renewal recorded` : `${nm}: updated`;
    if (a.table_name === 'key_dates') return a.action === 'insert' ? `Added to the calendar: ${nm}` : `${nm}: date changed`;
    if (a.table_name === 'legal_matters') return a.action === 'insert' ? `Legal matter opened: ${title}` : a.before?.stage !== a.after?.stage ? `${title}: ${legalStages(a.after?.type)[a.after?.stage]}` : `${title}: note added`;
    if (a.table_name === 'inspections') return a.action === 'insert' ? 'Site inspection started' : a.after?.status === 'Completed' && a.before?.status !== 'Completed' ? 'Site inspection completed' : 'Site inspection checks saved';
    if (a.table_name === 'documents') return a.action === 'insert' ? `Document added: ${nm}` : a.action === 'delete' ? `Document removed: ${a.before?.['name'] ?? nm}` : a.before?.['visibility'] !== a.after?.['visibility'] ? `Document ${nm}: now seen by ${String(a.after?.['visibility']).toLowerCase()}` : !a.before?.['storage_path'] && a.after?.['storage_path'] ? `Document ${nm}: file added` : `Document ${nm}: details updated`;
    if (a.table_name === 'letters') return `Letter to Flat ${this.units().find(u => u.id === a.after?.unit_id)?.unit ?? ''}: ${a.after?.subject ?? ''}`;
    if (a.table_name === 'units') return a.before?.balance !== a.after?.balance ? `Flat ${a.after?.unit}: balance ${money(a.after?.balance)}` : `Flat ${a.after?.unit}: details updated`;
    if (a.table_name === 'invoices') return a.action === 'insert' ? `Invoice entered: ${money(a.after?.amount)} from ${a.after?.supplier}` : a.before?.status !== a.after?.status ? `Invoice ${money(a.after?.amount)} from ${a.after?.supplier}: ${String(a.after?.status).toLowerCase()}` : 'Invoice updated';
    if (['adjustments', 'payment_runs', 'building_forms', 'future_notices'].includes(a.table_name) && a.after?.summary) return a.after.summary;
    if (a.table_name === 'purchase_orders') return a.action === 'insert' ? `Order ${a.after?.ref} raised: ${money(a.after?.amount)}` : `Order ${a.after?.ref}: ${String(a.after?.status).toLowerCase()}`;
    if (a.table_name === 'budget_lines' && a.after?.summary) return a.after.summary;
    if (a.table_name === 'budget_lines' && Array.isArray(a.after)) return 'Accounts updated from an Excel upload';
    if (a.table_name === 'budget_lines') return `${a.after?.heading}: spent now ${money(a.after?.actual)}`;
    if (a.table_name === 'buildings') return a.before && JSON.stringify(a.before.site) !== JSON.stringify(a.after?.site) ? 'Site information updated' : 'Building facts updated';
    if (a.table_name === 'task_files') return `${title || 'Work'}: file added`;
    return `${a.table_name} ${a.action}`;
  }
}
