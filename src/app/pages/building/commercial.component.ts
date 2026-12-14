import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, CommercialLease, QUARTER_DAYS, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, today } from '../../shared/format';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const addMonths = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
const blank = (): Partial<CommercialLease> => ({ tenant: '', contact_email: '', start_date: today(), end_date: addMonths(today(), 120), rent: 0, frequency: 'Quarterly', vat: false, review_date: null, review_basis: null, break_date: null, break_notice_months: 6, deposit: null, notes: '' });

/** V15.3: commercial leases (shops, offices): tenant, term, rent, VAT, reviews, breaks and deposit, what is coming up,
 * and rent demands for the quarter days or monthly. */
@Component({
  selector: 'app-commercial',
  imports: [FormsModule, IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Commercial leases</h2>
      @if (canEdit() && !form()) { <ion-button size="small" fill="outline" (click)="open(null)">Add a commercial lease</ion-button> }</div>
    @if (form(); as F) {
      <div class="frm">
        <ion-select fill="outline" label="Unit" labelPlacement="stacked" interface="popover" [(ngModel)]="unitId" [disabled]="!!F.id">
          @for (u of units(); track u.id) { <ion-select-option [value]="u.id">{{ u.unit }}{{ u.unit_code ? ' (' + u.unit_code + ')' : '' }}{{ u.use === 'Commercial' ? ', commercial' : '' }}</ion-select-option> }
        </ion-select>
        <ion-input fill="outline" label="Tenant (company)" labelPlacement="stacked" [(ngModel)]="F.tenant" maxlength="160" />
        <ion-input fill="outline" label="Accounts email" labelPlacement="stacked" type="email" [(ngModel)]="F.contact_email" />
        <ion-input fill="outline" type="date" label="Lease starts" labelPlacement="stacked" [(ngModel)]="F.start_date" />
        <ion-input fill="outline" type="date" label="Lease ends" labelPlacement="stacked" [(ngModel)]="F.end_date" />
        <ion-input fill="outline" type="number" label="Rent a year, before VAT (£)" labelPlacement="stacked" [(ngModel)]="F.rent" min="0" />
        <ion-select fill="outline" label="Rent paid" labelPlacement="stacked" interface="popover" [(ngModel)]="F.frequency"><ion-select-option value="Quarterly">Quarterly, on the quarter days</ion-select-option><ion-select-option value="Monthly">Monthly, on the 1st</ion-select-option></ion-select>
        <ion-input fill="outline" type="date" label="Next rent review" labelPlacement="stacked" [(ngModel)]="F.review_date" />
        <ion-select fill="outline" label="Review basis" labelPlacement="stacked" interface="popover" [(ngModel)]="F.review_basis">@for (r of bases; track r) { <ion-select-option [value]="r">{{ r }}</ion-select-option> }</ion-select>
        <ion-input fill="outline" type="date" label="Break date (if any)" labelPlacement="stacked" [(ngModel)]="F.break_date" />
        <ion-input fill="outline" type="number" label="Break notice (months)" labelPlacement="stacked" [(ngModel)]="F.break_notice_months" min="0" max="36" />
        <ion-input fill="outline" type="number" label="Deposit held (£)" labelPlacement="stacked" [(ngModel)]="F.deposit" min="0" />
      </div>
      <label class="opt"><ion-checkbox [(ngModel)]="F.vat" /><span>The landlord has opted to tax: add VAT at 20% to the rent</span></label>
      <ion-input fill="outline" label="Notes" labelPlacement="stacked" [(ngModel)]="F.notes" maxlength="1000" />
      <div class="actions"><ion-button size="small" (click)="save()" [disabled]="busy()">Save lease</ion-button><ion-button size="small" fill="clear" (click)="form.set(null)">Cancel</ion-button></div>
    }
    @if (rows().length) {
      <div class="scroll"><table>
        <thead><tr><th>Unit</th><th>Tenant</th><th>Term</th><th class="n">Rent a year</th><th>Next review</th><th>Break</th><th></th></tr></thead>
        <tbody>@for (r of rows(); track r.l.id) {
          <tr><td>{{ r.u?.unit }}</td><td>{{ r.l.tenant }}</td><td>{{ fmtDate(r.l.start_date) }} to {{ fmtDate(r.l.end_date) }}</td>
            <td class="n">{{ gbp(r.l.rent) }}{{ r.l.vat ? ' + VAT' : '' }}<br><span class="small muted">{{ r.l.frequency }}</span></td>
            <td>{{ r.l.review_date ? fmtDate(r.l.review_date) : '' }}<br><span class="small muted">{{ r.l.review_basis }}</span></td>
            <td>{{ r.l.break_date ? fmtDate(r.l.break_date) : '' }}@if (r.l.break_date && r.l.break_notice_months != null) { <br><span class="small muted">notice by {{ fmtDate(addMonths(r.l.break_date, -r.l.break_notice_months)) }}</span> }</td>
            <td>@if (canEdit()) { <ion-button size="small" fill="clear" (click)="open(r.l)">Edit</ion-button> }</td></tr>
        }</tbody>
      </table></div>
      @if (soon().length) {
        <h3>Coming up</h3>
        @for (s of soon(); track $index) { <p class="small" [class.warn]="s.urgent">{{ fmtDate(s.date) }}: {{ s.text }}</p> }
      }
      @if (canEdit()) {
        <h3>Rent demands</h3>
        <div class="run">
          <ion-select fill="outline" label="Rent due on" labelPlacement="stacked" interface="popover" [(ngModel)]="rentDay">@for (d of rentDays(); track d) { <ion-select-option [value]="d">{{ fmtDate(d) }}</ion-select-option> }</ion-select>
          <ion-input fill="outline" type="date" label="Payment due" labelPlacement="stacked" [(ngModel)]="rentDue" />
          <ion-button (click)="issueRent()" [disabled]="busy()">Issue rent demands</ion-button>
        </div>
        <p class="small muted">Quarterly rent is demanded for the quarter days (25 March, 24 June, 29 September, 25 December); monthly rent for the 1st. Rent demands appear under Demands.</p>
      }
    } @else if (!form()) { <p class="small">No commercial leases on this building.</p> }
  </div>`,
  styles: [`
    .frm { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
    .run { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; align-items: end; }
    .opt { display: flex; gap: 10px; align-items: center; margin: 10px 0; font-size: 14px; }
    .scroll { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 13px; } th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line, #e3e5e8); vertical-align: top; }
    .n { text-align: right; white-space: nowrap; } .warn { color: var(--danger, #b42318); font-weight: 600; } h3 { margin: 18px 0 8px; font-size: 15px; }
  `],
})
export class CommercialComponent {
  private api = inject(DataApi); private ui = inject(Ui); private session = inject(Session);
  readonly b = input.required<Building>();
  readonly units = input.required<Unit[]>();
  readonly changed = output<void>();
  readonly fmtDate = fmtDate; readonly gbp = gbp; readonly addMonths = addMonths;
  readonly bases = ['Open market', 'RPI', 'CPI', 'Fixed increase', 'Turnover'];
  readonly busy = signal(false); readonly leases = signal<CommercialLease[]>([]); readonly form = signal<Partial<CommercialLease> | null>(null);
  unitId = ''; rentDay = ''; rentDue = '';
  readonly canEdit = computed(() => this.session.staff());
  readonly rows = computed(() => this.leases().map(l => ({ l, u: this.units().find(u => u.id === l.unit_id) })).sort((a, z) => (a.u?.unit ?? '').localeCompare(z.u?.unit ?? '', undefined, { numeric: true })));
  /** The next rent days: quarter days, and the 1st of each month if any lease is monthly, over the coming year and the last quarter. */
  readonly rentDays = computed(() => {
    const t = today(), from = addMonths(t, -3), to = addMonths(t, 12), out = new Set<string>(), monthly = this.leases().some(l => l.frequency === 'Monthly');
    for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) { for (const q of QUARTER_DAYS) out.add(`${y}-${q}`); if (monthly) for (let m = 1; m <= 12; m++) out.add(`${y}-${String(m).padStart(2, '0')}-01`); }
    return [...out].filter(d => d >= from && d <= to).sort();
  });
  readonly soon = computed(() => {
    const t = today(), in6 = addMonths(t, 6), in12 = addMonths(t, 12), out: { date: string; text: string; urgent: boolean }[] = [];
    for (const { l, u } of this.rows()) {
      const n = `${u?.unit ?? ''}, ${l.tenant}`;
      if (l.end_date >= t && l.end_date <= in12) out.push({ date: l.end_date, text: `Lease ends: ${n}`, urgent: l.end_date <= in6 });
      if (l.review_date && l.review_date >= t && l.review_date <= in6) out.push({ date: l.review_date, text: `Rent review (${l.review_basis ?? 'basis not set'}): ${n}`, urgent: false });
      if (l.break_date && l.break_date >= t) { const by = addMonths(l.break_date, -(l.break_notice_months ?? 0)); if (by <= in6) out.push({ date: by, text: `Last day for break notice (break ${fmtDate(l.break_date)}): ${n}`, urgent: by <= addMonths(t, 2) }); }
    }
    return out.sort((a, z) => a.date.localeCompare(z.date));
  });

  constructor() { effect(() => { this.b(); this.load(); }); }
  async load() {
    this.leases.set(await this.api.commercialLeases(this.b().id).catch(() => []));
    const t = today(); this.rentDay = this.rentDays().find(d => d >= t) ?? ''; this.rentDue = this.rentDay || addDays(t, 14);
  }
  open(l: CommercialLease | null) { this.unitId = l?.unit_id ?? (this.units().find(u => u.use === 'Commercial' && !this.leases().some(x => x.unit_id === u.id))?.id ?? ''); this.form.set(l ? { ...l } : blank()); }
  async save() {
    const F = this.form()!, u = this.units().find(x => x.id === this.unitId);
    if (!u) { this.ui.say('Choose the unit.', true); return; }
    if (!await this.ui.sure(F.id ? 'Save the lease changes?' : 'Add this commercial lease?', [['Unit', u.unit], ['Tenant', F.tenant || '(missing)'], ['Term', `${fmtDate(F.start_date!)} to ${fmtDate(F.end_date!)}`], ['Rent', `${gbp(+(F.rent ?? 0))} a year${F.vat ? ' plus VAT' : ''}, ${F.frequency?.toLowerCase()}`], ...(u.use !== 'Commercial' ? [['Unit becomes', 'Commercial: no summary of rights on its demands'] as [string, string]] : [])], 'Yes, save')) return;
    this.busy.set(true);
    try {
      const clean = { ...F, rent: +(F.rent ?? 0), deposit: F.deposit == null || (F.deposit as any) === '' ? null : +F.deposit, break_notice_months: F.break_notice_months == null || (F.break_notice_months as any) === '' ? null : +F.break_notice_months,
        review_date: F.review_date || null, break_date: F.break_date || null };
      if (await this.ui.run(() => this.api.saveCommercialLease(this.unitId, clean), 'Lease saved')) { this.form.set(null); await this.load(); this.changed.emit(); }
    } finally { this.busy.set(false); }
  }
  async issueRent() {
    const due = this.leases().filter(l => this.rentDay >= l.start_date && this.rentDay < l.end_date && (l.frequency === 'Quarterly' ? QUARTER_DAYS.includes(this.rentDay.slice(5)) : this.rentDay.slice(8) === '01'));
    const tot = due.reduce((n, l) => { const net = Math.round(l.rent / (l.frequency === 'Monthly' ? 12 : 4) * 100) / 100; return n + net + (l.vat ? Math.round(net * 20) / 100 : 0); }, 0);
    if (!await this.ui.sure('Issue rent demands?', [['Building', this.b().name], ['Rent due on', fmtDate(this.rentDay)], ['Payment due', fmtDate(this.rentDue)], ['Leases', String(due.length)], ['Total, with VAT', gbp(tot)], ['Then', 'Each is added to the unit\'s balance and shows under Demands. Units already demanded for this date are skipped.']], 'Yes, issue them')) return;
    this.busy.set(true);
    try { if (await this.ui.run(() => this.api.issueRentDemands(this.b().id, this.rentDay, this.rentDue), 'Rent demands issued')) this.changed.emit(); } finally { this.busy.set(false); }
  }
}
