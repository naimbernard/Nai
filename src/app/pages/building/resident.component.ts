import { openDocument } from '../../shared/open-document';
import { NoticeFile } from '../../core/models';
import { LetterFilesComponent } from '../../shared/letter-files.component';
import { CO } from '../../shared/company';
import { Component, computed, inject, Input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonButtons, IonContent, IonHeader, IonInput, IonItem, IonLabel, IonList, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonTitle, IonToolbar, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, BudgetLine, Doc, Letter, Unit, UnitDetails, yearEndOf, yeMonth } from '../../core/models';
import { ChargeBreakdownComponent } from '../../shared/charge-breakdown.component';
import { Session } from '../../core/session';
import { fmtDate, money, today } from '../../shared/format';
import { leaseOf, leaseTone } from '../../shared/lease';
import { demandFiles } from '../../shared/official-pdf';
import { payRef } from '../../shared/bank';
import { buildStatement, statementData, statementExcel, statementPdf } from '../../shared/statement';
import { fileSafe, lettersPdf } from '../../shared/pdf';
import { Ui } from '../../shared/ui';

type View = 'details' | 'account' | 'documents';

/** One flat: details, account and everything issued to the people there. Staff only. */
@Component({
  selector: 'app-resident',
  imports: [LetterFilesComponent, FormsModule, ChargeBreakdownComponent, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonSegment, IonSegmentButton, IonLabel, IonList, IonItem, IonInput, IonSelect, IonSelectOption],
  template: `
  <ion-header>
    <ion-toolbar><ion-title>{{ flatName(u().unit) }}, {{ u().leaseholder }}@if (u().unit_code) { <span class="ucode">{{ u().unit_code }}</span> }</ion-title><ion-buttons slot="end"><ion-button (click)="m.dismiss(changed)">Close</ion-button></ion-buttons></ion-toolbar>
    <ion-toolbar><ion-segment [value]="view()" (ionChange)="view.set($any($event.detail.value))">
      <ion-segment-button value="details"><ion-label>Details</ion-label></ion-segment-button>
      <ion-segment-button value="account"><ion-label>Account</ion-label></ion-segment-button>
      <ion-segment-button value="documents"><ion-label>Documents</ion-label></ion-segment-button>
    </ion-segment></ion-toolbar>
  </ion-header>
  <ion-content class="ion-padding">
    <div class="wrap">
      <p class="muted">{{ building.name }} · {{ u().balance < 0 ? money(-u().balance) + ' in credit' : 'Balance ' + money(u().balance) }}</p>
      @switch (view()) {
        @case ('details') {
          @if (!editing()) {
            <h3>Unit</h3>
            <ion-list lines="full">
              <ion-item><ion-label><p>Unit code (unique across {{ co.short }})</p><h3>{{ u().unit_code || 'Not set' }}</h3></ion-label></ion-item>
              @if (u().unit_type || u().area_sqft) { <ion-item><ion-label><p>Type and size</p><h3>{{ u().unit_type || '' }}{{ u().unit_type && u().area_sqft ? ' · ' : '' }}{{ u().area_sqft ? (+u().area_sqft!).toLocaleString('en-GB', { maximumFractionDigits: 0 }) + ' sq ft' : '' }}</h3></ion-label></ion-item> }
            </ion-list>
            <h3>Leaseholder</h3>
            <ion-list lines="full">
              <ion-item><ion-label><p>Name</p><h3>{{ u().leaseholder || 'Not recorded' }}</h3></ion-label></ion-item>
              <ion-item><ion-label><p>Phone</p><h3>@if (d().lh_phone) { <a [href]="'tel:' + d().lh_phone">{{ d().lh_phone }}</a> } @else { Not recorded }</h3></ion-label></ion-item>
              <ion-item><ion-label><p>Email</p><h3>@if (d().lh_email) { <a [href]="'mailto:' + d().lh_email">{{ d().lh_email }}</a> } @else { Not recorded }</h3></ion-label></ion-item>
              <ion-item><ion-label class="ion-text-wrap"><p>Correspondence address</p><h3>{{ d().lh_addr || 'This flat' }}</h3></ion-label></ion-item>
            </ion-list>
            <h3>Tenant</h3>
            @if (u().tenant) {
              <ion-list lines="full">
                <ion-item><ion-label><p>Name</p><h3>{{ u().tenant }}</h3></ion-label></ion-item>
                <ion-item><ion-label><p>Phone</p><h3>@if (d().t_phone) { <a [href]="'tel:' + d().t_phone">{{ d().t_phone }}</a> } @else { Not recorded }</h3></ion-label></ion-item>
                <ion-item><ion-label><p>Email</p><h3>{{ d().t_email || 'Not recorded' }}</h3></ion-label></ion-item>
              </ion-list>
            } @else { <p class="muted">Owner occupied</p> }
            <div class="fire" [class.help]="d().help === 'yes'">
              <p class="lbl">IN CASE OF FIRE</p>
              <b>{{ d().occ ?? 0 }} {{ d().occ === 1 ? 'person lives' : 'people live' }} here</b>@if (d().help === 'yes') { · <span class="pill danger">PEEP required</span> }
              @if (d().help === 'yes' && d().help_note) { <p>{{ d().help_note }}</p> }
            </div>
            <h3>Emergency contact</h3>
            <p>{{ d().ec_name || 'Not recorded' }}@if (d().ec_rel) { ({{ d().ec_rel }}) }@if (d().ec_phone) { · <a [href]="'tel:' + d().ec_phone">{{ d().ec_phone }}</a> }</p>
            <h3>Lease</h3>
            <p>Started {{ fmtDate(lease().start) }} · {{ lease().term ? lease().term + ' years' : 'term not recorded' }} · ends {{ lease().end ? fmtDate(lease().end) : 'not recorded' }}</p>
            <p><span [class]="'pill ' + leaseTone(lease())">{{ lease().left == null ? 'Not recorded' : lease().left + ' years left' }}</span>@if (lease().left != null && lease().left! < 80) { <span class="small"> Under 80 years: lease extension gets more expensive.</span> } · ground rent {{ lease().groundRent ? money(lease().groundRent) + ' a year' : 'none' }}</p>
            <p class="muted small">Details last checked {{ fmtDate(d().checked) }}. Only {{ co.short }} staff can see this.</p>
            @if (staff()) { <ion-button (click)="edit()">Edit details</ion-button> }
          } @else {
            <div class="grid2">
              <ion-input label="Unit code (unique across {{ co.short }})" labelPlacement="stacked" [(ngModel)]="f.unit_code" maxlength="40" />
              <ion-input label="Leaseholder name" labelPlacement="stacked" [(ngModel)]="f.leaseholder" />
              <ion-input label="Leaseholder phone" labelPlacement="stacked" type="tel" [(ngModel)]="fd.lh_phone" />
              <ion-input label="Leaseholder email" labelPlacement="stacked" type="email" [(ngModel)]="fd.lh_email" />
              <ion-input label="Correspondence address" labelPlacement="stacked" [(ngModel)]="fd.lh_addr" />
              <ion-input label="Tenant name (blank if owner occupied)" labelPlacement="stacked" [(ngModel)]="f.tenant" />
              <ion-input label="Tenant phone" labelPlacement="stacked" type="tel" [(ngModel)]="fd.t_phone" />
              <ion-input label="Tenant email" labelPlacement="stacked" type="email" [(ngModel)]="fd.t_email" />
              <ion-input label="People living in the flat" labelPlacement="stacked" type="number" min="0" max="20" [(ngModel)]="fd.occ" />
              <ion-select label="PEEP required" labelPlacement="stacked" interface="popover" [(ngModel)]="fd.help"><ion-select-option value="no">No</ion-select-option><ion-select-option value="yes">Yes</ion-select-option></ion-select>
              <ion-input label="PEEP details" placeholder="e.g. Uses a wheelchair, needs help on the stairs" labelPlacement="stacked" [(ngModel)]="fd.help_note" />
              <ion-input label="Emergency contact name" labelPlacement="stacked" [(ngModel)]="fd.ec_name" />
              <ion-input label="Relationship" labelPlacement="stacked" [(ngModel)]="fd.ec_rel" />
              <ion-input label="Emergency contact phone" labelPlacement="stacked" type="tel" [(ngModel)]="fd.ec_phone" />
              <ion-input label="Lease start" labelPlacement="stacked" type="date" [(ngModel)]="f.lease_start" />
              <ion-input label="Lease term in years" labelPlacement="stacked" type="number" [(ngModel)]="f.lease_term" />
              <ion-input label="Ground rent a year (£)" labelPlacement="stacked" type="number" [(ngModel)]="f.ground_rent" />
            </div>
            <div class="actions"><ion-button (click)="save()">Save details</ion-button><ion-button fill="clear" (click)="editing.set(false)">Cancel</ion-button></div>
          }
        }
        @case ('account') {
          @if (st(); as s) {
            <div class="tiles"><div class="tile"><span>Charged this year</span><b>{{ money2(s.charged) }}</b></div><div class="tile"><span>Paid this year</span><b>{{ money2(s.paid) }}</b></div><div class="tile" [class.alert]="s.closing > 0"><span>{{ s.closing < 0 ? 'In credit' : 'Balance due' }}</span><b>{{ money2(abs(s.closing)) }}</b></div></div>
            <app-charge [unitId]="u().id" [yearEnd]="ye" [code]="u().unit_code" [showEmpty]="true" [canEdit]="true" [buildingId]="building.id" (changed)="reloadSt()" />
            <div class="actions"><ion-button size="small" (click)="stPdf()">Download statement, PDF</ion-button><ion-button size="small" fill="outline" (click)="stXlsx()">Excel</ion-button></div>
            <ion-list lines="full">
              <ion-item><ion-label><h3>Balance brought forward</h3><p>{{ fmtDate(s.from) }}</p></ion-label><div slot="end" class="num">{{ money2(s.opening) }}</div></ion-item>
              @for (l of s.lines; track $index) { <ion-item><ion-label class="ion-text-wrap"><h3>{{ l.detail }}</h3><p>{{ fmtDate(l.date) }}</p></ion-label><div slot="end" class="num">@if (l.charge) { {{ money2(l.charge) }} } @if (l.paid) { <span class="paid">−{{ money2(l.paid) }}</span> }<br><small>Balance {{ money2(l.balance) }}</small></div></ion-item> }
            </ion-list>
            <p class="muted small">Reference {{ s.ref }}. Payments come from the bank statements and cheques or cash entered on the Client account tab.</p>
          } @else { <p class="muted">Loading the statement…</p> }
        }
        @case ('documents') {
          <p class="muted small">Everything issued to this flat, newest first: service charge and ground rent demands, balancing charges, arrears and other letters, statements, and the building's documents the leaseholder and tenant can see.</p>
          <div class="stbar"><div><b>Statement of account, today</b><p class="small muted">Every charge and payment with a running balance{{ st() ? ': balance ' + money2(st()!.closing) : '' }}</p></div><div class="actions" style="margin:0"><ion-button size="small" (click)="stPdf()" [disabled]="!st()">PDF</ion-button><ion-button size="small" fill="outline" (click)="stXlsx()" [disabled]="!st()">Excel</ion-button></div></div>
          <div class="dchips">@for (c of DOC_KINDS; track c) { <button [class.on]="dkind() === c" (click)="dkind.set(c)">{{ c }} ({{ count(c) }})</button> }</div>
          <ion-list lines="full">
            @for (x of shownDocs(); track x.key) {
              <ion-item><ion-label class="ion-text-wrap"><h3>{{ x.title }} <span class="pill" [class.danger]="x.bad">{{ x.tag }}</span></h3><p>{{ fmtDate(x.date) }} · {{ x.sub }}</p>@if (x.files?.length) { <app-letter-files [files]="x.files" /> }</ion-label>@if (x.open) { <ion-button slot="end" size="small" fill="outline" (click)="x.open()">PDF</ion-button> }</ion-item>
            } @empty { <ion-item><ion-label class="muted">Nothing issued yet.</ion-label></ion-item> }
          </ion-list>
        }
      }
    </div>
  </ion-content>`,
  styles: [`
    .stbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; margin: 8px 0; } .stbar p { margin: 2px 0 0; }
    .dchips { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; } .dchips button { border: 1px solid var(--line); background: transparent; color: inherit; border-radius: 999px; padding: 6px 12px; font: 600 13px var(--body); cursor: pointer; } .dchips button.on { background: var(--charcoal, #3A3E42); color: #fff; border-color: transparent; }
.ucode { font: 600 12px var(--body); background: var(--accent-soft); color: var(--ink); border-radius: 6px; padding: 2px 8px; margin-left: 8px; vertical-align: middle; }
    .wrap { max-width: 760px; margin: 0 auto; } h3 { margin: 18px 0 6px; } .fire { border-radius: 12px; padding: 10px 12px; background: var(--ion-color-light); margin: 14px 0; } .fire.help { background: var(--crit-bg); }
    .lbl { font-size: 11px; letter-spacing: .06em; color: var(--ion-color-medium); margin: 0 0 4px; } .num { text-align: right; font-weight: 600; } .paid { color: var(--good); } .num small { font-weight: 400; color: var(--ion-color-medium); }`],
})
export class ResidentComponent implements OnInit {
  readonly co = CO;
  readonly m = inject(ModalController);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  @Input() building!: Building;
  @Input() unit!: Unit;
  @Input() budget: BudgetLine[] = [];
  @Input() start: View = 'details';
  readonly staff = this.session.staff;
  readonly money = money; readonly fmtDate = fmtDate; readonly abs = Math.abs; readonly leaseTone = leaseTone;
  readonly u = signal<Unit>(null as unknown as Unit);
  readonly view = signal<View>('details');
  get ye() { return yearEndOf(today(), yeMonth(this.building)); }
  flatName(u: string) { return /^\d/.test(u) ? 'Flat ' + u : u; }
  readonly editing = signal(false);
  readonly letters = signal<Letter[]>([]);
  readonly docs = signal<Doc[]>([]);
  readonly d = computed<UnitDetails>(() => this.u().details ?? {});
  readonly lease = computed(() => leaseOf(this.u()));
  readonly sd = signal<Awaited<ReturnType<typeof statementData>> | null>(null);
  reloadSt() { statementData(this.api, this.building).then(d => this.sd.set(d)); this.changed = true; }
  readonly st = computed(() => { const d = this.sd(); return d ? buildStatement(this.building, this.u(), d.budget, d.tx, d.manual, d.bank, d.shares, d.schedules, d.demands, d.adjustments) : null; });
  readonly money2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
  /** V19.7: every document issued to the flat in one list. */
  readonly DOC_KINDS = ['All', 'Demands', 'Letters', 'Building documents'];
  readonly dkind = signal('All');
  readonly allDocs = computed(() => {
    const u = this.u(), b = this.building, L: { key: string; date: string; title: string; sub: string; tag: string; group: string; bad?: boolean; files?: NoticeFile[]; open?: () => void }[] = [];
    for (const d of (this.sd()?.demands ?? []).filter((x: any) => x.unit_id === u.id))
      L.push({ key: 'd' + d.id, date: d.issue_date, group: 'Demands', title: `${d.kind === 'Service charge' ? 'Service charge demand' : d.kind === 'Ground rent' ? 'Ground rent notice' : d.kind === 'Balancing charge' ? (d.amount < 0 ? 'Balancing credit' : 'Balancing charge') : d.kind === 'Rent' ? 'Rent demand' : d.kind}, ${d.period}`,
        sub: `${d.ref} · ${this.money2(+d.amount)} · due ${fmtDate(d.due_date)}${d.status === 'Cancelled' ? ' · cancelled: ' + (d.cancelled_reason ?? '') : ''}${d.emailed_at ? ' · emailed' : ''}`, tag: d.status === 'Cancelled' ? 'Cancelled' : d.kind, bad: d.status === 'Cancelled', open: () => this.demandPdf(d) });
    for (const l of this.letters())
      L.push({ key: 'l' + l.id, date: l.date, group: 'Letters', title: l.subject, sub: `Letter to ${l.to_name} (${l.kind})${l.emailed ? ' · also emailed' : ''}`, tag: /balance|arrears|owe/i.test(l.subject + ' ' + l.body) ? 'Arrears' : 'Letter', files: l.files, open: () => this.pdf(l) });
    for (const d of this.docs())
      L.push({ key: 'o' + d.id, date: d.date, group: 'Building documents', title: d.name, sub: `${d.category} · seen by ${d.visibility === 'All residents' ? 'all residents' : 'leaseholders'}`, tag: 'Building', ...(d.storage_path ? { open: () => openDocument(this.api, this.ui, d) } : {}) });
    return L.sort((a, z) => z.date.localeCompare(a.date));
  });
  readonly shownDocs = computed(() => this.dkind() === 'All' ? this.allDocs() : this.allDocs().filter(x => x.group === this.dkind()));
  count(c: string) { return c === 'All' ? this.allDocs().length : this.allDocs().filter(x => x.group === c).length; }
  async demandPdf(d: any) {
    const st = await this.api.demandSettings().catch(() => null), u = this.u();
    await demandFiles(this.api, `Demand_${String(d.ref).replace(/[^\w-]+/g, '_')}`, [{ d, b: this.building, u, bank: this.sd()?.bank ?? null, ref: payRef(this.building, u), summary: d.kind === 'Ground rent' ? st?.gr_notes ?? null : (u.use ?? 'Residential') === 'Residential' && d.kind !== 'Rent' && d.amount > 0 ? st?.summary ?? null : null }], this.session.label());
  }
  stPdf() { statementPdf([this.st()!], this.session.label()); }
  stXlsx() { statementExcel(this.st()!, this.session.label()); }
  changed = false;
  f: Partial<Unit> = {}; fd: UnitDetails = {};
  async ngOnInit() {
    this.u.set(this.unit); this.view.set(this.start);
    statementData(this.api, this.building).then(d => this.sd.set(d));
    const [l, d] = await Promise.all([this.api.list<Letter>('letters', this.building.id), this.api.list<Doc>('documents', this.building.id)]);
    this.letters.set(l.filter(x => x.unit_id === this.unit.id).sort((a, z) => z.date.localeCompare(a.date)));
    this.docs.set(d.filter(x => x.visibility !== 'Staff').sort((a, z) => z.date.localeCompare(a.date)));
  }
  edit() { const u = this.u(); this.f = { unit_code: u.unit_code, leaseholder: u.leaseholder, tenant: u.tenant, lease_start: u.lease_start, lease_term: u.lease_term, ground_rent: u.ground_rent }; this.fd = { ...u.details }; this.editing.set(true); }
  async save() {
    const u = this.u(), fd: UnitDetails = { ...this.fd, occ: Math.max(0, Math.min(20, Number(this.fd.occ) || 0)), checked: today() };
    const patch: Partial<Unit> = { unit_code: String(this.f.unit_code ?? '').trim().toUpperCase() || u.unit_code, leaseholder: (this.f.leaseholder ?? '').trim() || null, tenant: (this.f.tenant ?? '').trim() || null, lease_start: this.f.lease_start || null,
      lease_term: this.f.lease_term ? Math.max(0, Number(this.f.lease_term)) : null, ground_rent: this.f.ground_rent != null && this.f.ground_rent !== ('' as any) ? Math.max(0, Number(this.f.ground_rent)) : null, details: fd };
    const changes: [string, string][] = [];
    if (patch.unit_code !== u.unit_code) changes.push(['Unit code', `${u.unit_code ?? 'none'} to ${patch.unit_code}`]);
    if (patch.leaseholder !== u.leaseholder) changes.push(['Leaseholder', `${u.leaseholder ?? 'none'} to ${patch.leaseholder ?? 'none'}`]);
    if (patch.tenant !== u.tenant) changes.push(['Tenant', `${u.tenant ?? 'none'} to ${patch.tenant ?? 'none'}`]);
    const labels: Record<string, string> = { lh_phone: 'Leaseholder phone', lh_email: 'Leaseholder email', lh_addr: 'Address', t_phone: 'Tenant phone', t_email: 'Tenant email', occ: 'People living there', help: 'PEEP required', help_note: 'PEEP details', ec_name: 'Emergency contact', ec_rel: 'Relationship', ec_phone: 'Emergency phone' };
    Object.keys(labels).forEach(k => { const a = String((u.details as any)?.[k] ?? ''), b = String((fd as any)[k] ?? ''); if (a !== b) changes.push([labels[k], `${a || 'blank'} to ${b || 'blank'}`]); });
    if (patch.lease_start !== u.lease_start || patch.lease_term !== u.lease_term || patch.ground_rent !== u.ground_rent) changes.push(['Lease', 'updated']);
    if (!changes.length) { this.editing.set(false); return this.ui.say('No changes'); }
    if (!await this.ui.sure(`Save Flat ${u.unit}?`, changes.slice(0, 8), 'Yes, save')) return;
    const r = await this.ui.run(() => this.api.updateUnit(u.id, patch), 'Details saved');
    if (r) { this.u.set(r); this.editing.set(false); this.changed = true; }
  }
  pdf(l: Letter) {
    lettersPdf(`Letter_${fileSafe(this.building.name)}_Flat_${this.u().unit}_${l.date}`, [{ to: l.to_name, address: (l.address ?? '').split(/,\s*|\n/), date: fmtDate(l.date), subject: l.subject, body: l.body, files: l.files?.map(f => f.name), footer: `${this.building.name} · Flat ${this.u().unit}` }]);
  }
}
