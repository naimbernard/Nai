import { CO } from '../../shared/company';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonSearchbar, IonSelect, IonSelectOption, IonTextarea, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, BudgetLine, DETAIL_LABEL, DetailRequest, Letter, MONEY, NoticeFile, Profile, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, money, today } from '../../shared/format';
import { leaseOf, leaseTone } from '../../shared/lease';
import { fileSafe, lettersPdf, tablePdf } from '../../shared/pdf';
import { Ui } from '../../shared/ui';
import { styledExcel } from '../../shared/excel';
import { payRef } from '../../shared/bank';
import { ResidentComponent } from './resident.component';
import { buildStatement, statementData, statementPdf } from '../../shared/statement';

const TPL: Record<string, [string, string, boolean]> = {
  'Arrears reminder': ['Service charge balance, Flat {flat}', 'Dear {name},\n\nOur records show a balance of {balance} on your service charge account for Flat {flat}, {building}.\n\nPlease pay using your reference {reference}. If you have already paid, thank you, and please ignore this letter.\n\nIf you would like to talk about a payment plan, please contact us.\n\nKind regards,\n{manager}\n{company}', true],
  'Service charge demand': ['Service charge demand, Flat {flat}', 'Dear {name},\n\nPlease find your service charge demand for Flat {flat}, {building}. Your current balance is {balance}.\n\nPlease pay by standing order or bank transfer using your reference {reference}.\n\nKind regards,\n{manager}\n{company}', true],
  'Major works notice': ['Planned works at {building}', 'Dear {name},\n\nWe are writing to let you know about planned works at {building}. We will share full details, timings and any access needs before work starts.\n\nIf you have questions, please reply to this letter or contact us.\n\nKind regards,\n{manager}\n{company}', false],
  'Annual meeting invitation': ['Residents meeting, {building}', "Dear {name},\n\nYou are invited to the annual residents meeting for {building}. We will cover the year's works, the budget and your questions.\n\nWe hope to see you there.\n\nKind regards,\n{manager}\n{company}", false],
  'Blank letter': ['', 'Dear {name},\n\n\n\nKind regards,\n{manager}\n{company}', false],
};
const FIELDS = ['company', 'name', 'flat', 'balance', 'reference', 'building', 'manager', 'date'];
type Aud = 'arrears' | 'leaseholders' | 'tenants' | 'everyone' | 'chosen';
interface Target { u: Unit; kind: 'leaseholder' | 'tenant'; name: string; address: string; }

/** People tab: every flat, the fire list, and mail merge letters saved under each person. */
@Component({
  selector: 'app-people',
  imports: [FormsModule, IonButton, IonSearchbar, IonSelect, IonSelectOption, IonInput, IonTextarea, IonCheckbox],
  template: `
  @if (reqs().length) {
    <div class="card-pad dreq" data-spot="dreq">
      <div class="row-head"><h2>Detail changes from residents ({{ reqs().length }} to check)</h2></div>
      <p class="muted small">Residents asked to update the details we hold. Approve to update the flat, or reject with a reason; they are told either way.</p>
      @for (r of reqs(); track r.id) {
        <div class="dr">
          <div class="drh"><b>Flat {{ flatOf(r.unit_id) }}</b> · {{ r.kind === 'leaseholder' ? 'Leaseholder' : 'Tenant' }} · sent {{ fdt(r.created_at.slice(0, 10)) }}@if (r.changes['help'] === 'yes') { <span class="pill danger">PEEP</span> }</div>
          <table><tbody>@for (c of entries(r.changes); track c[0]) { <tr><td>{{ lab(c[0]) }}</td><td class="muted">{{ dval(c[0], r.before?.[c[0]]) || 'Not given' }}</td><td>→ <b>{{ dval(c[0], c[1]) || 'Removed' }}</b></td></tr> }</tbody></table>
          @if (r.note) { <p class="small">“{{ r.note }}”</p> }
          <div class="actions"><ion-button size="small" (click)="decide(r, true)">Approve</ion-button><ion-button size="small" fill="outline" color="danger" (click)="decide(r, false)">Reject</ion-button></div>
        </div>
      }
    </div>
  }
  <div class="card-pad">
    <div class="row-head"><h2>Units and people</h2>
      <div class="actions" style="margin:0">
        <span class="pill">{{ b().units_count }} units</span><span class="pill">{{ living() }} people living here</span>@if (help().length) { <span class="pill danger">{{ help().length }} PEEP required</span> }
        @if (short().length) { <span class="pill warning">{{ short().length }} leases under 80 years</span> }
        <ion-button size="small" (click)="fireList()">Fire list, PDF</ion-button><ion-button size="small" fill="outline" (click)="peoplePdf()">People, PDF</ion-button>@if (staff()) { <ion-button size="small" fill="outline" (click)="peopleExcel()">People, Excel</ion-button> }
        @if (staff()) { <ion-button size="small" fill="outline" (click)="statements()">Statements of account, PDF</ion-button> }
      </div>
    </div>
    <p class="muted small">Tap a flat for contact details, who lives there, the lease, their account and everything issued to them.</p>
    <ion-searchbar placeholder="Find a flat, unit code, leaseholder or tenant" [value]="q()" (ionInput)="q.set($any($event.target).value || '')" />
    <div class="tablewrap"><table>
      <thead><tr><th>Flat</th><th>Unit code</th><th>Leaseholder</th><th>Tenant</th><th class="n">People</th><th>Lease left</th><th class="n">Balance</th></tr></thead>
      <tbody>
        @for (u of shown(); track u.id) {
          <tr (click)="open(u)" tabindex="0" (keydown.enter)="open(u)">
            <td><b class="lnk">{{ flatName(u.unit) }}</b>@if (u.details?.help === 'yes') { <span class="pill danger">PEEP</span> }</td><td class="small">{{ u.unit_code }}</td><td>{{ u.leaseholder }}</td><td>{{ u.tenant || '' }}</td><td class="n">{{ u.details?.occ ?? '' }}</td>
            <td><span [class]="'pill ' + tone(u)">{{ left(u) }}</span></td><td class="n" [class.bad]="u.balance > 0">{{ u.balance < 0 ? money(-u.balance) + ' credit' : money(u.balance) }}</td>
          </tr>
        }
      </tbody>
    </table></div>
  </div>

  @if (staff()) {
    <div class="card-pad">
      <div class="row-head"><h2>Mail merge letters</h2><ion-button size="small" [fill]="mm() ? 'clear' : 'solid'" (click)="mm.set(!mm())">{{ mm() ? 'Close' : 'Write letters' }}</ion-button></div>
      <p class="muted small">One letter, personalised for every flat you choose. Each letter is saved under that person's record and can be downloaded again.</p>
      @if (mm()) {
        <div class="grid2">
          <ion-select label="Template" labelPlacement="stacked" interface="popover" [value]="tpl()" (ionChange)="useTpl($event.detail.value)">@for (t of templates; track t) { <ion-select-option [value]="t">{{ t }}</ion-select-option> }</ion-select>
          <ion-select label="Send to" labelPlacement="stacked" interface="popover" [value]="aud()" (ionChange)="aud.set($event.detail.value)">
            <ion-select-option value="arrears">Leaseholders in arrears</ion-select-option><ion-select-option value="leaseholders">All leaseholders</ion-select-option>
            <ion-select-option value="tenants">All tenants</ion-select-option><ion-select-option value="everyone">Everyone</ion-select-option><ion-select-option value="chosen">Choose flats</ion-select-option>
          </ion-select>
        </div>
        @if (aud() === 'chosen') {
          <div class="flats">@for (u of units(); track u.id) { <ion-checkbox labelPlacement="end" [checked]="chosen().includes(u.id)" (ionChange)="pick(u.id, $event.detail.checked)">Flat {{ u.unit }}</ion-checkbox> }</div>
        }
        <ion-input label="Subject" labelPlacement="stacked" [value]="subject()" (ionInput)="subject.set($any($event.target).value ?? '')" maxlength="200" />
        <ion-textarea label="Letter" labelPlacement="stacked" fill="outline" rows="9" [value]="body()" (ionInput)="body.set($any($event.target).value ?? '')" />
        <p class="small muted">Merge fields: @for (f of fields; track f) { <button class="fld" (click)="addField(f)">{{ '{' + f + '}' }}</button> }</p>
        @if (moneyToTenants()) { <div class="warn">Tenants are included and this letter mentions money. Choose leaseholders only, or remove the money details (check the attachments too).</div> }
        <div class="preview">
          <b>Preview</b>
          @if (targets()[0]; as t) { <span class="small muted"> ({{ t.name }}, Flat {{ t.u.unit }})</span><p class="small"><b>{{ fill(subject(), t) }}</b></p><p class="small wrap">{{ fill(body(), t) }}</p> }
          @else { <p class="small muted">No one matches. Choose who to send to.</p> }
        </div>
        <div class="attb">
          <b>Attachments</b> <span class="small muted">Anything to go with the letter: an agenda, a notice, a form, photos.</span>
          @for (x of files(); track $index) { <div class="afile"><span>📎 {{ x.name }} <span class="small muted">{{ size(x) }}</span></span><button type="button" (click)="files.set(files().slice(0, $index).concat(files().slice($index + 1)))" [attr.aria-label]="'Remove ' + x.name">Remove</button></div> }
          <label class="att"><span>{{ files().length ? 'Add another file' : 'Add attachments' }}</span><small>PDF, photo, Word or Excel, up to 5 files, 10 MB each, 15 MB in all</small><input type="file" multiple accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" (change)="attach($event)" /></label>
          @if (files().length) { <p class="small muted">{{ alsoEmail() ? 'They go with each email, and the' : 'The' }} letter lists them as enclosed. Each person can open them with the letter in their account. Posting it? Print them to go in the envelope.</p>@if (hasTenants()) { <p class="small">Tenants are included: check that no attachment mentions money.</p> } }
        </div>
        <ion-checkbox labelPlacement="end" [checked]="alsoEmail()" (ionChange)="alsoEmail.set($event.detail.checked)">Also email each one from the building inbox ({{ withEmail().length }} of {{ targets().length }} have an email address)</ion-checkbox>
        <div class="actions"><ion-button (click)="create()" [disabled]="!targets().length || moneyToTenants()">Create {{ targets().length }} letter{{ targets().length === 1 ? '' : 's' }}</ion-button></div>
      }
    </div>
  }`,
  styles: [`.attb { border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; margin: 12px 0; } .afile { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); font-size: 14px; overflow-wrap: anywhere; } .afile button { border: 0; background: none; color: var(--crit); font: 600 13px var(--body); cursor: pointer; min-height: 36px; } .att { position: relative; display: flex; flex-direction: column; gap: 2px; align-items: center; text-align: center; border: 1.5px dashed var(--line); border-radius: 10px; padding: 14px; margin-top: 10px; cursor: pointer; } .att:hover { border-color: var(--brand); background: var(--accent-soft); } .att span { font-weight: 600; } .att small { color: var(--muted); } .att input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
    .dreq { border: 1.5px solid var(--brand); } .dr { border-top: 1px solid var(--line); padding: 10px 0; } .dr table { font-size: 13.5px; margin: 6px 0; } .dr td { padding: 4px 8px 4px 0; border: 0; }
    .tablewrap { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 14px; } th { text-align: left; color: var(--ion-color-medium); font-weight: 600; font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--ion-color-light-shade); }
    td { padding: 8px; border-bottom: 1px solid var(--ion-color-light); } tbody tr { cursor: pointer; } tbody tr:hover { background: var(--ion-color-light); } .n { text-align: right; } .bad { color: var(--crit); font-weight: 600; } .lnk { color: var(--accent); }
    .flats { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 8px 0; } .fld { border: 1px solid var(--ion-color-light-shade); background: none; border-radius: 999px; padding: 2px 8px; margin: 2px; font-family: ui-monospace, monospace; font-size: 12px; cursor: pointer; }
    .warn { background: var(--crit-bg); color: var(--crit); border-radius: 10px; padding: 8px 12px; margin: 8px 0; } .preview { background: var(--ion-color-light); border-radius: 10px; padding: 10px 12px; margin-top: 10px; }`],
})
export class PeopleComponent {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_loadReqs = serial(this, 'loadReqs' as any);
  private api = inject(DataApi);
  /* V20: residents' requests to change their details */
  readonly reqs = signal<DetailRequest[]>([]); readonly fdt = fmtDate;
  private reqsFor = '';
  entries(o: Record<string, any>) { return Object.entries(o ?? {}); }
  lab(f: string) { return DETAIL_LABEL[f] ?? f; }
  dval(f: string, v: any) { return v == null || v === '' ? '' : f === 'help' ? (v === 'yes' ? 'Yes' : 'No') : String(v); }
  flatOf(id: string) { return this.units().find(u => u.id === id)?.unit ?? ''; }
  readonly blocksL = signal<any[]>([]);
  blockName(id: string | null) { return this.blocksL().find(b => b.id === id)?.name ?? ''; }
  async loadReqs() { this.api.list<any>('blocks', this.b().id).then(x => this.blocksL.set(x)).catch(() => undefined); this.reqs.set((await this.api.detailRequests(this.b().id).catch(() => [])).filter(r => r.status === 'Pending')); }
  async decide(r: DetailRequest, ok: boolean) {
    let why = '';
    if (ok) { if (!await this.ui.sure('Update the flat with these details?', this.entries(r.changes).map(([k, v]) => [this.lab(k), `${this.dval(k, r.before?.[k]) || 'Not given'} → ${this.dval(k, v) || 'Removed'}`]), 'Yes, approve')) return; }
    else { const w = await this.ui.ask('Reject this change', 'Say why, so the resident knows.', { placeholder: 'e.g. Please send the new address in writing' }, 'Reject'); if (w == null) return; why = w; }
    if (await this.ui.run(() => this.api.detailDecide(r.id, ok, why).then(() => true), ok ? 'Approved. The flat is updated and the resident told.' : 'Rejected. The resident has been told.')) { await this.loadReqs(); this.changed.emit(); }
  }
  private ui = inject(Ui);
  private modal = inject(ModalController);
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly changed = output<void>();
  private offReq = this.api.onChange(t => { if (t === 'detail_requests' || t === 'all') this.loadReqs(); });
  private reqEff = effect(() => { if (this.b().id !== this.reqsFor) { this.reqsFor = this.b().id; this.loadReqs(); } });
  ngOnDestroy() { this.offReq(); }
  readonly units = input<Unit[]>([]);
  readonly budget = input<BudgetLine[]>([]);
  readonly people = input<Profile[]>([]);
  readonly staff = this.session.staff; readonly money = money; readonly templates = Object.keys(TPL); readonly fields = FIELDS;
  readonly q = signal('');
  readonly shown = computed(() => { const q = this.q().toLowerCase().trim(); return q ? this.units().filter(u => `flat ${u.unit} ${u.unit_code ?? ''} ${u.leaseholder} ${u.tenant ?? ''}`.toLowerCase().includes(q)) : this.units(); });
  readonly living = computed(() => this.units().reduce((s, u) => s + (u.details?.occ ?? 0), 0));
  readonly help = computed(() => this.units().filter(u => u.details?.help === 'yes'));
  readonly short = computed(() => this.units().filter(u => { const l = leaseOf(u).left; return l != null && l < 80; }));
  /* mail merge */
  readonly mm = signal(false);
  readonly tpl = signal('Arrears reminder');
  readonly aud = signal<Aud>('arrears');
  readonly chosen = signal<string[]>([]);
  readonly subject = signal(TPL['Arrears reminder'][0]);
  readonly body = signal(TPL['Arrears reminder'][1]);
  readonly targets = computed<Target[]>(() => {
    const a = this.aud(), L: Target[] = [];
    this.units().forEach(u => {
      const lh = a === 'leaseholders' || a === 'everyone' || (a === 'arrears' && u.balance > 0) || (a === 'chosen' && this.chosen().includes(u.id));
      const tn = !!u.tenant && (a === 'tenants' || a === 'everyone');
      if (lh) L.push({ u, kind: 'leaseholder', name: u.leaseholder ?? 'Leaseholder', address: u.details?.lh_addr || `Flat ${u.unit}, ${this.b().name}` });
      if (tn) L.push({ u, kind: 'tenant', name: u.tenant!, address: `Flat ${u.unit}, ${this.b().name}` });
    });
    return L;
  });
  readonly alsoEmail = signal(false);
  readonly withEmail = computed(() => this.targets().filter(t => this.emailOf(t)));
  emailOf(t: Target) { return (t.kind === 'tenant' ? t.u.details?.t_email : t.u.details?.lh_email) || null; }
  readonly moneyToTenants = computed(() => this.targets().some(t => t.kind === 'tenant') && (/\{(balance|reference)\}/.test(this.subject() + this.body()) || MONEY.test(this.subject() + ' ' + this.body()) || this.files().some(f => MONEY.test(f.name.replace(/[_-]+/g, ' ')))));
  readonly hasTenants = computed(() => this.targets().some(t => t.kind === 'tenant'));

  left(u: Unit) { const l = leaseOf(u).left; return l == null ? 'Not recorded' : l + ' years'; }
  tone(u: Unit) { return leaseTone(leaseOf(u)); }
  flatName(u: string) { return /^\d/.test(u) ? 'Flat ' + u : u; }
  async open(u: Unit) {
    const m = await this.modal.create({ component: ResidentComponent, componentProps: { building: this.b(), unit: u, budget: this.budget() } });
    await m.present();
  }
  ref(u: Unit) { return `${CO.ref} ${this.b().name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()} ${u.unit}`; }
  fill(s: string, t: Target) {
    const mgr = this.people().find(p => p.id === this.b().lead_id);
    const v: Record<string, string> = { name: t.name, flat: t.u.unit, balance: money(Math.max(0, t.u.balance)), reference: this.ref(t.u), building: this.b().name, company: CO.trading, manager: mgr?.full_name ?? 'Your property manager', date: fmtDate(today()) };
    return s.replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m);
  }
  useTpl(t: string) { const x = TPL[t]; this.tpl.set(t); this.subject.set(x[0]); this.body.set(x[1]); if (x[2] && (this.aud() === 'tenants' || this.aud() === 'everyone')) this.aud.set('arrears'); }
  pick(id: string, on: boolean) { this.chosen.set(on ? [...new Set([...this.chosen(), id])] : this.chosen().filter(x => x !== id)); }
  addField(f: string) { this.body.set(this.body() + '{' + f + '}'); }
  /** V23.7: files added by hand to go with the letter. */
  readonly files = signal<File[]>([]);
  size(f: File) { return f.size > 1e6 ? (f.size / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(f.size / 1e3)) + ' KB'; }
  attach(e: Event) {
    const i = e.target as HTMLInputElement, L = this.files().slice();
    for (const f of [...(i.files ?? [])]) {
      if (L.length >= 5) { this.ui.say('Up to 5 attachments.', true); break; } if (f.size > 10e6) { this.ui.say(`${f.name} is over 10 MB.`, true); continue; }
      if (L.reduce((n, x) => n + x.size, f.size) > 15e6) { this.ui.say(`${f.name} takes the attachments over 15 MB, more than many mailboxes accept.`, true); continue; }
      if (!L.some(x => x.name === f.name && x.size === f.size)) L.push(f);
    }
    this.files.set(L); i.value = '';
  }
  async create() {
    const T = this.targets(); if (!this.subject().trim() || !this.body().trim()) return this.ui.say('Add a subject and the letter.', true);
    if (!await this.ui.sure(`Create ${T.length} letter${T.length === 1 ? '' : 's'}?`, [['Template', this.tpl()], ['Recipients', `${T.filter(t => t.kind === 'leaseholder').length} leaseholders, ${T.filter(t => t.kind === 'tenant').length} tenants`], ['Attachments', this.files().map(f => f.name).join(', ') || 'None'], ['Saved', "On each person's record"], ['Download', 'One PDF with every letter'], ['Email', this.alsoEmail() ? `${this.withEmail().length} emailed from the building inbox${T.length > this.withEmail().length ? `, ${T.length - this.withEmail().length} without an email address get the letter only` : ''}` : 'Not emailed']], 'Yes, create')) return;
    const batch = crypto.randomUUID(), made: Letter[] = [];
    const ok = await this.ui.run(async () => {
      const files: NoticeFile[] = []; for (const f of this.files()) files.push(await this.api.letterUpload(this.b().id, f));
      for (const t of T) {
        const subject = this.fill(this.subject(), t), body = this.fill(this.body(), t), to = this.alsoEmail() ? this.emailOf(t) : null;
        if (to) await this.api.sendEmail({ building_id: this.b().id, to_text: to, rcpts: [{ name: t.name, email: to, kind: t.kind, unit: t.u.unit }], subject, body, files });
        made.push(await this.api.insert<Letter>('letters', { building_id: this.b().id, unit_id: t.u.id, kind: t.kind, to_name: t.name, address: t.address, subject, body, template: this.tpl(), batch, date: today(), emailed: !!to, files }));
      }
      return true;
    });
    if (!ok) return;
    await lettersPdf(`Letters_${fileSafe(this.b().name)}_${fileSafe(this.tpl())}_${today()}`, made.map(l => ({ to: l.to_name, address: (l.address ?? '').split(/,\s*/), date: fmtDate(l.date), subject: l.subject, body: l.body, files: l.files?.map(f => f.name), footer: `${this.b().name} · Flat ${T.find(t => t.u.id === l.unit_id)?.u.unit}` })));
    const em = made.filter(l => l.emailed).length;
    this.ui.say(`${made.length} letters saved to each record${em ? `, ${em} emailed` : ''}`); this.mm.set(false); this.files.set([]);
  }
  async statements() {
    const owing = this.units().filter(u => u.balance > 0).length;
    const pick = await this.ui.choose('Statements of account', 'One PDF with a page for each flat.', [{ text: `All flats (${this.units().length})`, value: 'all' }, { text: `Arrears only (${owing})`, value: 'arrears' }]);
    if (!pick) return; const only = pick === 'arrears';
    const d = await statementData(this.api, this.b()), L = this.units().filter(u => !only || u.balance > 0).sort((a, z) => (+a.unit - +z.unit) || a.unit.localeCompare(z.unit));
    if (!L.length) return this.ui.say('Nobody owes anything.');
    await statementPdf(L.map(u => buildStatement(this.b(), u, d.budget, d.tx, d.manual, d.bank, d.shares, d.schedules, d.demands, d.adjustments)), this.session.label(), `Statements_${fileSafe(this.b().name)}_${only ? 'arrears_' : ''}${today()}`);
    this.ui.say(`${L.length} statement${L.length === 1 ? '' : 's'} downloaded`);
  }
  fireList() {
    const by = (a: Unit, z: Unit) => (+a.unit - +z.unit) || a.unit.localeCompare(z.unit);
    const row = (u: Unit) => [`Flat ${u.unit}`, String(u.details?.occ ?? ''), u.details?.help === 'yes' ? 'Yes: ' + (u.details.help_note ?? '') : 'No', [u.leaseholder, u.tenant].filter(Boolean).join(' / '), `${u.details?.ec_name ?? ''} ${u.details?.ec_phone ?? ''}`.trim()];
    tablePdf('Fire_list_' + fileSafe(this.b().name) + '_' + today(), 'Fire list, ' + this.b().name, `${this.living()} people living here · ${this.help().length} flats with a PEEP required (Personal Emergency Evacuation Plan)`, this.session.label(), [
      { title: 'PEEP required (Personal Emergency Evacuation Plan)', head: ['Flat', 'People', 'PEEP details', 'Names', 'Emergency contact'], body: this.help().slice().sort(by).map(row) },
      { title: 'Every flat', head: ['Flat', 'People', 'Help needed', 'Names', 'Emergency contact'], body: this.units().slice().sort(by).map(row) }]);
  }
  /** Every detail of every flat, for staff. */
  peopleExcel() {
    const by = (a: Unit, z: Unit) => (+a.unit - +z.unit) || a.unit.localeCompare(z.unit);
    styledExcel('People_' + fileSafe(this.b().name) + '_' + today(), this.session.label(), [
      { name: 'People', title: 'Units and people, ' + this.b().name, head: ['Flat', 'Unit code', 'Leaseholder', 'Leaseholder phone', 'Leaseholder email', 'Correspondence address', 'Tenant', 'Tenant phone', 'Tenant email', 'People living there', 'PEEP required', 'PEEP details', 'Emergency contact', 'Relationship', 'Emergency phone', 'Lease start', 'Term (years)', 'Lease end', 'Lease left', 'Ground rent', 'Balance', 'Payment reference', 'Asked for Direct Debit', 'Details last checked', 'Leaseholder confirmed details', 'Tenant confirmed details', 'Details change waiting', 'Block'], money: [19, 20],
        rows: this.units().slice().sort(by).map(u => { const d = u.details ?? {}, l = leaseOf(u); return [u.unit, u.unit_code ?? '', u.leaseholder ?? '', d.lh_phone ?? '', d.lh_email ?? '', d.lh_addr ?? '', u.tenant ?? '', d.t_phone ?? '', d.t_email ?? '', d.occ ?? '', d.help === 'yes' ? 'Yes' : 'No', d.help_note ?? '', d.ec_name ?? '', d.ec_rel ?? '', d.ec_phone ?? '', l.start ?? '', l.term ?? '', l.end ?? '', l.left == null ? 'Not recorded' : l.left, l.groundRent, +u.balance, payRef(this.b(), u), u.wants_dd ? 'Yes' : '', d.checked ?? '', (d as any).leaseholder_confirmed ?? '', (d as any).tenant_confirmed ?? '', this.reqs().some(r => r.unit_id === u.id) ? 'Yes' : '', this.blockName((u as any).block_id)]; }) },
      { name: 'PEEP list', title: 'PEEP required (Personal Emergency Evacuation Plan)', head: ['Flat', 'People', 'PEEP details', 'Names', 'Emergency contact', 'Emergency phone'], rows: this.help().slice().sort(by).map(u => [u.unit, u.details?.occ ?? '', u.details?.help_note ?? '', [u.leaseholder, u.tenant].filter(Boolean).join(' / '), u.details?.ec_name ?? '', u.details?.ec_phone ?? '']) },
      { name: 'Short leases', title: 'Leases under 80 years', head: ['Flat', 'Leaseholder', 'Lease end', 'Years left'], rows: this.units().filter(u => (leaseOf(u).left ?? 999) < 80).sort(by).map(u => [u.unit, u.leaseholder ?? '', leaseOf(u).end ?? '', leaseOf(u).left ?? '']) },
    ]);
  }
  peoplePdf() {
    tablePdf('People_' + fileSafe(this.b().name) + '_' + today(), 'Units and people, ' + this.b().name, `${this.units().length} flats`, this.session.label(), [
      { head: ['Flat', 'Leaseholder', 'Phone', 'Email', 'Tenant', 'People', 'Lease left', 'Balance'], body: this.units().map(u => [u.unit, u.leaseholder ?? '', u.details?.lh_phone ?? '', u.details?.lh_email ?? '', u.tenant ?? '', String(u.details?.occ ?? ''), this.left(u), money(u.balance)]) }]);
  }
}
