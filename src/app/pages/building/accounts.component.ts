import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { AccFigs, AccountsVersion, Building, BudgetLine, Contractor, Invoice, isTop, LIMIT, Profile, PurchaseOrder, Task, Unit, yearEndOf } from '../../core/models';
import { Session } from '../../core/session';
import { addDays } from '../../shared/dates';
import { styledExcel } from '../../shared/excel';
import { fmtDate, money, today } from '../../shared/format';
import { fileSafe, tablePdf } from '../../shared/pdf';
import { Ui } from '../../shared/ui';
import { AccCheck, ACC_LAYOUT, checkAccounts, diffFigs } from '../../shared/accounts-upload';

const m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);

/** Accounts tab for staff: budget this year and previous years, supplier invoices with approvals, purchase orders, contractors, arrears. */
@Component({
  selector: 'app-accounts',
  imports: [FormsModule, IonList, IonItem, IonLabel, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <div class="tiles">
    <div class="tile"><span>Annual budget</span><b>{{ money(cur().bud) }}</b></div>
    <div class="tile"><span>Spent to date</span><b>{{ money(cur().act) }}</b></div>
    <div class="tile"><span>Committed on orders</span><b>{{ money(committed()) }}</b></div>
    <div class="tile" [class.alert]="arrears()"><span>Arrears</span><b>{{ money(arrears()) }}</b></div>
    <div class="tile"><span>Reserve fund</span><b>{{ money(b().reserve) }}</b></div>
    <div class="tile"><span>Asked for Direct Debit</span><b>{{ ddUnits().length }} of {{ units().length }}</b></div>
  </div>

  <div class="card-pad">
    <div class="row-head"><h2>Service charge accounts</h2><ion-button size="small" (click)="excel()">Download accounts, Excel</ion-button></div>
    <div class="chips">@for (y of years(); track y) { <button class="chip" [class.on]="y === year()" (click)="year.set(y)">Year to {{ fmtDate(y) }}{{ y === thisYear ? ' (this year)' : '' }}</button> }</div>
    <div class="tiles three">
      <div class="tile"><span>Budget</span><b>{{ money(sel().bud) }}</b></div>
      <div class="tile"><span>{{ live() ? 'Spent to date' : 'Actual spend' }}</span><b>{{ money(sel().act) }}</b></div>
      <div class="tile" [class.alert]="!live() && sel().bud - sel().act < 0"><span>{{ live() ? 'Left to spend' : sel().bud - sel().act >= 0 ? 'Surplus' : 'Deficit' }}</span><b>{{ money(abs(sel().bud - sel().act)) }}</b></div>
    </div>
    <div class="tablewrap"><table>
      <thead><tr><th>Heading</th><th class="n">Budget</th><th class="n">{{ live() ? 'Spent' : 'Actual' }}</th><th class="n">Variance</th></tr></thead>
      <tbody>@for (h of lines(); track h.id) { <tr class="tap" [class.sel]="head() === h.heading" (click)="head.set(head() === h.heading ? null : h.heading)"><td>{{ h.heading }}</td><td class="n">{{ money(h.budget) }}</td><td class="n">{{ money(h.actual) }}</td><td class="n" [class.bad]="h.actual > h.budget">{{ h.actual > h.budget ? 'Over ' + money(h.actual - h.budget) : money(h.budget - h.actual) + ' under' }}</td></tr> }</tbody>
    </table></div>
    <p class="muted small">{{ live() ? 'This year updates as invoices are approved.' : 'Previous year: figures as closed in the accounts.' }} Tap a heading for its detail. Invoices and orders below are for the year chosen.</p>
    @if (hd(); as d) {
      <div class="card-pad hd">
        <div class="row-head"><h3>{{ d.h.heading }}, year to {{ fmtDate(year()) }}</h3><div class="actions" style="margin:0"><ion-button size="small" fill="outline" (click)="headExcel(d)">This heading, Excel</ion-button><ion-button size="small" fill="clear" (click)="head.set(null)">Close</ion-button></div></div>
        <div class="tiles three">
          <div class="tile"><span>Budget</span><b>{{ money(d.h.budget) }}</b></div>
          <div class="tile"><span>{{ live() ? 'Spent to date' : 'Actual' }}</span><b>{{ money(d.h.actual) }}</b></div>
          <div class="tile" [class.alert]="d.after < 0"><span>{{ live() ? 'Remaining after orders' : d.h.budget >= d.h.actual ? 'Under budget' : 'Over budget' }}</span><b>{{ money(live() ? d.after : abs(d.h.budget - d.h.actual)) }}</b></div>
        </div>
        <ul class="facts">
          @if (live()) {
            <li>Committed on open orders: <b>{{ money(d.committed) }}</b></li>
            <li>Waiting for approval: <b>{{ money(d.waiting) }}</b>{{ d.waitN ? ' (' + d.waitN + ' invoice' + (d.waitN === 1 ? '' : 's') + ')' : '' }}</li>
            <li [class.bad]="d.forecast > d.h.budget">Forecast for the year at the current rate: <b>{{ money(d.forecast) }}</b>{{ d.forecast > d.h.budget ? ', over by ' + money(d.forecast - d.h.budget) : '' }}</li>
          }
          <li>Per flat: <b>{{ money2(d.perFlat) }}</b> budget, {{ money2(d.spentFlat) }} spent ({{ units().length || b().units_count }} flats)</li>
          @if (d.before > 0) { <li>Spent before records were kept on the platform (brought over from Blockman): <b>{{ money(d.before) }}</b></li> }
          @if (d.prev.length) { <li>Earlier years: @for (p of d.prev; track p.year_end; let last = $last) { {{ fmtDate(p.year_end).slice(-4) }} {{ money(p.actual) }} of {{ money(p.budget) }}{{ last ? '' : '; ' }} }</li> }
        </ul>
        <h4>Invoices ({{ d.inv.length }})</h4>
        @for (v of d.inv; track v.id) { <p class="small">{{ fmtDate(v.date) }} · {{ v.supplier }} · <b>{{ money2(v.amount) }}</b> · {{ invLabel(v) }}@if (v.description) { · {{ v.description }} }</p> } @empty { <p class="small muted">None.</p> }
        <h4>Purchase orders ({{ d.po.length }})</h4>
        @for (p of d.po; track p.id) { <p class="small">{{ p.ref }} · {{ conName(p.contractor_id) }} · <b>{{ money(p.amount) }}</b> + VAT · {{ p.status }}</p> } @empty { <p class="small muted">None.</p> }
      </div>
    }
  </div>

  @if (live()) {
    <div class="card-pad">
      <div class="row-head"><h2>Upload accounts</h2><div class="actions" style="margin:0"><ion-button size="small" fill="outline" (click)="excel()">Download to edit</ion-button><ion-button size="small" (click)="pick.click()">Upload Excel</ion-button></div></div>
      <input #pick type="file" accept=".xlsx" hidden (change)="upload($any($event.target))" />
      <p class="muted small">Download this year's accounts, change the Budget and Actual columns or the reserve fund, then upload it. You see every change before anything is saved, and every version is kept below so it can be restored.</p>
      @if (check(); as c) {
        <div class="card-pad">
          <h3>{{ c.name }}</h3>
          @for (e of c.errors; track $index) { <p class="bad small">{{ e }}</p> }
          @for (w of c.warnings; track $index) { <p class="warn small">{{ w }}</p> }
          @if (!c.errors.length) {
            @if (c.changes.length) { <p><b>{{ c.changes.length }} change{{ c.changes.length === 1 ? '' : 's' }}</b></p><ul class="facts">@for (x of c.changes; track $index) { <li>{{ x }}</li> }</ul> }
            @else { <p>No changes found. The figures in the file match the platform.</p> }
          }
          <div class="actions">@if (!c.errors.length && c.changes.length) { <ion-button (click)="applyUpload()">Apply {{ c.changes.length }} change{{ c.changes.length === 1 ? '' : 's' }}</ion-button> }<ion-button fill="clear" (click)="check.set(null)">{{ c.errors.length || !c.changes.length ? 'Close' : 'Cancel' }}</ion-button></div>
        </div>
      }
      <h3>Accounts history</h3>
      <ion-list lines="full">
        @for (v of versions(); track v.id) {
          <ion-item><ion-label class="ion-text-wrap">
            <h3>Version {{ v.n }}{{ v.n === latest() ? ' (current)' : '' }}</h3>
            <p>{{ v.n === 1 && !v.by_id ? 'Figures before the first upload' : (v.restored_from ? 'Restored from version ' + v.restored_from : v.file_name ?? 'Upload') + ' · ' + name(v.by_id) }} · {{ fmtDate(v.at.slice(0, 10)) }} {{ v.at.slice(11, 16) }}</p>
            @if (v.changes.length) { <p>{{ v.changes.slice(0, 3).join('; ') }}{{ v.changes.length > 3 ? '; and ' + (v.changes.length - 3) + ' more' : '' }}</p> }
          </ion-label>
          @if (v.n !== latest() && v.year_end === thisYear) { <ion-button slot="end" size="small" fill="outline" (click)="restore(v)">Restore</ion-button> }</ion-item>
        } @empty { <ion-item><ion-label class="muted">No uploads yet.</ion-label></ion-item> }
      </ion-list>
    </div>
  }

  <div class="card-pad">
    <div class="row-head"><h2>Supplier invoices</h2><ion-button size="small" fill="outline" (click)="invForm.set(invForm() ? null : blankInv())">{{ invForm() ? 'Cancel' : 'Add invoice' }}</ion-button></div>
    <p class="muted small">{{ yInv().length }} invoice{{ yInv().length === 1 ? '' : 's' }}, {{ money(sum(yInv())) }}. Managers approve up to {{ money(limit) }}. Anything above goes to a named approver.</p>
    @if (invForm(); as f) {
      <div class="card-pad">
        <div class="grid2">
          <ion-select label="Supplier" labelPlacement="stacked" interface="popover" [(ngModel)]="f.contractor_id" (ionChange)="pickSupplier(f)">@for (c of contractors(); track c.id) { <ion-select-option [value]="c.id">{{ c.name }}</ion-select-option> }<ion-select-option value="">Other supplier</ion-select-option></ion-select>
          @if (!f.contractor_id) { <ion-input label="Supplier name" labelPlacement="stacked" [(ngModel)]="f.supplier" /> }
          <ion-select label="Budget heading" labelPlacement="stacked" interface="popover" [(ngModel)]="f.heading">@for (h of heads(); track h) { <ion-select-option [value]="h">{{ h }}</ion-select-option> }</ion-select>
          <ion-input label="Amount (£)" labelPlacement="stacked" type="number" min="0.01" step="0.01" [(ngModel)]="f.amount" />
          <ion-input label="Invoice date" labelPlacement="stacked" type="date" [max]="today()" [(ngModel)]="f.date" />
          <ion-select label="Against purchase order" labelPlacement="stacked" interface="popover" [(ngModel)]="f.po_id" (ionChange)="pickPo(f)"><ion-select-option [value]="null">None</ion-select-option>@for (p of openPos(); track p.id) { <ion-select-option [value]="p.id">{{ p.ref }} · {{ conName(p.contractor_id) }} · {{ money(p.amount) }}</ion-select-option> }</ion-select>
          @if ((+f.amount || 0) > limit) { <ion-select label="Approver (over £5,000)" labelPlacement="stacked" interface="popover" [(ngModel)]="f.approver_id">@for (p of approvers(); track p.id) { <ion-select-option [value]="p.id">{{ p.short_name }} ({{ p.title }})</ion-select-option> }</ion-select> }
        </div>
        <ion-textarea label="What it is for" labelPlacement="stacked" [(ngModel)]="f.description" [autoGrow]="true" />
        @if (poWarn(f); as w) { <p class="warn">{{ w }}</p> }
        <div class="actions"><ion-button (click)="saveInv()">Save invoice</ion-button></div>
      </div>
    }
    <ion-list lines="full">
      @for (v of yInv(); track v.id) {
        <ion-item><ion-label class="ion-text-wrap">
          <h3>{{ money2(v.amount) }} · {{ v.supplier }}</h3>
          <p>{{ fmtDate(v.date) }} · {{ v.heading }}@if (v.description) { · {{ v.description }} }@if (v.po_id) { · order {{ poRef(v.po_id) }} }</p>
          <p>Entered by {{ name(v.requested_by) }}@if (v.approver_id) { · approver {{ name(v.approver_id) }} }@if (v.decided_by) { · {{ v.status === 'Rejected' ? 'rejected' : 'approved' }} by {{ name(v.decided_by) }} }@if (v.reason) { · "{{ v.reason }}" }</p>
          <div class="actions"><span [class]="'pill ' + invTone(v)">{{ invLabel(v) }}</span>
            @if (v.status === 'Awaiting approval' && canDecide(v)) { <ion-button size="small" (click)="decideInv(v, true)">Approve</ion-button><ion-button size="small" fill="outline" color="danger" (click)="decideInv(v, false)">Reject</ion-button> }
            @if (v.status === 'Awaiting approval' && !canDecide(v)) { <span class="small muted">Waiting for {{ v.approver_id ? name(v.approver_id) : 'a manager' }}</span> }
            @if (v.status === 'Approved') { <ion-button size="small" fill="outline" (click)="paid(v)">Mark paid</ion-button> }
          </div>
        </ion-label></ion-item>
      } @empty { <ion-item><ion-label class="muted">No invoices in this year.</ion-label></ion-item> }
    </ion-list>
  </div>

  <div class="card-pad">
    <div class="row-head"><h2>Purchase orders</h2><div class="actions" style="margin:0"><span class="pill">{{ money(committed()) }} committed</span><ion-button size="small" fill="outline" (click)="poForm.set(poForm() ? null : blankPo(null))">{{ poForm() ? 'Cancel' : 'Raise order' }}</ion-button></div></div>
    @if (poForm(); as f) {
      <div class="card-pad">
        <div class="grid2">
          <ion-select label="Contractor" labelPlacement="stacked" interface="popover" [(ngModel)]="f.contractor_id">@for (c of contractors(); track c.id) { <ion-select-option [value]="c.id">{{ c.name }}{{ insLabel(c) === 'Expired' ? ' (insurance expired)' : '' }}</ion-select-option> }</ion-select>
          <ion-select label="For work" labelPlacement="stacked" interface="popover" [(ngModel)]="f.task_id"><ion-select-option [value]="null">Not linked</ion-select-option>@for (t of openTasks(); track t.id) { <ion-select-option [value]="t.id">{{ t.title }}</ion-select-option> }</ion-select>
          <ion-select label="Budget heading" labelPlacement="stacked" interface="popover" [(ngModel)]="f.heading">@for (h of heads(); track h) { <ion-select-option [value]="h">{{ h }}</ion-select-option> }</ion-select>
          <ion-input label="Amount excluding VAT (£)" labelPlacement="stacked" type="number" min="1" [(ngModel)]="f.amount" />
          <ion-input label="Needed by" labelPlacement="stacked" type="date" [min]="today()" [(ngModel)]="f.needed_by" />
        </div>
        <ion-textarea label="Scope of work" labelPlacement="stacked" [(ngModel)]="f.scope" [autoGrow]="true" maxlength="500" />
        @if (conOf(f.contractor_id); as c) { @if (insLabel(c) !== 'Valid') { <p class="warn">{{ c.name }}: insurance {{ insLabel(c) === 'Expired' ? 'expired' : 'expires' }} {{ fmtDate(c.insurance_expiry) }}.{{ insLabel(c) === 'Expired' ? ' Orders are blocked until it is updated below.' : '' }}</p> } }
        <p class="small muted">Up to {{ money(limit) }} is issued straight away. Above that it goes to the CEO or a senior manager to approve.</p>
        <div class="actions"><ion-button (click)="savePo()">Raise order</ion-button></div>
      </div>
    }
    <ion-list lines="full">
      @for (p of yPo(); track p.id) {
        <ion-item><ion-label class="ion-text-wrap">
          <h3>{{ p.ref }} · {{ conName(p.contractor_id) }} · {{ money(p.amount) }} + VAT</h3>
          <p>{{ p.scope }}</p>
          <p>{{ p.heading }}@if (p.needed_by) { · needed by {{ fmtDate(p.needed_by) }} } · raised by {{ name(p.raised_by) }}@if (p.task_id) { · for {{ taskTitle(p.task_id) }} }@if (p.reason) { · "{{ p.reason }}" }</p>
          <div class="actions"><span [class]="'pill ' + poTone(p)">{{ p.status }}</span>
            @if (p.status === 'Awaiting approval' && top()) { <ion-button size="small" (click)="decidePo(p, true)">Approve</ion-button><ion-button size="small" fill="outline" color="danger" (click)="decidePo(p, false)">Reject</ion-button> }
            @if (p.status === 'Issued' || p.status === 'Invoiced') { <ion-button size="small" fill="outline" (click)="poPdf(p)">Order PDF</ion-button> }
            @if (p.status === 'Issued') { <ion-button size="small" fill="clear" (click)="cancelPo(p)">Cancel</ion-button> }
          </div>
        </ion-label></ion-item>
      } @empty { <ion-item><ion-label class="muted">No orders in this year.</ion-label></ion-item> }
    </ion-list>
  </div>

  <div class="card-pad">
    <div class="row-head"><h2>Contractors</h2><ion-button size="small" fill="outline" (click)="conForm.set(conForm() ? null : {})">{{ conForm() ? 'Cancel' : 'Add contractor' }}</ion-button></div>
    @if (conForm(); as f) {
      <div class="grid2">
        <ion-input label="Name" labelPlacement="stacked" [(ngModel)]="f.name" /><ion-input label="Trade" labelPlacement="stacked" [(ngModel)]="f.trade" />
        <ion-input label="Email" labelPlacement="stacked" type="email" [(ngModel)]="f.email" /><ion-input label="Phone" labelPlacement="stacked" type="tel" [(ngModel)]="f.phone" />
        <ion-input label="Insurance expires" labelPlacement="stacked" type="date" [(ngModel)]="f.insurance_expiry" />
      </div>
      <div class="actions"><ion-button (click)="saveCon()">Save contractor</ion-button></div>
    }
    <ion-list lines="full">
      @for (c of contractors(); track c.id) {
        <ion-item><ion-label class="ion-text-wrap"><h3>{{ c.name }}</h3><p>{{ c.trade }}@if (c.phone) { · {{ c.phone }} }@if (c.email) { · {{ c.email }} }</p></ion-label>
          <div slot="end" class="actions" style="margin:0"><span [class]="'pill ' + insTone(c)">{{ insLabel(c) }}{{ c.insurance_expiry ? ' · ' + fmtDate(c.insurance_expiry) : '' }}</span><ion-button size="small" fill="clear" (click)="conForm.set({ ...c })">Edit</ion-button></div></ion-item>
      }
    </ion-list>
  </div>

  <div class="card-pad">
    <h2>Arrears</h2>
    <ion-list lines="full">
      @for (u of owing(); track u.id) { <ion-item><ion-label>Flat {{ u.unit }}, {{ u.leaseholder }}</ion-label><span slot="end" class="bad">{{ money(u.balance) }}</span></ion-item> }
      @empty { <ion-item><ion-label>Nobody owes anything.</ion-label></ion-item> }
    </ion-list>
  </div>

  <div class="card-pad">
    <h2>Direct Debit interest</h2>
    <p class="muted small">Leaseholders who pressed "Yes, I would like Direct Debit" in their account.</p>
    <ion-list lines="full">
      @for (u of ddUnits(); track u.id) { <ion-item><ion-label>Flat {{ u.unit }}, {{ u.leaseholder }}</ion-label><span slot="end" class="small muted">{{ fmtDate(u.wants_dd!.slice(0, 10)) }}</span></ion-item> }
      @empty { <ion-item><ion-label class="muted">Nobody has asked yet.</ion-label></ion-item> }
    </ion-list>
  </div>`,
  styles: [`.chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 10px 0; } .chip { border: 1px solid var(--ion-color-light-shade); background: none; border-radius: 999px; padding: 4px 10px; font: inherit; font-size: 13px; color: var(--ion-text-color); cursor: pointer; }
    .chip.on { background: var(--ion-color-primary); color: var(--ion-color-primary-contrast); border-color: var(--ion-color-primary); } .tiles.three { margin: 8px 0 12px; }
    .tablewrap { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 14px; } th { text-align: left; color: var(--ion-color-medium); font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--ion-color-light-shade); } td { padding: 8px; border-bottom: 1px solid var(--ion-color-light); }
    .n { text-align: right; } .bad { color: var(--crit); font-weight: 600; } .warn { background: var(--warn-bg); border-radius: 10px; padding: 8px 12px; } .tiles { margin-bottom: 12px; }
    tr.tap { cursor: pointer; transition: background .15s; } tr.tap:hover { background: var(--ion-color-light); } tr.sel { background: rgba(157,195,60,.18); }
    .hd { border: 1px solid var(--ion-color-light-shade); margin-top: 10px; } .facts { margin: 6px 0 10px; padding-left: 18px; } .facts li { margin: 3px 0; } h4 { margin: 12px 0 4px; font-size: 14px; }`],
})
export class AccountsComponent implements OnDestroy {
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly budget = input<BudgetLine[]>([]);
  readonly units = input<Unit[]>([]);
  readonly tasks = input<Task[]>([]);
  readonly people = input<Profile[]>([]);
  /** Set when "Raise works order" is pressed on a work elsewhere. */
  readonly poFor = input<string | null>(null);
  readonly money = money; readonly money2 = m2; readonly fmtDate = fmtDate; readonly today = today; readonly abs = Math.abs; readonly limit = LIMIT;
  readonly thisYear = yearEndOf(today());
  readonly year = signal(this.thisYear);
  readonly invoices = signal<Invoice[]>([]); readonly pos = signal<PurchaseOrder[]>([]); readonly contractors = signal<Contractor[]>([]);
  readonly invForm = signal<any>(null); readonly poForm = signal<any>(null); readonly conForm = signal<Partial<Contractor> | null>(null);
  readonly top = computed(() => isTop(this.session.me()));
  readonly years = computed(() => [...new Set(this.budget().map(h => h.year_end))].sort().reverse());
  readonly live = computed(() => this.year() === this.thisYear);
  readonly lines = computed(() => this.budget().filter(h => h.year_end === this.year()));
  readonly heads = computed(() => [...new Set(this.budget().filter(h => h.year_end === this.thisYear).map(h => h.heading))]);
  readonly sel = computed(() => ({ bud: this.lines().reduce((s, h) => s + h.budget, 0), act: this.lines().reduce((s, h) => s + h.actual, 0) }));
  readonly cur = computed(() => { const L = this.budget().filter(h => h.year_end === this.thisYear); return { bud: L.reduce((s, h) => s + h.budget, 0), act: L.reduce((s, h) => s + h.actual, 0) }; });
  readonly yInv = computed(() => this.invoices().filter(v => yearEndOf(v.date) === this.year()).sort((a, z) => z.date.localeCompare(a.date)));
  readonly yPo = computed(() => this.pos().filter(p => yearEndOf(p.created_at.slice(0, 10)) === this.year()).sort((a, z) => z.created_at.localeCompare(a.created_at)));
  readonly openPos = computed(() => this.pos().filter(p => p.status === 'Issued'));
  readonly committed = computed(() => this.pos().filter(p => p.status === 'Issued').reduce((s, p) => s + +p.amount, 0));
  readonly owing = computed(() => this.units().filter(u => u.balance > 0).sort((a, z) => z.balance - a.balance));
  readonly arrears = computed(() => this.owing().reduce((s, u) => s + u.balance, 0));
  readonly approvers = computed(() => this.people().filter(p => p.role === 'ceo' || p.role === 'senior'));
  readonly openTasks = computed(() => this.tasks().filter(t => t.stage < 4));
  readonly ddUnits = computed(() => this.units().filter(u => u.wants_dd).sort((a, z) => a.unit.localeCompare(z.unit, undefined, { numeric: true })));
  readonly head = signal<string | null>(null);
  readonly versions = signal<AccountsVersion[]>([]);
  readonly latest = computed(() => this.versions()[0]?.n ?? 0);
  readonly check = signal<(AccCheck & { name: string; file: File }) | null>(null);
  /** Everything about one budget heading for the year chosen. */
  readonly hd = computed(() => {
    const name = this.head(), h = this.lines().find(x => x.heading === name); if (!h) return null;
    const inv = this.yInv().filter(v => v.heading === h.heading), po = this.yPo().filter(p => p.heading === h.heading);
    const committed = po.filter(p => p.status === 'Issued').reduce((s, p) => s + +p.amount, 0), wait = inv.filter(v => v.status === 'Awaiting approval');
    const approved = inv.filter(v => v.status === 'Approved' || v.status === 'Paid').reduce((s, v) => s + +v.amount, 0);
    const start = new Date(addDays(this.year(), -365) + 'T00:00:00Z').getTime(), frac = Math.min(1, Math.max(1 / 365, (Date.now() - start) / (365 * 864e5)));
    const flats = this.units().length || this.b().units_count || 1;
    return { h, inv, po, committed, waiting: wait.reduce((s, v) => s + +v.amount, 0), waitN: wait.length, after: h.budget - h.actual - committed,
      forecast: Math.round(h.actual / frac), perFlat: h.budget / flats, spentFlat: h.actual / flats, before: Math.round((h.actual - approved) * 100) / 100,
      prev: this.budget().filter(x => x.heading === h.heading && x.year_end < this.year()).sort((a, z) => z.year_end.localeCompare(a.year_end)).slice(0, 3) };
  });
  private off = this.api.onChange(t => { if (['invoices', 'purchase_orders', 'contractors', 'all'].includes(t)) this.load(); });
  constructor() {
    effect(() => { this.b(); this.load(); });
    effect(() => { this.year(); this.head.set(null); });
    effect(() => { const id = this.poFor(); if (id) { this.poForm.set(this.blankPo(id)); this.year.set(this.thisYear); } });
  }
  ngOnDestroy() { this.off(); }
  async load() {
    const id = this.b().id;
    const [i, p, c] = await Promise.all([this.api.list<Invoice>('invoices', id), this.api.list<PurchaseOrder>('purchase_orders', id), this.api.contractors()]);
    this.invoices.set(i); this.pos.set(p); this.contractors.set(c);
    this.versions.set(await this.api.accountsVersions(id));
  }
  headExcel(d: NonNullable<ReturnType<typeof this.hd>>) {
    const yr = 'year to ' + fmtDate(this.year());
    styledExcel(`Heading_${fileSafe(d.h.heading)}_${fileSafe(this.b().name)}_${this.year()}`, this.session.label(), [
      { name: 'Summary', title: `${this.b().name}, ${d.h.heading}, ${yr}`, head: ['Item', 'Amount'], money: [1], rows: [['Budget', +d.h.budget], ['Spent', +d.h.actual], ['Committed on open orders', d.committed], ['Waiting for approval', d.waiting], ['Remaining after orders', d.after], ['Forecast at current rate', d.forecast], ['Per flat, budget', d.perFlat], ['Per flat, spent', d.spentFlat], ['Spent before records were kept on the platform', Math.max(0, d.before)]] },
      { name: 'Invoices', title: `Invoices, ${d.h.heading}`, head: ['Date', 'Supplier', 'Description', 'Amount', 'Status'], money: [3], total: true, rows: d.inv.map(v => [v.date, v.supplier, v.description ?? '', +v.amount, v.status === 'Approved' ? 'Approved, not paid' : v.status]) },
      { name: 'Purchase orders', title: `Purchase orders, ${d.h.heading}`, head: ['Order', 'Contractor', 'Scope', 'Amount (net)', 'Status'], money: [3], total: true, rows: d.po.map(p => [p.ref, this.conName(p.contractor_id), p.scope, +p.amount, p.status]) },
      { name: 'Earlier years', title: `Earlier years, ${d.h.heading}`, head: ['Year to', 'Budget', 'Actual', 'Variance'], money: [1, 2, 3], rows: d.prev.map(p => [p.year_end, +p.budget, +p.actual, +p.budget - +p.actual]) },
    ]);
  }
  async upload(el: HTMLInputElement) {
    const f = el.files?.[0]; el.value = ''; if (!f) return;
    const c = await checkAccounts(f, this.b(), this.budget().filter(h => h.year_end === this.thisYear), this.thisYear, this.versions());
    this.check.set({ ...c, name: f.name, file: f });
  }
  async applyUpload() {
    const c = this.check(); if (!c) return;
    if (!await this.ui.sure('Apply these changes?', [['File', c.name], ['Changes', String(c.changes.length)], ['What happens', 'This year\'s budget figures are replaced. The figures before are kept as a version you can restore.']], 'Yes, apply')) return;
    const n = await this.ui.run(() => this.api.applyAccounts(this.b().id, c.figs, c.changes, c.file), 'Accounts updated');
    if (n) { this.check.set(null); this.load(); }
  }
  async restore(v: AccountsVersion) {
    const cur: AccFigs = { reserve: this.b().reserve, budget: this.budget().filter(h => h.year_end === this.thisYear).map(h => ({ heading: h.heading, budget: +h.budget, actual: +h.actual })) };
    const ch = diffFigs(cur, v.figs); if (!ch.length) return this.ui.say('Version ' + v.n + ' has the same figures as now.');
    if (!await this.ui.sure(`Restore version ${v.n}?`, [['Changes', ch.slice(0, 4).join('; ') + (ch.length > 4 ? `; and ${ch.length - 4} more` : '')], ['What happens', 'Saved as a new version, so nothing is lost']], 'Yes, restore')) return;
    if (await this.ui.run(() => this.api.applyAccounts(this.b().id, v.figs, ch, null, v.n), `Version ${v.n} restored`)) this.load();
  }
  /** Sends an issued order to the contractor from the building inbox. */
  async emailPo(p: PurchaseOrder) {
    const c = this.conOf(p.contractor_id), vat = Math.round(+p.amount * 20) / 100;
    if (!c?.email) return this.ui.say(`Order ${p.ref} issued. ${c?.name ?? 'The contractor'} has no email address, so send the order PDF yourself.`);
    const body = [`Dear ${c.name},`, '', `Please accept purchase order ${p.ref} for ${this.b().name}${this.b().site?.['address'] ? ', ' + this.b().site['address'] : ''}.`, '',
      `Work: ${p.scope}`, `Amount: ${m2(+p.amount)} plus VAT of ${m2(vat)}, total ${m2(+p.amount + vat)}`, `Needed by: ${p.needed_by ? fmtDate(p.needed_by) : 'as agreed'}`, '',
      'Quote this order number on your invoice. Work beyond this order needs a new order before it starts.', `Send your invoice to ${this.b().inbox_email ?? 'this inbox'}.`, '', 'Kind regards,', this.session.me()?.full_name ?? 'JFM', 'JFM Property Management'].join('\n');
    await this.ui.run(() => this.api.sendEmail({ building_id: this.b().id, to_text: c.email, rcpts: [{ name: c.name, email: c.email, kind: 'other' }], subject: `Purchase order ${p.ref}, ${this.b().name}`, body }), `Order ${p.ref} emailed to ${c.name} from the building inbox`);
  }
  sum(L: Invoice[]) { return L.reduce((s, v) => s + +v.amount, 0); }
  name(id: string | null) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'someone'; }
  conOf(id: string | null) { return this.contractors().find(c => c.id === id) ?? null; }
  conName(id: string | null) { return this.conOf(id)?.name ?? 'Contractor'; }
  poRef(id: string) { return this.pos().find(p => p.id === id)?.ref ?? ''; }
  taskTitle(id: string) { return this.tasks().find(t => t.id === id)?.title ?? 'a work'; }
  insLabel(c: Contractor) { return !c.insurance_expiry ? 'Not recorded' : c.insurance_expiry < today() ? 'Expired' : c.insurance_expiry <= addDays(today(), 30) ? 'Expiring soon' : 'Valid'; }
  insTone(c: Contractor) { const l = this.insLabel(c); return l === 'Expired' ? 'danger' : l === 'Valid' ? 'success' : 'warning'; }
  invLabel(v: Invoice) { return v.status === 'Approved' ? 'Approved, not paid' : v.status === 'Paid' ? `Paid ${fmtDate(v.paid_on)}` : v.status; }
  invTone(v: Invoice) { return v.status === 'Paid' ? 'success' : v.status === 'Rejected' ? 'danger' : 'warning'; }
  poTone(p: PurchaseOrder) { return p.status === 'Issued' || p.status === 'Invoiced' ? 'success' : p.status === 'Rejected' || p.status === 'Cancelled' ? 'danger' : 'warning'; }
  canDecide(v: Invoice) { return +v.amount <= LIMIT ? this.session.staff() : this.top() && (!v.approver_id || v.approver_id === this.session.me()?.id || this.session.me()?.role === 'admin'); }

  blankInv() { return { contractor_id: '', supplier: '', heading: this.heads()[0], amount: null, date: today(), po_id: null, approver_id: null, description: '' }; }
  pickPo(f: any) { const p = this.pos().find(x => x.id === f.po_id); if (p) { f.heading = p.heading; f.contractor_id = p.contractor_id; f.supplier = this.conName(p.contractor_id); if (!f.amount) f.amount = +p.amount; } }
  pickSupplier(f: any) { const c = this.conOf(f.contractor_id); if (c) f.supplier = c.name; }
  poWarn(f: any) { const p = this.pos().find(x => x.id === f.po_id); return p && +f.amount > +p.amount * 1.1 ? `This is more than 10% over order ${p.ref} (${money(p.amount)}). Check before saving.` : ''; }
  async saveInv() {
    const f = this.invForm(), amount = Math.round(Number(f.amount) * 100) / 100, supplier = (f.contractor_id ? this.conName(f.contractor_id) : f.supplier ?? '').trim();
    if (!supplier) return this.ui.say('Choose or type the supplier.', true); if (!(amount > 0)) return this.ui.say('Enter the amount.', true);
    if (f.date > today()) return this.ui.say('The invoice date cannot be in the future.', true);
    if (amount > LIMIT && !f.approver_id) return this.ui.say('Choose who approves it: over £5,000 needs the CEO or a senior manager.', true);
    if (!await this.ui.sure('Enter this invoice?', [['Supplier', supplier], ['Amount', m2(amount)], ['Heading', f.heading], ['Invoice date', fmtDate(f.date)], ['What happens', amount > LIMIT ? 'It waits for approval by ' + this.name(f.approver_id) : 'It waits for approval before it counts as spent']], 'Yes, enter it')) return;
    const v = await this.ui.run(() => this.api.insert<Invoice>('invoices', { building_id: this.b().id, supplier, contractor_id: f.contractor_id || null, po_id: f.po_id || null, heading: f.heading, description: (f.description ?? '').trim() || null, amount, date: f.date, approver_id: amount > LIMIT ? f.approver_id : null }), 'Invoice saved');
    if (!v) return;
    if (amount > LIMIT && f.approver_id !== this.session.me()?.id) await this.api.notify(f.approver_id, `${this.session.label()} sent you ${m2(amount)} from ${supplier} at ${this.b().name} to approve`).catch(() => undefined);
    this.invForm.set(null); this.load();
  }
  async decideInv(v: Invoice, yes: boolean) {
    let reason: string | null = null;
    if (yes) { if (!await this.ui.sure('Approve this invoice?', [['Supplier', v.supplier], ['Amount', m2(+v.amount)], ['Heading', v.heading], ['What happens', `${m2(+v.amount)} is added to ${v.heading} spent this year`]], 'Yes, approve')) return; }
    else { reason = await this.ui.ask('Reject this invoice?', `${m2(+v.amount)} from ${v.supplier}. Say why, so the person who entered it knows what to do.`, { placeholder: 'Reason' }, 'Reject'); if (reason === null) return; if (!reason) return this.ui.say('Give a reason for rejecting.', true); }
    const r = await this.ui.run(() => this.api.update<Invoice>('invoices', v.id, { status: yes ? 'Approved' : 'Rejected', reason }), yes ? 'Approved and added to spent to date' : 'Rejected');
    if (r && v.requested_by && v.requested_by !== this.session.me()?.id) await this.api.notify(v.requested_by, `${this.session.label()} ${yes ? 'approved' : 'rejected'} ${m2(+v.amount)} from ${v.supplier}${reason ? ': ' + reason : ''}`).catch(() => undefined);
    this.load();
  }
  async paid(v: Invoice) {
    const d = await this.ui.ask('Mark as paid?', `${m2(+v.amount)} to ${v.supplier}. Date paid (today or earlier).`, { type: 'date', value: today(), max: today() }, 'Mark paid'); if (d === null) return;
    if (d > today()) return this.ui.say('The paid date cannot be in the future.', true);
    if (!await this.ui.sure('Mark as paid?', [['Supplier', v.supplier], ['Amount', m2(+v.amount)], ['Paid on', fmtDate(d || today())]], 'Yes, mark paid')) return;
    if (await this.ui.run(() => this.api.update<Invoice>('invoices', v.id, { status: 'Paid', paid_on: d || today() }), 'Marked paid')) this.load();
  }
  blankPo(taskId: string | null) { const t = this.tasks().find(x => x.id === taskId); return { contractor_id: null, task_id: taskId, heading: t?.category === 'Safety' ? 'Fire and safety' : 'Repairs and maintenance', amount: null, needed_by: '', scope: t ? t.title : '' }; }
  async savePo() {
    const f = this.poForm(), amount = Math.round(Number(f.amount) * 100) / 100, c = this.conOf(f.contractor_id);
    if (!c) return this.ui.say('Choose the contractor.', true); if (!(f.scope ?? '').trim()) return this.ui.say('Describe the work.', true); if (!(amount > 0)) return this.ui.say('Enter the amount.', true);
    if (this.insLabel(c) === 'Expired') return this.ui.say(`${c.name}'s insurance expired on ${fmtDate(c.insurance_expiry)}. Update it under Contractors first.`, true);
    if (!await this.ui.sure('Raise this order?', [['Contractor', c.name], ['Work', f.scope.trim()], ['Amount', m2(amount) + ' + VAT'], ['What happens', amount <= LIMIT ? 'Issued straight away and emailed to ' + (c.email ?? 'the contractor') + ' from the building inbox' : 'Sent to the CEO or a senior manager to approve, then emailed to the contractor once approved']], 'Yes, raise order')) return;
    const p = await this.ui.run(() => this.api.insert<PurchaseOrder>('purchase_orders', { building_id: this.b().id, contractor_id: c.id, task_id: f.task_id || null, scope: f.scope.trim(), heading: f.heading, amount, needed_by: f.needed_by || null }), amount <= LIMIT ? 'Order issued' : 'Order sent for approval');
    if (!p) return;
    if (p.status === 'Awaiting approval') for (const a of this.approvers()) if (a.id !== this.session.me()?.id) await this.api.notify(a.id, `${this.session.label()} needs approval for order ${p.ref}: ${m2(amount)} to ${c.name} at ${this.b().name}`).catch(() => undefined);
    if (p.status === 'Issued') await this.emailPo(p);
    if (p.task_id && p.status === 'Issued') { const t = this.tasks().find(x => x.id === p.task_id); if (t && t.stage < 3) await this.api.updateTask(t.id, { stage: 3 }).catch(() => undefined); }
    this.poForm.set(null); this.load();
  }
  async decidePo(p: PurchaseOrder, yes: boolean) {
    let reason: string | null = null;
    if (yes) { if (!await this.ui.sure('Approve this order?', [['Order', p.ref ?? ''], ['Contractor', this.conName(p.contractor_id)], ['Amount', m2(+p.amount) + ' + VAT']], 'Yes, approve')) return; }
    else { reason = await this.ui.ask('Reject this order?', 'Say why.', { placeholder: 'Reason' }, 'Reject'); if (reason === null) return; if (!reason) return this.ui.say('Give a reason for rejecting.', true); }
    const r = await this.ui.run(() => this.api.update<PurchaseOrder>('purchase_orders', p.id, { status: yes ? 'Issued' : 'Rejected', reason }), yes ? 'Order approved and issued' : 'Order rejected');
    if (r && yes) await this.emailPo(r);
    if (r && p.raised_by && p.raised_by !== this.session.me()?.id) await this.api.notify(p.raised_by, `${this.session.label()} ${yes ? 'approved' : 'rejected'} order ${p.ref}${reason ? ': ' + reason : ''}`).catch(() => undefined);
    this.load();
  }
  async cancelPo(p: PurchaseOrder) {
    const reason = await this.ui.ask('Cancel this order?', `${p.ref} to ${this.conName(p.contractor_id)}. Say why.`, { placeholder: 'Reason' }, 'Cancel order'); if (!reason) return;
    if (await this.ui.run(() => this.api.update<PurchaseOrder>('purchase_orders', p.id, { status: 'Cancelled', reason }), 'Order cancelled')) this.load();
  }
  async saveCon() {
    const f = this.conForm()!; if (!(f.name ?? '').trim()) return this.ui.say('Give the contractor a name.', true);
    if (!await this.ui.sure(f.id ? 'Save changes to this contractor?' : 'Add this contractor?', [['Name', f.name!.trim()], ['Insurance expires', f.insurance_expiry ? fmtDate(f.insurance_expiry) : 'not given']], 'Yes, save')) return;
    if (await this.ui.run(() => this.api.saveContractor({ ...f, name: f.name!.trim(), insurance_expiry: f.insurance_expiry || null }), 'Contractor saved')) { this.conForm.set(null); this.load(); }
  }
  poPdf(p: PurchaseOrder) {
    const c = this.conOf(p.contractor_id), vat = Math.round(+p.amount * 20) / 100;
    tablePdf('Purchase_order_' + (p.ref ?? p.id), 'Purchase order ' + p.ref, `${this.b().name} · issued ${fmtDate((p.decided_at ?? p.created_at).slice(0, 10))} · authorised by ${this.name(p.decided_by)}`, this.session.label(), [
      { title: 'Contractor', head: ['Name', 'Trade', 'Email', 'Phone', 'Insurance'], body: [[c?.name ?? '', c?.trade ?? '', c?.email ?? '', c?.phone ?? '', c?.insurance_expiry ? 'Expires ' + fmtDate(c.insurance_expiry) : 'Not recorded']] },
      { title: 'Work', head: ['Scope', 'Budget heading', 'Needed by'], body: [[p.scope, p.heading, p.needed_by ? fmtDate(p.needed_by) : 'As agreed']] },
      { title: 'Amount', head: ['Net', 'VAT at 20%', 'Total'], body: [[m2(+p.amount), m2(vat), m2(+p.amount + vat)]] },
      { title: 'Terms', head: ['Please note'], body: [['Quote this order number on your invoice.'], ['Work beyond this order needs a new order before it starts.'], ['Send the invoice to the building inbox: ' + (this.b().inbox_email ?? '')]] }]);
  }
  excel() {
    const y = this.year(), yr = 'Year to ' + fmtDate(y), inv = this.yInv(), po = this.yPo();
    styledExcel(`Accounts_${fileSafe(this.b().name)}_${y}`, this.session.label(), [
      { name: 'Summary', title: `${this.b().name}, ${yr}`, head: ['Item', 'Amount'], money: [1], rows: [['Budget', this.sel().bud], [this.live() ? 'Spent to date' : 'Actual spend', this.sel().act], [this.live() ? 'Left to spend' : this.sel().bud >= this.sel().act ? 'Surplus' : 'Deficit', this.sel().bud - this.sel().act], ['Committed on orders', this.committed()], ['Arrears today', this.arrears()], ['Reserve fund', +this.b().reserve], ['Flats asking for Direct Debit', this.ddUnits().length]] },
      { name: 'Budget', title: `Service charge budget, ${yr}`, head: ['Heading', 'Budget', 'Actual', 'Variance', 'Status'], money: [1, 2, 3], total: true, rows: this.lines().map(h => [h.heading, +h.budget, +h.actual, +h.budget - +h.actual, h.actual > h.budget ? 'Over budget' : 'Under budget']) },
      { name: 'Invoices', title: `Supplier invoices, ${yr}`, head: ['Date', 'Supplier', 'Heading', 'Description', 'Amount', 'Status', 'Order', 'Entered by', 'Decided by', 'Paid on'], money: [4], total: true, rows: inv.map(v => [v.date, v.supplier, v.heading, v.description ?? '', +v.amount, v.status === 'Approved' ? 'Approved, not paid' : v.status, v.po_id ? this.poRef(v.po_id) : '', this.name(v.requested_by), v.decided_by ? this.name(v.decided_by) : '', v.paid_on ?? '']) },
      { name: 'Purchase orders', title: `Purchase orders, ${yr}`, head: ['Order', 'Raised', 'Contractor', 'Scope', 'Heading', 'Amount (net)', 'Status', 'Raised by', 'Authorised by'], money: [5], total: true, rows: po.map(p => [p.ref, p.created_at.slice(0, 10), this.conName(p.contractor_id), p.scope, p.heading, +p.amount, p.status, this.name(p.raised_by), p.decided_by ? this.name(p.decided_by) : '']) },
      { name: 'Arrears', title: 'Arrears today', head: ['Flat', 'Leaseholder', 'Balance'], money: [2], total: true, rows: this.owing().map(u => [u.unit, u.leaseholder, +u.balance]) },
      { name: 'Direct Debit', title: 'Leaseholders asking for Direct Debit', head: ['Flat', 'Leaseholder', 'Asked on'], rows: this.ddUnits().map(u => [u.unit, u.leaseholder, u.wants_dd!.slice(0, 10)]) },
    ], { layout: ACC_LAYOUT, building: this.b().id, building_name: this.b().name, year_end: y, version: this.latest() });
  }
}
