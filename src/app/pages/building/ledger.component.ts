import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { accName, accType, ACCOUNTS, BudgetLine, Building, Fund, Schedule, FUNDS, fundName, JOURNAL_ACCOUNTS, LedgerEntry, LedgerStatus, TrialRow, Unit, yearEndOf, yearStartOf, yeMonth } from '../../core/models';
import { Session } from '../../core/session';
import { styledExcel } from '../../shared/excel';
import { fmtDate, today } from '../../shared/format';
import { fileSafe } from '../../shared/pdf';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
/** The balance sheet lines, in order. Credit balances are shown as positive figures for liabilities and funds. */
const SHEET: { code: string; label: string; credit?: boolean }[] = [
  { code: '1000', label: 'Client bank account' }, { code: '1050', label: 'Payments received, not yet banked' }, { code: '1060', label: 'Payments out, not yet on the statement' },
  { code: '1100', label: 'Owed by leaseholders' }, { code: '1150', label: 'Prepayments' }, { code: '2000', label: 'Owed to suppliers', credit: true }, { code: '2050', label: 'Accruals', credit: true }, { code: '2200', label: 'VAT on rent', credit: true }, { code: '2900', label: 'Bank lines to identify', credit: true },
];
interface JLine { account: string; fund: Fund; heading: string; line: string; dr: number | null; cr: number | null; }

/** V16: the double entry ledger for a building. Three funds kept apart (service charge, reserve fund, ground rent), each
 * with its own balance sheet and income and expenditure, a trial balance, the journal, transfers between funds, manual
 * journals and closing a year. Posted by the database from demands, invoices, bank lines and payments by hand. */
@Component({
  selector: 'app-ledger',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Ledger</h2>
      <div class="actions" style="margin:0">
        <ion-select fill="outline" label="Service charge year" labelPlacement="stacked" interface="popover" [(ngModel)]="ye" (ionChange)="load()">
          @for (y of years(); track y) { <ion-select-option [value]="y">Year to {{ fmtDate(y) }}{{ closedTo() && y <= closedTo()! ? ' (closed)' : y >= today ? ' (current)' : '' }}</ion-select-option> }
        </ion-select>
      </div></div>
    <p class="small muted">Double entry, posted by the platform from demands, invoices, bank lines and payments entered by hand. The service charge, reserve fund and ground rent are kept apart: each balances on its own. Entries are never changed or deleted; a correction is a new entry.</p>

    @if (st(); as S) {
      <div class="checks">
        <span [class]="balanced() ? 'pill success' : 'pill danger'">{{ balanced() ? 'Debits equal credits in every fund' : 'A fund does not balance' }}</span>
        <span [class]="bankOk() ? 'pill success' : 'pill danger'">{{ bankOk() ? 'Agrees with the client account' : 'Bank differs by ' + gbp(S.bank_platform - S.bank_ledger) }}</span>
        <span [class]="S.units_out ? 'pill danger' : 'pill success'">{{ S.units_out ? S.units_out + ' flat balance' + (S.units_out === 1 ? '' : 's') + ' differ' : 'Agrees with every flat' }}</span>
        <span class="pill">{{ S.entries }} entr{{ S.entries === 1 ? 'y' : 'ies' }}</span>
        @if (closedTo()) { <span class="pill">Closed to {{ fmtDate(closedTo()!) }}</span> }
      </div>
      @if (S.units_out) {
        <p class="small warn">Something changed these balances outside the ledger: {{ unitsText() }}.@if (top()) { Bringing the ledger into line posts an adjustment for each, kept in the history. }</p>
        @if (top()) { <ion-button size="small" fill="outline" (click)="align()" [disabled]="busy()">Bring the ledger into line</ion-button> }
      }
    }

    <div class="chips">
      <button [class.on]="!fund()" (click)="fund.set(null); loadJournal()">All funds</button>
      @for (f of FUNDS; track f.code) { <button [class.on]="fund() === f.code" (click)="fund.set(f.code); loadJournal()">{{ f.name }}</button> }
    </div>

    <div class="funds">
      @for (f of shownFunds(); track f.code) {
        <div class="fund">
          <h3>{{ f.name }}</h3>
          <table>
            @for (l of sheet(f.code); track l.code) { <tr><td>{{ l.label }}</td><td class="n">{{ gbp(l.v) }}</td></tr> }
            <tr class="tot"><td>Fund balance at {{ fmtDate(ye) }}</td><td class="n">{{ gbp(fundBal(f.code)) }}</td></tr>
          </table>
          <table class="ie">
            <tr><td>Brought forward</td><td class="n">{{ gbp(ie(f.code).bf) }}</td></tr>
            @if (ie(f.code).tr) { <tr><td>Transfers in (out)</td><td class="n">{{ gbp(ie(f.code).tr) }}</td></tr> }
            <tr><td>Income in the year</td><td class="n">{{ gbp(ie(f.code).inc) }}</td></tr>
            <tr><td>Expenditure in the year</td><td class="n">({{ gbp(ie(f.code).exp) }})</td></tr>
            <tr class="tot"><td>{{ ie(f.code).inc - ie(f.code).exp >= 0 ? 'Surplus' : 'Deficit' }} for the year</td><td class="n">{{ gbp(ie(f.code).inc - ie(f.code).exp) }}</td></tr>
          </table>
        </div>
      }
    </div>

    <div class="actions">
      <ion-button class="vw" size="small" fill="outline" (click)="excel()" [disabled]="busy()">Download ledger, Excel</ion-button>
      @if (canEdit()) { <ion-button size="small" fill="outline" (click)="mode.set(mode() === 'transfer' ? null : 'transfer')">Transfer between funds</ion-button> }
      @if (top() && lastYe()) { <ion-button size="small" fill="outline" (click)="openAccrual()">Accrual or prepayment</ion-button> }
      @if (top()) { <ion-button size="small" fill="outline" (click)="openJournal()">Manual journal</ion-button> }
      @if (top() && ye < today && (!closedTo() || ye > closedTo()!)) { <ion-button size="small" fill="outline" (click)="close()" [disabled]="busy()">Close the year to {{ fmtDate(ye) }}</ion-button> }
    </div>

    @if (mode() === 'transfer') {
      <div class="box">
        <h3>Transfer between funds</h3>
        <p class="small muted">For example the year's contribution into the reserve fund, or reserve money released for major works. The money stays in the same client account; the ledger records which fund it belongs to.</p>
        <div class="run">
          <ion-select fill="outline" label="From" labelPlacement="stacked" interface="popover" [(ngModel)]="t.from">@for (f of FUNDS; track f.code) { <ion-select-option [value]="f.code">{{ f.name }}</ion-select-option> }</ion-select>
          <ion-select fill="outline" label="To" labelPlacement="stacked" interface="popover" [(ngModel)]="t.to">@for (f of FUNDS; track f.code) { <ion-select-option [value]="f.code">{{ f.name }}</ion-select-option> }</ion-select>
          <ion-input fill="outline" type="number" min="0.01" step="0.01" label="Amount (£)" labelPlacement="stacked" [(ngModel)]="t.amount" />
          <ion-input fill="outline" type="date" label="Date" labelPlacement="stacked" [(ngModel)]="t.date" [max]="today" />
        </div>
        <ion-input fill="outline" label="What it is for" labelPlacement="stacked" [(ngModel)]="t.memo" maxlength="200" placeholder="e.g. Reserve fund contribution for the year" />
        <div class="actions"><ion-button size="small" (click)="transfer()" [disabled]="busy()">Transfer</ion-button><ion-button size="small" fill="clear" (click)="mode.set(null)">Cancel</ion-button></div>
      </div>
    }
    @if (mode() === 'accrual') {
      <div class="box">
        <h3>Accrual or prepayment</h3>
        <p class="small muted">Accrual: a cost of the finished year whose bill comes later, for example December electricity billed in January. Prepayment: a bill paid in the finished year for the next one. It is posted on the last day of the year and taken back out the next day, so the cost counts once, in the right year.</p>
        <div class="run">
          <ion-select fill="outline" label="Type" labelPlacement="stacked" interface="popover" [(ngModel)]="a.kind"><ion-select-option value="Accrual">Accrual (add to the year)</ion-select-option><ion-select-option value="Prepayment">Prepayment (take out of the year)</ion-select-option></ion-select>
          <ion-select fill="outline" label="Year" labelPlacement="stacked" interface="popover" [(ngModel)]="a.ye" (ionChange)="a.line = ''">@for (y of openYears(); track y) { <ion-select-option [value]="y">Year to {{ fmtDate(y) }}</ion-select-option> }</ion-select>
          <ion-select fill="outline" label="Budget heading" labelPlacement="stacked" interface="popover" [(ngModel)]="a.line">@for (l of headsFor(a.ye); track l.id) { <ion-select-option [value]="l.id">{{ lineName(l) }}</ion-select-option> }</ion-select>
          <ion-input fill="outline" type="number" min="0.01" step="0.01" label="Amount (£)" labelPlacement="stacked" [(ngModel)]="a.amount" />
        </div>
        <ion-input fill="outline" label="What it is for" labelPlacement="stacked" [(ngModel)]="a.memo" maxlength="200" placeholder="e.g. December electricity, bill due in January" />
        @if (!headsFor(a.ye).length) { <p class="small warn">There is no budget for that year, so nothing to post against.</p> }
        <div class="actions"><ion-button size="small" (click)="postAccrual()" [disabled]="busy()">Post</ion-button><ion-button size="small" fill="clear" (click)="mode.set(null)">Cancel</ion-button></div>
      </div>
    }
    @if (mode() === 'journal') {
      <div class="box">
        <h3>Manual journal</h3>
        <p class="small muted">For corrections and anything the Accrual or prepayment button does not cover. Each fund must balance. Service charge spending reaches the Accounts tab, the year end accounts and the flats' balancing. The bank and leaseholder debtors cannot be journalled: they follow the bank statement and the flats' accounts.</p>
        <div class="run">
          <ion-input fill="outline" type="date" label="Date" labelPlacement="stacked" [(ngModel)]="j.date" (ionInput)="clearLines()" [max]="today" />
          <ion-input fill="outline" label="What it is for" labelPlacement="stacked" [(ngModel)]="j.memo" maxlength="200" placeholder="e.g. Accrual for the December cleaning invoice" />
        </div>
        @for (l of jl; track $index) {
          <div class="jl">
            <ion-select fill="outline" label="Account" labelPlacement="stacked" interface="popover" [(ngModel)]="l.account">@for (a of JOURNAL_ACCOUNTS; track a.code) { <ion-select-option [value]="a.code">{{ a.code }} {{ a.name }}</ion-select-option> }</ion-select>
            <ion-select fill="outline" label="Fund" labelPlacement="stacked" interface="popover" [(ngModel)]="l.fund">@for (f of FUNDS; track f.code) { <ion-select-option [value]="f.code">{{ f.name }}</ion-select-option> }</ion-select>
            @if (l.account === '5000' && l.fund === 'SC') { <ion-select fill="outline" label="Budget heading" labelPlacement="stacked" interface="popover" [(ngModel)]="l.line">@for (h of headsFor(yeOf(j.date)); track h.id) { <ion-select-option [value]="h.id">{{ lineName(h) }}</ion-select-option> }</ion-select> }
            @else if (l.account === '5000') { <ion-input fill="outline" label="What it was spent on" labelPlacement="stacked" [(ngModel)]="l.heading" maxlength="80" /> } @else { <span></span> }
            <ion-input fill="outline" type="number" min="0" step="0.01" label="Debit (£)" labelPlacement="stacked" [(ngModel)]="l.dr" (ionInput)="l.cr = null" />
            <ion-input fill="outline" type="number" min="0" step="0.01" label="Credit (£)" labelPlacement="stacked" [(ngModel)]="l.cr" (ionInput)="l.dr = null" />
            <ion-button size="small" fill="clear" color="danger" (click)="jl.splice($index, 1)" [disabled]="jl.length <= 2">Remove</ion-button>
          </div>
        }
        <p class="small">{{ jDiff() ? 'Not balanced: ' + jDiff() : 'Balanced in every fund.' }}</p>
        <div class="actions"><ion-button size="small" fill="clear" (click)="jl.push(blank())">+ Add a line</ion-button><ion-button size="small" (click)="postJournal()" [disabled]="busy()">Post journal</ion-button><ion-button size="small" fill="clear" (click)="mode.set(null)">Cancel</ion-button></div>
      </div>
    }

    <h3>Trial balance at {{ fmtDate(ye) }}</h3>
    <div class="scroll"><table class="tb">
      <thead><tr><th>Account</th><th>Fund</th><th class="n">Debit</th><th class="n">Credit</th></tr></thead>
      <tbody>@for (r of tbRows(); track r.key) { <tr><td>{{ r.account }} {{ r.name }}</td><td>{{ fundName(r.fund) }}</td><td class="n">{{ r.v > 0 ? gbp(r.v) : '' }}</td><td class="n">{{ r.v < 0 ? gbp(-r.v) : '' }}</td></tr> }</tbody>
      <tfoot><tr><td colspan="2">Totals</td><td class="n">{{ gbp(tbTot().dr) }}</td><td class="n">{{ gbp(tbTot().cr) }}</td></tr></tfoot>
    </table></div>

    <h3>Journal</h3>
    <div class="run">
      <ion-select fill="outline" label="Account" labelPlacement="stacked" interface="popover" [(ngModel)]="acct" (ionChange)="loadJournal()"><ion-select-option [value]="null">Every account</ion-select-option>@for (a of ACCOUNTS; track a.code) { <ion-select-option [value]="a.code">{{ a.code }} {{ a.name }}</ion-select-option> }</ion-select>
      <ion-select fill="outline" label="Flat" labelPlacement="stacked" interface="popover" [(ngModel)]="unitId" (ionChange)="loadJournal()"><ion-select-option [value]="null">Every flat</ion-select-option>@for (u of units().slice(0, 400); track u.id) { <ion-select-option [value]="u.id">{{ u.unit_code ?? u.unit }}</ion-select-option> }</ion-select>
    </div>
    @for (e of journal(); track e.id) {
      <div class="je" [class.rev]="e.reversal">
        <div class="jh"><b>No. {{ e.no }}</b> · {{ fmtDate(e.date) }} · {{ e.memo }}@if (e.by) { <span class="muted"> · {{ e.by }}</span> }</div>
        <table>@for (l of e.lines; track $index) {
          <tr><td>{{ l.account }} {{ accName(l.account) }}{{ l.heading ? ', ' + l.heading : '' }}{{ l.unit ? ', ' + l.unit : '' }}</td><td class="f">{{ fundName(l.fund) }}</td><td class="n">{{ l.amount > 0 ? gbp(l.amount) : '' }}</td><td class="n">{{ l.amount < 0 ? gbp(-l.amount) : '' }}</td></tr>
        }</table>
      </div>
    } @empty { <p class="small">No entries for this choice yet.</p> }
    @if (more()) { <ion-button class="vw" size="small" fill="clear" (click)="loadJournal(true)">Show older entries</ion-button> }
  </div>`,
  styles: [`
    .checks, .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; } .warn { color: var(--danger, #b42318); }
    .pill.danger { background: #fde8e7; color: #b42318; }
    .chips button { border: 1px solid var(--line, #e3e5e8); background: transparent; color: inherit; border-radius: 999px; padding: 8px 14px; min-height: 40px; font: inherit; font-size: 13px; cursor: pointer; }
    .chips button.on { background: var(--charcoal, #3a3e42); color: #fff; border-color: transparent; }
    .funds { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 10px; margin: 10px 0; }
    .fund { border: 1px solid var(--line, #e3e5e8); border-radius: 12px; padding: 10px 12px; } .fund h3 { margin: 0 0 6px; }
    .fund table { width: 100%; border-collapse: collapse; font-size: 13px; } .fund td { padding: 4px 0; } .fund .ie { margin-top: 8px; }
    .tot td { font-weight: 700; border-top: 1px solid var(--ink, #222); }
    .run { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 16px 12px; align-items: end; padding-top: 10px; margin-bottom: 8px; }
    .box > ion-input { margin-top: 18px; }
    .box { border: 1px solid var(--line, #e3e5e8); border-radius: 12px; padding: 10px 12px; margin: 10px 0; }
    .jl { display: grid; grid-template-columns: 2fr 1.2fr 1.4fr 1fr 1fr auto; gap: 14px 8px; align-items: end; margin: 6px 0; padding-top: 10px; }
    @media (max-width: 700px) { .jl { grid-template-columns: 1fr 1fr; } }
    .scroll { overflow-x: auto; } .tb { width: 100%; border-collapse: collapse; font-size: 13px; } .tb th, .tb td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line, #e3e5e8); }
    .tb tfoot td { font-weight: 700; border-top: 2px solid var(--ink, #222); }
    .n { text-align: right !important; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .je { border-bottom: 1px solid var(--line, #e3e5e8); padding: 8px 0; font-size: 13px; } .je.rev { opacity: .7; } .je table { width: 100%; border-collapse: collapse; margin-top: 4px; }
    .je td { padding: 2px 6px; } .je td.f { width: 120px; } .je td.n { width: 110px; }
    h3 { margin: 18px 0 8px; font-size: 15px; }
  `],
})
export class LedgerComponent {
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly b = input.required<Building>();
  readonly units = input.required<Unit[]>();
  readonly lines = input<BudgetLine[]>([]);
  readonly schedules = input<Schedule[]>([]);
  readonly changed = output<void>();
  readonly fmtDate = fmtDate; readonly gbp = gbp; readonly fundName = fundName; readonly accName = accName; readonly today = today();
  readonly FUNDS = FUNDS; readonly ACCOUNTS = ACCOUNTS; readonly JOURNAL_ACCOUNTS = JOURNAL_ACCOUNTS;
  readonly busy = signal(false); readonly mode = signal<'transfer' | 'journal' | 'accrual' | null>(null);
  readonly st = signal<LedgerStatus | null>(null);
  readonly trial = signal<TrialRow[]>([]);
  readonly journal = signal<LedgerEntry[]>([]); readonly more = signal(false);
  readonly fund = signal<Fund | null>(null);
  ye = ''; acct: string | null = null; unitId: string | null = null;
  t = { from: 'SC' as Fund, to: 'RF' as Fund, amount: null as number | null, date: today(), memo: '' };
  j = { date: today(), memo: '' }; jl: JLine[] = [];
  private readonly yeSig = signal('');
  readonly canEdit = computed(() => this.session.staff());
  readonly top = computed(() => this.session.finance());
  a = { kind: 'Accrual' as 'Accrual' | 'Prepayment', ye: '', line: '', amount: null as number | null, memo: '' };
  readonly openYears = computed(() => this.years().filter(y => y < today() && (!this.closedTo() || y > this.closedTo()!)));
  readonly lastYe = computed(() => this.openYears()[0] ?? null);
  yeOf(d: string) { return yearEndOf(d || today(), yeMonth(this.b())); }
  /** The spending headings of a year's budget: a cost has to be shared by one of the schedules. */
  headsFor(ye: string) { const no = (l: BudgetLine) => this.schedules().find(s => s.id === l.schedule_id)?.no ?? 0; return this.lines().filter(l => l.building_id === this.b().id && l.year_end === ye && !l.reserve).sort((x, z) => no(x) - no(z) || x.heading.localeCompare(z.heading)); }
  schedOf(l: BudgetLine | undefined) { return this.schedules().find(s => s.id === l?.schedule_id)?.name ?? null; }
  lineName(l: BudgetLine) { const s = this.schedules().length > 1 ? this.schedOf(l) : null; return s ? `${l.heading} (${s})` : l.heading; }
  clearLines() { for (const l of this.jl) l.line = ''; }
  openAccrual() { this.a = { kind: 'Accrual', ye: this.openYears().includes(this.ye) ? this.ye : this.lastYe() ?? '', line: '', amount: null, memo: '' }; this.mode.set(this.mode() === 'accrual' ? null : 'accrual'); }
  async postAccrual() {
    const a = this.a, l = this.lines().find(x => x.id === a.line), amt = r2(+(a.amount ?? 0));
    if (!l) { this.ui.say('Choose the budget heading.', true); return; }
    if (!(amt > 0)) { this.ui.say('Enter an amount above £0.', true); return; }
    if (!a.memo.trim()) { this.ui.say('Say what it is for.', true); return; }
    const add = a.kind === 'Accrual';
    if (!await this.ui.sure(`Post this ${a.kind.toLowerCase()}?`, [['Building', this.b().name], ['Year', `to ${fmtDate(a.ye)}`], ['Heading', this.lineName(l)], ['Amount', gbp(amt)], ['For', a.memo.trim()], ['Then', `${add ? 'Added to' : 'Taken out of'} the year to ${fmtDate(a.ye)}, and the flats' balancing with it. ${add ? 'Taken out of' : 'Added to'} the next year on its first day.`]], 'Yes, post it')) return;
    await this.after(`${a.kind} posted`, () => this.api.ledgerAccrual(this.b().id, a.ye, a.kind, l.heading, this.schedOf(l), amt, a.memo.trim()));
  }
  readonly years = computed(() => { const cur = yearEndOf(today(), yeMonth(this.b())), out = [cur]; for (let i = 1; i < 4; i++) out.push(yearEndOf(`${+cur.slice(0, 4) - i}${cur.slice(4)}`, yeMonth(this.b()))); return out; });
  readonly closedTo = computed(() => this.st()?.periods?.[0]?.year_end ?? null);
  readonly balanced = computed(() => (this.st()?.funds ?? []).every(f => Math.abs(f.debits - f.credits) < 0.005));
  readonly bankOk = computed(() => { const S = this.st(); return !!S && Math.abs(S.bank_ledger - S.bank_platform) < 0.005; });
  readonly shownFunds = computed(() => FUNDS.filter(f => !this.fund() || f.code === this.fund()));
  /** Closing balance of an account (or group) in a fund. */
  private bal(f: Fund, test: (a: string) => boolean, k: 'closing' | 'opening' = 'closing') { return r2(this.trial().filter(r => r.fund === f && test(r.account)).reduce((n, r) => n + r[k], 0)); }
  sheet(f: Fund) { return SHEET.map(l => ({ ...l, v: r2((l.credit ? -1 : 1) * this.bal(f, a => a === l.code)) })).filter(l => l.v || ['1000', '1100'].includes(l.code)); }
  fundBal(f: Fund) { return r2(-this.bal(f, a => /^[345]/.test(a))); }
  ie(f: Fund) {
    const T = this.trial().filter(r => r.fund === f), sum = (t: (a: string) => boolean, g: (r: TrialRow) => number) => r2(T.filter(r => t(r.account)).reduce((n, r) => n + g(r), 0));
    return { bf: r2(-sum(a => /^[345]/.test(a), r => r.opening) - sum(a => a === '3000', r => r.debit - r.credit)),
      tr: sum(a => a === '3100', r => r.credit - r.debit), inc: sum(a => a.startsWith('4'), r => r.credit - r.debit), exp: sum(a => a.startsWith('5'), r => r.debit - r.credit) };
  }
  readonly tbRows = computed(() => this.trial().filter(r => r.closing && (!this.fund() || r.fund === this.fund())).map(r => ({ key: r.account + r.fund + r.heading, account: r.account, name: accName(r.account) + (r.heading ? `: ${r.heading}` : ''), fund: r.fund, v: r.closing })));
  readonly tbTot = computed(() => ({ dr: r2(this.tbRows().filter(r => r.v > 0).reduce((n, r) => n + r.v, 0)), cr: r2(-this.tbRows().filter(r => r.v < 0).reduce((n, r) => n + r.v, 0)) }));
  unitsText() { const U = this.st()?.units ?? []; return U.slice(0, 5).map(u => `${u.unit} (${gbp(u.balance)} on the flat, ${gbp(u.ledger)} in the ledger)`).join(', ') + (U.length > 5 ? ` and ${(this.st()?.units_out ?? 0) - 5} more` : ''); }

  constructor() {
    effect(() => { const Y = this.years(); if (!this.ye || !Y.includes(this.ye)) { this.ye = Y[0]; this.load(); } });
    // The accounts reload the flats after anything that posts to the ledger (demands, payments, invoices): reload with them.
    effect(() => { this.units(); if (this.ye) this.load(); });
  }
  async load() {
    if (!this.ye) return; this.yeSig.set(this.ye);
    const b = this.b().id;
    const [s, t] = await Promise.all([this.api.ledgerStatus(b).catch(() => null), this.api.ledgerTrial(b, yearStartOf(this.ye), this.ye).catch(() => [])]);
    this.st.set(s); this.trial.set(t); await this.loadJournal();
  }
  async loadJournal(older = false) {
    const prev = older ? this.journal() : [], before = older && prev.length ? prev[prev.length - 1].no : null;
    const J = await this.api.ledgerJournal(this.b().id, { fund: this.fund(), account: this.acct, unitId: this.unitId, limit: 50, beforeNo: before }).catch(() => []);
    this.journal.set([...prev, ...J]); this.more.set(J.length === 50);
  }
  private async after(msg: string, fn: () => Promise<unknown>) {
    this.busy.set(true);
    try { if (await this.ui.run(() => fn().then(() => true), msg)) { this.mode.set(null); await this.load(); this.changed.emit(); } } finally { this.busy.set(false); }
  }
  async transfer() {
    const t = this.t, amt = r2(+(t.amount ?? 0));
    if (t.from === t.to) { this.ui.say('Choose two different funds.', true); return; }
    if (!(amt > 0)) { this.ui.say('Enter an amount above £0.', true); return; }
    if (!t.memo.trim()) { this.ui.say('Say what the transfer is for.', true); return; }
    if (!await this.ui.sure('Transfer between funds?', [['Building', this.b().name], ['From', fundName(t.from)], ['To', fundName(t.to)], ['Amount', gbp(amt)], ['Date', fmtDate(t.date)], ['For', t.memo.trim()], ['Then', 'One entry in the ledger, kept for good. The bank balance does not change.']], 'Yes, transfer')) return;
    await this.after('Transfer posted', () => this.api.ledgerTransfer(this.b().id, t.from, t.to, amt, t.date, t.memo.trim()));
    this.t = { ...this.t, amount: null, memo: '' };
  }
  blank(): JLine { return { account: '5000', fund: this.fund() ?? 'SC', heading: '', line: '', dr: null, cr: null }; }
  openJournal() { this.j = { date: today(), memo: '' }; this.jl = [this.blank(), { ...this.blank(), account: '2000' }]; this.mode.set(this.mode() === 'journal' ? null : 'journal'); }
  jDiff() {
    const by = new Map<string, number>(); for (const l of this.jl) by.set(l.fund, r2((by.get(l.fund) ?? 0) + +(l.dr ?? 0) - +(l.cr ?? 0)));
    return [...by].filter(([, v]) => v).map(([f, v]) => `${fundName(f)} ${v > 0 ? 'debits' : 'credits'} ${gbp(Math.abs(v))} more`).join(', ');
  }
  async postJournal() {
    if (this.jl.some(l => l.account === '5000' && (l.dr || l.cr) && !(l.fund === 'SC' ? l.line : l.heading.trim()))) { this.ui.say('Choose the budget heading for each line of spending.', true); return; }
    const bl = (l: JLine) => l.fund === 'SC' ? this.lines().find(x => x.id === l.line) : undefined;
    const L = this.jl.map(l => ({ account: l.account, fund: l.fund, heading: l.account === '5000' ? bl(l)?.heading ?? l.heading.trim() : null, schedule: l.account === '5000' ? this.schedOf(bl(l)) : null, amount: r2(+(l.dr ?? 0) - +(l.cr ?? 0)) })).filter(l => l.amount);
    if (!this.j.memo.trim()) { this.ui.say('Say what the journal is for.', true); return; }
    if (L.length < 2) { this.ui.say('A journal needs at least two lines with an amount.', true); return; }
    if (this.jDiff()) { this.ui.say('The journal must balance in each fund.', true); return; }
    if (!await this.ui.sure('Post this journal?', [['Building', this.b().name], ['Date', fmtDate(this.j.date)], ['For', this.j.memo.trim()], ...L.map(l => [`${l.account} ${accName(l.account)}${l.heading ? ', ' + l.heading : ''}`, `${fundName(l.fund)}: ${l.amount > 0 ? 'debit' : 'credit'} ${gbp(Math.abs(l.amount))}`] as [string, string]), ['Then', 'Posted for good. A mistake is put right with another journal.']], 'Yes, post it')) return;
    await this.after('Journal posted', () => this.api.ledgerJournalPost(this.b().id, this.j.date, this.j.memo.trim(), L));
  }
  async close() {
    const rows = FUNDS.map(f => [fundName(f.code), `${this.ie(f.code).inc - this.ie(f.code).exp >= 0 ? 'Surplus' : 'Deficit'} ${gbp(Math.abs(this.ie(f.code).inc - this.ie(f.code).exp))}, carried forward ${gbp(this.fundBal(f.code))}`] as [string, string]);
    if (!await this.ui.sure(`Close the year to ${fmtDate(this.ye)}?`, [['Building', this.b().name], ...rows, ['Then', `Each fund's income and expenditure is carried into its balance brought forward, the reserve included. Nothing can then be posted on or before ${fmtDate(this.ye)}: anything late is posted in the next year.`]], 'Yes, close the year')) return;
    await this.after('Year closed', () => this.api.ledgerCloseYear(this.b().id, this.ye));
  }
  async align() {
    if (!await this.ui.sure('Bring the ledger into line?', [['Building', this.b().name], ['Flats', String(this.st()?.units_out ?? 0)], ['Then', "An adjustment is posted for each flat so the ledger agrees with its balance. Each is kept in the ledger and the history."]], 'Yes, do it')) return;
    await this.after('Ledger brought into line', () => this.api.ledgerAlign(this.b().id));
  }
  /** Trial balance, balance sheet and income and expenditure per fund, and the year's journal, for the accountant and auditor. */
  async excel() {
    this.busy.set(true);
    try {
      const b = this.b(), from = yearStartOf(this.ye), E: LedgerEntry[] = [];
      for (let before: number | null = null, i = 0; i < 40; i++) {
        const J: LedgerEntry[] = await this.api.ledgerJournal(b.id, { limit: 500, beforeNo: before }); E.push(...J.filter(e => e.date >= from && e.date <= this.ye));
        if (J.length < 500 || J[J.length - 1].date < from) break; before = J[J.length - 1].no;
      }
      E.sort((a, z) => a.no - z.no);
      await styledExcel(`Ledger_${fileSafe(b.name)}_${this.ye}`, this.session.label(), [
        { name: 'Trial balance', title: `${b.name}: trial balance at ${fmtDate(this.ye)}`, head: ['Account', 'Name', 'Fund', 'Debit', 'Credit'], money: [3, 4], total: true,
          rows: this.trial().filter(r => r.closing).map(r => [r.account, accName(r.account) + (r.heading ? `: ${r.heading}` : ''), fundName(r.fund), r.closing > 0 ? r.closing : 0, r.closing < 0 ? -r.closing : 0]) },
        { name: 'Balance sheet', title: `Balance sheet of each fund at ${fmtDate(this.ye)}`, head: ['Fund', 'Line', 'Amount'], money: [2],
          rows: FUNDS.flatMap(f => [...this.sheet(f.code).map(l => [f.name, l.label, l.v]), [f.name, 'Fund balance', this.fundBal(f.code)]]) },
        { name: 'Income and expenditure', title: `Income and expenditure, ${fmtDate(from)} to ${fmtDate(this.ye)}`, head: ['Fund', 'Account', 'Income', 'Expenditure'], money: [2, 3],
          rows: this.trial().filter(r => /^[45]/.test(r.account) && (r.debit || r.credit)).map(r => [fundName(r.fund), accName(r.account) + (r.heading ? `: ${r.heading}` : ''), accType(r.account) === 'Income' ? r2(r.credit - r.debit) : 0, accType(r.account) === 'Expense' ? r2(r.debit - r.credit) : 0]) },
        { name: 'Journal', title: `Every entry, ${fmtDate(from)} to ${fmtDate(this.ye)}`, head: ['No.', 'Date', 'Description', 'Account', 'Fund', 'Flat', 'Debit', 'Credit'], money: [6, 7],
          rows: E.flatMap(e => e.lines.map(l => [e.no, e.date, e.memo, `${l.account} ${accName(l.account)}${l.heading ? ': ' + l.heading : ''}`, fundName(l.fund), l.unit ?? '', l.amount > 0 ? l.amount : 0, l.amount < 0 ? -l.amount : 0])) },
      ], { Building: b.name, Year: `${fmtDate(from)} to ${fmtDate(this.ye)}`, Checks: `${this.balanced() ? 'Balanced' : 'NOT balanced'}; ${this.bankOk() ? 'agrees with the client account' : 'differs from the client account'}; ${this.st()?.units_out ? this.st()!.units_out + ' flats differ' : 'agrees with every flat'}` });
    } catch (e: any) { this.ui.say(e?.message ?? 'Could not build the file.', true); } finally { this.busy.set(false); }
  }
}
