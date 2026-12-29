import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { BankAccount, BudgetLine, Building, BuildingForm, ComplianceItem, Demand, FutureItem, FutureNotice, Invoice, Schedule, Unit, yearEndOf, yearStartOf, yeMonth } from '../../core/models';
import { Session } from '../../core/session';
import { payRef } from '../../shared/bank';
import { fmtDate, today } from '../../shared/format';
import { serial } from '../../shared/fresh';
import { FormEditorComponent } from '../../shared/form-editor.component';
import { ADMIN, ANNUAL, CATS, guessCat, LANDLORD_TYPES, missing, mixed, STARTS, STATEMENT_ASK, Vals } from '../../shared/official-forms';
import { adminJob, AGENT, annualJobs, demandCtx, demandJob, formOf, formsPdf, futureJobs, initialFor, statementJob } from '../../shared/official-pdf';
import { fileSafe } from '../../shared/pdf';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const HRB = ['bsrNo', 'bsr', 'bsrAct', 'bsrSix', 'clad', 'cladDone', 'cladWhen', 'scr'];
type Tab = 'cats' | 'future' | 'demand' | 'annual' | 'statement' | 'admin';

/** V22.1: the forms the Service and Administration Charges (England) Regulations 2026 require, filled from the platform. */
@Component({
  selector: 'app-official-forms',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea, FormEditorComponent],
  template: `
  <div class="card-pad" data-spot="forms">
    <h2>Official forms</h2>
    <p class="small muted">The forms set by law for service and administration charges in England (SI 2026/1190). Before a form's start date you can fill it in and see a preview.</p>
    <div class="tabs2">@for (t of tabs; track t.k) { <button type="button" class="tb" [class.on]="tab() === t.k" (click)="tab.set(tab() === t.k ? null : t.k)" [attr.aria-expanded]="tab() === t.k"><b>{{ t.n }}</b><span>{{ t.s ? (today >= t.s ? 'In force' : 'From ' + fmtDate(t.s)) : 'Set up first' }}</span></button> }</div>
    @if (social()) { <p class="wb">This building's landlord is a social landlord. Its forms are different, start on 1 November 2028 and are not on the platform. Do not use the demand, annual report or statement here for it.</p> }

    @switch (tab()) {
      @case ('cats') {
        <h3>1. The landlord and the building</h3>
        <div class="fg"><div><p class="q">Is the landlord a social landlord (housing association or council)?</p><div class="opts">@for (o of types; track o) { <button type="button" class="chip" [class.on]="setup()['type'] === o" [disabled]="!edit()" (click)="saveSetup('type', o)">{{ o }}</button> }</div></div>
          <div><p class="q">Is it a higher-risk building (at least 18 metres or 7 storeys, with 2 or more homes)?</p><div class="opts">@for (o of ['Yes', 'No']; track o) { <button type="button" class="chip" [class.on]="setup()['hrb'] === o" [disabled]="!edit()" (click)="saveSetup('hrb', o)">{{ o }}</button> }</div></div></div>
        <h3>2. Which official category each budget heading belongs to</h3>
        <p class="small muted">Used in the demand's budget and the statement of account. The platform guessed from the names: check each one.</p>
        @for (h of heads(); track h.n) { <div class="cr"><div><b>{{ h.n }}</b>@if (h.mix) { <br><span class="small bad">This looks like two categories. The law does not allow categories to be combined, so split it into two headings in the next budget.</span> }</div>
          <ion-select fill="outline" interface="popover" [ngModel]="cats()[h.n] ?? h.g" (ngModelChange)="cats.set(up(cats(), h.n, $event))" [disabled]="!edit()" [attr.aria-label]="'Category of ' + h.n">@for (c of CATS; track c.id) { <ion-select-option [value]="c.id">{{ c.budget }}</ion-select-option> }</ion-select></div> }
        <div class="actions"><ion-button (click)="saveCats()">Save categories</ion-button></div>
        <h3>3. Copy to your other buildings</h3>
        <p class="small muted">Do this once, on one building. Then copy the landlord type, categories and administration charges to the rest. A building that already has its own answer keeps it, and the higher-risk question is still asked for each building.</p>
        @if (edit()) { <div class="actions"><ion-button fill="outline" (click)="copy()" [disabled]="busy()">Copy to other buildings</ion-button></div> }
      }
      @case ('future') {
        <p class="small">Use this when the landlord has paid for something but will demand it more than 18 months later. It is not a demand.</p>
        <p class="wb"><b>The expected demand date matters.</b> If the demand goes out after that date and no revised notice was given on or before it, leaseholders do not have to pay any of that cost. Choose a date you are sure of.</p>
        @if (edit()) {
          <h3>{{ rev() ? 'Revised notice for ' + rev()!.ref : 'New notice' }}</h3>
          @for (x of items(); track $index; let i = $index) {
            <div class="it"><div class="fg sm">
              @if (!rev()) {
                <ion-input fill="outline" label="Cost" labelPlacement="stacked" [ngModel]="x.item" (ngModelChange)="item(i, 'item', $event)" placeholder="e.g. Roof repair, May 2026" /><ion-input fill="outline" label="Estimated amount (£)" labelPlacement="stacked" type="number" [ngModel]="x.cost" (ngModelChange)="item(i, 'cost', $event)" />
                <ion-input fill="outline" label="When it was incurred" labelPlacement="stacked" type="date" [ngModel]="x.incurred" (ngModelChange)="item(i, 'incurred', $event)" />
                @if (schedules().length) { <ion-select fill="outline" label="Who pays" labelPlacement="stacked" interface="popover" [ngModel]="x.schedule_id" (ngModelChange)="item(i, 'schedule_id', $event)">@for (s of schedules(); track s.id) { <ion-select-option [value]="s.id">Schedule {{ s.no }}: {{ s.name }}</ion-select-option> }</ion-select> }
                <ion-input fill="outline" label="Will be demanded by" labelPlacement="stacked" type="date" [ngModel]="x.expected" (ngModelChange)="item(i, 'expected', $event)" />
              } @else { <div><p class="q"><b>{{ x.item }}</b><br>Now expected by {{ fmtDate(x.was!) }}</p></div><ion-input fill="outline" label="New date (leave empty if unchanged)" labelPlacement="stacked" type="date" [ngModel]="x.expected" (ngModelChange)="item(i, 'expected', $event)" /> }
            </div>@if (!rev() && items().length > 1) { <ion-button size="small" fill="clear" color="danger" (click)="items.set(rm(items(), i))">Remove</ion-button> }
            @if (!rev() && late(x)) { <p class="small bad">This cost is already over 18 months old. Ask a solicitor whether it can still be recovered before you rely on this notice.</p> }</div>
          }
          <div class="actions">@if (!rev()) { <ion-button size="small" fill="outline" (click)="items.set([].concat($any(items()), $any(blank())))">Add another cost</ion-button>@if (old().length) { <ion-select class="pick" interface="popover" placeholder="Fill from an older invoice" [value]="null" (ionChange)="fromInv($event.detail.value)" aria-label="Fill from an older invoice">@for (v of old(); track v.id) { <ion-select-option [value]="v.id">{{ v.supplier }}, {{ fmtDate(v.date) }}, {{ gbp(+v.amount) }}</ion-select-option> }</ion-select> } } @else { <ion-button size="small" fill="clear" (click)="reset()">Back to a new notice</ion-button> }</div>
          <p class="q">{{ rev() ? 'Why has the date moved?' : 'Why is it not being demanded within 18 months?' }}</p><ion-textarea fill="outline" [(ngModel)]="why" [autoGrow]="true" maxlength="2000" aria-label="Reason" />
          <p class="q top">Additional information (optional)</p><ion-textarea fill="outline" [(ngModel)]="extra" [autoGrow]="true" maxlength="2000" aria-label="Additional information" />
          <div class="actions top"><ion-input class="dt" fill="outline" type="date" label="Date of issue" labelPlacement="stacked" [(ngModel)]="issued" /><ion-button fill="outline" (click)="futurePreview()" [disabled]="busy()">Preview, PDF</ion-button><ion-button (click)="give()" [disabled]="busy() || today < STARTS.future">Give the notice</ion-button></div>
          @if (today < STARTS.future) { <p class="small muted">Notices on this form can be given from 1 April 2027.</p> }
        }
        @if (notices().length) { <h3>Notices given</h3> }
        @for (n of notices(); track n.id) { <div class="nt"><div><b>{{ n.ref }}</b>{{ n.original_id ? ' (revises ' + refOf(n.original_id) + ')' : '' }} · {{ fmtDate(n.issued_on) }} · {{ count(n) }} homes@if (n.status === 'Void') { <span class="pill danger">Void</span> }
          @for (x of n.items; track $index) { <div class="small" [class.bad]="n.status === 'Given' && !n.original_id && soon(n, $index)">{{ x.item }}: demand by {{ fmtDate(n.original_id ? x.expected : now(n, $index)) }}{{ n.status === 'Given' && !n.original_id && soon(n, $index) ? (now(n, $index) < today ? '. Date passed' : '. Demand it or revise the date before then') : '' }}</div> }</div>
          <div class="actions" style="margin:0"><ion-button class="vw" size="small" fill="outline" (click)="futurePdf(n)" [disabled]="busy()">PDFs</ion-button>@if (edit() && n.status === 'Given' && !n.original_id) { <ion-button size="small" fill="outline" (click)="revise(n)">Move the date</ion-button> }@if (edit() && n.status === 'Given' && !revised(n)) { <ion-button size="small" fill="clear" (click)="void_(n)">Never sent</ion-button> }</div></div> }
      }
      @case ('demand') {
        <p class="small">Every service charge and balancing demand to a home dated on or after 1 November 2027 is made on this form by itself, from Demands. The first demand of each accounting period also carries the budget.</p>
        <h3>Notes for the budget, year to {{ fmtDate(ye) }}</h3><p class="small muted">Leaseholders must be able to understand each cost. The breakdown by heading is added for you; explain anything unusual or a big change from last year.</p>
        @for (c of usedCats(); track c.id) { <div class="cr"><div><b>{{ c.budget }}</b><br><span class="small muted">{{ gbp(c.now) }}{{ c.was == null ? '' : ', last year ' + gbp(c.was) }}</span></div><ion-input fill="outline" [ngModel]="notes()[c.id]" (ngModelChange)="notes.set(up(notes(), c.id, $event))" [placeholder]="c.id === 'other' ? 'Required: describe these costs' : 'Optional note'" [attr.aria-label]="'Note for ' + c.budget" maxlength="600" /></div> }
        <div class="actions"><ion-button (click)="saveNotes()">Save notes</ion-button><ion-button class="vw" fill="outline" (click)="demandPreview()" [disabled]="busy()">Preview a demand, PDF</ion-button></div>
      }
      @case ('annual') {
        <p class="small">One report for each home, every accounting period ending on or after 1 November 2027. Everything except the address is the same for the whole building.</p>
        <div class="actions"><ion-select fill="outline" label="Accounting period" labelPlacement="stacked" interface="popover" [ngModel]="aYe()" (ngModelChange)="aYe.set($event); fill()">@for (y of years(); track y) { <ion-select-option [value]="y">Year to {{ fmtDate(y) }}</ion-select-option> }</ion-select></div>
        <app-form-editor [blocks]="ANNUAL" [(v)]="annual" [skip]="annualSkip()" />
        <div class="actions"><ion-button (click)="save('annual', aYe(), annual())">Save</ion-button><ion-button class="vw" fill="outline" (click)="annualPdf(true)" [disabled]="busy()">One home, PDF</ion-button><ion-button class="vw" fill="outline" (click)="annualPdf(false)" [disabled]="busy()">All {{ homes().length }} homes, PDF</ion-button><span class="small muted">{{ aLeft().length ? aLeft().length + ' answers still missing' : 'Complete' }}</span></div>
      }
      @case ('statement') {
        <p class="small">For accounting periods ending on or after 1 November 2027. The figures come from the ledger, one income and expenditure page for each schedule. An accountant's report must go with it.</p>
        <div class="actions"><ion-select fill="outline" label="Accounting period" labelPlacement="stacked" interface="popover" [ngModel]="sYe()" (ngModelChange)="sYe.set($event); fill()">@for (y of years(); track y) { <ion-select-option [value]="y">Year to {{ fmtDate(y) }}</ion-select-option> }</ion-select></div>
        <app-form-editor [blocks]="ASK" [(v)]="stmt" />
        <div class="actions"><ion-button (click)="save('statement', sYe(), stmt())">Save</ion-button><ion-button class="vw" fill="outline" (click)="statementPdf()" [disabled]="busy()">Statement of account, PDF</ion-button><span class="small muted">{{ sLeft().length ? sLeft().length + ' answers still missing' : 'Complete' }}</span></div>
      }
      @case ('admin') {
        <p class="small">From 1 November 2027 an administration charge is payable only if it was on the published schedule for the 28 days before it is demanded. Publish it at least 28 days before you charge anyone.</p>
        <app-form-editor [blocks]="ADMIN" [(v)]="admin" />
        <div class="actions"><ion-button (click)="save('admin', '', admin())">Save</ion-button><ion-button class="vw" fill="outline" (click)="adminPdf()" [disabled]="busy()">Schedule, PDF</ion-button><span class="small muted">{{ dLeft().length ? dLeft().length + ' answers still missing' : 'Complete' }}</span></div>
      }
    }
  </div>`,
  styles: [`.tabs2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin: 12px 0; } .tb { text-align: left; border: 1px solid var(--line); border-radius: 12px; background: transparent; color: inherit; padding: 10px 12px; min-height: 58px; cursor: pointer; font: 13px var(--body); } .tb b, .tb span { display: block; } .tb span { font-size: 12px; color: var(--muted); } .tb.on { border-color: var(--brand); box-shadow: inset 0 0 0 1px var(--brand); background: var(--accent-soft); }
    h3 { margin: 18px 0 8px; font: 700 15px var(--display); } .wb { background: var(--warn-bg); color: var(--ink); border-radius: 10px; padding: 9px 12px; font-size: 13px; } .q { margin: 0 0 5px; font-size: 13px; } .top { margin-top: 14px; } .bad { color: var(--crit); }
    .fg { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px 12px; } .fg.sm { grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); } .opts { display: flex; gap: 6px; flex-wrap: wrap; } .chip { border: 1px solid var(--line); background: transparent; color: inherit; border-radius: 999px; padding: 6px 13px; min-height: 40px; font: 600 13px var(--body); cursor: pointer; } .chip.on { background: var(--brand); color: var(--charcoal, #3a3e42); border-color: transparent; }
    .cr { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; align-items: center; padding: 8px 0; border-top: 1px solid var(--line); } @media (max-width: 560px) { .cr { grid-template-columns: 1fr; } } .it { border: 1px solid var(--line); border-radius: 12px; padding: 14px 12px 10px; margin: 8px 0; } .dt { max-width: 190px; } .pick { max-width: 260px; } .nt { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; border-top: 1px solid var(--line); padding: 10px 0; }`],
})
export class OfficialFormsComponent implements OnDestroy {
  private readonly _serial = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly b = input.required<Building>(); readonly units = input.required<Unit[]>(); readonly lines = input.required<BudgetLine[]>(); readonly schedules = input<Schedule[]>([]); readonly invoices = input<Invoice[]>([]); readonly bank = input<BankAccount | null>(null);
  readonly tabs: { k: Tab; n: string; s: string }[] = [{ k: 'cats', n: 'Set up', s: '' }, { k: 'future', n: 'Future demand notice', s: STARTS.future }, { k: 'demand', n: 'Service charge demand', s: STARTS.demand }, { k: 'annual', n: 'Annual report', s: STARTS.annual }, { k: 'statement', n: 'Statement of account', s: STARTS.accounts }, { k: 'admin', n: 'Administration charges', s: STARTS.admin }];
  readonly CATS = CATS; readonly ANNUAL = ANNUAL; readonly ADMIN = ADMIN; readonly ASK = STATEMENT_ASK; readonly STARTS = STARTS; readonly types = LANDLORD_TYPES; readonly today = today(); readonly fmtDate = fmtDate; readonly gbp = gbp;
  readonly tab = signal<Tab | null>(null); readonly busy = signal(false); readonly edit = this.session.canEdit;
  readonly forms = signal<BuildingForm[]>([]); readonly notices = signal<FutureNotice[]>([]); readonly comp = signal<ComplianceItem[]>([]);
  readonly setup = computed(() => formOf(this.forms(), 'setup')); readonly social = computed(() => this.setup()['type'] === 'Social landlord');
  readonly cats = signal<Vals>({}); readonly notes = signal<Vals>({}); readonly annual = signal<Vals>({}); readonly stmt = signal<Vals>({}); readonly admin = signal<Vals>({});
  readonly aYe = signal(''); readonly sYe = signal('');
  readonly homes = computed(() => this.units().filter(u => (u.use ?? 'Residential') === 'Residential'));
  readonly years = computed(() => [...new Set(this.lines().map(l => l.year_end))].sort().reverse());
  readonly heads = computed(() => { const m = new Map<string, { n: string; g: string; mix: boolean }>(); for (const l of this.lines().filter(x => !x.reserve)) if (!m.has(l.heading)) m.set(l.heading, { n: l.heading, g: guessCat(l.heading), mix: mixed(l.heading) }); return [...m.values()].sort((a, z) => a.n.localeCompare(z.n)); });
  get ye() { return yearEndOf(today(), yeMonth(this.b())); }
  readonly usedCats = computed(() => { const ye = this.ye, prev = addDays(yearStartOf(ye), -1), c = this.cats(), of = (y: string, id: string) => this.lines().filter(l => l.year_end === y && (l.reserve ? 'reserve' : c[l.heading] ?? guessCat(l.heading)) === id), sum = (L: BudgetLine[]) => L.reduce((n, l) => n + +l.budget, 0), has = this.lines().some(l => l.year_end === prev);
    return CATS.map(k => ({ ...k, L: of(ye, k.id), now: sum(of(ye, k.id)), was: has ? sum(of(prev, k.id)) : null })).filter(k => k.L.length); });
  readonly annualSkip = computed(() => ['dwelling', 'signed', ...(this.setup()['hrb'] === 'No' ? HRB : [])]);
  readonly aLeft = computed(() => missing(ANNUAL, { ...this.annual(), dwelling: 'x' })); readonly sLeft = computed(() => missing(STATEMENT_ASK, this.stmt())); readonly dLeft = computed(() => missing(ADMIN, this.admin()));
  readonly items = signal<FutureItem[]>([]); readonly rev = signal<FutureNotice | null>(null); why = ''; extra = ''; issued = today();
  /** Approved service charge invoices a year or more old: the ones that could run past 18 months. */
  readonly old = computed(() => this.invoices().filter(v => ['Approved', 'Paid'].includes(v.status) && v.fund !== 'RF' && v.date < addDays(today(), -365)).sort((a, z) => a.date.localeCompare(z.date)).slice(0, 40));
  private off = this.api.onChange(t => { if (['building_forms', 'future_notices', 'all'].includes(t)) this.load(); }); private lastB = '';
  constructor() { effect(() => { this.b().id; this.load(); }); }
  ngOnDestroy() { this.off(); }
  up(o: Vals, k: string, v: any) { return { ...o, [k]: v }; } rm<T>(L: T[], i: number) { return L.filter((_, j) => j !== i); }
  async load() {
    const id = this.b().id, [f, n, c] = await Promise.all([this.api.forms(id).catch(() => []), this.api.futureNotices(id).catch(() => []), this.api.list<ComplianceItem>('compliance', id).catch(() => [])]);
    this.forms.set(f); this.notices.set(n); this.comp.set(c); if (this.lastB !== id) { this.lastB = id; const past = this.years().find(y => y < today()) ?? this.years()[0] ?? this.ye; this.aYe.set(past); this.sYe.set(past); this.fill(); this.reset(); }
  }
  /** What the platform already knows goes in first; what staff saved wins. */
  fill() {
    const b = this.b(), F = this.forms(), at = this.comp(), asb = at.find(x => /asbestos/i.test(x.item)), fra = at.find(x => /fire risk/i.test(x.item)), lord = b.landlord_name ?? '', place = [b.name, b.address].filter(Boolean).join(', '), per = (y: string) => `From ${fmtDate(yearStartOf(y))} to ${fmtDate(y)}`, na = this.setup()['hrb'] === 'No' ? Object.fromEntries(HRB.map(k => [k, 'N/A'])) : {};
    const contacts: any[] = Array.from({ length: 13 }, () => ({})); contacts[4] = { name: AGENT.name, addr: AGENT.addr, email: AGENT.email, tel: AGENT.tel };
    this.cats.set({ ...Object.fromEntries(this.heads().map(h => [h.n, h.g])), ...formOf(F, 'categories') }); this.notes.set({ ...formOf(F, 'budget', this.ye) });
    this.annual.set({ landlord: lord, building: place, period: this.aYe() ? per(this.aYe()) : '', cap: 'Managing agent acting for landlord', dCap: 'Managing agent acting for landlord', contact: `${AGENT.name}, ${AGENT.addr}, ${AGENT.email}, ${AGENT.tel}`, contacts, asbestos: asb?.last_done ? fmtDate(asb.last_done) : '', fra: (b.facts?.fra || fra?.last_done) ? fmtDate((b.facts?.fra || fra?.last_done)!) : '', fraNext: fra?.due ? fmtDate(fra.due) : '', cm: 'Yes', cmBank: this.bank()?.bank ?? '', ...na, ...formOf(F, 'annual', this.aYe()), ...na });
    this.stmt.set({ aFor: AGENT.name, ...formOf(F, 'statement', this.sYe()) }); this.admin.set({ landlord: lord, building: place, ...formOf(F, 'admin') });
  }
  async save(k: BuildingForm['kind'], key: string, d: Vals) { if (await this.ui.run(() => this.api.saveForm(this.b().id, k, key, d).then(() => true), 'Saved')) this.forms.set(await this.api.forms(this.b().id)); }
  async saveSetup(k: string, x: string) { await this.save('setup', '', { ...this.setup(), [k]: x }); this.fill(); }
  async copy() {
    const all = (await this.api.buildings()).filter(x => x.id !== this.b().id), S = await this.api.setupStatus().catch(() => null), need = all.filter(x => !S?.buildings.find(y => y.id === x.id)?.steps['forms']);
    if (!need.length) { this.ui.say('Every other building already has its own set up.'); return; } const f = this.forms(), has = [formOf(f, 'setup')['type'] ? 'landlord type' : '', f.some(x => x.kind === 'categories') ? 'budget categories' : '', f.some(x => x.kind === 'admin') ? 'administration charges' : ''].filter(Boolean);
    if (!has.length) { this.ui.say('Save the set up of this building first.', true); return; }
    if (!await this.ui.sure(`Copy to ${need.length} building${need.length === 1 ? '' : 's'}?`, [['What', has.join(', ')], ['From', this.b().name], ['To', need.map(x => x.name).join(', ')], ['Kept', 'Anything a building already has']], 'Yes, copy it')) return;
    this.busy.set(true); const n = await this.ui.run(() => this.api.setupCopy(this.b().id, need.map(x => x.id))); this.busy.set(false); if (n != null) this.ui.say(`Copied to ${n} building${n === 1 ? '' : 's'}`);
  }
  saveCats() { return this.save('categories', '', this.cats()); } saveNotes() { return this.save('budget', this.ye, this.notes()); }
  private async make(fn: () => Promise<void>) { this.busy.set(true); try { await this.ui.run(() => fn().then(() => true)); } finally { this.busy.set(false); } }

  /* future demand notices */
  blank(): FutureItem { return { item: '', cost: undefined, incurred: '', schedule_id: this.schedules()[0]?.id ?? null, expected: '' }; }
  reset() { this.rev.set(null); this.items.set([this.blank()]); this.why = ''; this.extra = ''; }
  item(i: number, k: string, x: any) { this.items.update(L => L.map((y, j) => j === i ? { ...y, [k]: x } : y)); }
  late(x: FutureItem) { return !!x.incurred && x.incurred < addDays(this.issued || today(), -548); }
  fromInv(id: string) { const v = this.invoices().find(x => x.id === id); if (!v) return; const n: FutureItem = { ...this.blank(), item: `${v.description || v.heading}, ${v.supplier}`.slice(0, 200), cost: +v.amount, incurred: v.date, schedule_id: this.schedules().find(s => s.name === v.splits?.[0]?.schedule)?.id ?? this.schedules()[0]?.id ?? null }; const L = this.items(); this.items.set(L.length === 1 && !L[0].item ? [n] : [...L, n]); }
  now(n: FutureNotice, i: number) { return this.notices().filter(x => x.original_id === n.id && x.status === 'Given').sort((a, z) => z.given_at.localeCompare(a.given_at)).flatMap(x => x.items).find(x => x.n === i)?.expected ?? n.items[i].expected; }
  soon(n: FutureNotice, i: number) { return this.now(n, i) <= addDays(today(), 90); } count(n: FutureNotice) { return Object.keys(n.shares).length; } refOf(id: string) { return this.notices().find(x => x.id === id)?.ref ?? ''; }
  revised(n: FutureNotice) { return this.notices().some(x => x.original_id === n.id && x.status === 'Given'); }
  revise(n: FutureNotice) { this.rev.set(n); this.items.set(n.items.map((x, i) => ({ item: x.item, n: i, was: this.now(n, i), expected: '' }))); this.why = ''; this.extra = ''; }
  private send() { return this.rev() ? this.items().filter(x => x.expected) : this.items().map(x => ({ ...x, cost: +(x.cost ?? 0) })); }
  private ok() {
    const L = this.send(); if (!this.b().landlord_name || !this.b().landlord_address) { this.ui.say("Add the landlord's name and address in Demands first.", true); return false; }
    if (!L.length) { this.ui.say('Enter at least one new date.', true); return false; } if (!this.rev() && L.some(x => !x.item.trim() || !(x.cost! > 0) || !x.incurred || !x.expected)) { this.ui.say('Fill in every box for each cost.', true); return false; }
    if (L.some(x => x.expected <= (x.was ?? this.issued))) { this.ui.say(this.rev() ? 'The new date must be later than the date it replaces.' : 'The date it will be demanded by must be after the notice.', true); return false; } if (!this.why.trim()) { this.ui.say('Give the reason. The form requires it.', true); return false; } return true;
  }
  futurePreview() {
    if (!this.ok()) return; return this.make(async () => { const r = this.rev(), L = this.send(), sh = r ? r.shares : await this.api.futureShares(this.b().id, L), n = { id: '', building_id: this.b().id, ref: 'PREVIEW', original_id: r?.id ?? null, issued_on: this.issued, items: L, shares: sh, reason: this.why.trim(), extra: this.extra.trim() || null } as unknown as FutureNotice, J = futureJobs(this.b(), this.units(), n, r).slice(0, 1);
      if (!J.length) throw new Error('No home pays towards these costs.'); await formsPdf(`Preview_future_demand_notice_${fileSafe(this.b().name)}`, J, 'PREVIEW', this.session.label()); });
  }
  async give() {
    if (!this.ok()) return; const r = this.rev(), L = this.send(), sh = r ? r.shares : await this.api.futureShares(this.b().id, L), n = Object.keys(sh).length;
    if (!await this.ui.sure(r ? `Give the revised notice for ${r.ref}?` : 'Give this future demand notice?', [['Homes', String(n)], ...L.map(x => [x.item, `${x.cost ? gbp(x.cost) + ', ' : ''}demand by ${fmtDate(x.expected)}`] as [string, string]), ['Date of issue', fmtDate(this.issued)], ['Then', 'Each home gets its own notice as a PDF. Post them, or deliver them as the lease says. If you demand a cost after its date, it cannot be recovered.']], 'Yes, give it')) return;
    this.busy.set(true); const ref = await this.ui.run(() => this.api.futureGive(this.b().id, L, this.why.trim(), this.extra.trim(), this.issued, r?.id ?? null)); this.busy.set(false);
    if (ref) { this.ui.say(`${ref} recorded. Download the PDFs and post them.`); this.reset(); await this.load(); const x = this.notices().find(y => y.ref === ref); if (x) this.futurePdf(x); }
  }
  futurePdf(n: FutureNotice) { return this.make(async () => { const J = futureJobs(this.b(), this.units(), n, n.original_id ? this.notices().find(x => x.id === n.original_id) ?? null : null); await this.batch(`Future_demand_notices_${n.ref}_${fileSafe(this.b().name)}`, J, n.status === 'Void' ? 'VOID' : null, 300); }); }
  async void_(n: FutureNotice) { const w = await this.ui.ask(`${n.ref} was never sent?`, 'Only for a notice recorded by mistake. If it reached anyone, it stands. It stays on record as void.', { placeholder: 'What happened' }, 'Mark void'); if (w === null) return; if (await this.ui.run(() => this.api.futureVoid(n.id, w).then(() => true), `${n.ref} marked void`)) this.load(); }
  private async batch(file: string, J: any[], mark: string | null, size: number) { for (let i = 0; i < J.length; i += size) await formsPdf(J.length > size ? `${file}_part_${i / size + 1}` : file, J.slice(i, i + size), mark, this.session.label()); }

  /* demand, annual report, statement of account, administration charges */
  demandPreview() { return this.make(async () => {
    const b = this.b(), c = await demandCtx(this.api, b), list = c.demands.filter(d => d.kind === 'Service charge' && d.status === 'Issued'), u = this.homes().find(x => list.some(d => d.unit_id === x.id)) ?? this.homes()[0]; if (!u) throw new Error('This building has no homes yet.');
    let d = list.find(x => x.unit_id === u.id && initialFor(x, c.demands, b) === this.ye); if (!d) { const r = (await this.api.demandPreview(b.id, this.ye, 1)).find(x => x.unit_id === u.id); d = { id: 'preview', building_id: b.id, unit_id: u.id, ref: 'PREVIEW', kind: 'Service charge', year_end: this.ye, period: 'Q1', issue_date: yearStartOf(this.ye), due_date: yearStartOf(this.ye), lines: r?.lines ?? [], amount: r?.amount ?? 0, status: 'Issued' } as unknown as Demand; }
    c.forms = [...c.forms.filter(f => !['categories', 'budget'].includes(f.kind)), { building_id: b.id, kind: 'categories', key: '', data: this.cats(), updated_by: null, updated_at: '' }, { building_id: b.id, kind: 'budget', key: this.ye, data: this.notes(), updated_by: null, updated_at: '' }];
    await formsPdf(`Preview_demand_${fileSafe(b.name)}`, [demandJob({ d, b, u, bank: this.bank(), ref: payRef(b, u), summary: null }, c)], 'PREVIEW', this.session.label()); }); }
  annualPdf(one: boolean) { return this.make(async () => { const J = annualJobs(this.b(), one ? this.homes().slice(0, 1) : this.homes(), this.annual()); await this.batch(`Annual_report_${fileSafe(this.b().name)}_${this.aYe()}`, J, this.aYe() < STARTS.annual ? 'PREVIEW' : this.aLeft().length ? 'DRAFT' : null, 100); }); }
  adminPdf() { return this.make(() => formsPdf(`Administration_charge_schedule_${fileSafe(this.b().name)}`, [adminJob(this.admin())], this.dLeft().length ? 'DRAFT' : null, this.session.label())); }
  statementPdf() { return this.make(async () => {
    const b = this.b(), ye = this.sYe(), prev = addDays(yearStartOf(ye), -1), of = (y: string) => this.lines().filter(l => l.year_end === y);
    const [T, P, D, A, chk, rec] = await Promise.all([this.api.ledgerTrial(b.id, yearStartOf(ye), ye), this.api.ledgerTrial(b.id, yearStartOf(prev), prev).catch(() => []), this.api.demands(b.id).catch(() => []), this.api.adjustments(b.id).catch(() => []), this.api.yearEndCheck(b.id, ye).catch(() => null), this.api.yearEndAccounts(b.id).catch(() => [])]);
    const j = statementJob({ b, ye, lines: of(ye), prev: of(prev), schedules: this.schedules(), T, P, demands: D, adjustments: A, invoices: this.invoices(), bank: this.bank(), cats: this.cats(), v: this.stmt() });
    await formsPdf(`Statement_of_account_${fileSafe(b.name)}_${ye}`, [j], ye < STARTS.accounts ? 'PREVIEW' : this.sLeft().length || chk?.problems.length || !rec.some(r => r.year_end === ye) ? 'DRAFT' : null, this.session.label()); }); }
}
