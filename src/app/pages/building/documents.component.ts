import { LetterFilesComponent } from '../../shared/letter-files.component';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonTextarea, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Doc, DOC_CATS, Letter, Profile } from '../../core/models';
import { Session } from '../../core/session';
import { addDays } from '../../shared/dates';
import { DraftTasksComponent } from '../../shared/draft-tasks.component';
import { fmtDate, today } from '../../shared/format';
import { draftFromReport, DraftTask, pdfText } from '../../shared/survey';
import { Ui } from '../../shared/ui';
import { DOC_ACCEPT, fileSize, openDocument } from '../../shared/open-document';
import { Period } from '../../shared/period';
import { PeriodComponent } from '../../shared/period.component';
import { fileSafe, lettersPdf, tablePdf } from '../../shared/pdf';

const REPORTS = ['Fire risk assessment', 'Building survey', 'Asbestos survey', 'Health and safety assessment', 'Contractor report', 'Other report'];

/** Documents, plus upload a survey or report and turn each issue found into a work. */
@Component({
  selector: 'app-documents',
  imports: [LetterFilesComponent, FormsModule, IonList, IonItem, IonLabel, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea, PeriodComponent],
  template: `
  @if (staff()) {
    <div class="card-pad">
      <div class="row-head"><h2>Upload a survey or report</h2></div>
      <p class="muted small">Fire risk assessments, building surveys, asbestos reports, contractor reports. Each issue found becomes a draft work for you to check before anything is created. The file is kept in the list below.</p>
      <div class="actions">
        <label class="pick">Choose PDF or text file<input type="file" accept=".pdf,.txt,application/pdf,text/plain" (change)="pick($event)"></label>
        @if (fileName()) { <span class="small"><b>{{ fileName() }}</b>{{ busy() ? ' · reading…' : '' }}</span> }
      </div>
      <ion-textarea class="jfm-gap" label="Or paste the findings" labelPlacement="stacked" fill="outline" rows="4" [(ngModel)]="paste" placeholder="Paste the recommendations or action plan" />
      <div class="grid2"><ion-select class="jfm-gap" label="Report type" labelPlacement="stacked" interface="popover" [(ngModel)]="kind">@for (r of reports; track r) { <ion-select-option [value]="r">{{ r }}</ion-select-option> }</ion-select></div>
      <div class="actions"><ion-button (click)="find()" [disabled]="busy()">Find issues</ion-button>@if (file()) { <ion-button fill="outline" (click)="keepOnly()" [disabled]="busy()">Only keep the file</ion-button> }</div>
    </div>
  }
  @if (!staff()) {
    <div class="card-pad">
      <div class="row-head"><h2>Letters to you</h2></div>
      <ion-list lines="full">
        @for (l of letters(); track l.id) { <ion-item><ion-label class="ion-text-wrap"><h3>{{ l.subject }}</h3><p>{{ fmtDate(l.date) }}</p><app-letter-files [files]="l.files" /></ion-label><ion-button slot="end" size="small" fill="outline" (click)="letterPdf(l)">PDF</ion-button></ion-item> }
        @empty { <ion-item><ion-label class="muted">No letters yet.</ion-label></ion-item> }
      </ion-list>
    </div>
  }
  <div class="card-pad">
    <div class="row-head"><h2>Documents</h2><app-period /><ion-button size="small" fill="outline" (click)="listPdf()">Documents list, PDF</ion-button>@if (staff()) { <ion-button size="small" fill="outline" (click)="adding.set(!adding())">{{ adding() ? 'Cancel' : 'Add document' }}</ion-button> }</div>
    @if (adding()) {
      <label class="pick wide">{{ dFile() ? dFile()!.name : 'Choose the file (PDF, photo, Word or Excel, up to 25 MB)' }}<input type="file" [accept]="accept" (change)="pickDoc($event)"></label>
      <div class="grid2">
        <ion-input label="Name" labelPlacement="stacked" [(ngModel)]="dName" maxlength="120" />
        <ion-select label="Category" labelPlacement="stacked" interface="popover" [(ngModel)]="dCat">@for (c of cats; track c) { <ion-select-option [value]="c">{{ c }}</ion-select-option> }</ion-select>
        <ion-select label="Who can see it" labelPlacement="stacked" interface="popover" [(ngModel)]="dVis">@for (v of vis; track v) { <ion-select-option [value]="v">{{ v }}</ion-select-option> }</ion-select>
      </div>
      @if (dVis !== 'Staff') { <p class="small warn">{{ dVis === 'All residents' ? 'Every leaseholder and tenant can open this file. Check it shows no costs or personal details.' : 'Every leaseholder can open this file. Check it shows no personal details.' }}</p> }
      <div class="actions"><ion-button (click)="addDoc()" [disabled]="busy()">{{ busy() ? 'Saving…' : dFile() ? 'Save document' : 'Save without a file' }}</ion-button></div>
    }
    <ion-list lines="full">
      @for (d of sorted(); track d.id) {
        <ion-item><div class="doc">
          <div class="dt"><h3>{{ d.name }}</h3><p class="small muted">{{ d.category }} · {{ fmtDate(d.date) }}{{ d.size_bytes ? ' · ' + fileSize(d.size_bytes) : '' }}@if (staff()) { · <span [class]="'pill ' + (d.visibility === 'Staff' ? 'warning' : '')">{{ d.visibility }}</span> }</p></div>
          <div class="actions da">@if (d.storage_path) { <ion-button size="small" (click)="open(d)">Open</ion-button> } @else if (session.canEdit()) { <label class="pick sm">Add the file<input type="file" [accept]="accept" (change)="attach(d, $event)"></label> }
            @if (session.canEdit()) { <ion-button size="small" fill="outline" (click)="change(d)">{{ ed()?.id === d.id ? 'Close' : 'Change' }}</ion-button> }</div>
          @if (ed(); as e) { @if (e.id === d.id) {
            <div class="edit"><div class="grid2">
              <ion-input label="Name" labelPlacement="stacked" fill="outline" [(ngModel)]="e.name" maxlength="120" />
              <ion-select label="Category" labelPlacement="stacked" fill="outline" interface="popover" [(ngModel)]="e.category">@for (c of cats; track c) { <ion-select-option [value]="c">{{ c }}</ion-select-option> }</ion-select>
              <ion-select label="Who can see it" labelPlacement="stacked" fill="outline" interface="popover" [(ngModel)]="e.visibility">@for (v of vis; track v) { <ion-select-option [value]="v">{{ v }}</ion-select-option> }</ion-select></div>
              <div class="actions"><ion-button size="small" (click)="saveChange(d)">Save</ion-button><ion-button size="small" fill="clear" color="danger" (click)="removeDoc(d)">Remove</ion-button></div></div> } }
        </div></ion-item>
      } @empty { <ion-item><ion-label class="muted">{{ docs().length ? 'None in this period.' : 'No documents yet.' }}</ion-label></ion-item> }
    </ion-list>
    @if (older(); as n) { <ion-button size="small" fill="clear" (click)="period.set('all')">Show {{ n }} older document{{ n === 1 ? '' : 's' }}</ion-button> }
  </div>`,
  styles: [`.actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 12px 0 4px; } .jfm-gap { display: block; margin-top: 18px; } .grid2 { margin-top: 6px; }
    .pick { border: 1px solid var(--ion-color-light-shade); border-radius: 8px; padding: 8px 12px; cursor: pointer; font-weight: 600; } .pick input { display: none; } .pick.wide { display: block; border-style: dashed; padding: 16px; text-align: center; margin-top: 12px; overflow-wrap: anywhere; } .pick.sm { font-size: 13px; padding: 7px 12px; }
    .doc { width: 100%; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 14px; padding: 12px 0; } .dt { flex: 1 1 240px; min-width: 0; } .dt h3 { margin: 0 0 4px; font: 600 16px/1.35 var(--body); overflow-wrap: anywhere; } .dt p { margin: 0; } .da { margin: 0; } .edit { flex: 1 1 100%; } .edit .grid2 { gap: 14px; margin-top: 12px; } .warn { background: var(--warn-bg); color: var(--warn); border-radius: 9px; padding: 8px 12px; }`],
})
export class DocumentsComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private modal = inject(ModalController);
  readonly session = inject(Session);
  readonly b = input.required<Building>();
  readonly staff = this.session.staff; readonly fmtDate = fmtDate;
  readonly reports = REPORTS; readonly cats = DOC_CATS; readonly vis = ['Staff', 'Leaseholders', 'All residents'];
  readonly docs = signal<Doc[]>([]);
  readonly letters = signal<Letter[]>([]);
  readonly period = inject(Period);
  readonly older = computed(() => this.docs().length - this.sorted().length);
  /** The list as shown: residents only ever get what they are allowed to see. */
  listPdf() {
    const L = this.sorted(), st = this.staff();
    tablePdf('Documents_' + fileSafe(this.b().name) + '_' + today(), 'Documents, ' + this.b().name, `${L.length} documents · ${this.period.name()}`, this.session.label(),
      [{ head: st ? ['Document', 'Category', 'Date', 'Who can see it', 'Added by', 'Added on', 'File'] : ['Document', 'Category', 'Date'], body: L.map(d => st ? [d.name, d.category, fmtDate(d.date), d.visibility, this.who(d.created_by), d.created_at ? fmtDate(d.created_at.slice(0, 10)) : '', d.storage_path ? 'Attached' : 'Record only'] : [d.name, d.category, fmtDate(d.date)]) },
       ...(!st && this.letters().length ? [{ title: 'Letters to you', head: ['Letter', 'Date'], body: this.letters().map(l => [l.subject, fmtDate(l.date)]) }] : [])]);
  }
  who(id: string | null) { const p = this.people().find(x => x.id === id); return p ? p.full_name : ''; }
  readonly people = input<Profile[]>([]);
  readonly sorted = computed(() => this.docs().filter(d => this.period.in(d.date)).sort((a, z) => z.date.localeCompare(a.date)));
  readonly adding = signal(false); readonly busy = signal(false); readonly fileName = signal('');
  /** V23.12: the file itself is kept, not only its name. */
  readonly file = signal<File | null>(null); readonly dFile = signal<File | null>(null); readonly accept = DOC_ACCEPT; readonly fileSize = fileSize;
  readonly ed = signal<{ id: string; name: string; category: string; visibility: Doc['visibility'] } | null>(null);
  text = ''; paste = ''; kind = REPORTS[0]; dName = ''; dCat = 'General'; dVis: Doc['visibility'] = 'Staff';
  private off = this.api.onChange(t => { if (t === 'documents' || t === 'letters' || t === 'all') this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() {
    this.docs.set(await this.api.list<Doc>('documents', this.b().id));
    if (!this.staff()) this.letters.set((await this.api.list<Letter>('letters', this.b().id)).sort((a, z) => z.date.localeCompare(a.date)));
  }
  letterPdf(l: Letter) { lettersPdf(`Letter_${fileSafe(this.b().name)}_${l.date}`, [{ to: l.to_name, address: (l.address ?? '').split(/,\s*/), date: fmtDate(l.date), subject: l.subject, body: l.body, footer: this.b().name }]); }

  async pick(e: Event) {
    const el = e.target as HTMLInputElement, f = el.files?.[0]; el.value = ''; if (!f) return;
    if (f.size > 25 * 1024 * 1024) return this.ui.say('That file is over 25 MB.', true);
    this.fileName.set(f.name); this.file.set(f); this.text = ''; this.busy.set(true);
    try { this.text = /\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? await pdfText(f) : await f.text(); this.ui.say(this.text.trim() ? 'File read. Press Find issues.' : 'No text found. It may be a scan. Paste the findings, or press Only keep the file.', !this.text.trim()); }
    catch { this.ui.say('That file could not be read here. Paste the findings, or press Only keep the file.', true); }
    finally { this.busy.set(false); }
  }
  async find() {
    const text = (this.text + '\n' + this.paste).trim(); if (!text) return this.ui.say('Choose a file or paste the findings first.', true);
    const name = this.fileName() || this.kind + ' (pasted)', drafts = draftFromReport(text, this.kind, name), real = !(drafts.length === 1 && drafts[0].title === this.kind + ' actions');
    const m = await this.modal.create({ component: DraftTasksComponent, componentProps: { heading: 'Create works from ' + this.kind.toLowerCase(), subtitle: name + ' · ' + this.b().name,
      message: real ? `${drafts.length} issue${drafts.length === 1 ? ' was' : 's were'} found. Check each one, untick anything not needed, then confirm.` : 'No clear issues were found. Here is one work to review the report.', drafts } });
    await m.present(); const r = await m.onDidDismiss<DraftTask[]>(); if (r.role !== 'confirm' || !r.data?.length) return;
    const ok = await this.ui.run(async () => {
      await this.api.addDocument({ building_id: this.b().id, name, category: 'Surveys and reports', visibility: 'Staff', date: today() }, this.file());   // first, so no works are made from a report that was not kept
      for (const t of r.data!) await this.api.createTask({ building_id: this.b().id, title: t.title.trim(), category: t.category, priority: t.priority, due: addDays(today(), t.priority === 'High' || t.priority === 'Critical' ? 7 : 28),
        visibility: 'Internal', description: null, internal_note: t.note.trim() || null, owner_id: null, source: `Raised from ${this.kind}: ${name}` });
      return true;
    });
    if (ok) { this.ui.say(`${r.data.length} work${r.data.length === 1 ? '' : 's'} created in Works. The report is kept under Surveys and reports.`); this.clear(); }
  }
  async addDoc() {
    const name = this.dName.trim(); if (!name) return this.ui.say('Give the document a name.', true);
    const f = this.dFile();
    if (this.dVis !== 'Staff' && f && !await this.ui.sure('Share this document?', [['Document', name], ['File', f.name], ['Who can open it', this.dVis === 'All residents' ? 'Every leaseholder and tenant' : 'Every leaseholder']], 'Yes, share')) return;
    this.busy.set(true);
    try { if (await this.ui.run(() => this.api.addDocument({ building_id: this.b().id, name, category: this.dCat, visibility: this.dVis, date: today() }, f), f ? 'Document saved' : 'Saved without a file')) { this.dName = ''; this.dFile.set(null); this.dVis = 'Staff'; this.adding.set(false); this.load(); } } finally { this.busy.set(false); }
  }
  private clear() { this.text = ''; this.paste = ''; this.fileName.set(''); this.file.set(null); this.load(); }
  /** A report with nothing to turn into works, or a scan: keep it all the same. */
  async keepOnly() {
    const f = this.file(); if (!f) return; this.busy.set(true);
    try { if (await this.ui.run(() => this.api.addDocument({ building_id: this.b().id, name: f.name, category: 'Surveys and reports', visibility: 'Staff', date: today() }, f), 'Kept under Surveys and reports. No works were created.')) this.clear(); } finally { this.busy.set(false); }
  }
  pickDoc(e: Event) { const el = e.target as HTMLInputElement, f = el.files?.[0]; el.value = ''; if (!f) return; if (f.size > 25 * 1048576) { this.ui.say('That file is over 25 MB.', true); return; } this.dFile.set(f); if (!this.dName.trim()) this.dName = f.name.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 120); }
  async attach(d: Doc, e: Event) { const el = e.target as HTMLInputElement, f = el.files?.[0]; el.value = ''; if (!f) return;
    if (d.visibility !== 'Staff' && !await this.ui.sure('Share this file?', [['Document', d.name], ['File', f.name], ['Who can open it', d.visibility === 'All residents' ? 'Every leaseholder and tenant' : 'Every leaseholder']], 'Yes, share')) return;
    if (await this.ui.run(() => this.api.attachDocument(d, f), 'File added')) this.load(); }
  open(d: Doc) { return openDocument(this.api, this.ui, d); }
  change(d: Doc) { this.ed.set(this.ed()?.id === d.id ? null : { id: d.id, name: d.name, category: d.category, visibility: d.visibility }); }
  async saveChange(d: Doc) {
    const e = this.ed()!, name = e.name.trim(); if (!name) return this.ui.say('Give the document a name.', true);
    if (e.visibility !== d.visibility && !await this.ui.sure('Change who can see it?', [['Document', name], ['From', d.visibility], ['To', e.visibility], ...(e.visibility === 'All residents' ? [['Check', 'Every leaseholder and tenant can open it, so it must show no costs or personal details'] as [string, string]] : [])], 'Yes, change')) return;
    if (await this.ui.run(() => this.api.update<Doc>('documents', d.id, { name, category: e.category, visibility: e.visibility }), 'Document saved')) { this.ed.set(null); this.load(); }
  }
  async removeDoc(d: Doc) {
    if (!await this.ui.sure('Remove this document?', [['Document', d.name], ['What happens', (d.storage_path ? 'The file is deleted and cannot be brought back. ' : '') + 'The building\'s history still shows it was here.']], 'Yes, remove')) return;
    if (await this.ui.run(() => this.api.removeDocument(d).then(() => true), 'Document removed')) { this.ed.set(null); this.load(); }
  }
}
