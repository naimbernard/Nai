import { Component, computed, inject, input, output, signal } from '@angular/core';
import { IonButton } from '@ionic/angular';
import { Building, Demand, Invoice, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { styledExcel } from '../../shared/excel';
import { fmtDate, today } from '../../shared/format';
import { fileSafe } from '../../shared/pdf';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
const daysSince = (d: string) => Math.round((Date.parse(today() + 'T12:00:00Z') - Date.parse(d + 'T12:00:00Z')) / 864e5);
export const AGES = ['Not due yet', '0 to 30 days', '31 to 60 days', '61 to 90 days', 'Over 90 days', 'Before the platform'];
const slot = (days: number) => days < 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;

/** What each flat owes by age. Payments clear the oldest demands first, so what is left belongs to the newest ones;
 * anything the demands do not explain was owed before the platform. */
export function agedDebtors(units: Unit[], demands: Demand[]) {
  return units.filter(u => +u.balance > 0).map(u => {
    const b = [0, 0, 0, 0, 0, 0]; let left = r2(+u.balance), oldest: string | null = null;
    for (const d of demands.filter(x => x.unit_id === u.id && x.status === 'Issued' && +x.amount > 0).sort((x, z) => z.due_date.localeCompare(x.due_date))) {
      if (left <= 0) break; const part = Math.min(left, +d.amount), k = slot(daysSince(d.due_date)); b[k] = r2(b[k] + part); left = r2(left - part); oldest = d.due_date;
    }
    if (left > 0) b[5] = left;
    return { id: u.id, unit: u, ages: b, total: r2(+u.balance), oldest: left > 0 ? null : oldest };
  }).sort((a, z) => (z.ages[4] + z.ages[5]) - (a.ages[4] + a.ages[5]) || z.total - a.total);
}
/** What is owed to each supplier by age: approved invoices not paid yet, from the invoice date. */
export function agedCreditors(invoices: Invoice[]) {
  const m = new Map<string, { id: string; supplier: string; ages: number[]; total: number; invs: Invoice[] }>();
  for (const v of invoices.filter(x => x.status === 'Approved')) {
    const r = m.get(v.supplier) ?? { id: v.supplier, supplier: v.supplier, ages: [0, 0, 0, 0, 0, 0], total: 0, invs: [] }, k = Math.max(1, slot(daysSince(v.date)));
    r.ages[k] = r2(r.ages[k] + +v.amount); r.total = r2(r.total + +v.amount); r.invs.push(v); m.set(v.supplier, r);
  }
  return [...m.values()].sort((a, z) => z.ages[4] - a.ages[4] || z.total - a.total);
}

/** V21: aged debtors and creditors for a building. */
@Component({
  selector: 'app-aged',
  imports: [IonButton],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Who owes what, by age</h2><div class="actions" style="margin:0"><ion-button class="vw" size="small" fill="outline" (click)="excel()">Aged report, Excel</ion-button></div></div>
    <div class="chips" role="tablist">
      <button class="chip" [class.on]="view() === 'd'" (click)="view.set('d')">Leaseholders owe {{ gbp(sum(debtors())) }}</button>
      <button class="chip" [class.on]="view() === 'c'" (click)="view.set('c')">Owed to suppliers {{ gbp(sum(creditors())) }}</button>
    </div>
    @if (view() === 'd') {
      <p class="small muted">Aged from the date each demand was due. Payments clear the oldest demand first.</p>
      <div class="tablewrap"><table>
        <thead><tr><th>Flat</th><th>Leaseholder</th>@for (a of AGES; track a) { <th class="n">{{ a }}</th> }<th class="n">Total</th></tr></thead>
        <tbody>@for (r of debtors(); track r.id) { <tr class="tap" (click)="flat.emit(r.unit)"><td><b>{{ r.unit.unit }}</b></td><td>{{ r.unit.leaseholder }}</td>@for (v of r.ages; track $index) { <td class="n" [class.bad]="$index === 4 && v">{{ v ? gbp(v) : '' }}</td> }<td class="n"><b>{{ gbp(r.total) }}</b></td></tr> }
          @empty { <tr><td [attr.colspan]="AGES.length + 3">Nobody owes anything.</td></tr> }</tbody>
        @if (debtors().length) { <tfoot><tr><td colspan="2">Total</td>@for (a of AGES; track a) { <td class="n">{{ gbp(col(debtors(), $index)) }}</td> }<td class="n">{{ gbp(sum(debtors())) }}</td></tr></tfoot> }
      </table></div>
      @if (credit() < 0) { <p class="small">{{ inCredit() }} flat{{ inCredit() === 1 ? ' is' : 's are' }} in credit by {{ gbp(-credit()) }}, so leaseholders owe {{ gbp(sum(debtors()) + credit()) }} overall, the figure in the ledger.</p> }
    } @else {
      <p class="small muted">Approved invoices not paid yet, aged from the invoice date.</p>
      <div class="tablewrap"><table>
        <thead><tr><th>Supplier</th><th>Invoices</th>@for (a of AGES.slice(1, 5); track a) { <th class="n">{{ a }}</th> }<th class="n">Total</th></tr></thead>
        <tbody>@for (r of creditors(); track r.id) { <tr><td><b>{{ r.supplier }}</b></td><td class="small">@for (v of r.invs; track v.id; let last = $last) { {{ v.inv_no || 'no number' }}, {{ fmtDate(v.date) }}{{ last ? '' : '; ' }} }</td>@for (v of r.ages.slice(1, 5); track $index) { <td class="n" [class.bad]="$index === 3 && v">{{ v ? gbp(v) : '' }}</td> }<td class="n"><b>{{ gbp(r.total) }}</b></td></tr> }
          @empty { <tr><td colspan="7">Every approved invoice is paid.</td></tr> }</tbody>
        @if (creditors().length) { <tfoot><tr><td colspan="2">Total</td>@for (a of AGES.slice(1, 5); track a) { <td class="n">{{ gbp(col(creditors(), $index + 1)) }}</td> }<td class="n">{{ gbp(sum(creditors())) }}</td></tr></tfoot> }
      </table></div>
      @if (waiting().length) { <p class="small">Another {{ waiting().length }} invoice{{ waiting().length === 1 ? '' : 's' }} ({{ gbp(waitSum()) }}) wait for approval and are not counted.</p> }
    }
  </div>`,
  styles: [`.chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; } .chip { border: 1px solid var(--line); background: transparent; color: inherit; border-radius: 999px; padding: 8px 14px; min-height: 40px; font: 600 13px var(--body); cursor: pointer; } .chip.on { background: var(--charcoal, #3a3e42); color: #fff; border-color: transparent; }
    .tablewrap { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 13px; } th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
    .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; } .bad { color: var(--danger); font-weight: 700; } tfoot td { font-weight: 700; border-top: 2px solid var(--ink); } .tap { cursor: pointer; }`],
})
export class AgedComponent {
  private session = inject(Session);
  readonly b = input.required<Building>(); readonly units = input.required<Unit[]>(); readonly demands = input.required<Demand[]>(); readonly invoices = input.required<Invoice[]>();
  readonly flat = output<Unit>();
  readonly AGES = AGES; readonly gbp = gbp; readonly fmtDate = fmtDate; readonly view = signal<'d' | 'c'>('d');
  readonly debtors = computed(() => agedDebtors(this.units(), this.demands()));
  readonly creditors = computed(() => agedCreditors(this.invoices()));
  readonly waiting = computed(() => this.invoices().filter(v => v.status === 'Awaiting approval'));
  readonly waitSum = computed(() => r2(this.waiting().reduce((n, v) => n + +v.amount, 0)));
  readonly inCredit = computed(() => this.units().filter(u => +u.balance < 0).length);
  readonly credit = computed(() => r2(this.units().filter(u => +u.balance < 0).reduce((n, u) => n + +u.balance, 0)));
  sum(L: { total: number }[]) { return r2(L.reduce((n, r) => n + r.total, 0)); }
  col(L: { ages: number[] }[], k: number) { return r2(L.reduce((n, r) => n + r.ages[k], 0)); }
  excel() {
    const B = this.b(), at = fmtDate(today()), money = [4, 5, 6, 7, 8, 9, 10];
    styledExcel(`Aged_debtors_creditors_${fileSafe(B.name)}_${today()}`, this.session.label(), [
      { name: 'Aged debtors', title: `${B.name}: owed by leaseholders at ${at}`, head: ['Flat', 'Account no.', 'Leaseholder', 'Oldest due', ...AGES, 'Total'], money, total: true, rows: this.debtors().map(r => [r.unit.unit, r.unit.unit_code ?? '', r.unit.leaseholder ?? '', r.oldest ?? 'Before the platform', ...r.ages, r.total]) },
      { name: 'In credit', title: 'Leaseholders in credit', head: ['Flat', 'Account no.', 'Leaseholder', 'Credit'], money: [3], total: true, rows: this.units().filter(u => +u.balance < 0).map(u => [u.unit, u.unit_code ?? '', u.leaseholder ?? '', -u.balance]) },
      { name: 'Aged creditors', title: `${B.name}: owed to suppliers at ${at}`, head: ['Supplier', 'Invoice', 'Date', 'Heading', ...AGES.slice(1, 5), 'Total'], money: [4, 5, 6, 7, 8], total: true,
        rows: this.creditors().flatMap(r => r.invs.map(v => { const k = Math.max(1, slot(daysSince(v.date))); return [r.supplier, v.inv_no ?? '', v.date, v.splits?.length ? 'Split' : v.heading, ...[1, 2, 3, 4].map(i => i === k ? +v.amount : 0), +v.amount]; })) },
    ]);
  }
}
