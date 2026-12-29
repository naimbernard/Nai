import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { BankTx, Building, BudgetLine, Demand, ManualPayment, Unit, YearEndAccount, YearEndCheck, YearEndFigures, yearEndOf, yearStartOf, yeMonth } from '../../core/models';
import { Session } from '../../core/session';
import { styledExcel } from '../../shared/excel';
import { fmtDate, today } from '../../shared/format';
import { fileSafe } from '../../shared/pdf';
import { yearEndPdf } from '../../shared/year-end-pdf';
import { serial } from '../../shared/fresh';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** V15.1: year end service charge accounts. Budget against actual for each schedule, each flat's balancing charge or credit,
 * the pack for the accountant and auditor, recording the certified accounts, then issuing the balancing as demands. */
@Component({
  selector: 'app-year-end',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Year end accounts</h2>
      <div class="actions" style="margin:0">
        <ion-select fill="outline" label="Service charge year" labelPlacement="stacked" interface="popover" [(ngModel)]="ye" (ionChange)="load()">
          @for (y of years(); track y) { <ion-select-option [value]="y">Year to {{ fmtDate(y) }}{{ y >= today ? ' (not ended)' : '' }}</ion-select-option> }
        </ion-select>
      </div></div>
    @if (f(); as F) {
      <p class="small muted">Worked out from the ledger, so accruals, prepayments and corrections count. Reserve fund contributions count as spent as budgeted. Spending on lines with no schedule counts in the first schedule. A fixed charge has no balancing.</p>
      <div class="tiles">
        <div class="tile"><span>Budget</span><b>{{ gbp(tot().budget) }}</b></div>
        <div class="tile"><span>Actual</span><b>{{ gbp(tot().actual) }}</b></div>
        <div class="tile" [class.bad]="tot().variance > 0"><span>{{ tot().variance > 0 ? 'Deficit' : 'Surplus' }}</span><b>{{ gbp(abs(tot().variance)) }}</b></div>
        <div class="tile"><span>Flats with balancing</span><b>{{ F.flats.length }}</b></div>
      </div>
      <div class="scroll"><table>
        <thead><tr><th>Schedule</th><th class="n">Budget</th><th class="n">Actual</th><th class="n">Variance</th><th></th></tr></thead>
        <tbody>@for (s of F.schedules; track s.no) {
          <tr><td><b>{{ s.no }}</b> · {{ s.name }}</td><td class="n">{{ gbp(s.budget) }}</td><td class="n">{{ gbp(s.actual) }}</td><td class="n">{{ gbp(abs(s.variance)) }}</td><td><span [class]="s.variance > 0 ? 'pill warning' : 'pill success'">{{ s.variance > 0 ? 'Deficit' : s.variance < 0 ? 'Surplus' : 'On budget' }}</span></td></tr>
        }</tbody>
      </table></div>
      @if (chk(); as C) {
        <div class="chk" [class.stop]="C.problems.length" role="status">
          <b>{{ C.problems.length ? 'Not ready: the accounts do not agree with the ledger' : 'Agrees with the ledger' }}</b>
          @for (p of C.problems; track p) { <p class="small">{{ p }}</p> }
          <p class="small">Spend of {{ gbp(C.total) }}: invoices {{ gbp(C.invoices) }}, accruals and journals {{ gbp(C.journals) }}, brought over {{ gbp(C.brought) }}.</p>
          @if (C.notes.length) { <p class="small"><b>For the accountant to check</b></p><ul class="small">@for (n of C.notes; track n) { <li>{{ n }}</li> }</ul> }
          @if (moved()) { <p class="small"><b>The figures have changed since the accounts were certified.</b> The table shows the certified figures. Record the certified accounts again before issuing the balancing.</p> }
        </div>
      }
      <div class="actions"><ion-button class="vw" size="small" (click)="pdf()" [disabled]="busy()">{{ rec() && !moved() ? 'Year end accounts, PDF' : 'Year end accounts, draft PDF' }}</ion-button><ion-button class="vw" size="small" fill="outline" (click)="pack()" [disabled]="busy()">Download accounts pack, Excel</ion-button></div>

      @if (rec(); as R) {
        <p class="small"><b>Certified</b> by {{ R.accountant }} on {{ fmtDate(R.certified_on) }}.@if (R.status === 'Balancing issued') { Balancing charges and credits issued {{ fmtDate(R.issued_at!) }}. }</p>
      }
      @if (canEdit() && ye < today && rec()?.status !== 'Balancing issued') {
        <h3>{{ rec() ? 'Certified accounts' : 'Record the certified accounts' }}</h3>
        <div class="run">
          <ion-input fill="outline" label="Certified by (accountant)" labelPlacement="stacked" [(ngModel)]="accountant" maxlength="160" />
          <ion-input fill="outline" type="date" label="Date certified" labelPlacement="stacked" [(ngModel)]="certOn" [max]="today" />
          <ion-button (click)="certify()" [disabled]="busy() || !!chk()?.problems?.length">{{ rec() ? 'Update' : 'Record' }}</ion-button>
        </div>
        @if (rec()) {
          <h3>Issue the balancing</h3>
          <p class="small">{{ charges().length }} balancing charge{{ charges().length === 1 ? '' : 's' }} ({{ gbp(chgTotal()) }}) and {{ credits().length }} credit{{ credits().length === 1 ? '' : 's' }} ({{ gbp(crTotal()) }}), from the certified figures.@if (old18()) { <b class="warn"> The year ended more than 18 months ago: costs incurred over 18 months before a demand may not be recoverable unless leaseholders were told in writing in time (LTA 1985 section 20B).</b> }</p>
          <div class="run">
            <ion-input fill="outline" type="date" label="Date of demand" labelPlacement="stacked" [(ngModel)]="issued" />
            <ion-input fill="outline" type="date" label="Payment due" labelPlacement="stacked" [(ngModel)]="due" />
            <ion-button (click)="issue()" [disabled]="busy() || !rec()!.figures.flats.length || moved() || !!chk()?.problems?.length">Issue balancing</ion-button>
          </div>
        }
      }
      @if (F.flats.length) {
        <h3>Each flat</h3>
        <div class="scroll"><table>
          <thead><tr><th>Flat</th><th>Unit code</th><th>Leaseholder</th><th>Schedules</th><th class="n">Balancing</th></tr></thead>
          <tbody>@for (x of F.flats.slice(0, show()); track x.unit_id) {
            <tr><td>{{ x.unit }}</td><td>{{ x.code }}</td><td>{{ x.leaseholder }}</td><td class="small">{{ x.lines.length > 3 ? x.lines.length + ' schedules' : lineText(x.lines) }}</td><td class="n" [class.cr]="x.amount < 0">{{ x.amount < 0 ? 'Credit ' + gbp(-x.amount) : gbp(x.amount) }}</td></tr>
          }</tbody>
        </table></div>
        @if (F.flats.length > show()) { <ion-button class="vw" size="small" fill="clear" (click)="show.set(show() + 200)">Show more ({{ F.flats.length - show() }} left)</ion-button> }
      }
    } @else { <p class="small">No figures for that year.</p> }
  </div>`,
  styles: [`
    .chk { border: 1px solid var(--line); border-left: 4px solid var(--good); border-radius: 10px; padding: 10px 12px; margin: 12px 0; } .chk.stop { border-left-color: var(--danger); } .chk p { margin: 4px 0; } .chk ul { margin: 4px 0; padding-left: 18px; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin: 10px 0; }
    .tile { border: 1px solid var(--line, #e3e5e8); border-radius: 10px; padding: 10px; } .tile span { display: block; font-size: 12px; opacity: .7; } .tile b { font-size: 18px; } .tile.bad b { color: var(--danger, #b42318); }
    .run { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; align-items: end; }
    .scroll { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 13px; } th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line, #e3e5e8); vertical-align: top; }
    .n { text-align: right; white-space: nowrap; } .cr { color: var(--success, #2f7d32); } .warn { color: var(--danger, #b42318); } h3 { margin: 18px 0 8px; font-size: 15px; }
  `],
})
export class YearEndComponent {
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly b = input.required<Building>();
  readonly lines = input.required<BudgetLine[]>();
  readonly units = input.required<Unit[]>();
  readonly changed = output<void>();
  readonly fmtDate = fmtDate; readonly gbp = gbp; readonly abs = Math.abs; readonly today = today();
  readonly busy = signal(false); readonly show = signal(100);
  readonly f = signal<YearEndFigures | null>(null);
  readonly recs = signal<YearEndAccount[]>([]);
  /** V21: whether the year agrees with the ledger, and whether it moved since it was certified. */
  readonly chk = signal<YearEndCheck | null>(null); readonly moved = signal(false);
  ye = ''; accountant = ''; certOn = today(); issued = today(); due = addDays(today(), 30);
  readonly canEdit = this.session.canEdit;
  readonly years = computed(() => {
    const cur = yearEndOf(today(), yeMonth(this.b()));
    return [...new Set([cur, ...this.lines().filter(l => l.building_id === this.b().id).map(l => l.year_end)])].filter(y => y <= cur).sort().reverse();
  });
  readonly rec = computed(() => this.recs().find(r => r.year_end === this.yeSig()) ?? null);
  private readonly yeSig = signal('');
  readonly tot = computed(() => { const S = this.f()?.schedules ?? []; const s = (k: 'budget' | 'actual' | 'variance') => Math.round(S.reduce((n, x) => n + x[k], 0) * 100) / 100; return { budget: s('budget'), actual: s('actual'), variance: s('variance') }; });
  readonly charges = computed(() => (this.rec()?.figures.flats ?? []).filter(x => x.amount > 0));
  readonly credits = computed(() => (this.rec()?.figures.flats ?? []).filter(x => x.amount < 0));
  readonly chgTotal = computed(() => Math.round(this.charges().reduce((n, x) => n + x.amount, 0) * 100) / 100);
  readonly crTotal = computed(() => Math.round(-this.credits().reduce((n, x) => n + x.amount, 0) * 100) / 100);
  old18() { return addDays(this.ye, 548) < today(); }

  constructor() {
    effect(() => { this.lines(); if (this.ye) this.load(); });   // spend changed: work the year out again
    effect(() => { const Y = this.years(); if (!this.ye || !Y.includes(this.ye)) { this.ye = Y.find(y => y < today()) ?? Y[0] ?? ''; this.load(); } });
  }
  lineText(L: { no: number; name: string }[]) { return L.map(l => `${l.no}. ${l.name}`).join(', '); }
  async load() {
    if (!this.ye) return; this.yeSig.set(this.ye); this.show.set(100);
    const [f, r, c] = await Promise.all([this.api.yearEndFigures(this.b().id, this.ye).catch(() => null), this.api.yearEndAccounts(this.b().id).catch(() => []), this.api.yearEndCheck(this.b().id, this.ye).catch(() => null)]);
    this.chk.set(c); this.recs.set(r); const R = r.find(x => x.year_end === this.ye), key = (x: YearEndFigures) => JSON.stringify([x.schedules.map(s => [s.no, +s.actual]), x.flats.map(q => [q.unit_id, +q.amount]).sort()]);
    this.moved.set(!!R && !!f && R.status !== 'Balancing issued' && key(f) !== key(R.figures));
    this.f.set(R?.figures ?? f); if (R) { this.accountant = R.accountant; this.certOn = R.certified_on; }
  }
  async certify() {
    if (!await this.ui.sure('Record the certified accounts?', [['Building', this.b().name], ['Year', `to ${fmtDate(this.ye)}`], ['Certified by', this.accountant || '(missing)'], ['Date certified', fmtDate(this.certOn)], ['Deficit or surplus', `${this.tot().variance > 0 ? 'Deficit' : 'Surplus'} ${gbp(Math.abs(this.tot().variance))}`], ['Then', 'The figures are kept as certified and the balancing can be issued.']], 'Yes, record them')) return;
    this.busy.set(true);
    try { if (await this.ui.run(() => this.api.certifyYearEnd(this.b().id, this.ye, this.accountant, this.certOn).then(() => true), 'Certified accounts recorded')) await this.load(); } finally { this.busy.set(false); }
  }
  async issue() {
    if (!await this.ui.sure('Issue the year end balancing?', [['Building', this.b().name], ['Year', `to ${fmtDate(this.ye)}`], ['Balancing charges', `${this.charges().length}, ${gbp(this.chgTotal())}`], ['Credits', `${this.credits().length}, ${gbp(this.crTotal())}`], ['Date of demand', fmtDate(this.issued)], ['Payment due', fmtDate(this.due)], ['Then', 'Each is added to or taken off the flat\'s balance and shows under Demands. It can only be done once for the year.']], 'Yes, issue it')) return;
    this.busy.set(true);
    try { if (await this.ui.run(() => this.api.issueBalancing(this.b().id, this.ye, this.issued, this.due), 'Balancing issued')) { await this.load(); this.changed.emit(); } } finally { this.busy.set(false); }
  }
  /** V22: the finished accounts, with last year beside this year. */
  async pdf() {
    const F = this.f(); if (!F) return; this.busy.set(true);
    try {
      await this.ui.run(async () => {
        const b = this.b(), ye = this.ye, from = yearStartOf(ye), prevYe = addDays(from, -1), of = (y: string) => this.lines().filter(l => l.building_id === b.id && l.year_end === y);
        const [T, P, S, bank] = await Promise.all([this.api.ledgerTrial(b.id, from, ye), this.api.ledgerTrial(b.id, yearStartOf(prevYe), prevYe).catch(() => []), this.api.schedules(b.id).catch(() => []), this.api.bankAccount(b.id).catch(() => null)]);
        await yearEndPdf({ b, ye, from, prevYe, F, lines: of(ye), prev: of(prevYe), schedules: S, T, P, C: this.chk(), rec: this.rec(), bank, moved: this.moved() }, this.session.label()); return true;
      });
    } finally { this.busy.set(false); }
  }
  /** Everything the accountant and auditor ask for, for the year: income and expenditure, balancing per flat, demands, receipts and the audit trail. */
  async pack() {
    const F = this.f(), C = this.chk(); if (!F) return; this.busy.set(true);
    try {
      const b = this.b(), ye = this.ye, from = yearStartOf(ye), inYear = (d: string) => d >= from && d <= ye;
      const [dem, tx, man, act] = await Promise.all([this.api.demands(b.id).catch(() => [] as Demand[]), this.api.list<BankTx>('bank_tx', b.id).catch(() => []), this.api.list<ManualPayment>('manual_payments', b.id).catch(() => []), this.api.activity({ buildingId: b.id, limit: 5000 }).catch(() => [] as any[])]);
      const L = this.lines().filter(l => l.building_id === b.id && l.year_end === ye), uName = (id: string | null) => this.units().find(u => u.id === id)?.unit ?? '';
      await styledExcel(`Year_end_pack_${fileSafe(b.name)}_${ye}`, this.session.label(), [
        { name: 'Summary', title: `${b.name}: service charge accounts, year ${fmtDate(from)} to ${fmtDate(ye)}`, head: ['Schedule', 'Budget', 'Actual', 'Variance', 'Result'], money: [1, 2, 3], total: true,
          rows: F.schedules.map(s => [`${s.no}. ${s.name}`, s.budget, s.actual, s.variance, s.variance > 0 ? 'Deficit' : s.variance < 0 ? 'Surplus' : 'On budget']) },
        { name: 'Income and expenditure', title: 'Each budget line, budget against actual', head: ['Code', 'Heading', 'Reserve', 'Budget', 'Actual', 'Variance'], money: [3, 4, 5], total: true,
          rows: L.map(l => [l.code ?? '', l.heading, l.reserve ? 'Reserve' : '', +l.budget, l.reserve ? +l.budget : +l.actual, (l.reserve ? +l.budget : +l.actual) - +l.budget]) },
        ...(C ? [{ name: 'Agreement with ledger', title: 'Where the spend comes from, and what to check', head: ['Item', 'Amount'], money: [1], rows: [['Invoices', C.invoices], ['Accruals, prepayments and journals', C.journals], ['Brought over, with no invoice on the platform', C.brought], ['Total spend, before reserve contributions', C.total], ...C.problems.map(p => ['PROBLEM: ' + p, '']), ...C.notes.map(p => ['Check: ' + p, ''])] as (string | number)[][] }] : []),
        { name: 'Balancing per flat', title: 'Each flat\'s balancing charge (positive) or credit (negative)', head: ['Flat', 'Unit code', 'Leaseholder', 'Schedules', 'Balancing'], money: [4], total: true,
          rows: F.flats.map(x => [x.unit, x.code ?? '', x.leaseholder ?? '', this.lineText(x.lines), x.amount]) },
        { name: 'Demands', title: 'Demands issued in the year', head: ['Demand', 'Flat', 'Kind', 'Date', 'Due', 'Status', 'Amount'], money: [6], total: true,
          rows: dem.filter(d => inYear(d.issue_date) || d.year_end === ye).map(d => [d.ref, uName(d.unit_id), d.kind, d.issue_date, d.due_date, d.status, d.status === 'Issued' ? d.amount : 0]) },
        { name: 'Receipts', title: 'Payments received in the year', head: ['Date', 'Flat', 'How', 'Detail', 'Amount'], money: [4], total: true,
          rows: [...tx.filter(t => t.status === 'Matched' && +t.amount > 0 && !t.manual_id && inYear(t.date)).map(t => [t.date, uName(t.unit_id), 'Bank', t.description, +t.amount]),
                 ...man.filter(m => !m.reversed_at && inYear(m.received)).map(m => [m.received, uName(m.unit_id), m.method, m.cheque_no ?? m.note ?? '', +m.amount])].sort((a, z) => String(a[0]).localeCompare(String(z[0]))) },
        { name: 'Audit trail', title: 'Who changed what, with the exact time', head: ['When', 'Record', 'Change'],
          rows: (act as any[]).filter(a => (a.at ?? '').slice(0, 10) >= from).slice(0, 5000).map(a => [a.at, a.table_name, a.after?.summary ?? a.action]) },
      ], { Building: b.name, Year: `${fmtDate(from)} to ${fmtDate(ye)}`, Status: this.rec() ? `Certified by ${this.rec()!.accountant} on ${fmtDate(this.rec()!.certified_on)}` : 'Not certified yet' });
    } finally { this.busy.set(false); }
  }
}
