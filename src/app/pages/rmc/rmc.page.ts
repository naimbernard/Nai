import { CO } from '../../shared/company';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonContent, IonInput, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Notice, REPORT_TYPES, reportLabel, STAGES } from '../../core/models';
import { Session } from '../../core/session';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(+n || 0);
const fd = (d: string | null | undefined) => d ? new Date(d.length <= 10 ? d + 'T12:00:00Z' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const ft = (d: string | null | undefined) => d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
type Tab = 'works' | 'request' | 'compliance' | 'money' | 'reports';

/** V19: the account of a building's resident management company. What it shows follows the access the CEO set. */
@Component({
  selector: 'app-rmc',
  imports: [FormsModule, IonContent, IonButton, IonCheckbox, IonInput, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <ion-content>
    <header class="head">
      <div class="brand">{{ co.short }} <span>RMC</span><small>{{ d()?.company || 'Resident management company' }} · {{ session.me()?.full_name }}{{ d()?.position ? ', ' + d()?.position : '' }}</small></div>
      <div class="hr">
        <button class="bell" (click)="bell.set(!bell())" [attr.aria-label]="unread().length + ' new notifications'"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>@if (unread().length) { <b>{{ unread().length }}</b> }</button>
        <ion-button size="small" fill="outline" color="light" (click)="session.signOut()">Sign out</ion-button>
      </div>
    </header>
    <main class="wrap">
      @if (bell()) {
        <section class="card">
          <div class="row"><h2>Notifications</h2>@if (unread().length) { <ion-button size="small" fill="clear" (click)="seen()">Mark all as read</ion-button> }</div>
          @for (n of notes(); track n.id) { <p class="nt" [class.new]="!n.read_at">{{ n.body }}<span class="muted"> · {{ ft(n.created_at) }}</span></p> } @empty { <p class="muted">Nothing yet.</p> }
        </section>
      }
      @if (loaded() && !d()) {
        <section class="card"><h2>Your RMC account is switched off</h2><p>Contact {{ co.short }} if you think this is a mistake.</p></section>
      } @else if (d(); as x) {
        <section class="card hero">
          <div><h1>{{ x.building.name }}</h1><p class="muted">{{ addr(x.building) }}</p></div>
          @if (x.manager) { <div class="mgr"><span class="muted small">Your property manager</span><b>{{ x.manager.name }}</b><span class="small">{{ x.manager.title }}</span>@if (x.manager.phone) { <a [href]="'tel:' + x.manager.phone">{{ x.manager.phone }}</a> }@if (x.manager.email) { <a [href]="'mailto:' + x.manager.email">{{ x.manager.email }}</a> }</div> }
        </section>
        <div class="tiles">
          @if (x.works) { <button class="tile" (click)="tab.set('works')"><b>{{ openWorks().length }}</b><span>works in progress</span></button> }
          @if (x.compliance) { <button class="tile" [class.bad]="overdue()" (click)="tab.set('compliance')"><b>{{ overdue() ? overdue() + ' overdue' : 'All in date' }}</b><span>compliance</span></button> }
          @if (x.budget) { <button class="tile" (click)="tab.set('money')"><b>{{ pct(spent(), budgetTotal()) }}%</b><span>of the budget spent</span></button> }
          @if (x.reports) { <button class="tile" (click)="tab.set('reports')"><b>{{ openReports() }}</b><span>open resident reports</span></button> }
        </div>
        <ion-segment [value]="tab()" (ionChange)="tab.set($any($event.detail.value))" scrollable>
          @if (x.works) { <ion-segment-button value="works">Works</ion-segment-button> }
          @if (x.perms.works_request) { <ion-segment-button value="request">Request a job</ion-segment-button> }
          @if (x.compliance) { <ion-segment-button value="compliance">Compliance</ion-segment-button> }
          @if (x.budget || x.invoices || x.arrears) { <ion-segment-button value="money">Money</ion-segment-button> }
          @if (x.reports) { <ion-segment-button value="reports">Resident reports</ion-segment-button> }
        </ion-segment>

        @switch (tab()) {
          @case ('works') {
            <section class="card">
              <h2>Works</h2>
              <p class="muted small">Works in progress at {{ x.building.name }}, and those completed in the last 30 days.{{ x.perms.works_comment ? ' Open a work to talk to the team about it.' : '' }}</p>
              @for (w of x.works ?? []; track w.id) {
                <div class="wk" [class.on]="sel() === w.id">
                  <button class="wh" (click)="pick(w.id)">
                    <div><b>{{ w.title }}</b><span class="muted small"> {{ w.category }}{{ w.due ? ' · due ' + fd(w.due) : '' }}</span>@if (w.comments) { <span class="pill">{{ w.comments }} comment{{ w.comments === 1 ? '' : 's' }}</span> }</div>
                    <span [class]="'pill ' + (w.stage === 4 ? 'ok' : '')">{{ stages[w.stage] }}</span>
                  </button>
                  <div class="bar"><span [style.width.%]="(w.stage / 4) * 100"></span></div>
                  @if (sel() === w.id) {
                    @if (w.description) { <p>{{ w.description }}</p> }
                    <div class="msgs">@for (m of thread(); track m.id) { <div class="m" [class.st]="m.staff" [class.me]="m.mine"><div class="b">{{ m.body }}</div><div class="w">{{ m.who }} · {{ ft(m.at) }}</div></div> } @empty { @if (x.perms.works_comment) { <p class="small muted">No comments yet.</p> } }</div>
                    @if (x.perms.works_comment && w.stage < 4) {
                      <ion-textarea fill="outline" label="Comment to the team" labelPlacement="stacked" [(ngModel)]="draft" [autoGrow]="true" maxlength="1000" placeholder="For example, a question about timing or access" />
                      <div class="actions"><ion-button size="small" (click)="comment(w)" [disabled]="!draft.trim()">Send</ion-button></div>
                    }
                  }
                </div>
              } @empty { <p class="muted">No works at the moment.</p> }
            </section>
          }
          @case ('request') {
            <section class="card">
              <h2>Request a job</h2>
              <p class="muted small">It goes to the {{ x.building.name }} team in their Reports (BR) list, marked as from the RMC. You can follow it below.</p>
              <div class="grid2">
                <ion-select fill="outline" label="What is it?" labelPlacement="stacked" interface="popover" [(ngModel)]="f.category">@for (c of types; track c) { <ion-select-option [value]="c">{{ c }}</ion-select-option> }</ion-select>
                <ion-input fill="outline" label="Where?" labelPlacement="stacked" [(ngModel)]="f.location" maxlength="120" placeholder="e.g. Front railings" />
              </div>
              <ion-input fill="outline" label="In a few words" labelPlacement="stacked" [(ngModel)]="f.subject" maxlength="120" />
              <ion-textarea fill="outline" label="Details" labelPlacement="stacked" [(ngModel)]="f.details" [autoGrow]="true" maxlength="2000" />
              <ion-checkbox [(ngModel)]="urgent" labelPlacement="end">Urgent</ion-checkbox>
              <div class="actions"><ion-button (click)="request()">Send request</ion-button></div>
              <h3>Your requests</h3>
              @for (q of x.my_requests ?? []; track q.id) { <div class="rq"><div><span class="ref">{{ q.ref }}</span> <b>{{ q.subject }}</b><span class="muted small"> · {{ fd(q.created_at) }}</span></div><span class="pill">{{ label(q.status) }}</span>@if (q.response) { <p class="small">{{ q.response }}</p> }</div> }
              @empty { <p class="muted small">No requests yet.</p> }
            </section>
          }
          @case ('compliance') {
            <section class="card">
              <h2>Compliance</h2>
              <table class="t"><thead><tr><th>Item</th><th>Last done</th><th>Next due</th><th>Status</th></tr></thead><tbody>
                @for (c of x.compliance ?? []; track $index) { <tr><td>{{ c.item }}</td><td>{{ fd(c.last_done) || '' }}</td><td>{{ fd(c.due) || 'Not set' }}</td><td><span [class]="'pill ' + (c.status === 'OK' ? 'ok' : c.status === 'Due soon' ? 'warn' : 'bad')">{{ c.status }}</span></td></tr> }
              </tbody></table>
              <h3>Site inspections</h3>
              @for (i of x.inspections ?? []; track $index) { <p class="small">{{ fd(i.completed_at) }} · {{ i.checks }} checks · {{ i.issues ? i.issues + ' issue' + (i.issues === 1 ? '' : 's') + ' found, raised as works' : 'no issues' }}</p> }
              @empty { <p class="muted small">No completed inspections yet.</p> }
            </section>
          }
          @case ('money') {
            @if (x.budget; as bd) {
              <section class="card">
                <h2>Budget and spend</h2>
                <p class="muted small">Service charge year to {{ fd(bd.year_end) }}. Spent {{ gbp(spent()) }} of {{ gbp(budgetTotal()) }}. Reserve fund {{ gbp(bd.reserve) }}.</p>
                @for (l of bd.lines; track l.heading) {
                  <div class="bl"><div class="bt"><span>{{ l.heading }}</span><span>{{ gbp(l.spent) }} <span class="muted">of {{ gbp(l.budget) }}</span></span></div>
                    <div class="bar"><span [class.over]="+l.spent > +l.budget" [style.width.%]="min(100, pct(l.spent, l.budget))"></span></div></div>
                }
              </section>
            }
            @if (x.arrears; as a) { <section class="card"><h2>Arrears</h2><p><b>{{ gbp(a.total) }}</b> owed by leaseholders across {{ a.flats }} flat{{ a.flats === 1 ? '' : 's' }}.</p><p class="muted small">{{ co.short }} follows up arrears. Who owes what stays confidential.</p></section> }
            @if (x.invoices) {
              <section class="card"><h2>Supplier invoices</h2>
                <table class="t"><thead><tr><th>Date</th><th>Supplier</th><th>Heading</th><th class="r">Amount</th><th>Status</th></tr></thead><tbody>
                  @for (i of x.invoices; track $index) { <tr><td>{{ fd(i.date) }}</td><td>{{ i.supplier }}</td><td>{{ i.heading }}</td><td class="r">{{ gbp(i.amount) }}</td><td>{{ i.paid_on ? 'Paid ' + fd(i.paid_on) : i.status }}</td></tr> }
                </tbody></table></section>
            }
          }
          @case ('reports') {
            <section class="card">
              <h2>Resident reports</h2>
              <p class="muted small">Maintenance reported by residents, without names or flats.</p>
              @for (r of x.reports ?? []; track r.ref) { <div class="rq"><div><span class="ref">{{ r.ref }}</span> <b>{{ r.subject }}</b>@if (r.urgency === 'Urgent') { <span class="pill bad">Urgent</span> }@if (r.from_rmc) { <span class="pill">From the RMC</span> }<span class="muted small"> · {{ r.category }}{{ r.location ? ', ' + r.location : '' }} · {{ fd(r.created_at) }}</span></div><span class="pill">{{ label(r.status) }}</span></div> }
              @empty { <p class="muted small">No recent reports.</p> }
            </section>
          }
        }
        <p class="muted small foot">What this account shows is set by {{ co.short }} for {{ x.building.name }}. Residents' personal details and individual balances are never shown.</p>
      }
    </main>
  </ion-content>`,
  styles: [`
    :host { --lime: #9DC33C; --char: #3A3E42; }
    .head { position: sticky; top: 0; z-index: 5; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 18px; background: var(--char); color: #fff; border-bottom: 4px solid var(--lime); }
    .brand { font: 700 18px var(--head, Montserrat, sans-serif); } .brand span { color: var(--lime); } .brand small { display: block; font: 400 12.5px var(--body, inherit); opacity: .8; margin-top: 2px; }
    .hr { display: flex; align-items: center; gap: 8px; } .bell { position: relative; background: transparent; border: 0; color: #fff; display: grid; place-items: center; cursor: pointer; min-width: 44px; min-height: 44px; }
    .bell b { position: absolute; top: 2px; right: 0; background: #d33; color: #fff; font: 700 11px sans-serif; border-radius: 99px; padding: 1px 6px; }
    .wrap { max-width: 1000px; margin: 0 auto; padding: 16px 14px 60px; }
    .card { background: var(--surface, #fff); border: 1px solid var(--line, #e3e5e8); border-radius: 14px; padding: 16px; margin: 0 0 14px; }
    h1 { font: 800 22px var(--head, Montserrat, sans-serif); margin: 0; } h2 { font-size: 17px; margin: 0 0 8px; } h3 { font-size: 14.5px; margin: 18px 0 8px; }
    .muted { color: var(--muted, #6b7178); } .small { font-size: 13px; } .row { display: flex; justify-content: space-between; align-items: center; }
    .nt { margin: 6px 0; } .nt.new { font-weight: 600; }
    .hero { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; } .mgr { display: flex; flex-direction: column; gap: 2px; text-align: right; } .mgr a { color: var(--accent, #5a7f0e); font-size: 13px; }
    @media (max-width: 600px) { .mgr { text-align: left; } }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 0 0 14px; }
    .tile { text-align: left; background: var(--surface, #fff); border: 1px solid var(--line, #e3e5e8); border-radius: 12px; padding: 12px 14px; cursor: pointer; color: inherit; font: inherit; }
    .tile b { display: block; font: 800 20px var(--head, Montserrat, sans-serif); } .tile span { font-size: 12.5px; color: var(--muted, #6b7178); } .tile.bad b { color: #c0392b; }
    ion-segment { margin: 0 0 14px; }
    .wk { border-top: 1px solid var(--line, #e3e5e8); padding: 10px 0; } .wh { display: flex; justify-content: space-between; gap: 10px; width: 100%; background: none; border: 0; text-align: left; font: inherit; color: inherit; cursor: pointer; padding: 0; }
    .pill { display: inline-block; font-size: 12px; padding: 2px 9px; border-radius: 99px; background: rgba(127,127,127,.12); margin-left: 6px; white-space: nowrap; } .pill.ok { background: #e3f1cf; color: #3c5a0a; } .pill.warn { background: #fdf0d5; color: #8a5a00; } .pill.bad { background: #fbe0dc; color: #a12a1b; }
    .bar { height: 7px; border-radius: 99px; background: var(--line, #e3e5e8); overflow: hidden; margin: 8px 0 2px; } .bar span { display: block; height: 100%; background: var(--lime); } .bar span.over { background: #c0392b; }
    .msgs { display: flex; flex-direction: column; gap: 8px; margin: 10px 0; } .m { max-width: 85%; } .m .b { background: rgba(127,127,127,.1); padding: 8px 12px; border-radius: 12px 12px 12px 4px; white-space: pre-wrap; }
    .m.me { align-self: flex-end; } .m.me .b { background: rgba(157,195,60,.22); border-radius: 12px 12px 4px 12px; } .m .w { font-size: 11px; color: var(--muted, #6b7178); margin-top: 2px; } .m.me .w { text-align: right; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; } ion-input, ion-textarea, ion-select { margin-bottom: 10px; }
    .actions { display: flex; gap: 8px; margin-top: 8px; }
    .rq { border-top: 1px solid var(--line, #e3e5e8); padding: 10px 0; display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; } .rq p { width: 100%; margin: 4px 0 0; }
    .ref { font: 700 12px var(--body); color: var(--muted, #6b7178); background: rgba(127,127,127,.1); padding: 2px 7px; border-radius: 6px; }
    .t { width: 100%; border-collapse: collapse; font-size: 14px; } .t th, .t td { text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--line, #e3e5e8); } .t th { font-size: 12px; color: var(--muted, #6b7178); font-weight: 600; } .t .r { text-align: right; }
    .bl { margin: 10px 0; } .bt { display: flex; justify-content: space-between; gap: 10px; font-size: 14px; }
    .foot { text-align: center; margin-top: 20px; }
  `],
})
export class RmcPage implements OnInit, OnDestroy {
  readonly co = CO;
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); readonly session = inject(Session);
  readonly d = signal<any>(null); readonly loaded = signal(false); readonly tab = signal<Tab>('works'); readonly sel = signal<string | null>(null); readonly thread = signal<any[]>([]);
  readonly notes = signal<Notice[]>([]); readonly bell = signal(false);
  readonly unread = computed(() => this.notes().filter(n => !n.read_at));
  readonly stages = STAGES; readonly types = REPORT_TYPES; readonly label = reportLabel; gbp = gbp; fd = fd; ft = ft; min = Math.min;
  readonly openWorks = computed(() => (this.d()?.works ?? []).filter((w: any) => w.stage < 4));
  readonly overdue = computed(() => (this.d()?.compliance ?? []).filter((c: any) => c.status === 'Overdue' || c.status === 'Missing').length);
  readonly budgetTotal = computed(() => (this.d()?.budget?.lines ?? []).reduce((n: number, l: any) => n + +l.budget, 0));
  readonly spent = computed(() => (this.d()?.budget?.lines ?? []).reduce((n: number, l: any) => n + +l.spent, 0));
  readonly openReports = computed(() => (this.d()?.reports ?? []).filter((r: any) => !['Resolved', 'Closed'].includes(r.status)).length);
  f = { category: 'Other', location: '', subject: '', details: '' }; urgent = false; draft = '';
  private off: any;
  async ngOnInit() { await this.load(); this.off = this.api.onChange(() => this.load()); }
  ngOnDestroy() { this.off?.(); }
  addr(b: any) { return [b.address, b.units ? b.units + ' homes' : ''].filter(x => !!x).join(' · '); }
  pct(a: number, b: number) { return b ? Math.round((+a / +b) * 100) : 0; }
  async load() {
    const [d, n] = await Promise.all([this.api.rmcPortal().catch(() => null), this.api.notices().catch(() => [])]);
    this.d.set(d); this.notes.set(n); this.loaded.set(true);
    if (d) { const first: Tab = d.works ? 'works' : d.perms?.works_request ? 'request' : d.compliance ? 'compliance' : d.budget || d.invoices || d.arrears ? 'money' : 'reports';
      const ok: Record<Tab, boolean> = { works: !!d.works, request: !!d.perms?.works_request, compliance: !!d.compliance, money: !!(d.budget || d.invoices || d.arrears), reports: !!d.reports };
      if (!ok[this.tab()]) this.tab.set(first); }
    if (this.sel()) this.thread.set(await this.api.rmcThread(this.sel()!).catch(() => []));
  }
  async pick(id: string) { this.sel.set(this.sel() === id ? null : id); this.draft = ''; this.thread.set(this.sel() ? await this.api.rmcThread(id).catch(() => []) : []); }
  async seen() { await this.api.markRead(this.unread().map(n => n.id)).catch(() => {}); await this.load(); }
  async comment(w: any) {
    const body = this.draft.trim(); if (!body) return;
    if (await this.ui.run(() => this.api.rmcComment(w.id, body).then(() => true), 'Comment sent')) { this.draft = ''; await this.load(); }
  }
  async request() {
    const f = this.f;
    if (!await this.ui.sure('Send this request?', [['What', `${f.category}: ${f.subject.trim()}`], ['Where', f.location.trim() || 'Not given'], ['Urgent', this.urgent ? 'Yes' : 'No'], ['Then', 'The building team is told straight away. You can follow it here.']], 'Yes, send')) return;
    if (await this.ui.run(() => this.api.reportRaise({ category: f.category, location: f.location.trim(), urgency: this.urgent ? 'Urgent' : 'Normal', subject: f.subject.trim(), details: f.details.trim() }, []), 'Request sent')) {
      this.f = { category: 'Other', location: '', subject: '', details: '' }; this.urgent = false; await this.load();
    }
  }
}
