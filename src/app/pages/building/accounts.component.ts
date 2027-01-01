import { PriceOfferComponent } from '../../shared/price-offer.component';
import { CO } from '../../shared/company';
import { concerns, serial } from '../../shared/fresh';
import { openApproval } from '../../shared/approval-detail.component';
import { LatLng, locate, miles, postcodeOf } from '../../shared/geo';
import { RouterLink } from '@angular/router';
import { DemandsComponent } from './demands.component';
import { YearEndComponent } from './year-end.component';
import { LedgerComponent } from './ledger.component';
import { AgedComponent } from './aged.component';
import { AdjustmentsComponent } from './adjustments.component';
import { OfficialFormsComponent } from './official-forms.component';
import { buildStatement, statementData, statementPdf } from '../../shared/statement';
import { CommercialComponent } from './commercial.component';
import { spotlight } from '../../shared/spot';
import { Component, computed, effect, inject, input, OnDestroy, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonTextarea, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Adjustment, BankAccount, AccFigs, AccountsVersion, Building, BudgetLine, Contractor, Invoice, invParts, isTop, LIMIT, Schedule, Apportionment, Profile, PurchaseOrder, Task, Unit, yearEndOf, yeMonth } from '../../core/models';
import { Session } from '../../core/session';
import { addDays } from '../../shared/dates';
import { styledExcel, XSheet } from '../../shared/excel';
import { fmtDate, money, today } from '../../shared/format';
import { fileSafe, tablePdf } from '../../shared/pdf';
import { Ui } from '../../shared/ui';
import { AccCheck, ACC_LAYOUT, checkAccounts, diffFigs } from '../../shared/accounts-upload';

const m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);

/** Accounts tab for staff: budget this year and previous years, supplier invoices with approvals, purchase orders, contractors, arrears. */
import { raiseOrder } from '../../shared/raise-order.component';
import { editInvoice } from '../../shared/invoice-edit.component';
import { Decisions } from '../../shared/decisions';
import { SchedulesComponent } from './schedules.component';
import { ResidentComponent } from './resident.component';
import { payRef } from '../../shared/bank';
import { worksOrderPdf } from '../../shared/works-order-pdf';
@Component({
  selector: 'app-accounts',
  imports: [PriceOfferComponent, FormsModule, IonList, IonItem, IonLabel, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea, SchedulesComponent, DemandsComponent, YearEndComponent, LedgerComponent, AgedComponent, AdjustmentsComponent, OfficialFormsComponent, CommercialComponent, RouterLink],
  template: `
  <div class="tiles">
    @for (t of tileList(); track t.k) {
      <button class="tile tap" [class.alert]="t.alert" [class.sel]="panel() === t.k" (click)="openPanel(t.k)" [attr.aria-expanded]="panel() === t.k"><span>{{ t.label }}</span><b>{{ t.value }}</b><em>{{ panel() === t.k ? 'Close ▴' : t.hint + ' ▾' }}</em></button>
    }
  </div>
  @if (panel(); as P) {
    <div class="card-pad tpanel">
      @switch (P) {
        @case ('arrears') {
          <div class="row-head"><h2>Arrears: {{ money(arrears()) }} across {{ owing().length }} flat{{ owing().length === 1 ? '' : 's' }}</h2><div class="actions" style="margin:0"><ion-button class="vw" size="small" fill="outline" (click)="arrearsExcel()">Arrears, Excel</ion-button><button class="xb" (click)="panel.set(null)" aria-label="Close">✕</button></div></div>
          <p class="small muted">Oldest first by what is unpaid. Account number is the flat's unit code; the payment reference is what they quote on a standing order. Tap a flat for its full account and statement.</p>
          <div class="tablewrap"><table class="at">
            <thead><tr><th>Flat</th><th>Account no.</th><th>Payment reference</th><th>Leaseholder</th><th>Contact</th><th>Unpaid since</th><th class="n">Owes</th><th></th></tr></thead>
            <tbody>@for (r of arrearsRows(); track r.u.id) {
              <tr [class.late]="r.days > 30">
                <td><b>{{ r.u.unit }}</b></td><td><code>{{ r.u.unit_code || 'Not set' }}</code></td>
                <td><code>{{ r.ref }}</code> <button class="cp" (click)="copy(r.ref)" [attr.aria-label]="'Copy ' + r.ref">Copy</button></td>
                <td>{{ r.u.leaseholder || 'No leaseholder' }}</td>
                <td class="small">@if (r.u.details?.lh_phone) { <a [href]="'tel:' + r.u.details.lh_phone">{{ r.u.details.lh_phone }}</a><br> }@if (r.u.details?.lh_email) { <a [href]="'mailto:' + r.u.details.lh_email">{{ r.u.details.lh_email }}</a> }@if (!r.u.details?.lh_phone && !r.u.details?.lh_email) { <span class="muted">None held</span> }</td>
                <td>@if (r.due) { {{ fmtDate(r.due) }}<div class="small" [class.bad]="r.days > 0">{{ r.days > 0 ? r.days + ' days overdue' : r.days === 0 ? 'Due today' : 'Due in ' + (-r.days) + ' days' }}</div> } @else { <span class="muted small">Before the platform</span> }</td>
                <td class="n bad"><b>{{ money(r.u.balance) }}</b></td>
                <td><ion-button size="small" fill="outline" class="vw" (click)="openFlat(r.u)">{{ session.auditor() ? 'Statement' : 'Open account' }}</ion-button></td>
              </tr>
            } @empty { <tr><td colspan="8" class="muted">Nobody owes anything.</td></tr> }</tbody>
          </table></div>
        }
        @case ('spent') {
          <div class="row-head"><h2>Spent to date: {{ money(cur().act) }}</h2><button class="xb" (click)="panel.set(null)" aria-label="Close">✕</button></div>
          <p class="small muted">Approved and paid invoices this service charge year, newest first. Tap a heading in the table below for the breakdown by heading.</p>
          <div class="tablewrap"><table class="at"><thead><tr><th>Date</th><th>Invoice no.</th><th>Supplier</th><th>Heading</th><th>Works order</th><th class="n">Amount</th><th>Status</th></tr></thead>
            <tbody>@for (v of spentRows(); track v.id) { <tr><td>{{ fmtDate(v.date) }}</td><td>{{ v.inv_no || 'Not given' }}</td><td>{{ v.supplier }}</td><td>{{ v.splits?.length ? 'Split' : v.heading }}</td><td>{{ v.po_id ? poRef(v.po_id) : 'None' }}</td><td class="n">{{ money2(+v.amount) }}</td><td>{{ v.status === 'Paid' ? 'Paid ' + fmtDate(v.paid_on ?? '') : 'Approved, not paid' }}</td></tr> }
              @empty { <tr><td colspan="7" class="muted">No approved invoices this year yet.</td></tr> }</tbody></table></div>
        }
        @case ('committed') {
          <div class="row-head"><h2>Committed on orders: {{ money(committed()) }}</h2><button class="xb" (click)="panel.set(null)" aria-label="Close">✕</button></div>
          <p class="small muted">Works orders issued and not yet invoiced. Tap one to see it in Purchase orders.</p>
          <div class="tablewrap"><table class="at"><thead><tr><th>Order</th><th>Contractor</th><th>Job</th><th>Heading</th><th>Needed by</th><th>Contractor's status</th><th class="n">Amount</th></tr></thead>
            <tbody>@for (p of openOrders(); track p.id) { <tr class="tapr" (click)="toOrder(p.id)"><td><b>{{ p.ref }}</b></td><td>{{ conName(p.contractor_id) }}</td><td>{{ p.scope }}</td><td>{{ p.heading }}</td><td [class.bad]="p.needed_by && p.needed_by < today()">{{ p.needed_by ? fmtDate(p.needed_by) : 'Not given' }}</td><td>{{ $any(p).cx_status || 'New' }}</td><td class="n">{{ money2(+p.amount) }}</td></tr> }
              @empty { <tr><td colspan="7" class="muted">No open orders.</td></tr> }</tbody></table></div>
        }
        @case ('budget') {
          <div class="row-head"><h2>Annual budget: {{ money(cur().bud) }}</h2><button class="xb" (click)="panel.set(null)" aria-label="Close">✕</button></div>
          <p class="small muted">This year by heading. The full table with schedules is in Service charge accounts below.</p>
          <div class="tablewrap"><table class="at"><thead><tr><th>Heading</th><th class="n">Budget</th><th class="n">Spent</th><th class="n">Left</th><th class="n">Used</th></tr></thead>
            <tbody>@for (h of budgetRows(); track h.id) { <tr><td>{{ label(h) }}</td><td class="n">{{ money(h.budget) }}</td><td class="n">{{ money(h.actual) }}</td><td class="n" [class.bad]="h.budget - h.actual < 0">{{ money(h.budget - h.actual) }}</td><td class="n" [class.bad]="h.actual > h.budget">{{ h.budget ? round(h.actual / h.budget * 100) + '%' : '' }}</td></tr> }</tbody></table></div>
        }
        @case ('reserve') {
          <div class="row-head"><h2>Reserve fund: {{ money(b().reserve) }}</h2><button class="xb" (click)="panel.set(null)" aria-label="Close">✕</button></div>
          <p class="small muted">Money set aside for major works. This year's contributions in the budget:</p>
          <div class="tablewrap"><table class="at"><thead><tr><th>Contribution</th><th class="n">This year</th></tr></thead>
            <tbody>@for (h of reserveRows(); track h.id) { <tr><td>{{ label(h) }}</td><td class="n">{{ money(h.budget) }}</td></tr> } @empty { <tr><td colspan="2" class="muted">No reserve contribution in this year's budget.</td></tr> }</tbody></table></div>
          <p class="small">For every movement into and out of the reserve fund, open the Ledger below and choose Reserve fund.</p>
        }
        @case ('dd') {
          <div class="row-head"><h2>Asked for Direct Debit: {{ ddUnits().length }} of {{ units().length }}</h2><button class="xb" (click)="panel.set(null)" aria-label="Close">✕</button></div>
          <div class="tablewrap"><table class="at"><thead><tr><th>Flat</th><th>Account no.</th><th>Leaseholder</th><th>Contact</th><th>Asked on</th><th></th></tr></thead>
            <tbody>@for (u of ddUnits(); track u.id) { <tr><td><b>{{ u.unit }}</b></td><td><code>{{ u.unit_code || 'Not set' }}</code></td><td>{{ u.leaseholder }}</td><td class="small">{{ u.details?.lh_email || u.details?.lh_phone || '' }}</td><td>{{ fmtDate(u.wants_dd!.slice(0, 10)) }}</td><td><ion-button size="small" fill="outline" (click)="openFlat(u)">Open account</ion-button></td></tr> }
              @empty { <tr><td colspan="6" class="muted">Nobody has asked yet.</td></tr> }</tbody></table></div>
        }
      }
    </div>
  }

  <div class="card-pad">
    <div class="row-head"><h2>Service charge accounts</h2><ion-button class="vw" size="small" (click)="excel()">Download accounts, Excel</ion-button></div>
    <div class="chips">@for (y of years(); track y) { <button class="chip" [class.on]="y === year()" (click)="year.set(y)">Year to {{ fmtDate(y) }}{{ y === thisYear ? ' (this year)' : '' }}</button> }</div>
    <div class="tiles three">
      <div class="tile"><span>Budget</span><b>{{ money(sel().bud) }}</b></div>
      <div class="tile"><span>{{ live() ? 'Spent to date' : 'Actual spend' }}</span><b>{{ money(sel().act) }}</b></div>
      <div class="tile" [class.alert]="!live() && sel().bud - sel().act < 0"><span>{{ live() ? 'Left to spend' : sel().bud - sel().act >= 0 ? 'Surplus' : 'Deficit' }}</span><b>{{ money(abs(sel().bud - sel().act)) }}</b></div>
    </div>
    <div class="tablewrap"><table>
      <thead><tr><th>Heading</th><th class="n">Budget</th><th class="n">{{ live() ? 'Spent' : 'Actual' }}</th><th class="n">Variance</th></tr></thead>
      <tbody>@for (g of groups(); track g.key) {
        @if (g.s) { <tr class="sch"><td><b>Schedule {{ g.s.no }}</b> · {{ g.s.name }}</td><td class="n">{{ money(g.bud) }}</td><td class="n">{{ money(g.act) }}</td><td class="n" [class.bad]="g.bud - g.act < 0">{{ money(g.bud - g.act) }}</td></tr> }
        @for (h of g.lines; track h.id) {
        <tr class="tap" [class.sel]="head() === h.id" (click)="head.set(head() === h.id ? null : h.id)" [attr.aria-expanded]="head() === h.id"><td><span class="caret">{{ head() === h.id ? '▾' : '▸' }}</span>@if (h.code) { <span class="code">{{ h.code }}</span> }{{ h.heading }}@if (h.reserve) { <span class="pill">Reserve</span> }</td><td class="n">{{ money(h.budget) }}</td><td class="n">{{ money(h.actual) }}</td><td class="n" [class.bad]="h.actual > h.budget">{{ h.actual > h.budget ? 'Over ' + money(h.actual - h.budget) : money(h.budget - h.actual) + ' under' }}</td></tr>
        @if (head() === h.id && hd(); as d) {
          <tr class="exp"><td colspan="4">
            <div class="bdhead"><b>What makes up {{ money2(d.h.actual) }} spent on {{ d.h.heading }}{{ d.s ? ', schedule ' + d.s.no + ' ' + d.s.name : '' }}</b><div class="actions" style="margin:0"><ion-button class="vw" size="small" fill="outline" (click)="headExcel(d)">This heading, Excel</ion-button><ion-button class="vw" size="small" fill="clear" (click)="head.set(null)">Close</ion-button></div></div>
            <div class="bd scroll"><table class="stack">
              <thead><tr><th>Date</th><th>Invoice no.</th><th>Contractor</th><th>Works order</th><th class="n">Amount</th><th>Status</th></tr></thead>
              <tbody>
                @for (v of d.spent; track v.id) { <tr><td>{{ fmtDate(v.date) }}</td><td><b>{{ v.inv_no || 'Not given' }}</b></td><td>{{ v.supplier }}@if (v.description) { <div class="small muted">{{ v.description }}</div> }</td><td>@if (poOf(v.po_id); as p) { <b>{{ p.ref }}</b><div class="small muted">{{ p.scope }}</div> } @else { <span class="muted">None</span> }</td><td class="n">{{ money2(v.amount) }}@if (v.split) { <div class="small muted">part of {{ money2(v.whole) }}{{ v.sched ? ' · ' + v.sched : '' }}</div> }</td><td>{{ invLabel(v) }}</td></tr> }
                @if (d.before > 0) { <tr class="muted"><td>Before the platform</td><td>Not itemised</td><td>Brought over from Blockman</td><td></td><td class="n">{{ money2(d.before) }}</td><td>In the opening figures</td></tr> }
                @if (d.other) { <tr><td>Journals</td><td>See the Ledger</td><td>Accruals, prepayments and corrections by the accountant</td><td></td><td class="n">{{ money2(d.other) }}</td><td>Posted</td></tr> }
                @if (!d.spent.length && d.before <= 0) { <tr><td colspan="6" class="muted">Nothing spent on this heading yet.</td></tr> }
              </tbody>
              <tfoot><tr><td colspan="4"><b>Spent {{ live() ? 'to date' : '' }}</b></td><td class="n"><b>{{ money2(d.h.actual) }}</b></td><td></td></tr></tfoot>
            </table></div>
            @if (d.fromReserve.length) { <p class="small"><b>Paid from the reserve fund, so not counted here:</b> @for (v of d.fromReserve; track v.id; let last = $last) { {{ v.inv_no || 'no number' }} {{ v.supplier }} {{ money2(v.amount) }}{{ last ? '' : '; ' }} }</p> }
            @if (d.wait.length) { <p class="small"><b>Waiting for approval, not counted yet:</b> @for (v of d.wait; track v.id; let last = $last) { {{ v.inv_no || 'no number' }} {{ v.supplier }} {{ money2(v.amount) }}{{ last ? '' : '; ' }} }</p> }
            <ul class="facts">
              @if (live()) { <li>Committed on open orders: <b>{{ money(d.committed) }}</b>@for (p of d.openPo; track p.id) { · {{ p.ref }} {{ conName(p.contractor_id) }} {{ money(p.amount) }} }</li>
                <li>Remaining after orders: <b [class.bad]="d.after < 0">{{ money(d.after) }}</b></li>
                <li [class.bad]="d.forecast > d.h.budget">Forecast for the year at the current rate: <b>{{ money(d.forecast) }}</b>{{ d.forecast > d.h.budget ? ', over by ' + money(d.forecast - d.h.budget) : '' }}</li> }
              <li>Per flat: <b>{{ money2(d.perFlat) }}</b> budget, {{ money2(d.spentFlat) }} spent ({{ units().length || b().units_count }} flats)</li>
              @if (d.prev.length) { <li>Earlier years: @for (p of d.prev; track p.year_end; let last = $last) { {{ fmtDate(p.year_end).slice(-4) }} {{ money(p.actual) }} of {{ money(p.budget) }}{{ last ? '' : '; ' }} }</li> }
            </ul>
          </td></tr>
        }
      } }</tbody>
    </table></div>
    <p class="muted small">{{ live() ? 'This year updates as invoices are approved.' : 'Previous year: figures as closed in the accounts.' }} Tap a heading for its detail. Invoices and orders below are for the year chosen.</p>
  </div>

  @if (live()) { <app-schedules [b]="b()" [units]="units()" [lines]="budget()" [schedules]="schedules()" [shares]="shares()" [yearEnd]="thisYear" (changed)="load()" /> <app-demands [b]="b()" [units]="units()" [bank]="bankAcc()" (changed)="load(); changed.emit()" /> <app-aged [b]="b()" [units]="units()" [demands]="demandsNet()" [invoices]="invoices()" (flat)="openFlat($event)" /> <app-adjustments [b]="b()" [units]="units()" [people]="people()" (changed)="load(); changed.emit()" /> <app-year-end [b]="b()" [lines]="budget()" [units]="units()" (changed)="load(); changed.emit()" /> <app-official-forms [b]="b()" [units]="units()" [lines]="budget()" [schedules]="schedules()" [invoices]="invoices()" [bank]="bankAcc()" /> <app-ledger [b]="b()" [units]="units()" [lines]="budget()" [schedules]="schedules()" (changed)="load(); changed.emit()" /> <app-commercial [b]="b()" [units]="units()" (changed)="load(); changed.emit()" /> }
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
    <div class="row-head"><h2>Supplier invoices</h2><ion-button size="small" fill="outline" (click)="addInv()">Add invoice</ion-button></div>
    <p class="muted small">{{ yInv().length }} invoice{{ yInv().length === 1 ? '' : 's' }}, {{ money(sum(yInv())) }}. Managers approve up to {{ money(limit) }}. Anything above goes to a named approver.</p>
    <p class="muted small">Every invoice is against a works order. If there was none, raise one retrospectively from the invoice. Invoices can be amended and split across headings and schedules until they are approved.</p>
    @if (bySchedule().length > 1 || (bySchedule()[0] && bySchedule()[0].k !== 'No schedule')) { <p class="small">Spent by schedule: @for (x of bySchedule(); track x.k; let last = $last) { <span class="part">{{ x.k }} <b>{{ money2(x.n) }}</b></span> }</p> }
    <ion-list lines="full">
      @for (v of yInv(); track v.id) {
        <ion-item [attr.data-spot]="v.id"><ion-label class="ion-text-wrap">
          <h3>{{ money2(v.amount) }} · {{ v.supplier }}@if (v.inv_no) { · <span class="muted">Invoice {{ v.inv_no }}</span> }</h3>
          <p>{{ fmtDate(v.date) }} · {{ v.splits?.length ? 'Split' : v.heading }}@if (v.description) { · {{ v.description }} } · @if (v.po_id) { order {{ poRef(v.po_id) }}{{ poOf(v.po_id)?.retro ? ' (retrospective)' : '' }} } @else { <span class="nopo">No works order</span> }</p>
          @if (v.splits?.length) { <p class="small">@for (p of v.splits; track $index) { <span class="part">{{ p.heading }}{{ p.schedule ? ' · ' + p.schedule : '' }} <b>{{ money2(+p.amount) }}</b></span> }</p> }
          @if (v.amended_at) { <p class="small amended">Amended {{ v.amend_log?.length ?? 1 }} time{{ (v.amend_log?.length ?? 1) === 1 ? '' : 's' }}, last by {{ name(v.amended_by ?? null) }} on {{ stamp(v.amended_at) }}: "{{ v.amend_note }}"</p> }
          <p>Entered by {{ name(v.requested_by) }}@if (v.approver_id) { · approver {{ name(v.approver_id) }} }@if (v.decided_by) { · {{ v.status === 'Rejected' ? 'rejected' : 'approved' }} by {{ name(v.decided_by) }} }@if (v.reason) { · "{{ v.reason }}" }</p>
          <div class="actions"><span [class]="'pill ' + invTone(v)">{{ invLabel(v) }}</span>
            @if (v.status === 'Awaiting approval') { <ion-button size="small" fill="outline" (click)="amend(v)">{{ v.po_id ? 'Amend' : 'Amend and add works order' }}</ion-button> }
            @if (v.status === 'Awaiting approval' && canDecide(v)) { <ion-button size="small" (click)="decideInv(v, true)" [disabled]="!v.po_id">Approve</ion-button><ion-button size="small" fill="outline" color="danger" (click)="decideInv(v, false)">Reject</ion-button> }
            @if (v.status === 'Awaiting approval' && !canDecide(v)) { <span class="small muted">Waiting for {{ v.approver_id ? name(v.approver_id) : 'a manager' }}</span> }
            @if (v.status === 'Approved') { <ion-button size="small" fill="outline" (click)="paid(v)">Mark paid</ion-button> }
          </div>
        </ion-label></ion-item>
      } @empty { <ion-item><ion-label class="muted">No invoices in this year.</ion-label></ion-item> }
    </ion-list>
  </div>

  @if (live()) { <div class="card-pad"><p class="small">Quote requests are on the building's <b>Quotes</b> tab, and every work has a <b>Get quotes</b> button.</p></div> }

  <div class="card-pad">
    <div class="row-head"><h2>Purchase orders</h2><div class="actions" style="margin:0"><span class="pill">{{ money(committed()) }} committed</span><ion-button size="small" fill="outline" (click)="raise(null)">{{ poForm() ? 'Cancel' : 'Raise order' }}</ion-button></div></div>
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
        <ion-item [attr.data-spot]="p.id"><ion-label class="ion-text-wrap">
          <h3 class="polink" (click)="openPo(p)" role="button" tabindex="0" (keydown.enter)="openPo(p)">Works order {{ p.ref }} · {{ conName(p.contractor_id) }} · {{ money2(+p.amount) }} + VAT</h3>
          <p>{{ p.scope }}</p>
          @if (p.cx_offer) { <app-price-offer [po]="p" [con]="conName(p.contractor_id)" (done)="load()" /> }
          @if ((p.lines?.length ?? 0) > 1) { <p class="small">@for (l of p.lines; track $index; let last = $last) { {{ l.d }} {{ l.qty }} × {{ money2(l.price) }}{{ last ? '' : ' · ' }} }</p> }
          @if (p.quote_ref || p.invoice_to) { <p class="small muted">{{ p.quote_ref ? 'Quote ' + p.quote_ref : '' }}{{ p.quote_ref && p.invoice_to ? ' · ' : '' }}{{ p.invoice_to ? 'Invoice to ' + p.invoice_to : '' }}</p> }
          <p>{{ p.heading }}@if (p.needed_by) { · needed by {{ fmtDate(p.needed_by) }} } · raised by {{ name(p.raised_by) }}@if (p.task_id) { · for {{ taskTitle(p.task_id) }} }@if (p.reason) { · "{{ p.reason }}" }</p>
          <div class="actions"><span [class]="'pill ' + poTone(p)">{{ p.status }}</span>
            <ion-button class="vw" size="small" (click)="openPo(p)">Details and files{{ poFiles(p) ? ' (' + poFiles(p) + ')' : '' }}</ion-button>
            @if (p.status === 'Awaiting approval' && top()) { <ion-button size="small" (click)="decidePo(p, true)">Approve</ion-button><ion-button size="small" fill="outline" color="danger" (click)="decidePo(p, false)">Reject</ion-button> }
            @if (p.status !== 'Rejected' && p.status !== 'Cancelled') { <ion-button class="vw" size="small" fill="outline" (click)="poPdf(p)">Works order PDF</ion-button> }
            @if (p.status === 'Issued') { <ion-button size="small" fill="outline" (click)="addInv(p.id)">Record invoice</ion-button><ion-button size="small" fill="clear" (click)="cancelPo(p)">Cancel</ion-button> }@if (p.retro) { <span class="pill warning">Retrospective</span> }
          </div>
        </ion-label></ion-item>
      } @empty { <ion-item><ion-label class="muted">No orders in this year.</ion-label></ion-item> }
    </ion-list>
  </div>

  <div class="card-pad">
    <div class="row-head"><h2>Contractors</h2><div class="actions" style="margin:0"><ion-button size="small" fill="clear" routerLink="/contractors">All contractors</ion-button><ion-button size="small" fill="outline" (click)="conForm.set(conForm() ? null : { details: {} })">{{ conForm() ? 'Cancel' : 'Add contractor' }}</ion-button></div></div>
    <div class="consearch">
      <ion-input fill="outline" label="Search name or trade" labelPlacement="stacked" [(ngModel)]="conQ" (ionInput)="conQs.set($any($event.target).value ?? '')" clearInput="true" />
      <ion-select fill="outline" label="Trade" labelPlacement="stacked" interface="popover" [value]="conTrade()" (ionChange)="conTrade.set($event.detail.value)"><ion-select-option value="">All trades</ion-select-option>@for (t of trades(); track t) { <ion-select-option [value]="t">{{ t }}</ion-select-option> }</ion-select>
      <ion-select fill="outline" label="Sort" labelPlacement="stacked" interface="popover" [value]="conSort()" (ionChange)="conSort.set($event.detail.value)"><ion-select-option value="near">Nearest to {{ b().name }}</ion-select-option><ion-select-option value="name">Name</ion-select-option></ion-select>
    </div>
    @if (conSort() === 'near' && !bPos()) { <p class="small muted">Add the building's postcode to its address on the Site tab to sort by distance.</p> }
    @if (conForm(); as f) {
      <div class="grid2">
        <ion-input label="Name" labelPlacement="stacked" [(ngModel)]="f.name" /><ion-input label="Trade" labelPlacement="stacked" [(ngModel)]="f.trade" />
        <ion-input label="Email" labelPlacement="stacked" type="email" [(ngModel)]="f.email" /><ion-input label="Phone" labelPlacement="stacked" type="tel" [(ngModel)]="f.phone" />
        <ion-input label="Insurance expires" labelPlacement="stacked" type="date" [(ngModel)]="f.insurance_expiry" />
        <ion-input label="Base postcode (for distance)" labelPlacement="stacked" [(ngModel)]="$any(f).details.postcode" maxlength="10" />
      </div>
      <div class="actions"><ion-button (click)="saveCon()">Save contractor</ion-button></div>
    }
    <ion-list lines="full">
      @for (c of conList(); track c.id) {
        <ion-item><ion-label class="ion-text-wrap"><h3>{{ c.name }}@if (conDist()[c.id] != null) { <span class="dist">{{ conDist()[c.id]! < 10 ? conDist()[c.id]!.toFixed(1) : conDist()[c.id]!.toFixed(0) }} miles</span> }</h3><p>{{ c.trade }}@if (c.details?.['postcode']) { · {{ c.details!['postcode'] }} }@if (c.phone) { · {{ c.phone }} }@if (c.email) { · {{ c.email }} }</p></ion-label>
          <div slot="end" class="actions" style="margin:0"><span [class]="'pill ' + insTone(c)">{{ insLabel(c) }}{{ c.insurance_expiry ? ' · ' + fmtDate(c.insurance_expiry) : '' }}</span><ion-button size="small" fill="clear" (click)="conForm.set({ ...c, details: { ...(c.details ?? {}) } })">Edit</ion-button></div></ion-item>
      }
      @empty { <ion-item><ion-label>No contractor matches.</ion-label></ion-item> }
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
  styles: [`
    .polink { cursor: pointer; text-decoration: underline; text-decoration-color: var(--brand); text-underline-offset: 3px; }.tile.tap { text-align: left; font: inherit; color: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 2px; transition: border-color .15s, box-shadow .15s; }
    .tile.tap:hover { border-color: var(--brand); } .tile.tap.sel { border-color: var(--brand); box-shadow: 0 0 0 2px var(--brand) inset; } .tile.tap em { font-style: normal; font-size: 12px; color: var(--accent); font-weight: 600; margin-top: 4px; }
    .tpanel { border: 1.5px solid var(--brand); } .xb { border: 0; background: transparent; font-size: 18px; cursor: pointer; color: inherit; min-width: 40px; min-height: 40px; border-radius: 8px; } .xb:hover { background: var(--accent-soft); }
    table.at { width: 100%; border-collapse: collapse; font-size: 13.5px; } table.at th { text-align: left; font-size: 12px; color: var(--muted); font-weight: 600; padding: 6px; border-bottom: 1px solid var(--line); } table.at td { padding: 8px 6px; border-bottom: 1px solid var(--line); vertical-align: top; }
    table.at tr.late td:first-child { box-shadow: inset 3px 0 0 var(--crit); } table.at code { font: 600 12.5px ui-monospace, monospace; background: var(--accent-soft); padding: 2px 6px; border-radius: 5px; }
    .cp { border: 1px solid var(--line); background: transparent; border-radius: 6px; font-size: 11.5px; padding: 2px 6px; cursor: pointer; color: inherit; } tr.tapr { cursor: pointer; } tr.tapr:hover td { background: var(--accent-soft); }
    .consearch { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin: 8px 0; } .dist { margin-left: 8px; font-size: 12px; font-weight: 600; color: var(--accent); background: var(--accent-soft); border-radius: 999px; padding: 2px 8px; } .sch td { background: var(--accent-soft); font-size: 13px; padding-top: 10px; } .code { font: 600 11px var(--body); color: var(--muted); margin-right: 6px; } .pill { margin-left: 6px; font-size: 11px; }
    .part { display: inline-block; background: var(--accent-soft); border-radius: 999px; padding: 2px 9px; margin: 2px 4px 2px 0; font-size: 12px; } .amended { color: var(--warn); } .nopo { color: var(--crit); font-weight: 600; }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 10px 0; } .chip { border: 1px solid var(--ion-color-light-shade); background: none; border-radius: 999px; padding: 4px 10px; font: inherit; font-size: 13px; color: var(--ion-text-color); cursor: pointer; }
    .chip.on { background: var(--ion-color-primary); color: var(--ion-color-primary-contrast); border-color: var(--ion-color-primary); } .tiles.three { margin: 8px 0 12px; }
    .tablewrap { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 14px; } th { text-align: left; color: var(--ion-color-medium); font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--ion-color-light-shade); } td { padding: 8px; border-bottom: 1px solid var(--ion-color-light); }
    .n { text-align: right; } .bad { color: var(--crit); font-weight: 600; } .warn { background: var(--warn-bg); border-radius: 10px; padding: 8px 12px; } .tiles { margin-bottom: 12px; }
    tr.tap { cursor: pointer; transition: background .15s; } tr.tap:hover { background: var(--ion-color-light); } tr.sel { background: rgba(157,195,60,.18); }
.caret { display: inline-block; width: 16px; color: var(--muted); } tr.exp > td { background: var(--surface-2, rgba(127,127,127,.06)); padding: 12px 14px 14px; } .bdhead { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; } .bd table { width: 100%; font-size: 13px; } .bd td, .bd th { padding: 6px 8px; vertical-align: top; } .bd tfoot td { border-top: 2px solid var(--line); }
    .hd { border: 1px solid var(--ion-color-light-shade); margin-top: 10px; } .facts { margin: 6px 0 10px; padding-left: 18px; } .facts li { margin: 3px 0; } h4 { margin: 12px 0 4px; font-size: 14px; }`],
})
export class AccountsComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private modal = inject(ModalController); private dec = inject(Decisions);
  poFiles(p: PurchaseOrder) { return ((p as any).cx_photos?.length ?? 0) + this.invoices().filter(v => v.po_id === p.id && v.file_name).length; }
  async openPo(p: PurchaseOrder) {
    if (await openApproval(this.modal, { po: p, b: this.b(), orders: this.pos(), contractors: this.contractors(), people: this.people(), invoices: this.invoices() })) this.load();
  }
  readonly session = inject(Session);
  readonly b = input.required<Building>();
  readonly budget = input<BudgetLine[]>([]);
  readonly units = input<Unit[]>([]);
  readonly bankAcc = signal<BankAccount | null>(null);
  readonly changed = output<void>();
  // V15.1: contractors searchable, nearest to the building first
  conQ = ''; readonly conQs = signal(''); readonly conTrade = signal(''); readonly conSort = signal<'near' | 'name'>('near');
  readonly bPos = signal<LatLng | null>(null); readonly conDist = signal<Record<string, number | null>>({});
  readonly trades = computed(() => [...new Set(this.contractors().map(c => (c.trade ?? '').trim()).filter(Boolean))].sort());
  readonly conList = computed(() => {
    const q = this.conQs().trim().toLowerCase(), t = this.conTrade(), d = this.conDist();
    const L = this.contractors().filter(c => (!t || (c.trade ?? '').trim() === t) && (!q || `${c.name} ${c.trade ?? ''}`.toLowerCase().includes(q)));
    return this.conSort() === 'near' ? L.sort((a, z) => (d[a.id] ?? 1e9) - (d[z.id] ?? 1e9) || a.name.localeCompare(z.name)) : L.sort((a, z) => a.name.localeCompare(z.name));
  });
  private async distances() {
    const b = this.b(), bp = await locate(postcodeOf(b.site?.['address'] ?? b.address)); this.bPos.set(bp);
    if (!bp) { this.conDist.set({}); return; }
    const out: Record<string, number | null> = {};
    for (const c of this.contractors()) { const p = await locate(postcodeOf(c.details?.['postcode'] ?? c.details?.['address'] ?? null)); out[c.id] = p ? Math.round(miles(bp, p) * 10) / 10 : null; }
    this.conDist.set(out);
  }
  readonly tasks = input<Task[]>([]);
  readonly people = input<Profile[]>([]);
  /** Set when "Raise works order" is pressed on a work elsewhere. */
  readonly poFor = input<string | null>(null);
  /** V19.5: after a quote is accepted, open the order's budget heading and outline the works order. */
  readonly focusPo = input<string | null>(null);
  private focused: string | null = null;
  private readonly yearKey = computed(() => this.b().id + '|' + yeMonth(this.b()));
  readonly money = money; readonly money2 = m2; readonly fmtDate = fmtDate; readonly today = today; readonly abs = Math.abs; readonly limit = LIMIT;
  /** This service charge year of the building, from its own year end (V14.6). */
  get thisYear() { return yearEndOf(today(), yeMonth(this.b())); }
  readonly year = signal('');   // set from the building's own year end once it is known
  readonly invoices = signal<Invoice[]>([]); readonly pos = signal<PurchaseOrder[]>([]); readonly contractors = signal<Contractor[]>([]);
  readonly poForm = signal<any>(null); readonly conForm = signal<Partial<Contractor> | null>(null);
  readonly top = computed(() => isTop(this.session.me()));
  readonly years = computed(() => [...new Set(this.budget().map(h => h.year_end))].sort().reverse());
  readonly live = computed(() => this.year() === this.thisYear);
  readonly lines = computed(() => this.budget().filter(h => h.year_end === this.year()));
  readonly schedules = signal<Schedule[]>([]);
  readonly shares = signal<Apportionment[]>([]);
  /** The year's budget, one group per schedule (or one plain list when the building has no schedules). */
  readonly groups = computed(() => {
    const L = this.lines(), S = this.schedules();
    const G = S.map(sc => { const ls = L.filter(l => l.schedule_id === sc.id).sort((a, z) => +!!a.reserve - +!!z.reserve || (a.code ?? '').localeCompare(z.code ?? '') || a.heading.localeCompare(z.heading)); return { key: sc.id, s: sc as Schedule | null, lines: ls, bud: ls.reduce((n, l) => n + +l.budget, 0), act: ls.reduce((n, l) => n + +l.actual, 0) }; }).filter(g => g.lines.length);
    const rest = L.filter(l => !l.schedule_id || !S.some(sc => sc.id === l.schedule_id));
    if (rest.length) G.push({ key: 'none', s: null, lines: rest, bud: rest.reduce((n, l) => n + +l.budget, 0), act: rest.reduce((n, l) => n + +l.actual, 0) });
    return G;
  });
  /** A line's name in the accounts download: "S2 Lifts" when the building has schedules. */
  label(l: BudgetLine) { const sc = this.schedules().find(x => x.id === l.schedule_id); return sc ? `S${sc.no} ${l.heading}` : l.heading; }
  /** The budget line an invoice part counts against: the same heading in the named schedule, or the first schedule with it. */
  lineOf(heading: string, sched: string | null, L = this.lines()) {
    const S = this.schedules(), no = (l: BudgetLine) => S.find(x => x.id === l.schedule_id)?.no ?? 0, nm = (l: BudgetLine) => S.find(x => x.id === l.schedule_id)?.name;
    return L.filter(l => l.heading === heading).sort((a, z) => +(!!sched && nm(z) === sched) - +(!!sched && nm(a) === sched) || +!z.schedule_id - +!a.schedule_id || no(a) - no(z))[0];
  }
  readonly heads = computed(() => [...new Set(this.budget().filter(h => h.year_end === this.thisYear).map(h => h.heading))]);
  readonly sel = computed(() => ({ bud: this.lines().reduce((s, h) => s + h.budget, 0), act: this.lines().reduce((s, h) => s + h.actual, 0) }));
  readonly cur = computed(() => { const L = this.budget().filter(h => h.year_end === this.thisYear); return { bud: L.reduce((s, h) => s + h.budget, 0), act: L.reduce((s, h) => s + h.actual, 0) }; });
  readonly yInv = computed(() => this.invoices().filter(v => yearEndOf(v.date, yeMonth(this.b())) === this.year()).sort((a, z) => z.date.localeCompare(a.date)));
  readonly yPo = computed(() => this.pos().filter(p => yearEndOf(p.created_at.slice(0, 10), yeMonth(this.b())) === this.year()).sort((a, z) => z.created_at.localeCompare(a.created_at)));
  readonly openPos = computed(() => this.pos().filter(p => p.status === 'Issued'));
  readonly committed = computed(() => this.pos().filter(p => p.status === 'Issued').reduce((s, p) => s + +p.amount, 0));
  readonly owing = computed(() => this.units().filter(u => u.balance > 0).sort((a, z) => z.balance - a.balance));
  /** V19.7: every tile on Accounts opens its detail. */
  readonly panel = signal<string | null>(null);
  readonly demands = signal<any[]>([]);
  readonly tileList = computed(() => [
    { k: 'budget', label: 'Annual budget', value: money(this.cur().bud), hint: 'By heading', alert: false },
    { k: 'spent', label: 'Spent to date', value: money(this.cur().act), hint: `${this.spentRows().length} invoices`, alert: false },
    { k: 'committed', label: 'Committed on orders', value: money(this.committed()), hint: `${this.openOrders().length} open orders`, alert: false },
    { k: 'arrears', label: 'Arrears', value: money(this.arrears()), hint: `${this.owing().length} flats, accounts and due dates`, alert: this.arrears() > 0 },
    { k: 'reserve', label: 'Reserve fund', value: money(this.b().reserve), hint: 'Contributions', alert: false },
    { k: 'dd', label: 'Asked for Direct Debit', value: `${this.ddUnits().length} of ${this.units().length}`, hint: 'Who asked', alert: false }]);
  readonly spentRows = computed(() => this.invoices().filter(v => ['Approved', 'Paid'].includes(v.status) && yearEndOf(v.date, yeMonth(this.b())) === this.thisYear).sort((a, z) => z.date.localeCompare(a.date)));
  readonly openOrders = computed(() => this.pos().filter(p => p.status === 'Issued').sort((a, z) => String(a.needed_by ?? '9').localeCompare(String(z.needed_by ?? '9'))));
  readonly budgetRows = computed(() => this.budget().filter(h => h.year_end === this.thisYear && !h.reserve).sort((a, z) => z.budget - a.budget));
  readonly reserveRows = computed(() => this.budget().filter(h => h.year_end === this.thisYear && h.reserve));
  /** Each flat in arrears with its account number, payment reference and the due date of the oldest demand still unpaid. */
  readonly arrearsRows = computed(() => this.owing().map(u => {
    const D = this.demandsNet().filter(d => d.unit_id === u.id && d.status === 'Issued' && +d.amount > 0).sort((a, z) => z.due_date.localeCompare(a.due_date));
    let left = u.balance, due: string | null = null; for (const d of D) { due = d.due_date; left -= +d.amount; if (left <= 0.005) break; }
    const days = due ? Math.round((Date.parse(today() + 'T12:00:00Z') - Date.parse(due + 'T12:00:00Z')) / 864e5) : 0;
    return { u, ref: payRef(this.b(), u), due, days };
  }).sort((a, z) => (z.due ? z.days : -1e6) - (a.due ? a.days : -1e6) || z.u.balance - a.u.balance));
  round = Math.round;
  async openPanel(k: string) {
    this.panel.set(this.panel() === k ? null : k);
    if (k === 'arrears' && this.panel()) this.loadDemands();
  }
  /** V21.1: credit notes come off the demand they are for, so ages and due dates are right. */
  readonly credits = signal<Adjustment[]>([]);
  readonly demandsNet = computed(() => { const C = this.credits(); return this.demands().map(d => { const c = C.filter(a => a.demand_id === d.id && a.status === 'Approved').reduce((n, a) => n + +a.amount, 0); return c ? { ...d, amount: Math.round((+d.amount - c) * 100) / 100 } : d; }); });
  private async loadDemands() { const id = this.b().id; const [d, c] = await Promise.all([this.api.demands(id).catch(() => []), this.api.adjustments(id).catch(() => [])]); this.demands.set(d); this.credits.set(c); }
  async openFlat(u: Unit) {
    if (this.session.auditor()) { const d = await statementData(this.api, this.b()); await statementPdf([buildStatement(this.b(), u, d.budget, d.tx, d.manual, d.bank, d.shares, d.schedules, d.demands, d.adjustments)], this.session.label()); return; }
    const m = await this.modal.create({ component: ResidentComponent, componentProps: { building: this.b(), unit: u, budget: this.budget() } }); await m.present(); }
  async copy(t: string) { try { await navigator.clipboard.writeText(t); this.ui.say(`Copied ${t}`); } catch { this.ui.say(t); } }
  toOrder(id: string) { this.year.set(this.thisYear); setTimeout(() => spotlight(id)); }
  async arrearsExcel() {
    await styledExcel(`Arrears_${fileSafe(this.b().name)}_${today()}`, this.session.label(), [{ name: 'Arrears', title: `Arrears, ${this.b().name}, ${fmtDate(today())}`, head: ['Flat', 'Account no.', 'Payment reference', 'Leaseholder', 'Phone', 'Email', 'Unpaid since', 'Days overdue', 'Owes'], money: [8], total: true,
      rows: this.arrearsRows().map(r => [r.u.unit, r.u.unit_code ?? '', r.ref, r.u.leaseholder ?? '', r.u.details?.lh_phone ?? '', r.u.details?.lh_email ?? '', r.due ?? '', r.due ? Math.max(0, r.days) : '', +r.u.balance]) }] as any);
  }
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
    const id = this.head(), h = this.lines().find(x => x.id === id); if (!h) return null;
    const sc = this.schedules().find(x => x.id === h.schedule_id) ?? null;
    const inv = this.yInv().flatMap(v => { const P = invParts(v).filter(p => p.heading === h.heading && this.lineOf(p.heading, p.schedule)?.id === h.id); if (!P.length) return [];
      const part = Math.round(P.reduce((n, p) => n + p.amount, 0) * 100) / 100, sched = [...new Set(P.map(p => p.schedule).filter(Boolean))].join(', ');
      return [{ ...v, amount: part, whole: +v.amount, sched, split: !!v.splits?.length }]; }), po = this.yPo().filter(p => p.heading === h.heading && (!sc || !p.schedule || p.schedule === sc.name || this.lineOf(p.heading, p.schedule)?.id === h.id));
    const committed = po.filter(p => p.status === 'Issued').reduce((s, p) => s + +p.amount, 0), wait = inv.filter(v => v.status === 'Awaiting approval');
    const start = new Date(addDays(this.year(), -365) + 'T00:00:00Z').getTime(), frac = Math.min(1, Math.max(1 / 365, (Date.now() - start) / (365 * 864e5)));
    const flats = this.units().length || this.b().units_count || 1;
    const done = inv.filter(v => v.status === 'Approved' || v.status === 'Paid'), fromReserve = done.filter(v => v.fund === 'RF');
    const spent = done.filter(v => v.fund !== 'RF').sort((a, z) => a.date.localeCompare(z.date));
    const approved = spent.reduce((s, v) => s + +v.amount, 0), c2 = (n: number) => Math.round(n * 100) / 100 || 0, before = h.brought == null ? c2(h.actual - approved) : c2(+h.brought), other = c2(h.actual - approved - before);
    return { h, s: sc, inv, po, fromReserve, other, spent, wait, openPo: po.filter(p => p.status === 'Issued'), committed, waiting: wait.reduce((s, v) => s + +v.amount, 0), waitN: wait.length, after: h.budget - h.actual - committed,
      forecast: Math.round(h.actual / frac), perFlat: h.budget / flats, spentFlat: h.actual / flats, before,
      prev: this.budget().filter(x => x.heading === h.heading && x.year_end < this.year()).sort((a, z) => z.year_end.localeCompare(a.year_end)).slice(0, 3) };
  });
  private off = this.api.onChange(t => { if (['invoices', 'purchase_orders', 'contractors', 'all'].includes(t)) this.load(); if (['adjustments', 'demands'].includes(t)) this.loadDemands(); });
  constructor() {
    effect(() => { this.b(); this.load(); });
    effect(() => { this.year(); this.head.set(null); });
    effect(() => { this.yearKey(); this.year.set(untracked(() => this.thisYear)); });   // the building's year end changed
    effect(() => { const id = this.focusPo(); if (!id) { this.focused = null; return; }
      const p = this.pos().find(x => x.id === id), v = p ? undefined : this.invoices().find(x => x.id === id); this.yearKey();
      if ((!p && !v) || id === this.focused) return; this.focused = id;
      // an order or invoice from an earlier year: show that year first
      setTimeout(() => { const y = yearEndOf(p ? p.created_at.slice(0, 10) : v!.date, yeMonth(this.b())); if (y !== this.year()) this.year.set(y);
        setTimeout(() => { if (p) { const L = this.lines(), h = L.find(l => l.heading === p.heading && (!p.schedule || this.label(l).includes(p.schedule))) ?? L.find(l => l.heading === p.heading); if (h) this.head.set(h.id); } spotlight(id); }); }); });
    effect(() => { const id = this.poFor(); if (id) { this.year.set(this.thisYear); setTimeout(() => this.raise(id)); } });
  }
  ngOnDestroy() { this.off(); }
  async load() {
    const id = this.b().id;
    const [i, p, c, sc, ap] = await Promise.all([this.api.list<Invoice>('invoices', id), this.api.list<PurchaseOrder>('purchase_orders', id), this.api.contractors(), this.api.schedules(id), this.api.apportionments(id)]);
    this.invoices.set(i); this.pos.set(p); this.contractors.set(c); this.distances(); this.schedules.set(sc); this.shares.set(ap); this.api.bankAccount(id).then(x => this.bankAcc.set(x)).catch(() => null);
    this.versions.set(await this.api.accountsVersions(id)); this.loadDemands();
  }
  /** V23.8: one sheet for both: each invoice with the works order it is against, then orders that have no invoice yet. An order's
      own amounts show once, on its first line, so the totals are right when it has several invoices. */
  private invoiceSheet(title: string, inv: Invoice[], po: PurchaseOrder[]): XSheet {
    const at = (x?: string | null) => (x ?? '').slice(0, 16).replace('T', ' '), sum = (L: Invoice[]) => L.reduce((n, v) => n + +v.amount, 0), seen = new Set<string>(), r2 = (n: number) => Math.round(n * 100) / 100;
    const order = (o: PurchaseOrder | null | undefined): (string | number)[] => {
      if (!o) return Array(16).fill('');
      const first = !seen.has(o.id); seen.add(o.id); const done = sum(this.invoices().filter(v => v.po_id === o.id && v.status !== 'Rejected')), closed = ['Rejected', 'Cancelled'].includes(o.status);
      return [o.ref ?? '', o.created_at.slice(0, 10), o.scope, (o.lines ?? []).map(l => `${l.d} ${l.qty} x ${m2(+l.price)}`).join('; '), o.status, first ? +o.amount : '', first ? r2(+o.amount * 1.2) : '', first ? (closed ? 0 : Math.max(0, r2(+o.amount - done))) : '', o.needed_by ?? '', o.quote_ref ?? '', this.tasks().find(t => t.id === o.task_id)?.title ?? '', o.cx_status ?? '', this.name(o.raised_by), o.decided_by ? this.name(o.decided_by) : '', o.retro ? 'Yes' : '', o.reason ?? ''];
    };
    const head = ['Date', 'Type', 'Invoice no.', 'Supplier', 'Heading and schedule', 'Description', 'Invoice amount', 'Invoice status', 'Paid on', 'Works order', 'Order raised', 'Order job', 'Order items', 'Order status', 'Order amount (net)', 'Order with VAT 20%', 'Left to invoice', 'Needed by', 'Quote ref', 'Work', 'Contractor status', 'Order raised by', 'Order authorised by', 'Retrospective order', 'Order reason',
      'Paid from', 'From contractor portal', 'File', 'Entered by', 'Entered at', 'Approver', 'Decided by', 'Decided at', 'Reason', 'Amended', 'Amendment trail'];
    const rows: { d: string; k: number; r: () => (string | number | null)[] }[] = [
      ...inv.map(v => ({ d: v.date, k: 0, r: () => [v.date, 'Invoice', v.inv_no ?? '', v.supplier, invParts(v).map(p => `${p.heading}${p.schedule ? ' (' + p.schedule + ')' : ''} ${m2(p.amount)}`).join('; '), v.description ?? '', +v.amount, v.status === 'Approved' ? 'Approved, not paid' : v.status, v.paid_on ?? '', ...order(v.po_id ? this.poOf(v.po_id) : null),
        v.fund === 'RF' ? 'Reserve fund' : 'Service charge', v.from_contractor ? 'Yes' : '', v.file_name ?? '', this.name(v.requested_by), at(v.created_at), v.approver_id ? this.name(v.approver_id) : '', v.decided_by ? this.name(v.decided_by) : '', at(v.decided_at), v.reason ?? '', v.amended_at ? `${fmtDate(v.amended_at.slice(0, 10))} by ${this.name(v.amended_by ?? null)}: ${v.amend_note ?? ''}` : '', (v.amend_log ?? []).map((a: any) => `${(a.at ?? '').slice(0, 10)} ${a.by_name ?? ''} ${a.note ?? ''}`).join(' | ')] as (string | number | null)[] })),
      ...po.filter(p => !inv.some(v => v.po_id === p.id)).map(p => ({ d: p.created_at.slice(0, 10), k: 1, r: () => [p.created_at.slice(0, 10), this.invoices().some(v => v.po_id === p.id) ? 'Order, invoiced in another year' : 'Order, no invoice yet', '', this.conName(p.contractor_id), `${p.heading}${p.schedule ? ' (' + p.schedule + ')' : ''}`, p.scope, '', '', '', ...order(p), ...Array(11).fill('')] as (string | number | null)[] })),
    ].sort((a, z) => z.d.localeCompare(a.d) || a.k - z.k);
    return { name: 'Invoices', title, head, money: [6, 14, 15, 16], total: true, rows: rows.map(x => x.r()) };
  }
  headExcel(d: NonNullable<ReturnType<typeof this.hd>>) {
    const yr = 'year to ' + fmtDate(this.year());
    styledExcel(`Heading_${fileSafe(d.h.heading)}_${fileSafe(this.b().name)}_${this.year()}`, this.session.label(), [
      { name: 'Summary', title: `${this.b().name}, ${d.h.heading}, ${yr}`, head: ['Item', 'Amount'], money: [1], rows: [['Budget', +d.h.budget], ['Spent', +d.h.actual], ['Committed on open orders', d.committed], ['Waiting for approval', d.waiting], ['Remaining after orders', d.after], ['Forecast at current rate', d.forecast], ['Per flat, budget', d.perFlat], ['Per flat, spent', d.spentFlat], ['Spent before records were kept on the platform', Math.max(0, d.before)]] },
      { name: 'Spent breakdown', title: `What makes up spent, ${d.h.heading}`, head: ['Date', 'Invoice no.', 'Contractor', 'Works order', 'Description', 'Amount', 'Status'], money: [5], total: true, rows: [...d.spent.map(v => { const p = this.poOf(v.po_id); return [v.date, v.inv_no ?? '', v.supplier, p ? `${p.ref} ${p.scope}` : '', v.description ?? '', +v.amount, v.status === 'Approved' ? 'Approved, not paid' : v.status]; }), ...(d.before > 0 ? [['', 'Not itemised', 'Brought over from Blockman', '', 'Spent before the platform', d.before, 'Opening figures']] : [])] },
      this.invoiceSheet(`Invoices and works orders, ${d.h.heading}`, d.inv, d.po),
      { name: 'Earlier years', title: `Earlier years, ${d.h.heading}`, head: ['Year to', 'Budget', 'Actual', 'Variance'], money: [1, 2, 3], rows: d.prev.map(p => [p.year_end, +p.budget, +p.actual, +p.budget - +p.actual]) },
    ]);
  }
  async upload(el: HTMLInputElement) {
    const f = el.files?.[0]; el.value = ''; if (!f) return;
    const c = await checkAccounts(f, this.b(), this.budget().filter(h => h.year_end === this.thisYear), this.thisYear, this.versions(), l => this.label(l));
    this.check.set({ ...c, name: f.name, file: f });
  }
  async applyUpload() {
    const c = this.check(); if (!c) return;
    if (!await this.ui.sure('Apply these changes?', [['File', c.name], ['Changes', String(c.changes.length)], ['What happens', 'This year\'s budget figures are replaced. The figures before are kept as a version you can restore.']], 'Yes, apply')) return;
    const n = await this.ui.run(() => this.api.applyAccounts(this.b().id, c.figs, c.changes, c.file), 'Accounts updated');
    if (n) { this.check.set(null); this.load(); }
  }
  async restore(v: AccountsVersion) {
    const cur: AccFigs = { reserve: this.b().reserve, budget: this.budget().filter(h => h.year_end === this.thisYear).map(h => ({ id: h.id, heading: h.heading, budget: +h.budget, actual: +h.actual })) };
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
      'Quote this order number on your invoice. Work beyond this order needs a new order before it starts.', `Send your invoice to ${this.b().inbox_email ?? 'this inbox'}.`, '', 'Kind regards,', this.session.me()?.full_name ?? CO.short, CO.trading].join('\n');
    await this.ui.run(() => this.api.sendEmail({ building_id: this.b().id, to_text: c.email, rcpts: [{ name: c.name, email: c.email, kind: 'other' }], subject: `Purchase order ${p.ref}, ${this.b().name}`, body }), `Order ${p.ref} emailed to ${c.name} from the building inbox`);
  }
  sum(L: Invoice[]) { return L.reduce((s, v) => s + +v.amount, 0); }
  name(id: string | null) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'someone'; }
  conOf(id: string | null) { return this.contractors().find(c => c.id === id) ?? null; }
  poOf(id: string | null) { return id ? this.pos().find(p => p.id === id) ?? null : null; }
  conName(id: string | null) { return this.conOf(id)?.name ?? 'Contractor'; }
  poRef(id: string) { return this.pos().find(p => p.id === id)?.ref ?? ''; }
  taskTitle(id: string) { return this.tasks().find(t => t.id === id)?.title ?? 'a work'; }
  insLabel(c: Contractor) { return !c.insurance_expiry ? 'Not recorded' : c.insurance_expiry < today() ? 'Expired' : c.insurance_expiry <= addDays(today(), 30) ? 'Expiring soon' : 'Valid'; }
  insTone(c: Contractor) { const l = this.insLabel(c); return l === 'Expired' ? 'danger' : l === 'Valid' ? 'success' : 'warning'; }
  invLabel(v: Invoice) { return v.status === 'Approved' ? 'Approved, not paid' : v.status === 'Paid' ? `Paid ${fmtDate(v.paid_on)}` : v.status; }
  invTone(v: Invoice) { return v.status === 'Paid' ? 'success' : v.status === 'Rejected' ? 'danger' : 'warning'; }
  poTone(p: PurchaseOrder) { return p.status === 'Issued' || p.status === 'Invoiced' ? 'success' : p.status === 'Rejected' || p.status === 'Cancelled' ? 'danger' : 'warning'; }
  canDecide(v: Invoice) { return +v.amount <= LIMIT ? this.session.staff() : this.top() && (!v.approver_id || v.approver_id === this.session.me()?.id || this.session.me()?.role === 'admin'); }

  async addInv(poId: string | null = null) { if (await editInvoice(this.modal, { buildingId: this.b().id, poId })) this.load(); }
  async amend(v: Invoice) { if (await editInvoice(this.modal, { buildingId: this.b().id, inv: v })) this.load(); }
  stamp(iso: string | null | undefined) { return iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''; }
  /** Spend by service charge schedule this year: approved and paid parts. */
  readonly bySchedule = computed(() => { const m = new Map<string, number>();
    for (const v of this.yInv().filter(x => x.status === 'Approved' || x.status === 'Paid')) for (const p of invParts(v)) m.set(p.schedule ?? 'No schedule', (m.get(p.schedule ?? 'No schedule') ?? 0) + p.amount);
    return [...m.entries()].map(([k, n]) => ({ k, n: Math.round(n * 100) / 100 })).sort((a, z) => z.n - a.n); });
  async decideInv(v: Invoice, yes: boolean) { if (await this.dec.invoice(v, yes, this.b())) this.load(); }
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
    const me = this.people().find(x => x.id === p.raised_by) ?? this.session.me();
    return worksOrderPdf({ p, b: this.b(), c: this.conOf(p.contractor_id), issuedBy: { name: me?.full_name ?? CO.short, phone: me?.phone ?? null, email: (me as any)?.email ?? null }, authorisedBy: p.decided_by && p.decided_by !== p.raised_by ? this.name(p.decided_by) : null });
  }
  /** Raise a works order in the JFM format, linked to a work if given. */
  async raise(taskId: string | null) {
    const t = this.tasks().find(x => x.id === taskId);
    await raiseOrder(this.modal, { buildingId: this.b().id, taskId, scope: t?.title ?? '', heading: t?.category === 'Safety' ? 'Fire and safety' : 'Repairs and maintenance', source: t ? 'For work: ' + t.title : undefined });
    this.load();
  }
  /** V19.7: the accounts workbook with every detail: who, when, references, contacts, schedules, funds, lines and the trail. */
  async excel() {
    const y = this.year(), yr = 'Year to ' + fmtDate(y), inv = this.yInv(), po = this.yPo(), B = this.b(), bank = this.bankAcc(), ye = yeMonth(B);
    if (!this.demands().length) await this.loadDemands();
    const start = (() => { const d = new Date(y + 'T12:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() - 1); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
    const sch = (id?: string | null) => { const x = this.schedules().find(k => k.id === id); return x ? `Schedule ${x.no} ${x.name}` : ''; };
    const sum = (L: Invoice[]) => L.reduce((n, v) => n + +v.amount, 0);
    const lines = this.groups().flatMap(g => g.lines);
    const comOn = (h: BudgetLine) => po.filter(p => p.status === 'Issued' && p.heading === h.heading).reduce((n, p) => n + +p.amount, 0);
    const flats = this.units().length || 1;
    const SC = this.schedules().slice().sort((a, z) => a.no - z.no), AP = new Map(this.shares().map(a => [a.unit_id + a.schedule_id, a])), equal = new Map<string, number>();
    for (const a of this.shares()) if (a.method === 'Equal' && a.charged !== false) equal.set(a.schedule_id, (equal.get(a.schedule_id) ?? 0) + 1);
    const shareOf = (unit: string, s: string): string | number => { const a = AP.get(unit + s); return !a ? '' : a.charged === false ? 'Not charged' : a.method === 'Fixed' ? `Fixed ${m2(+(a.fixed ?? 0))} a year` : a.method === 'Equal' ? Math.round(1e8 / (equal.get(s) || 1)) / 1e6 : +a.pct; };
    styledExcel(`Accounts_${fileSafe(B.name)}_${y}`, this.session.label(), [
      { name: 'Summary', title: `${B.name}, ${yr}`, head: ['Item', 'Amount'], money: [1], rows: [['Budget', this.sel().bud], [this.live() ? 'Spent to date' : 'Actual spend', this.sel().act], [this.live() ? 'Left to spend' : this.sel().bud >= this.sel().act ? 'Surplus' : 'Deficit', this.sel().bud - this.sel().act], ['Committed on orders', this.committed()], ['Arrears today', this.arrears()], ['Reserve fund', +B.reserve], ['Flats asking for Direct Debit', this.ddUnits().length],
        ['Invoices waiting for approval', sum(inv.filter(v => v.status === 'Awaiting approval'))], ['Invoices approved, not paid', sum(inv.filter(v => v.status === 'Approved'))], ['Invoices paid', sum(inv.filter(v => v.status === 'Paid'))], ['Invoices rejected', sum(inv.filter(v => v.status === 'Rejected'))]] },
      { name: 'Building', title: `${B.name}: details`, head: ['Detail', 'Value'], rows: [['Building', B.name], ['Address', (B as any).site?.address ?? (B as any).address ?? ''], ['Service charge year', `${fmtDate(start)} to ${fmtDate(y)}`], ['Year end month (set by the lease)', String(ye)], ['Flats', String(this.units().length)],
        ['Lead', this.name(B.lead_id)], ['Bank', bank?.bank ?? ''], ['Account name', bank?.account_name ?? ''], ['Sort code', bank?.sort_code ?? ''], ['Account number', bank?.account_no ?? ''], ['Downloaded by', this.session.label()], ['Downloaded at', new Date().toLocaleString('en-GB')],
        ['Invoices in the year', String(inv.length)], ['Works orders in the year', String(po.length)], ['Flats in arrears', String(this.owing().length)]] },
      { name: 'Budget', title: `Service charge budget, ${yr}`, head: ['Heading', 'Budget', 'Actual', 'Variance', 'Status'], money: [1, 2, 3], total: true, rows: lines.map(h => [this.label(h), +h.budget, +h.actual, +h.budget - +h.actual, h.actual > h.budget ? 'Over budget' : 'Under budget']) },
      { name: 'Budget detail', title: `Budget by schedule and heading, ${yr}`, head: ['Schedule', 'Code', 'Group', 'Heading', 'Reserve contribution', 'Budget', 'Actual', 'Committed on open orders', 'Left after orders', 'Used %', 'Budget per flat', 'Status'], money: [5, 6, 7, 8, 10], total: true,
        rows: lines.map(h => { const c = comOn(h); return [sch(h.schedule_id), h.code ?? '', h.grp ?? '', h.heading, h.reserve ? 'Yes' : 'No', +h.budget, +h.actual, c, +h.budget - +h.actual - c, h.budget ? Math.round(h.actual / h.budget * 100) : '', Math.round(+h.budget / flats * 100) / 100, h.actual > h.budget ? 'Over budget' : h.actual + c > h.budget ? 'Over once orders are invoiced' : 'Within budget']; }) },
      this.invoiceSheet(`Invoices and works orders, ${yr}`, inv, po),
      { name: 'Arrears', title: `Arrears on ${fmtDate(today())}`, head: ['Flat', 'Account no.', 'Payment reference', 'Unpaid since', 'Days overdue', 'Asked for Direct Debit', 'Balance'], money: [6], total: true,
        rows: this.arrearsRows().map(r => [r.u.unit, r.u.unit_code ?? '', r.ref, r.due ?? 'Before the platform', r.due ? Math.max(0, r.days) : '', r.u.wants_dd ? 'Yes' : '', +r.u.balance]) },
      // V23.9: no names or contact details in the accounts: flat, account number and payment reference are enough. People has those, in its own Excel.
      // Each schedule has its own column with the flat's share of it. The total of a schedule shared by percentage must be 100%.
      { name: 'Flats', title: `Every flat, with its share of each service charge schedule, ${B.name}`, head: ['Flat', 'Account no.', 'Payment reference', ...SC.map(s => `${/^schedule/i.test(s.name) ? s.name : `Schedule ${s.no} ${s.name}`}, share %`), 'Lease start', 'Lease term (years)', 'Ground rent', 'Direct Debit asked', 'Balance'], pct: SC.map((_, i) => 3 + i), money: [5 + SC.length, 7 + SC.length], total: true,
        rows: this.units().slice().sort((a, z) => a.unit.localeCompare(z.unit, undefined, { numeric: true })).map(u => [u.unit, u.unit_code ?? '', payRef(B, u), ...SC.map(s => shareOf(u.id, s.id)), u.lease_start ?? '', u.lease_term ?? '', u.ground_rent ?? '', u.wants_dd ? u.wants_dd.slice(0, 10) : '', +u.balance]) },
      { name: 'Direct Debit', title: 'Flats asking for Direct Debit', head: ['Flat', 'Account no.', 'Asked on', 'Balance'], money: [3], rows: this.ddUnits().map(u => [u.unit, u.unit_code ?? '', u.wants_dd!.slice(0, 10), +u.balance]) },
    ], { layout: ACC_LAYOUT, building: this.b().id, building_name: this.b().name, year_end: y, version: this.latest() });
  }
}
