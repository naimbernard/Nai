import { CO } from '../../shared/company';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonSelect, IonSelectOption } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Apportionment, Building, BudgetLine, Frequency, FREQUENCIES, MONTHS, Schedule, Unit, yearEndOf, yearStartOf, yeMonth } from '../../core/models';
import { Session } from '../../core/session';
import { ImpResult, readBudget, scheduleTotals } from '../../shared/budget-import';
import { styledExcel } from '../../shared/excel';
import { fmtDate, today } from '../../shared/format';
import { carryOn } from '../../shared/budget-keep';
import { fileSafe } from '../../shared/pdf';
import { Ui } from '../../shared/ui';

const m0 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(n);
const pc = (n: number) => (Math.round(n * 10000) / 10000).toLocaleString('en-GB', { maximumFractionDigits: 4 }) + '%';

/** V14.4: the building's service charge schedules, how each is shared between the flats, and the budget upload. */
@Component({
  selector: 'app-schedules',
  imports: [FormsModule, IonButton, IonCheckbox, IonSelect, IonSelectOption],
  template: `
  <div class="card-pad">
    <div class="row-head" data-spot="schedules"><h2>Schedules and apportionments</h2>
      <div class="actions" style="margin:0"><ion-button class="vw" size="small" fill="outline" (click)="template()">Download budget template</ion-button><ion-button size="small" (click)="pick.click()" [disabled]="busy()">Upload budget</ion-button></div></div>
    <input #pick type="file" accept=".xlsx" hidden (change)="read($any($event.target))" />
    <div class="ye">
      <span>Service charge year: <b>{{ fmtDate(yearStart()) }} to {{ fmtDate(yearEnd()) }}</b>, set by the lease.</span>
      @if (!yeEdit()) { <ion-button size="small" fill="outline" (click)="yeEdit.set(true); newMonth = month()">Change year end</ion-button> }
      @else {
        <ion-select fill="outline" label="Year ends on the last day of" labelPlacement="stacked" interface="popover" [(ngModel)]="newMonth">@for (m of months; track $index) { <ion-select-option [value]="$index + 1">{{ m }}</ion-select-option> }</ion-select>
        <ion-button size="small" (click)="saveYe()" [disabled]="busy()">Save</ion-button><ion-button size="small" fill="clear" (click)="yeEdit.set(false)">Cancel</ion-button>
      }
    </div>
    <p class="muted small">Each schedule has its own budget headings and reserve fund. Every flat pays its percentage of each schedule it belongs to. Upload the budget as the platform template, or as your development budget with the schedules across the top (like Battersea Reach) or one under another, with the apportionment matrix in the same workbook. Nothing is saved until you check it.</p>
    @if (rows().length) {
      <div class="scroll"><table>
        <thead><tr><th>Schedule</th><th class="n">Budget</th><th class="n">Reserve</th><th class="n">Spent</th><th class="n">Flats</th><th class="n">Shared out</th></tr></thead>
        <tbody>@for (r of rows(); track r.id) {
          <tr><td><b>{{ r.no }}</b> · {{ r.name }}</td><td class="n">{{ m0(r.budget) }}</td><td class="n">{{ r.reserve ? m0(r.reserve) : '' }}</td><td class="n">{{ m0(r.actual) }}</td><td class="n">{{ r.flats }}</td>
            <td class="n"><span [class]="r.flats ? (ok(r.pct) ? 'pill success' : 'pill warning') : 'pill'">{{ r.flats ? pc(r.pct) : 'No flats' }}</span></td></tr>
        }</tbody>
        <tfoot><tr><td>{{ rows().length }} schedules</td><td class="n">{{ m0(sum('budget')) }}</td><td class="n">{{ m0(sum('reserve')) }}</td><td class="n">{{ m0(sum('actual')) }}</td><td></td><td></td></tr></tfoot>
      </table></div>
      @if (short().length) { <p class="small warn">{{ short().length }} schedule{{ short().length === 1 ? ' does' : 's do' }} not share out exactly 100%: {{ shortText() }}. That is right when part is paid by someone else (a developer or commercial owner). Otherwise check the matrix.</p> }
      @if (noShare().length) { <p class="small warn">{{ noShare().length }} flat{{ noShare().length === 1 ? ' has' : 's have' }} no schedule share: {{ noShareText() }}.</p> }
    } @else { <p class="small">No schedules yet. Download the template, fill in the schedules, headings and each flat's percentages, and upload it.</p> }

    @if (chk(); as c) {
      <div class="check">
        <h3>Check the upload: {{ c.file }}</h3>
        <p class="small">{{ c.r.layout }}@if (c.r.yearLabel) { · {{ c.r.yearLabel }} }</p>
        <div class="freq"><ion-select fill="outline" label="Which service charge year is this budget for?" labelPlacement="stacked" interface="popover" [(ngModel)]="target">
          <ion-select-option value="this">This year, ending {{ fmtDate(targetYe('this', c.r.yearLabel)) }}</ion-select-option><ion-select-option value="next">Next year, ending {{ fmtDate(targetYe('next', c.r.yearLabel)) }}</ion-select-option></ion-select></div>
        @if (fileMonth(c.r.yearLabel); as fm) { @if (fm !== month()) {
          <label class="opt"><ion-checkbox [(ngModel)]="useFileYear" /><span>The file's year ends in <b>{{ months[fm - 1] }}</b>, but this building's year ends in <b>{{ months[month() - 1] }}</b>. Change this building's year end to {{ months[fm - 1] }} first, so the budget goes into the right year. Earlier years move with it.</span></label>
        } }
        <div class="tiles">
          <div class="tile"><span>Schedules</span><b>{{ c.r.sched.length }}</b></div>
          <div class="tile"><span>Budget lines</span><b>{{ c.r.lines.length }}</b></div>
          <div class="tile"><span>Total budget</span><b>{{ m0(c.total) }}</b></div>
          <div class="tile"><span>Flat shares</span><b>{{ c.apps.length }}</b></div>
        </div>
        @if (c.newUnits.length) {
          <label class="opt"><ion-checkbox [(ngModel)]="addUnits" />
            <span>Add the <b>{{ c.newUnits.length }}</b> flats in the matrix that are not on the platform yet, with their unit codes (for example {{ c.newUnits.slice(0, 3).map(u => u.unit_code + ' ' + u.unit).join(', ') }}). Without this, their shares are left out.</span></label>
        }
        <div class="freq"><ion-select fill="outline" label="How often the shares are charged" labelPlacement="stacked" interface="popover" [(ngModel)]="freq">@for (f of freqs; track f) { <ion-select-option [value]="f">{{ f }}</ion-select-option> }</ion-select>
          <span class="small muted">For every flat. Change any one flat afterwards with Edit unit lease schedules.</span></div>
        @if (c.kept) { <p class="small">The file has no apportionment matrix, so each flat keeps the shares it has now for schedules with the same number.</p> }
        @if (left().length) {
          <div class="keep"><b>{{ left().length === 1 ? 'One heading has' : left().length + ' headings have' }} spend but {{ left().length === 1 ? 'is' : 'are' }} not in this file</b>
            <p class="small">No spend is lost. Each one stays as its own line with no budget, unless you say it is now called something else. Then the new budget joins it, under the name its invoices already use.</p>
            @for (o of left(); track o.no + '|' + o.heading) {
              <div class="kr"><div><b>{{ o.heading }}</b><span class="small muted">{{ o.no ? 'Schedule ' + o.no + ' · ' : '' }}{{ m2(o.actual) }} spent</span></div>
                <ion-select fill="outline" label="What to do" labelPlacement="stacked" interface="popover" [interfaceOptions]="{ cssClass: 'wide-pop' }" [value]="same()[o.no + '|' + o.heading] ?? ''" (ionChange)="setSame(o, $event.detail.value)"><ion-select-option value="">Keep as its own line</ion-select-option>@for (n of fresh(o); track n) { <ion-select-option [value]="n">Same as: {{ n }}</ion-select-option> }</ion-select></div>
            }</div>
        }
        @for (w of c.r.warnings; track $index) { <p class="small warn">{{ w }}</p> }
        <div class="scroll"><table>
          <thead><tr><th>Schedule</th><th class="n">Lines</th><th class="n">Budget</th><th class="n">Reserve</th><th class="n">Flats</th><th class="n">Shared out</th></tr></thead>
          <tbody>@for (s of c.totals; track s.no) {
            <tr><td><b>{{ s.no }}</b> · {{ s.name }}</td><td class="n">{{ s.lines }}</td><td class="n">{{ m0(s.budget) }}</td><td class="n">{{ s.reserve ? m0(s.reserve) : '' }}</td><td class="n">{{ s.flats }}</td>
              <td class="n"><span [class]="s.flats ? (ok(s.pct) ? 'pill success' : 'pill warning') : 'pill'">{{ s.flats ? pc(s.pct) : 'None' }}</span></td></tr>
          }</tbody>
        </table></div>
        @if (c.mapped.length) {
          <details><summary class="small">How the matrix columns were matched to schedules ({{ c.mapped.length }})</summary>
            <p class="small">@for (m of c.mapped; track m.column) { <span class="map" [class.bad]="m.no == null">{{ m.column }} → {{ m.no != null ? 'Schedule ' + m.no + ' ' + m.name : 'not used' }}</span> }</p></details>
        }
        <div class="actions"><ion-button (click)="save()" [disabled]="busy()">Save budget and shares</ion-button><ion-button fill="clear" (click)="chk.set(null)">Cancel</ion-button></div>
      </div>
    }
  </div>`,
  styles: [`
    .row-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .scroll { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 13.5px; font-variant-numeric: tabular-nums; }
    th { text-align: left; font-size: 12px; color: var(--muted); padding: 6px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; } td { padding: 7px 8px; border-bottom: 1px solid var(--line); }
    .n { text-align: right; white-space: nowrap; } tfoot td { font-weight: 700; border-bottom: 0; }
    .keep { background: var(--warn-bg); border-radius: 10px; padding: 10px 12px; margin: 10px 0; } .keep p { margin: 4px 0; } .kr { display: flex; justify-content: space-between; align-items: center; gap: 8px 14px; flex-wrap: wrap; border-top: 1px solid var(--line); padding: 10px 0; } .kr > div { flex: 1 1 180px; } .kr span { display: block; } .kr ion-select { flex: 1 1 230px; max-width: 360px; }
    .warn { background: var(--warn-bg); color: var(--warn); border-radius: 9px; padding: 8px 12px; }
    .check { border: 2px solid var(--brand); border-radius: 12px; padding: 12px; margin-top: 14px; } .check h3 { margin: 0 0 4px; font: 700 15px var(--display); }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin: 10px 0; } .tile { background: var(--accent-soft); border-radius: 10px; padding: 8px 10px; } .tile span { display: block; font-size: 12px; color: var(--muted); } .tile b { font-size: 17px; }
    .ye { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; background: var(--accent-soft); border-radius: 10px; padding: 8px 12px; margin: 8px 0; font-size: 13.5px; } .ye ion-select { max-width: 240px; }
    .freq { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin: 8px 0; } .freq ion-select { max-width: 280px; }
    .opt { display: flex; gap: 10px; align-items: flex-start; font-size: 13.5px; margin: 8px 0; } .map { display: inline-block; margin: 2px 10px 2px 0; } .map.bad { color: var(--crit); }
  `],
})
export class SchedulesComponent {
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly b = input.required<Building>(); readonly units = input<Unit[]>([]); readonly lines = input<BudgetLine[]>([]);
  readonly schedules = input<Schedule[]>([]); readonly shares = input<Apportionment[]>([]); readonly yearEnd = input.required<string>();
  readonly changed = output<void>();
  readonly m0 = m0; readonly pc = pc; readonly fmtDate = fmtDate; readonly busy = signal(false); addUnits = true; freq: Frequency = 'Quarterly'; readonly freqs = FREQUENCIES;
  readonly chk = signal<{ file: string; r: ImpResult; total: number; apps: { unit_code: string; no: number; pct: number }[]; newUnits: ImpResult['units']; totals: ReturnType<typeof scheduleTotals>; kept: boolean; mapped: ImpResult['mapping'] } | null>(null);
  readonly m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
  /** V23.12: headings of that year with spend that the file does not have, and what the person says each one is now called. */
  readonly same = signal<Record<string, string>>({});
  private old(label: string | null) { const ye = this.targetYe(this.target, label); return this.lines().filter(l => l.year_end === ye).map(l => ({ no: this.schedules().find(s => s.id === l.schedule_id)?.no ?? 0, heading: l.heading, actual: +l.actual, brought: +((l as any).brought ?? 0) })); }
  left() { const c = this.chk(); return c ? carryOn(this.old(c.r.yearLabel), c.r.lines).left.filter(o => o.actual || o.brought) : []; }
  /** The new headings of the same schedule that do not carry on from anything yet. */
  fresh(o: { no: number; heading: string }) { const c = this.chk(); if (!c) return []; const go = carryOn(this.old(c.r.yearLabel), c.r.lines), taken = new Set(Object.entries(this.same()).filter(([k]) => k !== o.no + '|' + o.heading).map(([, v]) => v));
    return [...new Set(c.r.lines.filter((l, i) => !go.lines[i].old && (!o.no || +l.no === o.no) && !l.reserve && !taken.has(l.heading)).map(l => l.heading))]; }
  setSame(o: { no: number; heading: string }, v: string) { this.same.update(s => ({ ...s, [o.no + '|' + o.heading]: v || '' })); }
  /** The lines to save: a heading said to be the same as an old one goes in under the old name, so its invoices and ledger stay with it. */
  private named() { const c = this.chk()!; return c.r.lines.map(l => { const k = this.left().find(o => this.same()[o.no + '|' + o.heading] === l.heading && (!o.no || o.no === +l.no)); return k ? { ...l, heading: k.heading } : l; }); }
  ok(p: number) { return Math.abs(p - 100) < 0.01; }
  readonly months = MONTHS; readonly yeEdit = signal(false); newMonth = 3; useFileYear = true; target: 'this' | 'next' = 'this';
  /** The year end the upload goes into: this or next year, on the file's year end when the building's is being changed to it. */
  targetYe(t: 'this' | 'next', label: string | null) {
    const fm = this.fileMonth(label), m = this.useFileYear && fm ? fm : this.month(), ye = yearEndOf(today(), m);
    return t === 'next' ? yearEndOf(`${+ye.slice(0, 4) + 1}${ye.slice(4, 7)}-01`, m) : ye;
  }
  readonly month = computed(() => yeMonth(this.b()));
  readonly yearStart = computed(() => yearStartOf(this.yearEnd()));
  /** The month the file's budget year ends in, from its title ("…to 31st December 2027"). */
  fileMonth(label: string | null) { if (!label) return 0; const t = label.toLowerCase(); let best = 0, at = -1; MONTHS.forEach((m, i) => { const k = t.lastIndexOf(m.toLowerCase()); if (k > at) { at = k; best = i + 1; } }); return best; }
  async saveYe() {
    const m = +this.newMonth; if (m === this.month()) { this.yeEdit.set(false); return; }
    const end = (mm: number) => `${new Date(Date.UTC(2000, mm, 0)).getUTCDate()} ${MONTHS[mm - 1]}`;
    if (!await this.ui.sure('Change the service charge year end?', [['Building', this.b().name], ['Year end', `${end(this.month())} → ${end(m)}`],
      ['What happens', 'The current budget becomes the year ending on the new date, and each earlier year moves with it. Spend, statements, quarters and the leaseholder breakdown all follow the new year. Kept in the history.']], 'Yes, change it')) return;
    this.busy.set(true);
    try { const r = await this.ui.run(() => this.api.setYearEnd(this.b().id, m), 'Year end changed'); if (r) { this.yeEdit.set(false); this.changed.emit(); } } finally { this.busy.set(false); }
  }
  readonly rows = computed(() => this.schedules().map(s => {
    const L = this.lines().filter(l => l.schedule_id === s.id && l.year_end === this.yearEnd()), A = this.shares().filter(a => a.schedule_id === s.id);
    return { ...s, budget: L.reduce((n, l) => n + +l.budget, 0), reserve: L.filter(l => l.reserve).reduce((n, l) => n + +l.budget, 0), actual: L.reduce((n, l) => n + +l.actual, 0), flats: A.length, pct: A.reduce((n, a) => n + +a.pct, 0) };
  }));
  sum(k: 'budget' | 'reserve' | 'actual') { return this.rows().reduce((n, r) => n + r[k], 0); }
  readonly short = computed(() => this.rows().filter(r => r.flats && !this.ok(r.pct)));
  shortText() { return this.short().slice(0, 4).map(r => `schedule ${r.no} ${pc(r.pct)}`).join(', ') + (this.short().length > 4 ? '…' : ''); }
  readonly noShare = computed(() => { if (!this.schedules().length) return []; const has = new Set(this.shares().map(a => a.unit_id)); return this.units().filter(u => !has.has(u.id)); });
  noShareText() { return this.noShare().slice(0, 6).map(u => u.unit_code || u.unit).join(', ') + (this.noShare().length > 6 ? '…' : ''); }

  /** The platform template, filled in with what is set up now, so it can be edited and uploaded again. */
  template() {
    const S = this.schedules().length ? this.schedules() : [{ id: '', building_id: this.b().id, no: 1, name: 'Building' }];
    const L = this.lines().filter(l => l.year_end === this.yearEnd());
    const lines = S.flatMap(s => { const ls = L.filter(l => l.schedule_id === s.id || (!s.id && !l.schedule_id)); return (ls.length ? ls : [{ heading: '', code: '', grp: '', budget: 0, reserve: false } as any]).map(l => [s.no, s.name, l.grp ?? '', l.heading, l.code ?? '', +l.budget, l.reserve ? 'Yes' : 'No']); });
    const U = [...this.units()].sort((a, z) => (a.unit_code ?? '').localeCompare(z.unit_code ?? '', undefined, { numeric: true }));
    const share = (u: Unit, s: Schedule) => this.shares().find(a => a.unit_id === u.id && a.schedule_id === s.id)?.pct ?? '';
    return styledExcel(`Budget_and_apportionments_${fileSafe(this.b().name)}_${this.yearEnd()}`, this.session.label(), [
      { name: 'Budget', title: `${this.b().name}, budget for the year ending ${fmtDate(this.yearEnd())}`, head: ['Schedule no', 'Schedule name', 'Group', 'Heading', 'Expense code', 'Budget', 'Reserve'], money: [5], rows: lines },
      { name: 'Apportionments', title: `${this.b().name}, each flat's percentage of each schedule (each column should add up to 100)`, head: ['Unit code', 'Flat', 'Type', 'Sq ft', ...S.map(s => `S${s.no} ${s.name}`)],
        rows: U.map(u => [u.unit_code ?? '', u.unit, u.unit_type ?? '', u.area_sqft ?? '', ...S.map(s => share(u, s as Schedule))]) },
      { name: 'How to fill in', title: 'How to fill in this template', head: ['Step'], rows: [
        ['Budget: one row per heading in each schedule. Schedule no is 1, 2, 3… Put the reserve fund contribution as its own heading with Reserve = Yes.'],
        ['Apportionments: one row per flat, by its unit code. One column per schedule, headed S1, S2… Enter the flat\'s percentage (for example 2.5 for 2.5%). Leave it empty if the flat does not pay towards that schedule.'],
        ['Every unit code must be unique across ' + CO.short + '. Uploading replaces this year\'s budget and every flat\'s shares for this building. Spend already recorded is kept: keep each heading\'s name the same and it carries on. A heading you leave out stays with no budget if money was spent on it.']] }]);
  }

  async read(el: HTMLInputElement) {
    const f = el.files?.[0]; el.value = ''; if (!f) return;
    this.busy.set(true);
    try {
      const r = await readBudget(f);
      const known = new Map(this.units().map(u => [(u.unit_code ?? '').toUpperCase(), u]));
      let apps = r.apps, kept = false;
      if (!apps.length && this.shares().length) {
        // no matrix in the file: keep each flat's current share for schedules with the same number
        kept = true;
        apps = this.shares().flatMap(a => { const s = this.schedules().find(x => x.id === a.schedule_id), u = this.units().find(x => x.id === a.unit_id);
          return s && u?.unit_code && r.sched.some(x => x.no === s.no) ? [{ unit_code: u.unit_code, no: s.no, pct: +a.pct }] : []; });
      }
      const newUnits = r.units.filter(u => !known.has(u.unit_code.toUpperCase()));
      const totals = scheduleTotals({ sched: r.sched, lines: r.lines, apps });
      this.addUnits = true; this.useFileYear = true; this.same.set({});
      // a budget titled for a later year than this one goes into next year
      const yrs = (r.yearLabel ?? '').match(/20\d\d/g)?.map(Number) ?? [];
      this.target = yrs.length && Math.max(...yrs) > +this.targetYe('this', r.yearLabel).slice(0, 4) ? 'next' : 'this';
      this.chk.set({ file: f.name, r, total: r.lines.reduce((n, l) => n + l.budget, 0), apps, newUnits, totals, kept, mapped: r.mapping });
    } catch (e: any) { this.ui.say(e?.message ?? 'The file could not be read.', true); }
    finally { this.busy.set(false); }
  }

  async save() {
    const c = this.chk(); if (!c) return;
    const newCodes = new Set(c.newUnits.map(u => u.unit_code.toUpperCase()));
    const apps = this.addUnits ? c.apps : c.apps.filter(a => !newCodes.has(a.unit_code.toUpperCase()));
    const dropped = c.apps.length - apps.length, L = this.left(), stay = L.filter(o => !this.same()[o.no + '|' + o.heading]), lines = this.named();
    if (!await this.ui.sure('Save this budget and the flat shares?', [['Building', this.b().name], ['Year ending', (() => { const fm = this.fileMonth(c.r.yearLabel), y = fmtDate(this.targetYe(this.target, c.r.yearLabel)); return this.useFileYear && fm && fm !== this.month() ? `${y} (building's year end changed to ${MONTHS[fm - 1]})` : y; })()], ['Schedules', String(c.r.sched.length)], ['Budget lines', `${c.r.lines.length}, ${m0(c.total)} in total`],
      ['Flat shares', `${apps.length}${dropped ? `, ${dropped} left out for flats not added` : ''}, charged ${this.freq.toLowerCase()}`], ...(this.addUnits && c.newUnits.length ? [['Flats added', String(c.newUnits.length)] as [string, string]] : []),
      ...(L.length ? [['Spend not in the file', [stay.length ? `${stay.length} kept with no budget` : '', L.length - stay.length ? `${L.length - stay.length} joined to a new heading` : ''].filter(Boolean).join(', ')] as [string, string]] : []),
      ['What happens', 'That year\'s budget and every flat\'s shares for this building are replaced. Spend already recorded is kept. Leaseholders see their new breakdown straight away.']], 'Yes, save it')) return;
    const fm = this.fileMonth(c.r.yearLabel), moveYear = this.useFileYear && fm > 0 && fm !== this.month();
    this.busy.set(true);
    try {
      const ye = this.targetYe(this.target, c.r.yearLabel);
      if (moveYear) { const r = await this.ui.run(() => this.api.setYearEnd(this.b().id, fm)); if (!r) return; }
      const res = await this.ui.run(() => this.api.importBudget(this.b().id, ye, c.r.sched, lines, apps, this.addUnits ? c.newUnits : [], this.freq), 'Budget saved');
      if (res?.kept?.length) this.ui.say(`Budget saved. Kept with no budget, because money was spent or is on order: ${res.kept.map(k => k.heading).join(', ')}.`);
      if (res) { this.chk.set(null); this.changed.emit(); }
    } finally { this.busy.set(false); }
  }
}
