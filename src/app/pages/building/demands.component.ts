import { CO } from '../../shared/company';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { BankAccount, Building, Demand, DemandRow, DemandSettings, GroundRentRow, quarterStart, Unit, yearEndOf, yeMonth } from '../../core/models';
import { Session } from '../../core/session';
import { payRef } from '../../shared/bank';
import { fmtDate, today } from '../../shared/format';
import { fileSafe } from '../../shared/pdf';
import { demandFiles, officialDemand } from '../../shared/official-pdf';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** V15: issuing service charge demands. V16: ground rent notices (s166). Staff preview a quarter, issue it to every flat in one step (posted to each balance),
 * download the demands as PDF, email them, and cancel a wrong one with a reason. */
@Component({
  selector: 'app-demands',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Demands</h2></div>
    <div class="ll" data-spot="landlord">
      @if (!llEdit()) {
        @if (b().landlord_name && b().landlord_address) {
          <p class="small"><b>Landlord:</b> {{ b().landlord_name }}, {{ b().landlord_address }}<br><b>Notices to:</b> {{ b().notices_address || b().landlord_address }}</p>
        } @else { <p class="small warn">Add the landlord's name and address. The law requires them on every demand (Landlord and Tenant Act 1987, sections 47 and 48).</p> }
        @if (canEdit()) { <ion-button size="small" fill="outline" (click)="openLl()">{{ b().landlord_name ? 'Edit landlord details' : 'Add landlord details' }}</ion-button> }
      } @else {
        <div class="grid2">
          <ion-input fill="outline" label="Landlord's name" labelPlacement="stacked" [(ngModel)]="ll.name" maxlength="160" />
          <ion-input fill="outline" label="Landlord's address" labelPlacement="stacked" [(ngModel)]="ll.address" maxlength="300" />
          <ion-input fill="outline" label="Address for notices (if different)" labelPlacement="stacked" [(ngModel)]="ll.notices" maxlength="300" />
        </div>
        <div class="actions"><ion-button size="small" (click)="saveLl()" [disabled]="busy()">Save</ion-button><ion-button size="small" fill="clear" (click)="llEdit.set(false)">Cancel</ion-button></div>
      }
      @if (settings(); as st) {
        @if (st.summary) { <p class="small muted">Summary of tenants' rights and obligations: entered{{ st.by ? ' by ' + st.by : '' }}{{ st.at ? ' on ' + fmtDate(st.at) : '' }}. It goes with every residential demand.</p> }
        @else { <p class="small warn">The Summary of tenants' rights and obligations has not been entered. Without it a residential demand can be withheld. The CEO, a senior manager or a master admin enters it once in Settings.</p> }
      }
    </div>

    @if (canEdit()) {
      <h3>New demands</h3>
      <div class="run">
        <ion-select fill="outline" label="Quarter" labelPlacement="stacked" interface="popover" [(ngModel)]="q" (ionChange)="setDue(); preview.set(null)">
          @for (n of [1, 2, 3, 4]; track n) { <ion-select-option [value]="n">Quarter {{ n }}, from {{ fmtDate(qs(n)) }}</ion-select-option> }
        </ion-select>
        <ion-input fill="outline" type="date" label="Date of demand" labelPlacement="stacked" [(ngModel)]="issued" (ionChange)="preview.set(null)" />
        <ion-input fill="outline" type="date" label="Payment due" labelPlacement="stacked" [(ngModel)]="due" (ionChange)="preview.set(null)" />
        <ion-button class="vw" (click)="load()" [disabled]="busy()">Preview</ion-button>
      </div>
      <p class="small muted">Year to {{ fmtDate(yearEnd()) }}. Each flat is demanded its share of each schedule for the quarter, as its lease schedules say.</p>
      @if (preview(); as P) {
        @if (P.length) {
          <div class="tiles">
            <div class="tile"><span>Flats to demand</span><b>{{ todo().length }}</b></div>
            <div class="tile"><span>Total</span><b>{{ gbp(todoTotal()) }}</b></div>
            <div class="tile"><span>Already issued</span><b>{{ P.length - todo().length }}</b></div>
          </div>
          <div class="scroll"><table>
            <thead><tr><th>Flat</th><th>Unit code</th><th>Leaseholder</th><th>Schedules</th><th class="n">Amount</th><th></th></tr></thead>
            <tbody>@for (r of P.slice(0, show()); track r.unit_id) {
              <tr [class.done]="r.done"><td>{{ r.unit }}</td><td>{{ r.unit_code }}</td><td>{{ r.leaseholder }}</td><td class="small">{{ lineText(r) }}</td><td class="n">{{ gbp(r.amount) }}</td><td>{{ r.done ? 'Issued' : (r.use === 'Commercial' ? 'Commercial' : '') }}</td></tr>
            }</tbody>
          </table></div>
          @if (P.length > show()) { <ion-button class="vw" size="small" fill="clear" (click)="show.set(show() + 200)">Show more ({{ P.length - show() }} left)</ion-button> }
          @if (todo().length) { <div class="actions"><ion-button (click)="issue()" [disabled]="busy()">Issue {{ todo().length }} demand{{ todo().length === 1 ? '' : 's' }}</ion-button></div> }
          @else { <p class="small">Every flat already has its demand for this quarter.</p> }
        } @else { <p class="small">No flat has a charge this quarter. Check the schedules and lease schedules above.</p> }
      }
    }


    @if (canEdit() && hasGr()) {
      <h3>Ground rent notices</h3>
      @if (!settings()?.gr_notes) { <p class="small warn">The notes for ground rent notices have not been entered. The notice must be in the prescribed form, so the CEO, a senior manager or a master admin pastes the notes once in Settings.</p> }
      <div class="run">
        <ion-input fill="outline" type="date" label="Period from" labelPlacement="stacked" [(ngModel)]="grFrom" (ionChange)="grTo = grEnd(); grRows.set(null)" />
        <ion-input fill="outline" type="date" label="Period to" labelPlacement="stacked" [(ngModel)]="grTo" (ionChange)="grRows.set(null)" />
        <ion-input fill="outline" type="date" label="Date of notice" labelPlacement="stacked" [(ngModel)]="grIssued" (ionChange)="grDue = addDays(grIssued, 30); grRows.set(null)" />
        <ion-input fill="outline" type="date" label="Date due" labelPlacement="stacked" [(ngModel)]="grDue" [min]="addDays(grIssued, 30)" [max]="addDays(grIssued, 60)" />
        <ion-button class="vw" (click)="grLoad()" [disabled]="busy()">Preview</ion-button>
      </div>
      <p class="small muted">The date due must be 30 to 60 days after the notice. Each flat with a ground rent in its lease is charged for the period: whole months as twelfths of the yearly rent. Ground rent is kept in its own fund in the ledger.</p>
      @if (grRows(); as G) {
        @if (G.length) {
          <div class="tiles">
            <div class="tile"><span>Notices to issue</span><b>{{ grTodo().length }}</b></div>
            <div class="tile"><span>Total</span><b>{{ gbp(grTotal()) }}</b></div>
            <div class="tile"><span>Already issued</span><b>{{ G.length - grTodo().length }}</b></div>
          </div>
          <div class="scroll"><table>
            <thead><tr><th>Flat</th><th>Unit code</th><th>Leaseholder</th><th class="n">Yearly rent</th><th class="n">This period</th><th></th></tr></thead>
            <tbody>@for (r of G.slice(0, show()); track r.unit_id) {
              <tr [class.done]="r.done"><td>{{ r.unit }}</td><td>{{ r.unit_code }}</td><td>{{ r.leaseholder }}</td><td class="n">{{ gbp(r.ground_rent) }}</td><td class="n">{{ gbp(r.amount) }}</td><td>{{ r.done ? 'Issued' : '' }}</td></tr>
            }</tbody>
          </table></div>
          @if (grTodo().length) { <div class="actions"><ion-button (click)="grIssue()" [disabled]="busy()">Issue {{ grTodo().length }} notice{{ grTodo().length === 1 ? '' : 's' }}</ion-button></div> }
          @else { <p class="small">Every flat already has its notice for this period.</p> }
        } @else { <p class="small">No flat here has a ground rent in its lease. Add it to the lease on the People tab.</p> }
      }
    }
    <h3>Issued</h3>
    @if (groups().length) {
      @for (g of groups(); track g.key) {
        <div class="grp">
          <div class="row-head"><b>{{ g.label }}</b>
            <div class="actions" style="margin:0">
              <ion-button class="vw" size="small" fill="outline" (click)="pdf(g.list)">PDF ({{ g.live.length }})</ion-button>
              @if (canEdit()) { <ion-button size="small" fill="outline" (click)="email(g.live)" [disabled]="busy()">Email to leaseholders</ion-button> }
            </div></div>
          <p class="small muted">{{ g.live.length }} issued, {{ gbp(g.total) }}@if (g.cancelled) { · {{ g.cancelled }} cancelled }@if (g.emailed) { · {{ g.emailed }} emailed }</p>
          <div class="scroll"><table>
            <thead><tr><th>Demand</th><th>Flat</th><th>Date</th><th>Due</th><th class="n">Amount</th><th>Status</th><th></th></tr></thead>
            <tbody>@for (d of g.list.slice(0, 50); track d.id) {
              <tr [class.cancelled]="d.status === 'Cancelled'"><td>{{ d.ref }}</td><td>{{ unitOf(d)?.unit }}</td><td>{{ fmtDate(d.issue_date) }}</td><td>{{ fmtDate(d.due_date) }}</td><td class="n">{{ gbp(d.amount) }}</td>
                <td>@if (d.status === 'Cancelled') { <span class="pill">Cancelled</span> <span class="small">{{ d.cancelled_reason }}</span> } @else { <span class="pill success">Issued</span> }@if (d.emailed_at) { <span class="small muted"> · emailed</span> }</td>
                <td class="acts"><ion-button class="vw" size="small" fill="clear" (click)="pdf([d])">PDF</ion-button>@if (canEdit() && d.status === 'Issued') { <ion-button size="small" fill="clear" color="danger" (click)="cancel(d)">Cancel</ion-button> }</td></tr>
            }</tbody>
          </table></div>
          @if (g.list.length > 50) { <p class="small muted">Showing 50 of {{ g.list.length }}. The PDF has them all.</p> }
        </div>
      }
    } @else { <p class="small">No demands issued yet.</p> }
  </div>`,
  styles: [`
    .row-head { margin-bottom: 14px; } .ll { margin: 0 0 12px; } .warn { color: var(--danger, #b42318); }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px 12px; padding-top: 10px; }
    .run { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 16px 12px; align-items: end; padding-top: 10px; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin: 10px 0; }
    .tile { border: 1px solid var(--line, #e3e5e8); border-radius: 10px; padding: 10px; } .tile span { display: block; font-size: 12px; opacity: .7; } .tile b { font-size: 18px; }
    .scroll { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 13px; } th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line, #e3e5e8); vertical-align: top; }
    .n { text-align: right; white-space: nowrap; } tr.done, tr.cancelled { opacity: .55; } .acts { white-space: nowrap; }
    .grp { border: 1px solid var(--line, #e3e5e8); border-radius: 12px; padding: 10px 12px; margin: 10px 0; }
    h3 { margin: 18px 0 8px; font-size: 15px; }
  `],
})
export class DemandsComponent {
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly b = input.required<Building>();
  readonly units = input.required<Unit[]>();
  readonly bank = input<BankAccount | null>(null);
  readonly changed = output<void>();
  readonly fmtDate = fmtDate; readonly gbp = gbp;
  readonly busy = signal(false); readonly llEdit = signal(false); readonly show = signal(200);
  readonly settings = signal<DemandSettings | null>(null);
  readonly preview = signal<DemandRow[] | null>(null);
  readonly list = signal<Demand[]>([]);
  ll = { name: '', address: '', notices: '' };
  q = 1; issued = today(); due = today();
  readonly canEdit = computed(() => this.session.staff());
  readonly addDays = addDays;
  readonly grRows = signal<GroundRentRow[] | null>(null);
  readonly hasGr = computed(() => this.units().some(u => +(u.ground_rent ?? 0) > 0 && (u.use ?? 'Residential') === 'Residential'));
  readonly grTodo = computed(() => (this.grRows() ?? []).filter(r => !r.done && r.amount > 0));
  readonly grTotal = computed(() => Math.round(this.grTodo().reduce((n, r) => n + r.amount, 0) * 100) / 100);
  grFrom = (() => { const t = today(); return `${t.slice(0, 4)}-${+t.slice(5, 7) <= 6 ? '07' : '01'}-01`.replace(/^(\d{4})-01/, (_, y) => `${+y + 1}-01`); })();
  grTo = ''; grIssued = today(); grDue = addDays(today(), 30);
  readonly yearEnd = computed(() => yearEndOf(today(), yeMonth(this.b())));
  readonly todo = computed(() => (this.preview() ?? []).filter(r => !r.done));
  readonly todoTotal = computed(() => Math.round(this.todo().reduce((n, r) => n + r.amount, 0) * 100) / 100);
  readonly groups = computed(() => {
    const m = new Map<string, Demand[]>();
    for (const d of this.list()) { const k = `${d.year_end}|${d.kind}|${d.period}`; m.set(k, [...(m.get(k) ?? []), d]); }
    return [...m.entries()].map(([key, list]) => {
      const [ye, kind, period] = key.split('|'), live = list.filter(d => d.status === 'Issued');
      return { key, list, live, label: kind === 'Ground rent' ? `Ground rent, ${period.split(' to ').map(fmtDate).join(' to ')}` : kind === 'Rent' ? `Rent due ${fmtDate(period)}` : period === 'YE' ? `Year end balancing charges and credits, year to ${fmtDate(ye)}` : `${kind}, ${period.replace(/^Q(\d)$/, 'quarter $1')} of the year to ${fmtDate(ye)}`, total: Math.round(live.reduce((n, d) => n + d.amount, 0) * 100) / 100,
        cancelled: list.length - live.length, emailed: live.filter(d => d.emailed_at).length, ye };
    }).sort((a, z) => z.ye.localeCompare(a.ye) || z.key.localeCompare(a.key));
  });

  constructor() {
    effect(() => { this.b(); this.reload(); });
    this.grTo = this.grEnd();
    this.api.demandSettings().then(s => this.settings.set(s)).catch(() => this.settings.set(null));
  }
  grEnd() { const d = new Date(this.grFrom + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 6); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }
  async grLoad() {
    if (!this.grTo) this.grTo = this.grEnd();
    this.busy.set(true); this.show.set(200);
    try { this.grRows.set(await this.api.groundRentPreview(this.b().id, this.grFrom, this.grTo)); } catch (e: any) { this.ui.say(e?.message ?? 'Could not prepare the notices.', true); } finally { this.busy.set(false); }
  }
  async grIssue() {
    const T = this.grTodo(); if (!T.length) return;
    if (!await this.ui.sure(`Issue ${T.length} ground rent notice${T.length === 1 ? '' : 's'}?`, [['Building', this.b().name], ['Period', `${fmtDate(this.grFrom)} to ${fmtDate(this.grTo)}`], ['Date of notice', fmtDate(this.grIssued)], ['Date due', fmtDate(this.grDue)], ['Total', gbp(this.grTotal())], ['Then', "Each notice is added to the flat's balance and to the ground rent fund. A wrong one can be cancelled with a reason."]], 'Yes, issue them')) return;
    this.busy.set(true);
    try { if (await this.ui.run(() => this.api.issueGroundRent(this.b().id, this.grFrom, this.grTo, this.grIssued, this.grDue), 'Ground rent notices issued')) { this.grRows.set(null); await this.reload(); this.changed.emit(); } }
    finally { this.busy.set(false); }
  }
  qs(n: number) { return quarterStart(this.yearEnd(), n); }
  setDue() { const s = this.qs(this.q); this.due = s > this.issued ? s : addDays(this.issued, 14); }
  async reload() { this.list.set(await this.api.demands(this.b().id).catch(() => [])); if (this.issued === today() && this.due === today()) { this.q = this.currentQ(); this.setDue(); } }
  private currentQ() { const t = today(); let q = 1; for (const n of [1, 2, 3, 4]) if (this.qs(n) <= t) q = n; return q; }
  unitOf(d: Demand) { return this.units().find(u => u.id === d.unit_id); }
  lineText(r: DemandRow) { return r.lines.length > 3 ? `${r.lines.length} schedules` : r.lines.map(l => `${l.no}. ${l.name}`).join(', '); }

  openLl() { const b = this.b(); this.ll = { name: b.landlord_name ?? '', address: b.landlord_address ?? '', notices: b.notices_address ?? '' }; this.llEdit.set(true); }
  async saveLl() {
    this.busy.set(true);
    try { if (await this.ui.run(() => this.api.setLandlord(this.b().id, this.ll.name, this.ll.address, this.ll.notices).then(() => true), 'Landlord details saved')) { this.llEdit.set(false); this.changed.emit(); } }
    finally { this.busy.set(false); }
  }
  async load() {
    if (!this.issued || !this.due) { this.ui.say('Choose the date of demand and the due date.', true); return; }
    this.busy.set(true); this.show.set(200);
    try { this.preview.set(await this.api.demandPreview(this.b().id, this.yearEnd(), this.q)); } catch (e: any) { this.ui.say(e?.message ?? 'Could not prepare the demands.', true); } finally { this.busy.set(false); }
  }
  async issue() {
    const T = this.todo(); if (!T.length) return;
    if (!await this.ui.sure(`Issue ${T.length} demand${T.length === 1 ? '' : 's'}?`, [['Building', this.b().name], ['Quarter', `${this.q} of the year to ${fmtDate(this.yearEnd())}`], ['Date of demand', fmtDate(this.issued)], ['Payment due', fmtDate(this.due)], ['Total', gbp(this.todoTotal())], ['Then', 'Each demand is added to the flat\'s balance and kept in the history. A wrong one can be cancelled with a reason, never deleted.']], 'Yes, issue them')) return;
    this.busy.set(true);
    try {
      const r = await this.ui.run(() => this.api.issueDemands(this.b().id, this.yearEnd(), this.q, this.issued, this.due), 'Demands issued');
      if (r) { this.preview.set(null); await this.reload(); this.changed.emit(); }
    } finally { this.busy.set(false); }
  }
  async cancel(d: Demand) {
    const why = await this.ui.ask(`Cancel demand ${d.ref}?`, `${gbp(d.amount)} comes off the flat's balance. The demand stays on record with your reason.`, { placeholder: 'Reason, for example wrong percentage' }, 'Cancel demand');
    if (why == null) return; if (!why.trim()) { this.ui.say('Give the reason for cancelling.', true); return; }
    if (await this.ui.run(() => this.api.cancelDemand(d.id, why.trim()).then(() => true), 'Demand cancelled')) { await this.reload(); this.changed.emit(); }
  }
  private docs(list: Demand[]) {
    const st = this.settings(), b = this.b();
    return list.map(d => { const u = this.unitOf(d)!; return { d, b, u, bank: this.bank(), ref: payRef(b, u), summary: d.kind === 'Ground rent' ? st?.gr_notes ?? null : (u.use ?? 'Residential') === 'Residential' && d.kind !== 'Rent' && d.amount > 0 ? st?.summary ?? null : null }; }).filter(x => x.u);
  }
  async pdf(list: Demand[]) {
    const D = this.docs(list); if (!D.length) return;
    await demandFiles(this.api, D.length === 1 ? `Demand_${fileSafe(D[0].d.ref)}` : `Demands_${fileSafe(this.b().name)}_${fileSafe(D[0].d.period)}`, D, this.session.label());
  }
  async email(list: Demand[]) {
    const all = this.docs(list.filter(d => d.status === 'Issued')), off = all.filter(x => officialDemand(x.d, x.u));
    if (off.length) { this.ui.say('From 1 November 2027 these demands must go out on the official form. Download the PDF and post it. Email it yourself only if the lease allows that, or the leaseholder agreed to email in writing.', true); if (off.length === all.length) return; }
    const D = all.filter(x => !off.includes(x)), withEmail = D.filter(x => x.u.details?.lh_email), none = D.length - withEmail.length;
    if (!withEmail.length) { this.ui.say('None of these flats has a leaseholder email address. Add them on the People tab, or post the PDFs.', true); return; }
    if (!await this.ui.sure(`Email ${withEmail.length} demand${withEmail.length === 1 ? '' : 's'}?`, [['From', this.b().inbox_email ?? `${this.b().name} inbox`], ['To', `${withEmail.length} leaseholder${withEmail.length === 1 ? '' : 's'}`], ...(none ? [['No email address', `${none} flat${none === 1 ? '' : 's'}: download the PDF and post them`] as [string, string]] : []), ['Each email', "The demand in full, how to pay, the landlord's details and the summary of rights"]], 'Yes, send them')) return;
    this.busy.set(true); const sent: string[] = [];
    try {
      for (const x of withEmail) {
        const { d, b, u } = x, to = u.details!.lh_email!;
        const body = [`Dear ${u.leaseholder ?? 'Leaseholder'},`, '', `${d.kind} demand ${d.ref} for Flat ${u.unit}, ${b.name}${u.unit_code ? ` (unit ${u.unit_code})` : ''}.`, `Date of demand: ${fmtDate(d.issue_date)}. Payment due: ${fmtDate(d.due_date)}.`, '',
          ...d.lines.map(l => `${l.no}. ${l.name}: ${gbp(l.amount)}`), `Total due: ${gbp(d.amount)}`, '',
          ...(x.bank ? [`Please pay ${x.bank.account_name}, ${x.bank.bank}, sort code ${x.bank.sort_code}, account ${x.bank.account_no}, quoting ${x.ref}.`, ''] : []),
          `Landlord (Landlord and Tenant Act 1987, section 47): ${b.landlord_name}, ${b.landlord_address}.`, `Address for notices (section 48): ${b.notices_address || b.landlord_address}.`,
          ...(x.summary ? ['', '----', '', x.summary] : []), '', 'You can also see this demand and your statement when you sign in to the ' + CO.short + ' platform.'].join('\n');
        try { await this.api.sendEmail({ building_id: b.id, to_text: to, rcpts: [{ name: u.leaseholder ?? '', email: to, kind: 'leaseholder', unit: u.unit } as any], subject: `${d.kind} demand ${d.ref}, ${b.name}`, body }); sent.push(d.id); }
        catch (e: any) { this.ui.say(`Not sent to Flat ${u.unit}: ${e?.message ?? 'error'}`, true); }
      }
      if (sent.length) { await this.api.demandsEmailed(sent); this.ui.say(`${sent.length} demand${sent.length === 1 ? '' : 's'} emailed`); this.ui.fx('email'); await this.reload(); }
    } finally { this.busy.set(false); }
  }
}
