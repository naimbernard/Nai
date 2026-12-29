import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { PaymentRunsComponent } from './payment-runs.component';
import { Adjustment, PaymentRun, BankAccount, BankTx, Building, BudgetLine, Invoice, ManualPayment, Profile, Reconciliation, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { Line, matchLine, parseBank, payRef, sampleStatement } from '../../shared/bank';
import { styledExcel } from '../../shared/excel';
import { fmtDate, today, when } from '../../shared/format';
import { fileSafe } from '../../shared/pdf';
import { Ui } from '../../shared/ui';

const m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Client account: the building's own client money account, bank import and matching, cheques and cash by hand, reconciliation, audit pack. */
@Component({
  selector: 'app-client-account',
  imports: [FormsModule, IonButton, IonInput, IonList, IonItem, IonLabel, IonSelect, IonSelectOption, PaymentRunsComponent],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Client money account</h2><ion-button size="small" fill="outline" (click)="editAcc()">{{ accForm() ? 'Cancel' : 'Edit details' }}</ion-button></div>
    @if (accForm(); as f) {
      <div class="grid2">
        <ion-input label="Bank" labelPlacement="stacked" [(ngModel)]="f.bank" /><ion-input label="Account name" labelPlacement="stacked" [(ngModel)]="f.account_name" />
        <ion-input label="Sort code" labelPlacement="stacked" [(ngModel)]="f.sort_code" placeholder="00-00-00" /><ion-input label="Account number" labelPlacement="stacked" [(ngModel)]="f.account_no" maxlength="8" />
        <ion-input label="Opening balance (£)" labelPlacement="stacked" type="number" [(ngModel)]="f.opening_balance" /><ion-input label="Opening balance date" labelPlacement="stacked" type="date" [max]="today()" [(ngModel)]="f.opening_date" />
      </div>
      <div class="actions"><ion-button (click)="saveAcc()">Save account details</ion-button></div>
    } @else if (acc(); as a) {
      <p><b>{{ a.bank }}</b> · {{ a.account_name }} · sort code {{ a.sort_code }} · account {{ a.account_no }}</p>
      <p class="muted small">Opening balance {{ m2(+a.opening_balance) }} on {{ fmtDate(a.opening_date) }}. Platform balance today {{ m2(platform(today())) }}.</p>
    } @else { <p class="muted">No account details yet.</p> }
    <div class="actions"><ion-button class="vw" size="small" fill="outline" (click)="refs()">Payment references, Excel</ion-button><ion-button class="vw" size="small" fill="outline" (click)="audit()">Audit pack, Excel</ion-button></div>
  </div>

  <div class="card-pad">
    <h2>Bank reconciliation</h2>
    <ol class="steps">
      <li [class.done]="!!lastImported()"><b>Import the bank statement.</b> {{ lastImported() ? 'Imported up to ' + fmtDate(lastImported()) + '.' : 'Nothing imported yet.' }}</li>
      <li [class.done]="!review().length"><b>Clear Needs review.</b> {{ review().length ? review().length + ' line' + (review().length === 1 ? '' : 's') + ' to sort out below.' : 'Nothing waiting.' }}</li>
      <li><b>Enter the closing balance</b> from the bank statement.</li>
    </ol>
    @if (pending().length) {
      <div class="pend"><b>Pending: {{ pending().length }} hand payment{{ pending().length === 1 ? '' : 's' }}, {{ m2(pendingTotal()) }}, not in the bank yet.</b>
        <p class="small">Do not enter these again. They match automatically when they reach the bank. Leave them out of the closing balance.</p>
        @for (p of pending(); track p.id) { <p class="small">Flat {{ flat(p.unit_id) }} · {{ p.method }}@if (p.cheque_no) { {{ p.cheque_no }} } · {{ m2(+p.amount) }} · entered by {{ name(p.entered_by) }}{{ p.checked_by ? ' · checked' : ' · not checked yet' }}</p> }
      </div>
    }
    <div class="grid2">
      <ion-input label="Statement date" labelPlacement="stacked" type="date" [max]="today()" [value]="recDate()" (ionInput)="recDate.set($any($event.target).value || '')" />
      <ion-input label="Closing balance on the bank statement (£)" labelPlacement="stacked" type="number" [value]="recBank()" (ionInput)="recBank.set($any($event.target).value ?? '')" />
    </div>
    @if (preview(); as v) {
      <div class="sum">
        <p>Opening balance {{ m2(v.open) }} + money in {{ m2(v.inn) }} − money out {{ m2(v.out) }} = <b>platform {{ m2(v.plat) }}</b></p>
        <p>Bank statement <b>{{ m2(v.bank) }}</b></p>
        <p [class]="'res ' + (v.diff === 0 ? 'ok' : 'bad')">{{ v.words }}</p>
        @if (v.why) { <p class="small">{{ v.why }}</p> }
      </div>
      <div class="actions"><ion-button (click)="reconcile()">Save reconciliation</ion-button></div>
    }
    @for (r of recs(); track r.id) {
      <div class="rec"><b>{{ fmtDate(r.statement_date) }}</b> · bank {{ m2(+r.bank_balance) }} · platform {{ m2(+r.platform_balance) }} <span [class]="'pill ' + (+r.difference === 0 ? 'success' : abs(+r.difference) < 50 ? 'warning' : 'danger')">{{ +r.difference === 0 ? 'Balanced' : 'Difference ' + m2(+r.difference) }}</span><span class="small muted"> · {{ name(r.done_by) }} {{ when(r.done_at) }}</span></div>
    }
  </div>

  <app-payment-runs [b]="b()" [invoices]="invoices()" [people]="people()" (changed)="load()" />

  <div class="card-pad">
    <div class="row-head"><h2>Bank statement</h2>
      <div class="actions" style="margin:0"><label class="pick">Import CSV statement<input type="file" accept=".csv,text/csv" (change)="importFile($event)"></label><ion-button size="small" fill="outline" (click)="sample()">Load sample statement</ion-button></div>
    </div>
    @if (review().length) {
      <h3>Needs review ({{ review().length }})</h3>
      @for (t of review(); track t.id) {
        <div class="tx rv">
          <div><b>{{ m2(+t.amount) }}</b> · {{ fmtDate(t.date) }}<br><span class="small">{{ t.description }}</span>@if (t.status === 'Suggested') { <br><span class="small">Suggested: Flat {{ flat(t.unit_id) }} ({{ lh(t.unit_id) }}), name found but no reference</span> }</div>
          <div class="actions" style="margin:0">
            @if (t.status === 'Suggested') { <ion-button size="small" (click)="confirm(t)">Confirm Flat {{ flat(t.unit_id) }}</ion-button> }
            @if (+t.amount > 0) {
              <ion-select interface="popover" placeholder="Match to flat" (ionChange)="matchTo(t, $event.detail.value)" aria-label="Match to flat">@for (u of units(); track u.id) { <ion-select-option [value]="u.id">Flat {{ u.unit }}, {{ u.leaseholder }}</ion-select-option> }</ion-select>
              <ion-button size="small" fill="clear" (click)="mark(t, 'Not leaseholder')">Not a leaseholder</ion-button>
            } @else {
              @if (outs(t).length) { <ion-select interface="popover" placeholder="Match to payment" (ionChange)="matchOut(t, $event.detail.value)" aria-label="Match to payment">@for (o of outs(t); track o.k) { <ion-select-option [value]="o.k">{{ o.l }}</ion-select-option> }</ion-select> }
              <ion-button size="small" fill="clear" (click)="mark(t, 'Bank charge')">Bank charge</ion-button><ion-button size="small" fill="clear" (click)="mark(t, 'Not leaseholder')">Other payment out</ion-button> }
          </div>
        </div>
      }
    }
    <h3>All lines</h3>
    <ion-list lines="full">
      @for (t of lines(); track t.id) {
        <ion-item><ion-label class="ion-text-wrap"><h3 [class.out]="+t.amount < 0">{{ m2(+t.amount) }} · {{ t.description }}</h3>
          <p>{{ fmtDate(t.date) }}@if (t.unit_id) { · Flat {{ flat(t.unit_id) }} }@if (t.how) { · {{ t.how }} }@if (t.matched_by) { · by {{ name(t.matched_by) }} }</p></ion-label>
          <div slot="end" class="actions" style="margin:0"><span [class]="'pill ' + tone(t)">{{ t.status }}</span>@if (t.status === 'Matched' && !t.manual_id && (t.unit_id || t.adj_id || t.run_id || t.invoice_id)) { <ion-button size="small" fill="clear" (click)="undo(t)">Undo</ion-button> }</div></ion-item>
      } @empty { <ion-item><ion-label class="muted">Nothing imported yet. Export a CSV from online banking, or load the sample statement.</ion-label></ion-item> }
    </ion-list>
  </div>

  <div class="card-pad">
    <div class="row-head"><h2>Payments entered by hand</h2><ion-button size="small" fill="outline" (click)="mForm.set(mForm() ? null : { method: 'Cheque', received: today() })">{{ mForm() ? 'Cancel' : 'Add cheque or cash' }}</ion-button></div>
    <p class="muted small">For cheques, cash and anything outside the bank statement. A different colleague must check each one. Mistakes are reversed with a reason, never deleted.</p>
    @if (mForm(); as f) {
      <div class="grid2">
        <ion-select label="Flat" labelPlacement="stacked" interface="popover" [(ngModel)]="f.unit_id">@for (u of units(); track u.id) { <ion-select-option [value]="u.id">Flat {{ u.unit }}, {{ u.leaseholder }}</ion-select-option> }</ion-select>
        <ion-input label="Amount (£)" labelPlacement="stacked" type="number" min="0.01" step="0.01" [(ngModel)]="f.amount" />
        <ion-input label="Date received" labelPlacement="stacked" type="date" [max]="today()" [(ngModel)]="f.received" />
        <ion-select label="Method" labelPlacement="stacked" interface="popover" [(ngModel)]="f.method"><ion-select-option value="Cheque">Cheque</ion-select-option><ion-select-option value="Cash">Cash</ion-select-option><ion-select-option value="Other">Other</ion-select-option></ion-select>
        @if (f.method === 'Cheque') { <ion-input label="Cheque number" labelPlacement="stacked" [(ngModel)]="f.cheque_no" /> }
        <ion-input label="Note" labelPlacement="stacked" [(ngModel)]="f.note" maxlength="140" />
      </div>
      @if (dupOf(f); as d) { <p class="warn">Possible duplicate: {{ m2(+d.amount) }} for Flat {{ flat(d.unit_id) }} already entered {{ fmtDate(d.received) }}.</p> }
      <div class="actions"><ion-button (click)="saveManual()">Save payment</ion-button></div>
    }
    <ion-list lines="full">
      @for (p of manual(); track p.id) {
        <ion-item><ion-label class="ion-text-wrap">
          <h3 [class.struck]="p.reversed_at">{{ m2(+p.amount) }} · Flat {{ flat(p.unit_id) }} · {{ p.method }}@if (p.cheque_no) { {{ p.cheque_no }} }</h3>
          <p>Received {{ fmtDate(p.received) }} · entered by {{ name(p.entered_by) }} {{ when(p.entered_at) }}@if (p.note) { · {{ p.note }} }</p>
          <p>@if (p.checked_by) { Checked by {{ name(p.checked_by) }} on {{ fmtDate(p.checked_at!.slice(0, 10)) }} } @else if (!p.reversed_at) { Not checked yet }
             @if (p.reversed_at) { · Reversed by {{ name(p.reversed_by) }}: {{ p.reversed_reason }} }</p>
          <div class="actions">
            @if (!p.reversed_at) { <span [class]="'pill ' + (p.bank_tx_id ? 'success' : 'warning')">{{ p.bank_tx_id ? 'Cleared ' + fmtDate(clearedOn(p)) : 'Waiting for bank' }}</span> } @else { <span class="pill danger">Reversed</span> }
            @if (!p.checked_by && !p.reversed_at && p.entered_by !== me()) { <ion-button size="small" (click)="check(p)">Check it</ion-button> }
            @if (!p.reversed_at && !p.bank_tx_id) { <ion-button size="small" fill="clear" color="danger" (click)="reverse(p)">Reverse</ion-button> }
          </div>
        </ion-label></ion-item>
      } @empty { <ion-item><ion-label class="muted">No hand entries yet.</ion-label></ion-item> }
    </ion-list>
  </div>`,
  styles: [`.steps { padding-left: 20px; } .steps li { margin: 4px 0; } .steps li.done::marker { color: var(--ion-color-success); font-weight: 700; } .steps li.done b::after { content: ' ✓'; color: var(--ion-color-success); }
    .pend { background: var(--warn-bg); border-radius: 12px; padding: 10px 12px; margin: 10px 0; } .pend p { margin: 2px 0; }
    .sum { background: var(--ion-color-light); border-radius: 12px; padding: 10px 12px; margin-top: 10px; } .sum p { margin: 4px 0; } .res { font-weight: 700; } .res.ok { color: var(--good); } .res.bad { color: var(--crit); }
    .rec { padding: 8px 0; border-bottom: 1px solid var(--ion-color-light); font-size: 14px; } h3 { margin: 14px 0 6px; } .out { color: var(--crit); } .struck { text-decoration: line-through; color: var(--ion-color-medium); }
    .tx { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; align-items: center; padding: 10px; border-radius: 10px; margin-bottom: 6px; } .tx.rv { background: var(--warn-bg); } .tx ion-select { min-width: 180px; }
    .pick { border: 1px solid var(--ion-color-light-shade); border-radius: 8px; padding: 6px 12px; cursor: pointer; font-weight: 600; font-size: 13px; } .pick input { display: none; } .warn { background: var(--warn-bg); border-radius: 10px; padding: 8px 12px; }`],
})
export class ClientAccountComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly units = input<Unit[]>([]);
  readonly budget = input<BudgetLine[]>([]);
  readonly people = input<Profile[]>([]);
  readonly m2 = m2; readonly fmtDate = fmtDate; readonly today = today; readonly when = when; readonly abs = Math.abs;
  readonly acc = signal<BankAccount | null>(null);
  readonly tx = signal<BankTx[]>([]); readonly manual = signal<ManualPayment[]>([]); readonly recsAll = signal<Reconciliation[]>([]); readonly invoices = signal<Invoice[]>([]);
  readonly runs = signal<PaymentRun[]>([]); readonly refunds = signal<Adjustment[]>([]);
  readonly accForm = signal<BankAccount | null>(null); readonly mForm = signal<any>(null);
  readonly recDate = signal(''); readonly recBank = signal<string>('');
  readonly me = computed(() => this.session.me()?.id);
  readonly lines = computed(() => this.tx().slice().sort((a, z) => z.date.localeCompare(a.date) || z.imported_at.localeCompare(a.imported_at)));
  readonly review = computed(() => this.lines().filter(t => t.status === 'Needs review' || t.status === 'Suggested'));
  readonly lastImported = computed(() => this.tx().reduce((m, t) => t.date > m ? t.date : m, ''));
  readonly pending = computed(() => this.manual().filter(p => !p.reversed_at && !p.bank_tx_id));
  readonly pendingTotal = computed(() => this.pending().reduce((s, p) => s + +p.amount, 0));
  /** One line per statement date: the latest attempt. */
  readonly recs = computed(() => { const seen = new Set<string>(); return this.recsAll().slice().sort((a, z) => z.statement_date.localeCompare(a.statement_date) || z.done_at.localeCompare(a.done_at)).filter(r => !seen.has(r.statement_date) && !!seen.add(r.statement_date)); });
  readonly preview = computed(() => {
    const d = this.recDate() || this.lastImported() || today(), raw = this.recBank(); if (raw === '' || raw == null || isNaN(+raw)) return null;
    const open = +(this.acc()?.opening_balance ?? 0), L = this.tx().filter(t => t.date <= d), inn = r2(L.filter(t => +t.amount > 0).reduce((s, t) => s + +t.amount, 0)), out = r2(-L.filter(t => +t.amount < 0).reduce((s, t) => s + +t.amount, 0));
    const plat = r2(open + inn - out), bank = r2(+raw), diff = r2(bank - plat);
    const words = diff === 0 ? 'Balanced: the platform agrees with the bank.' : diff > 0 ? `Bank is ${m2(diff)} higher than the platform` : `Platform is ${m2(-diff)} higher than the bank`;
    let why = '';
    if (diff !== 0) {
      if (!this.tx().length) why = 'No bank statement has been imported yet, so the platform only knows the opening balance. Import the statement first.';
      else if (d > this.lastImported()) why = `The statement goes to ${fmtDate(d)} but lines are only imported up to ${fmtDate(this.lastImported())}. Import the rest of the statement.`;
      else { const t = this.tx().find(t => Math.abs(+t.amount - diff) < 0.01) ; const p = this.pending().find(p => Math.abs(+p.amount + diff) < 0.01);
        why = p ? `${m2(+p.amount)} from Flat ${this.flat(p.unit_id)} is a hand payment not yet in the bank. Check you did not add it to the bank figure.` : t ? `A line of exactly ${m2(+t.amount)} on ${fmtDate(t.date)} matches the difference. Check whether it belongs on this statement.` : 'Check the statement date, the opening balance, and that every page of the statement was imported.'; }
    }
    return { open, inn, out, plat, bank, diff, words, why };
  });
  private off = this.api.onChange(t => { if (['bank_accounts', 'bank_tx', 'manual_payments', 'reconciliations', 'invoices', 'payment_runs', 'adjustments', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() {
    const id = this.b().id;
    const [a, t, m, r, v] = await Promise.all([this.api.bankAccount(id), this.api.list<BankTx>('bank_tx', id), this.api.list<ManualPayment>('manual_payments', id), this.api.list<Reconciliation>('reconciliations', id), this.api.list<Invoice>('invoices', id)]);
    const [pr, aj] = await Promise.all([this.api.paymentRuns(id).catch(() => []), this.api.adjustments(id).catch(() => [])]); this.runs.set(pr); this.refunds.set(aj);
    this.acc.set(a); this.tx.set(t); this.manual.set(m.sort((x, z) => z.entered_at.localeCompare(x.entered_at))); this.recsAll.set(r); this.invoices.set(v);
  }
  platform(d: string) { return r2(+(this.acc()?.opening_balance ?? 0) + this.tx().filter(t => t.date <= d).reduce((s, t) => s + +t.amount, 0)); }
  name(id: string | null) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'someone'; }
  flat(id: string | null) { return this.units().find(u => u.id === id)?.unit ?? '?'; }
  lh(id: string | null) { return this.units().find(u => u.id === id)?.leaseholder ?? ''; }
  tone(t: BankTx) { return t.status === 'Matched' ? 'success' : t.status === 'Needs review' || t.status === 'Suggested' ? 'warning' : ''; }
  clearedOn(p: ManualPayment) { return this.tx().find(t => t.id === p.bank_tx_id)?.date ?? null; }

  editAcc() { this.accForm.set(this.accForm() ? null : { ...(this.acc() ?? { building_id: this.b().id, bank: '', account_name: '', sort_code: '', account_no: '', opening_balance: 0, opening_date: today() }) }); }
  async saveAcc() {
    const f = this.accForm()!; if (f.sort_code && !/^\d{2}-?\d{2}-?\d{2}$/.test(f.sort_code)) return this.ui.say('A sort code is 6 digits, like 20-45-10.', true);
    if (f.account_no && !/^\d{8}$/.test(f.account_no)) return this.ui.say('An account number is 8 digits.', true);
    if (f.opening_date > today()) return this.ui.say('The opening balance date cannot be in the future.', true);
    const a = this.acc(), ch: [string, string][] = [];
    if (a && +a.opening_balance !== +f.opening_balance) ch.push(['Opening balance', `${m2(+a.opening_balance)} to ${m2(+f.opening_balance)}. Every reconciliation will be worked out again.`]);
    if (a && (a.sort_code !== f.sort_code || a.account_no !== f.account_no)) ch.push(['Bank details', 'Changed. Leaseholders will see the new details.']);
    if (ch.length && !await this.ui.sure('Change the account details?', ch, 'Yes, save')) return;
    if (await this.ui.run(() => this.api.saveBankAccount({ ...f, opening_balance: +f.opening_balance }), 'Account details saved')) { this.accForm.set(null); this.load(); }
  }
  async importFile(e: Event) {
    const el = e.target as HTMLInputElement, f = el.files?.[0]; el.value = ''; if (!f) return;
    const p = parseBank(await f.text()); if (p.err) return this.ui.say(p.err, true);
    await this.importLines(p.list!, f.name, p.bad?.length ? ` ${p.bad.length} rows had no date and were skipped.` : '');
  }
  async sample() { if (this.tx().some(t => t.file_name === 'Sample statement')) return this.ui.say('The sample statement is already loaded.'); const p = parseBank(sampleStatement(this.b(), this.units(), this.budget())); await this.importLines(p.list!, 'Sample statement', ''); }
  private async importLines(list: Line[], file: string, extra: string) {
    const fp = (l: Line, k: number) => `${l.date}|${l.amount.toFixed(2)}|${l.desc}|${k}`, have = new Set(this.tx().map(t => t.fingerprint)), count = new Map<string, number>();
    const fresh = list.map(l => { const key = `${l.date}|${l.amount}|${l.desc}`, k = (count.get(key) ?? 0) + 1; count.set(key, k); return { l, f: fp(l, k) }; }).filter(x => !have.has(x.f));
    if (!fresh.length) return this.ui.say('Nothing new. These lines were already imported.');
    if (fresh.some(x => x.l.date > today())) return this.ui.say('The statement has lines dated in the future. Check the file.', true);
    const sum = fresh.reduce((n, x) => n + x.l.amount, 0);
    if (!await this.ui.sure('Import this statement?', [['File', file], ['New lines', String(fresh.length)], ['Net total', m2(r2(sum))], ['Dates', `${fmtDate(fresh.map(x => x.l.date).sort()[0])} to ${fmtDate(fresh.map(x => x.l.date).sort().at(-1)!)}`]], 'Yes, import')) return;
    const taken = new Set<string>(this.usedOut()), batch = crypto.randomUUID(); let auto = 0, inv = 0, sug = 0, rev = 0;
    const ok = await this.ui.run(async () => {
      for (const { l, f } of fresh) {
        const m = matchLine(l, this.b(), this.units(), this.invoices(), this.manual(), taken, this.runs(), this.refunds());
        if (m.status === 'Matched') { if (m.invoice_id) inv++; else auto++; } else if (m.status === 'Suggested') sug++; else if (m.status === 'Needs review') rev++;
        await this.api.insert<BankTx>('bank_tx', { building_id: this.b().id, date: l.date, description: l.desc.slice(0, 300), amount: l.amount, fingerprint: f, batch, file_name: file, ...m });
      }
      return true;
    });
    if (ok) { this.ui.say(`${fresh.length} imported. ${auto} matched to flats${inv ? ', ' + inv + ' invoice' + (inv === 1 ? '' : 's') + ' paid' : ''}, ${sug + rev} to review.${list.length - fresh.length ? ' ' + (list.length - fresh.length) + ' already imported.' : ''}${extra}`); this.recDate.set(''); this.load(); }
  }
  async confirm(t: BankTx) {
    if (!await this.ui.sure('Confirm this match?', [['Payment', `${m2(+t.amount)} on ${fmtDate(t.date)}`], ['Flat', 'Flat ' + this.flat(t.unit_id)]], 'Yes, confirm')) return;
    if (await this.ui.run(() => this.api.update<BankTx>('bank_tx', t.id, { status: 'Matched', how: 'Name, confirmed' }), `Matched to Flat ${this.flat(t.unit_id)}`)) this.load(); }
  async matchTo(t: BankTx, unitId: string) {
    if (!unitId) return; const u = this.units().find(x => x.id === unitId)!;
    if (!await this.ui.sure('Match this payment?', [['Payment', `${m2(+t.amount)} on ${fmtDate(t.date)}`], ['Flat', `Flat ${u.unit}, ${u.leaseholder}`], ['What happens', `Balance goes from ${m2(u.balance)} to ${m2(r2(u.balance - +t.amount))}`]], 'Yes, match')) { this.load(); return; }
    if (await this.ui.run(() => this.api.update<BankTx>('bank_tx', t.id, { status: 'Matched', unit_id: unitId, how: 'By hand' }), `Matched to Flat ${u.unit}`)) this.load();
  }
  async mark(t: BankTx, status: 'Not leaseholder' | 'Bank charge') {
    if (!await this.ui.sure('Mark as ' + status.toLowerCase() + '?', [['Line', `${m2(+t.amount)} on ${fmtDate(t.date)}, ${t.description}`], ['What happens', 'It is not counted against any flat']], 'Yes, mark it')) return;
    if (await this.ui.run(() => this.api.update<BankTx>('bank_tx', t.id, { status, unit_id: null, how: status }), 'Marked: ' + status.toLowerCase())) this.load(); }
  async undo(t: BankTx) {
    if (!t.unit_id) {
      if (!await this.ui.sure('Undo this match?', [['Payment', `${m2(+t.amount)} on ${fmtDate(t.date)}`], ['Matched to', t.how ?? ''], ['What happens', 'The line returns to Needs review. The invoice, run or refund itself does not change.']], 'Yes, undo')) return;
      if (await this.ui.run(() => this.api.update<BankTx>('bank_tx', t.id, { status: 'Needs review', invoice_id: null, adj_id: null, run_id: null, how: null }), 'Match undone')) this.load(); return;
    }
    if (!await this.ui.sure('Undo this match?', [['Payment', `${m2(+t.amount)} on ${fmtDate(t.date)}`], ['Flat', 'Flat ' + this.flat(t.unit_id)], ['What happens', 'The flat balance goes back up and the line returns to Needs review']], 'Yes, undo')) return;
    if (await this.ui.run(() => this.api.update<BankTx>('bank_tx', t.id, { status: 'Needs review', unit_id: null, how: null }), 'Match undone')) this.load();
  }
  /** V21.1: what a payment out of this exact amount could be: a refund, a payment run or one supplier invoice. */
  private usedOut = computed(() => new Set(this.tx().filter(t => t.status === 'Matched').flatMap(t => [t.invoice_id, t.adj_id, t.run_id, ...(t.run_id ? this.runs().find(p => p.id === t.run_id)?.items.map(i => i.invoice_id) ?? [] : [])]).filter((x): x is string => !!x)));
  outs(t: BankTx) {
    const same = (n: number) => Math.abs(+n + +t.amount) < 0.01, used = this.usedOut();
    return [...this.runs().filter(p => p.status === 'Paid' && same(+p.total) && !used.has(p.id) && !p.items.some(i => used.has(i.invoice_id))).map(p => ({ k: 'run:' + p.id, l: `Payment run ${p.ref}` })),
      ...this.refunds().filter(a => a.kind === 'Refund' && a.status === 'Approved' && same(+a.amount) && !used.has(a.id)).map(a => ({ k: 'adj:' + a.id, l: `Refund ${a.ref}, Flat ${this.flat(a.unit_id)}` })),
      ...this.invoices().filter(v => ['Approved', 'Paid'].includes(v.status) && same(+v.amount) && !used.has(v.id)).map(v => ({ k: 'inv:' + v.id, l: `${v.supplier}, invoice ${v.inv_no || 'no number'}` }))];
  }
  async matchOut(t: BankTx, k: string) {
    if (!k) return; const [kind, id] = [k.slice(0, 3), k.slice(4)], l = this.outs(t).find(o => o.k === k)?.l ?? '';
    if (!await this.ui.sure('Match this payment?', [['Payment out', `${m2(-+t.amount)} on ${fmtDate(t.date)}`], ['Matched to', l]], 'Yes, match')) { this.load(); return; }
    if (await this.ui.run(() => this.api.update<BankTx>('bank_tx', t.id, { status: 'Matched', unit_id: null, how: l, [kind === 'run' ? 'run_id' : kind === 'adj' ? 'adj_id' : 'invoice_id']: id }), 'Matched')) this.load();
  }
  dupOf(f: any) { return f.unit_id && f.amount ? this.manual().find(p => !p.reversed_at && p.unit_id === f.unit_id && Math.abs(+p.amount - +f.amount) < 0.01 && Math.abs(Date.parse(p.received) - Date.parse(f.received)) < 15 * 864e5) ?? null : null; }
  async saveManual() {
    const f = this.mForm(), amount = r2(+f.amount), u = this.units().find(x => x.id === f.unit_id);
    if (!u) return this.ui.say('Choose the flat.', true); if (!(amount > 0)) return this.ui.say('Enter the amount.', true);
    if (!f.received || f.received > today()) return this.ui.say('The date received must be today or earlier.', true);
    if (f.method === 'Cheque' && !(f.cheque_no ?? '').trim()) return this.ui.say('Enter the cheque number.', true);
    if (!await this.ui.sure('Save this payment?', [['Flat', `Flat ${u.unit}, ${u.leaseholder}`], ['Amount', m2(amount)], ['Received', fmtDate(f.received)], ['Method', f.method + (f.cheque_no ? ' ' + f.cheque_no : '')], ['What happens', `Balance goes from ${m2(u.balance)} to ${m2(r2(u.balance - amount))}. A different colleague must check it.`]], 'Yes, save')) return;
    if (await this.ui.run(() => this.api.insert<ManualPayment>('manual_payments', { building_id: this.b().id, unit_id: u.id, amount, received: f.received, method: f.method, cheque_no: f.method === 'Cheque' ? f.cheque_no.trim() : null, note: (f.note ?? '').trim() || null }), 'Payment saved. Ask a colleague to check it.')) { this.mForm.set(null); this.load(); }
  }
  async check(p: ManualPayment) {
    if (!await this.ui.sure('Check this payment?', [['Payment', `${m2(+p.amount)} ${p.method}${p.cheque_no ? ' ' + p.cheque_no : ''}`], ['Flat', 'Flat ' + this.flat(p.unit_id)], ['Entered by', this.name(p.entered_by)], ['Check', 'Only confirm if you have seen the cheque, cash or paying in slip.']], 'Yes, checked')) return;
    if (await this.ui.run(() => this.api.update<ManualPayment>('manual_payments', p.id, { checked_by: this.me() }), 'Checked')) this.load();
  }
  async reverse(p: ManualPayment) {
    const reason = await this.ui.ask('Reverse this payment?', `${m2(+p.amount)} for Flat ${this.flat(p.unit_id)}. The flat balance goes back up. Say why, for example a bounced cheque.`, { placeholder: 'Reason' }, 'Reverse');
    if (reason === null) return; if (!reason) return this.ui.say('Give a reason for reversing.', true);
    if (await this.ui.run(() => this.api.update<ManualPayment>('manual_payments', p.id, { reversed_at: new Date().toISOString(), reversed_reason: reason }), 'Reversed')) this.load();
  }
  async reconcile() {
    const v = this.preview()!, d = this.recDate() || this.lastImported() || today(); if (d > today()) return this.ui.say('The statement date cannot be in the future.', true);
    const again = this.recs().find(r => r.statement_date === d);
    if (!await this.ui.sure('Save this reconciliation?', [['Statement date', fmtDate(d)], ['Bank', m2(v.bank)], ['Platform', m2(v.plat)], ['Result', v.words], ...(again ? [['Note', 'This replaces the earlier reconciliation for the same date, which is kept in the history.'] as [string, string]] : [])], 'Yes, save')) return;
    if (await this.ui.run(() => this.api.insert<Reconciliation>('reconciliations', { building_id: this.b().id, statement_date: d, bank_balance: v.bank }), 'Reconciliation saved')) { this.recBank.set(''); this.load(); }
  }
  refs() {
    styledExcel(`Payment_references_${fileSafe(this.b().name)}`, this.session.label(), [{ name: 'References', title: `Payment references, ${this.b().name}`, head: ['Flat', 'Leaseholder', 'Reference', 'Bank', 'Account name', 'Sort code', 'Account number'],
      rows: this.units().map(u => [u.unit, u.leaseholder, payRef(this.b(), u), this.acc()?.bank ?? '', this.acc()?.account_name ?? '', this.acc()?.sort_code ?? '', this.acc()?.account_no ?? '']) }]);
  }
  audit() {
    const a = this.acc();
    styledExcel(`Audit_pack_${fileSafe(this.b().name)}_${today()}`, this.session.label(), [
      { name: 'Summary', title: `Client account audit pack, ${this.b().name}`, head: ['Item', 'Value'], rows: [['Bank', a?.bank ?? ''], ['Account', `${a?.account_name ?? ''} ${a?.sort_code ?? ''} ${a?.account_no ?? ''}`], ['Opening balance date', a?.opening_date ?? ''], ['Opening balance', +(a?.opening_balance ?? 0)], ['Platform balance today', this.platform(today())], ['Lines imported', this.tx().length], ['Lines to review', this.review().length], ['Hand payments pending', this.pending().length]], money: [1] },
      { name: 'Bank transactions', title: 'Bank transactions', head: ['Date', 'Description', 'Amount', 'Status', 'Flat', 'How', 'Imported by', 'Imported', 'Matched by', 'File'], money: [2], total: true,
        rows: this.lines().map(t => [t.date, t.description, +t.amount, t.status, t.unit_id ? this.flat(t.unit_id) : '', t.how ?? '', this.name(t.imported_by), t.imported_at.slice(0, 16).replace('T', ' '), t.matched_by ? this.name(t.matched_by) : '', t.file_name ?? '']) },
      { name: 'Payments by hand', title: 'Payments entered by hand', head: ['Received', 'Flat', 'Amount', 'Method', 'Cheque', 'Entered by', 'Checked by', 'Cleared', 'Reversed', 'Reason'], money: [2],
        rows: this.manual().map(p => [p.received, this.flat(p.unit_id), +p.amount, p.method, p.cheque_no ?? '', this.name(p.entered_by), p.checked_by ? this.name(p.checked_by) : 'Not checked', p.bank_tx_id ? this.clearedOn(p) : 'Waiting for bank', p.reversed_at ? 'Reversed' : '', p.reversed_reason ?? '']) },
      { name: 'Leaseholder ledger', title: 'Leaseholder balances today', head: ['Flat', 'Account no.', 'Leaseholder', 'Reference', 'Phone', 'Email', 'Asked for Direct Debit', 'Balance'], money: [7], total: true, rows: this.units().map(u => [u.unit, u.unit_code ?? '', u.leaseholder, payRef(this.b(), u), u.details?.lh_phone ?? '', u.details?.lh_email ?? '', u.wants_dd ? 'Yes' : '', +u.balance]) },
      { name: 'Payment runs', title: 'Supplier payment runs', head: ['Run', 'Status', 'Supplier', 'Invoice', 'Amount', 'Made by', 'Approved by', 'Paid on'], money: [4], rows: this.runs().flatMap(p => p.items.map(i => [p.ref, p.status, i.supplier, i.inv_no, +i.amount, this.name(p.created_by), p.decided_by ? this.name(p.decided_by) : '', p.paid_on ?? ''])) },
      { name: 'Credits and write offs', title: 'Credit notes, refunds and write offs', head: ['Reference', 'Kind', 'Flat', 'Amount', 'Status', 'Why', 'Raised by', 'Decided by', 'Posted'], money: [3], rows: this.refunds().map(x => [x.ref, x.kind, this.flat(x.unit_id), +x.amount, x.status, x.reason, this.name(x.raised_by), x.decided_by ? this.name(x.decided_by) : '', x.posted_on ?? '']) },
      { name: 'Reconciliations', title: 'Bank reconciliations', head: ['Statement date', 'Bank', 'Platform', 'Difference', 'By', 'When'], money: [1, 2, 3], rows: this.recsAll().map(r => [r.statement_date, +r.bank_balance, +r.platform_balance, +r.difference, this.name(r.done_by), r.done_at.slice(0, 16).replace('T', ' ')]) },
    ]);
  }
}
