import { concerns, serial } from '../../shared/fresh';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonButton, IonButtons, IonContent, IonHeader, IonInput, IonMenuButton, IonSelect, IonSelectOption, IonToolbar, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, ComplianceItem, Contract, contractState, Contractor, Profile, Task, TaskFile } from '../../core/models';
import { openTask } from '../../shared/open-task';
import { Session } from '../../core/session';
import { addDays } from '../../shared/dates';
import { fmtDate, today } from '../../shared/format';
import { TopComponent } from '../../shared/top.component';
import { Ui } from '../../shared/ui';
import { tablePdf } from '../../shared/pdf';
import { styledExcel } from '../../shared/excel';

const TASK_TITLE = 'Buildings insurance renewal: get terms and check the reinstatement value';
const m0 = (n: number | null) => n == null ? 'Not recorded' : new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(n);
export const POLICY = 'Buildings insurance policy';
type Row = { b: Building; c: Contract | null; comp: ComplianceItem | null; insurer: Contractor | null; st: ReturnType<typeof contractState> | null };

/** Buildings insurance renewals for every building, and the insurance each contractor must hold, in one place. */
@Component({
  selector: 'app-insurance',
  imports: [TopComponent, RouterLink, FormsModule, IonHeader, IonToolbar, IonButtons, IonMenuButton, IonContent, IonButton, IonInput, IonSelect, IonSelectOption],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="Insurance renewals" sub="Buildings insurance for every building, and the cover each contractor must hold." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      <div class="tiles three">
        <div class="tile" [class.alert]="dueSoon()"><span>Renewals due in 60 days</span><b>{{ dueSoon() }}</b></div>
        <div class="tile"><span>Total premiums a year</span><b>{{ m0(total()) }}</b></div>
        <div class="tile" [class.alert]="conBad()"><span>Contractors with cover expired or ending</span><b>{{ conBad() }}</b></div>
      </div>

      <div class="card-pad">
        <div class="row-head"><h2>Buildings insurance</h2><div class="actions" style="margin:0"><ion-button size="small" fill="outline" (click)="pdf()">Insurance, PDF</ion-button><ion-button size="small" fill="outline" (click)="excel()">Insurance, Excel</ion-button></div></div>
        <p class="key small"><span class="k r"></span>No policy or lapsed <span class="k o"></span>Renews within 60 days <span class="k g"></span>In force. Most urgent first.</p>
        <p class="muted small">Each policy is held as a contract with the insurer and linked to the renewal in the building's compliance register. Recording a renewal updates both.</p>
        @for (r of rows(); track r.b.id) {
          <div class="item" [class.warnb]="rank(r) === 1" [class.badb]="rank(r) === 0" [class.okb]="rank(r) === 2">
            <div class="main">
              <div class="top"><a class="bl" [routerLink]="['/buildings', r.b.id]">{{ r.b.name }}</a>
                @if (r.c) { <span [class]="'pill ' + tone(r)">{{ label(r) }}</span> } @else { <span class="pill danger">No policy recorded</span> }</div>
              @if (r.c; as c) {
                <div class="grid">
                  <div><span>Insurer</span><b>{{ r.insurer?.name ?? 'Not recorded' }}</b></div>
                  <div><span>Policy no.</span><b>{{ c.ref || 'Not recorded' }}</b></div>
                  <div><span>Renews</span><b>{{ c.end_date ? fmtDate(c.end_date) : 'Not set' }}</b></div>
                  <div><span>Premium a year</span><b>{{ m0(c.annual_value) }}</b></div>
                  <div><span>Broker or contact</span><b>{{ c.contact_name || 'Not recorded' }}</b>@if (c.contact_phone) { <small>{{ c.contact_phone }}</small> }@if (c.contact_email) { <small>{{ c.contact_email }}</small> }</div>
                  <div><span>In compliance</span><b>{{ r.comp ? (r.comp.due ? 'Due ' + fmtDate(r.comp.due) : 'No date') : 'Not linked' }}</b>@if (r.comp?.last_done) { <small>Last renewed {{ fmtDate(r.comp!.last_done) }}</small> }</div>
                </div>
                @if (r.st?.noticeBy) { <p class="small muted">Get renewal terms by {{ fmtDate(r.st!.noticeBy) }} ({{ c.notice_days }} days before renewal).</p> }
                <div class="docs">
                  <span class="dl">Documents</span>
                  @for (d of docsOf(r.b.id); track d.f.id) { <button class="doc" (click)="view(d.f)" [title]="'Open ' + d.f.name">📄 {{ d.f.name }}<small>{{ fmtDate(d.f.created_at.slice(0, 10)) }}</small></button> }
                  @empty { <span class="small muted">None uploaded yet.</span> }
                  @if (session.staff()) { <label class="doc add">+ Upload policy document<input type="file" accept=".pdf,image/*,.doc,.docx" hidden (change)="upload(r, $any($event.target))"></label> }
                  @if (taskOf(r.b.id); as t) { <button class="doc link" (click)="openT(t)">Open renewal task</button> }
                </div>
              }
            </div>
            <div class="act">
              @if (session.staff()) {
                <ion-button size="small" (click)="open(r)">{{ r.c ? 'Record renewal' : 'Add policy' }}</ion-button>
                @if (r.c) { <ion-button size="small" fill="outline" (click)="task(r)">Renewal task</ion-button> }
              }
            </div>
            @if (form()?.b?.id === r.b.id && form(); as f) {
              <div class="form">
                <h3>{{ r.c ? 'Record the renewal' : 'Add the buildings insurance policy' }}</h3>
                <div class="grid2">
                  <ion-select fill="outline" label="Insurer" labelPlacement="stacked" interface="popover" [(ngModel)]="f.contractor_id">@for (k of insurers(); track k.id) { <ion-select-option [value]="k.id">{{ k.name }}</ion-select-option> }</ion-select>
                  <ion-input fill="outline" label="Policy no." labelPlacement="stacked" [(ngModel)]="f.ref" maxlength="40" />
                  <ion-input fill="outline" label="Cover starts" labelPlacement="stacked" type="date" [(ngModel)]="f.start_date" />
                  <ion-input fill="outline" label="Renews on" labelPlacement="stacked" type="date" [(ngModel)]="f.end_date" />
                  <ion-input fill="outline" label="Premium a year (£)" labelPlacement="stacked" type="number" min="0" [(ngModel)]="f.annual_value" />
                  <ion-input fill="outline" label="Broker or contact" labelPlacement="stacked" [(ngModel)]="f.contact_name" />
                  <ion-input fill="outline" label="Contact phone" labelPlacement="stacked" [(ngModel)]="f.contact_phone" />
                  <ion-input fill="outline" label="Contact email" labelPlacement="stacked" type="email" [(ngModel)]="f.contact_email" />
                </div>
                <div class="actions"><ion-button (click)="save()">Save</ion-button><ion-button fill="clear" (click)="form.set(null)">Cancel</ion-button></div>
              </div>
            }
          </div>
        } @empty { <p class="muted">No buildings.</p> }
      </div>

      <div class="card-pad">
        <h2>Contractors' insurance</h2>
        <p class="muted small">Orders cannot be raised with a contractor whose insurance has expired. Update the date on a building's Accounts tab, under Contractors.</p>
        <div class="scroll"><table>
          <thead><tr><th>Contractor</th><th>Trade</th><th>Cover expires</th><th>Status</th><th>Contracts held</th></tr></thead>
          <tbody>@for (k of cons(); track k.id) {
            <tr><td><b>{{ k.name }}</b></td><td>{{ k.trade || '' }}</td><td>{{ k.insurance_expiry ? fmtDate(k.insurance_expiry) : 'Not recorded' }}</td>
              <td><span [class]="'pill ' + insTone(k)">{{ insLabel(k) }}</span></td><td class="small">{{ held(k.id) }}</td></tr>
          }</tbody>
        </table></div>
      </div>
    </div>
  </ion-content>`,
  styles: [`
    .docs { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; margin-top: 10px; } .dl { font-size: 12px; color: var(--muted); width: 100%; }
    .doc { display: inline-flex; flex-direction: column; align-items: flex-start; border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 10px; padding: 8px 12px; font: 600 13px var(--body); cursor: pointer; text-align: left; min-height: 40px; }
    .doc small { font-weight: 400; color: var(--muted); font-size: 11px; } .doc:hover { border-color: var(--accent); } .doc.add { border-style: dashed; color: var(--accent); justify-content: center; } .doc.link { color: var(--accent); justify-content: center; }
    .item { padding: 14px 0; border-top: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 10px 14px; justify-content: space-between; }
    .item.warnb { border-left: 4px solid #e2a23b; padding-left: 10px; } .item.badb { border-left: 4px solid var(--crit); padding-left: 10px; } .item.okb { border-left: 4px solid #2f9e63; padding-left: 10px; }
    .key { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center; } .k { width: 10px; height: 10px; border-radius: 3px; display: inline-block; margin-right: -8px; } .k.r { background: var(--crit); } .k.o { background: #e2a23b; } .k.g { background: #2f9e63; }
    .main { flex: 1 1 420px; min-width: 0; } .top { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
    a.bl { color: var(--ink); font: 700 16px var(--display); text-decoration: none; } a.bl:hover { color: var(--accent); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px 14px; }
    .grid span { display: block; font-size: 12px; color: var(--muted); } .grid b { font-weight: 600; } .grid small { display: block; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
    .act { display: flex; gap: 6px; flex-wrap: wrap; align-items: flex-start; } .form { flex: 1 1 100%; padding: 12px; border: 1px solid var(--line); border-radius: 12px; margin-top: 6px; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; } .scroll { overflow-x: auto; } table { width: 100%; min-width: 560px; border-collapse: collapse; font-size: 14px; } th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--line); }
  `],
})
export class InsurancePage implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  readonly session = inject(Session);
  readonly m0 = m0; readonly fmtDate = fmtDate;
  readonly buildings = signal<Building[]>([]); readonly contracts = signal<Contract[]>([]); readonly comp = signal<ComplianceItem[]>([]); readonly cons = signal<Contractor[]>([]);
  readonly form = signal<any>(null); readonly people = signal<Profile[]>([]); private modal = inject(ModalController);
  readonly insurers = computed(() => { const L = this.cons().filter(k => /insur/i.test(k.trade ?? '') || /insur/i.test(k.name)); return L.length ? L : this.cons(); });
  readonly rows = computed<Row[]>(() => {
    const t = today();
    return this.buildings().map(b => {
      const c = this.contracts().filter(x => x.building_id === b.id && x.service === POLICY && !x.ended_on).sort((a, z) => (z.end_date ?? '').localeCompare(a.end_date ?? ''))[0] ?? null;
      const comp = this.comp().find(x => x.building_id === b.id && (c ? x.contract_id === c.id : false)) ?? this.comp().find(x => x.building_id === b.id && x.item === 'Buildings insurance renewal') ?? null;
      return { b, c, comp, insurer: c ? this.cons().find(k => k.id === c.contractor_id) ?? null : null, st: c ? contractState(c, t) : null };
    }).sort((a, z) => this.rank(a) - this.rank(z) || (a.c?.end_date ?? '0').localeCompare(z.c?.end_date ?? '0'));
  });
  readonly dueSoon = computed(() => this.rows().filter(r => !r.c || (r.c.end_date && r.c.end_date <= addDays(today(), 60))).length);
  readonly total = computed(() => this.rows().reduce((s, r) => s + (+(r.c?.annual_value ?? 0)), 0));
  readonly conBad = computed(() => this.cons().filter(k => this.insLabel(k) !== 'In date' && this.insLabel(k) !== 'Not needed').length);
  private off?: () => void;
  async ngOnInit() { await this.load(); this.off = this.api.onChange(t => { if (['contracts', 'compliance', 'contractors', 'all'].includes(t)) this.load(); if (t === 'tasks' || t === 'task_files') this.loadDocs(); }); }
  ngOnDestroy() { this.off?.(); }
  /** V15.1: documents uploaded to each building's insurance renewal task, shown on the card; tap one to open it. */
  readonly docs = signal<{ t: Task; f: TaskFile }[]>([]); private readonly rTasks = signal<Task[]>([]);
  docsOf(b: string) { return this.docs().filter(d => d.t.building_id === b); }
  taskOf(b: string) { return this.rTasks().filter(t => t.building_id === b).sort((a, z) => (z.created_at ?? '').localeCompare(a.created_at ?? ''))[0] ?? null; }
  async view(f: TaskFile) {
    const w = window.open('', '_blank');
    const url = await this.api.fileUrl(f).catch(() => null);
    if (!url) { w?.close(); this.ui.say('That document could not be opened.', true); return; }
    if (w) w.location.href = url; else location.href = url;
  }
  openT(t: Task) { openTask(this.modal, t, this.people()); }
  async upload(r: Row, input: HTMLInputElement) {
    const file = input.files?.[0]; input.value = ''; if (!file) return;
    if (file.size > 20 * 1024 * 1024) { this.ui.say('That file is over 20 MB.', true); return; }
    let t: Task | null = this.taskOf(r.b.id);
    if (!t) {
      if (!await this.ui.sure('Upload the policy document?', [['Building', r.b.name], ['Document', file.name], ['Kept on', 'A new buildings insurance renewal task for this building, so the whole team can open it']], 'Yes, upload')) return;
      t = await this.ui.run(() => this.api.createTask({ building_id: r.b.id, title: TASK_TITLE, category: 'Finance', priority: 'Medium', due: r.st?.noticeBy && r.st.noticeBy > today() ? r.st.noticeBy : addDays(today(), 30), visibility: 'Internal', description: null,
        internal_note: `Policy ${r.c?.ref ?? ''} with ${r.insurer?.name ?? 'the insurer'}${r.c?.end_date ? ', renews ' + fmtDate(r.c.end_date) : ''}.`, owner_id: this.session.me()?.id ?? null } as any)) ?? null;
      if (!t) return;
    }
    if (await this.ui.run(() => this.api.addFile(t!.id, file), 'Document uploaded')) await this.loadDocs();
  }
  private async loadDocs() {
    if (!this.session.staff()) return;
    const T = (await this.api.tasks({}).catch(() => [] as Task[])).filter(t => /^Buildings insurance (renewal|policy)/i.test(t.title));
    this.rTasks.set(T);
    const F = await Promise.all(T.map(t => this.api.files(t.id).then(fs => fs.map(f => ({ t, f }))).catch(() => [])));
    this.docs.set(F.flat().sort((a, z) => z.f.created_at.localeCompare(a.f.created_at)));
  }
  async load() {
    this.loadDocs(); if (!this.people().length) this.api.people().then(p => this.people.set(p)).catch(() => null);
    const B = await this.api.buildings();
    const [C, K, cons] = await Promise.all([Promise.all(B.map(b => this.api.list<Contract>('contracts', b.id).catch(() => []))), Promise.all(B.map(b => this.api.list<ComplianceItem>('compliance', b.id).catch(() => []))), this.api.contractors().catch(() => [])]);
    this.buildings.set(B); this.contracts.set(C.flat()); this.comp.set(K.flat()); this.cons.set(cons);
  }
  /** Most urgent first: no policy or lapsed (red), then renewal due within 60 days (orange), then in force (green). */
  rank(r: Row) { if (!r.c || r.st?.state === 'Expired') return 0; if (this.soon(r)) return 1; return 2; }
  soon(r: Row) { return !!r.c?.end_date && r.c.end_date <= addDays(today(), 60); }
  label(r: Row) { const s = r.st!; if (s.state === 'Live' && this.soon(r)) return `Renews in ${s.daysLeft} days`; if (s.state === 'Give notice') return `Renews in ${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'}`; if (s.state === 'Expired') return 'Lapsed'; if (s.state === 'Live' && s.daysLeft != null) return `In force, ${s.daysLeft} days left`; return s.state; }
  tone(r: Row) { const s = r.st!.state; return s === 'Expired' ? 'danger' : s === 'Give notice' || this.soon(r) ? 'warning' : 'success'; }
  insLabel(k: Contractor) { if (/insur/i.test(k.trade ?? '')) return 'Not needed'; if (!k.insurance_expiry) return 'Not recorded'; if (k.insurance_expiry < today()) return 'Expired'; if (k.insurance_expiry <= addDays(today(), 30)) return 'Ends within 30 days'; return 'In date'; }
  insTone(k: Contractor) { const l = this.insLabel(k); return l === 'Expired' || l === 'Not recorded' ? 'danger' : l.startsWith('Ends') ? 'warning' : 'success'; }
  held(id: string) { const L = this.contracts().filter(c => c.contractor_id === id && !c.ended_on); const names = [...new Set(L.map(c => this.buildings().find(b => b.id === c.building_id)?.name).filter(Boolean))]; return L.length ? `${L.length} on ${names.join(', ')}` : 'None'; }
  open(r: Row) {
    const c = r.c, start = c?.end_date ?? today();
    this.form.set({ b: r.b, c, comp: r.comp, contractor_id: c?.contractor_id ?? this.insurers()[0]?.id ?? null, ref: c?.ref ?? '', start_date: start, end_date: addDays(start, 365),
      annual_value: c?.annual_value ?? null, contact_name: c?.contact_name ?? '', contact_phone: c?.contact_phone ?? '', contact_email: c?.contact_email ?? '' });
  }
  async save() {
    const f = this.form(); if (!f) return;
    if (!f.contractor_id) return this.ui.say('Choose the insurer.', true);
    if (!f.start_date || !f.end_date || f.end_date <= f.start_date) return this.ui.say('The renewal date must be after the start date.', true);
    const prem = f.annual_value === null || f.annual_value === '' ? null : Math.round(+f.annual_value * 100) / 100;
    const ins = this.cons().find(k => k.id === f.contractor_id)?.name ?? '';
    const lines: [string, string][] = [['Building', f.b.name], ['Insurer', ins], ['Policy no.', f.ref || 'Not given'], ['Cover', `${fmtDate(f.start_date)} to ${fmtDate(f.end_date)}`], ['Premium a year', m0(prem)]];
    if (f.c && f.c.annual_value != null && prem != null) lines.push(['Change in premium', `${m0(+f.c.annual_value)} to ${m0(prem)}`]);
    lines.push(['What happens', f.c ? 'The policy is updated and the renewal in compliance is marked done today and moved to ' + fmtDate(f.end_date) : 'The policy is added and linked to the renewal in compliance']);
    if (!await this.ui.sure(f.c ? 'Record this renewal?' : 'Add this policy?', lines, 'Yes, save')) return;
    const patch: Partial<Contract> = { contractor_id: f.contractor_id, ref: (f.ref ?? '').trim() || null, start_date: f.start_date, end_date: f.end_date, annual_value: prem,
      contact_name: (f.contact_name ?? '').trim() || null, contact_phone: (f.contact_phone ?? '').trim() || null, contact_email: (f.contact_email ?? '').trim() || null };
    const c = await this.ui.run(() => f.c ? this.api.update<Contract>('contracts', f.c.id, patch)
      : this.api.insert<Contract>('contracts', { ...patch, building_id: f.b.id, service: POLICY, heading: 'Insurance', renewal: 'Fixed term', notice_days: 60 }), f.c ? 'Renewal recorded' : 'Policy added');
    if (!c) return;
    const comp = f.comp ?? this.comp().find(x => x.building_id === f.b.id && x.item === 'Buildings insurance renewal');
    if (comp) await this.ui.run(() => this.api.update<ComplianceItem>('compliance', comp.id, { contract_id: c.id, due: f.end_date, ...(f.c ? { last_done: today() } : {}) }));
    this.form.set(null); this.load();
  }
  private st(r: Row) { return !r.c ? 'No policy' : this.rank(r) === 0 ? 'Lapsed' : this.rank(r) === 1 ? 'Renewal due' : 'In force'; }
  async pdf() {
    await this.ui.run(() => tablePdf('Insurance_renewals', 'Insurance renewals', `As at ${fmtDate(today())} · premiums a year ${m0(this.total())}`, this.session.label(), [
      { title: 'Buildings insurance', head: ['Building', 'Insurer', 'Policy no.', 'Renews', 'Premium a year', 'Broker or contact', 'Status'], body: this.rows().map(r => [r.b.name, r.insurer?.name ?? '', r.c?.ref ?? '', r.c?.end_date ? fmtDate(r.c.end_date) : '', m0(r.c?.annual_value ?? null), [r.c?.contact_name, r.c?.contact_phone].filter(Boolean).join(', '), this.st(r)]) },
      { title: "Contractors' insurance", head: ['Contractor', 'Trade', 'Cover expires', 'Status', 'Contracts held'], body: this.cons().map(k => [k.name, k.trade ?? '', k.insurance_expiry ? fmtDate(k.insurance_expiry) : 'Not recorded', this.insLabel(k), this.held(k.id)]) }]));
  }
  async excel() {
    await this.ui.run(() => styledExcel('Insurance_renewals', this.session.label(), [
      { name: 'Buildings insurance', title: 'Buildings insurance renewals', head: ['Building', 'Insurer', 'Policy no.', 'Cover starts', 'Renews', 'Premium a year', 'Broker or contact', 'Phone', 'Email', 'Status'], money: [5], total: true,
        rows: this.rows().map(r => [r.b.name, r.insurer?.name ?? '', r.c?.ref ?? '', r.c?.start_date ?? '', r.c?.end_date ?? '', r.c?.annual_value == null ? null : +r.c.annual_value, r.c?.contact_name ?? '', r.c?.contact_phone ?? '', r.c?.contact_email ?? '', this.st(r)]) },
      { name: "Contractors' insurance", title: "Contractors' insurance", head: ['Contractor', 'Trade', 'Cover expires', 'Status', 'Contracts held'], rows: this.cons().map(k => [k.name, k.trade ?? '', k.insurance_expiry ?? 'Not recorded', this.insLabel(k), this.held(k.id)]) }]));
  }
  async task(r: Row) {
    const c = r.c!, due = r.st?.noticeBy && r.st.noticeBy > today() ? r.st.noticeBy : addDays(today(), 7);
    if (!await this.ui.sure('Create a renewal task?', [['Building', r.b.name], ['Work', 'Buildings insurance renewal: get terms and check the reinstatement value'], ['Due', fmtDate(due)]], 'Yes, create')) return;
    await this.ui.run(() => this.api.createTask({ building_id: r.b.id, title: TASK_TITLE, category: 'Finance', priority: 'High', due, visibility: 'Internal',
      description: null, internal_note: `Policy ${c.ref ?? ''} with ${r.insurer?.name ?? 'the insurer'} renews ${c.end_date ? fmtDate(c.end_date) : ''}. Premium ${m0(c.annual_value)}. Contact: ${c.contact_name ?? ''} ${c.contact_phone ?? ''}`.trim(), owner_id: this.session.me()?.id ?? null }), 'Task created');
  }
}
