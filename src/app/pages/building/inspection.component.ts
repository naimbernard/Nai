import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonItem, IonLabel, IonList, IonProgressBar, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, CheckResult, Inspection, isStaff, Profile, PurchaseOrder, STAGES, Task } from '../../core/models';
import { Session } from '../../core/session';
import { HIGH_KEYS, SOP_ITEMS, SOP_NAME, SOP_SECTIONS } from '../../core/sop';
import { addDays } from '../../shared/dates';
import { fmtDate, today, when } from '../../shared/format';
import { openTask } from '../../shared/open-task';
import { fileSafe, PdfSection, tablePdf } from '../../shared/pdf';
import { inspectionPdf } from '../../shared/inspection-pdf';
import { Ui } from '../../shared/ui';
import { Period } from '../../shared/period';
import { PeriodComponent } from '../../shared/period.component';
import { isNative, nativePhoto } from '../../shared/native';

const RES: Record<CheckResult, string> = { ok: 'OK', issue: 'Issue', na: 'N/A' };

/** Site inspection: one standard SOP for every building. Issues become works, works that now pass are closed. Records download as PDF only. */
import { raiseOrder } from '../../shared/raise-order.component';
@Component({
  selector: 'app-inspection',
  imports: [FormsModule, IonButton, IonList, IonItem, IonLabel, IonSegment, IonSegmentButton, IonInput, IonProgressBar, IonSelect, IonSelectOption, PeriodComponent],
  template: `
  <div class="monthly" [class.done]="monthDone()" [class.due]="!monthDone()">
    <b>Monthly inspection, {{ monthName() }}:</b>
    @if (monthDone(); as d) { done {{ fmtDate(d.completed_at!.slice(0, 10)) }} by {{ name(d.completed_by) }}. Next due in {{ nextMonth() }}. }
    @else { due by {{ fmtDate(monthEnd()) }} ({{ daysLeft() }} day{{ daysLeft() === 1 ? '' : 's' }} left). }
    @if (missedLast()) { <span class="missed">{{ lastMonthName() }} was not inspected.</span> }
    <span class="std">Every building is inspected once a month as standard.</span>
  </div>
  @if (open(); as i) {
    <div class="card-pad">
      <div class="row-head"><h2>Site inspection in progress</h2><span class="pill">{{ done() }} of {{ items.length }} checked</span></div>
      <p class="muted small">Started by {{ name(i.started_by) }} {{ when(i.started_at) }}. Saved as you go, so you can stop and carry on later.</p>
      <ion-progress-bar [value]="done() / items.length" />
      @for (sec of sections; track sec) {
        <h3>{{ sec }}</h3>
        <ion-list lines="full">
          @for (x of bySec(sec); track x.key) {
            <ion-item [class.issue]="i.items[x.key]?.st === 'issue'" [id]="'chk-' + x.key">
              <ion-label class="ion-text-wrap">
                <h3>{{ x.label }}</h3><p>{{ x.guide }}</p>
                <ion-segment [value]="i.items[x.key]?.st ?? ''" (ionChange)="mark(x.key, $any($event.detail.value))">
                  <ion-segment-button value="ok"><ion-label>OK</ion-label></ion-segment-button>
                  <ion-segment-button value="issue"><ion-label>Issue</ion-label></ion-segment-button>
                  <ion-segment-button value="na"><ion-label>N/A</ion-label></ion-segment-button>
                </ion-segment>
                @if (i.items[x.key]; as it) {
                  <ion-input fill="outline" [placeholder]="it.st === 'issue' ? 'What is wrong? (needed)' : 'Note (optional)'" [value]="it.note" (ionChange)="note(x.key, $event.detail.value)" maxlength="140" />
                  @if (it.st) {
                    <div class="actions">
                      @if (it.st === 'issue') { <ion-button size="small" fill="outline" (click)="orderNow(x)">Raise works order</ion-button> }
                      @if (native) { <ion-button size="small" fill="outline" (click)="snap(x.key)">📷 Take photo</ion-button> }
                      @else { <label class="cam">📷 Take photo or video<input type="file" accept="image/*,video/*" capture="environment" (change)="pics(x.key, $event)"></label> }
                      <label class="cam">From gallery<input type="file" accept="image/*,video/*" multiple (change)="pics(x.key, $event)"></label>
                      @if (pending()[x.key]?.length) { <span class="small">✓ {{ pending()[x.key].length }} confirmed, {{ it.st === 'issue' ? 'added to the work' : 'kept as evidence on the inspection record' }} when you finish</span> }
                    </div>
                    @if (waiting()[x.key]?.length) {
                      <div class="wait">
                        <p class="small"><b>{{ waiting()[x.key].length }} not confirmed yet</b></p>
                        <div class="thumbs">@for (m of waiting()[x.key]; track m.url; let n = $index) {
                          <span class="th">@if (m.file.type.startsWith('video')) { <video [src]="m.url" muted></video> } @else { <img [src]="m.url" alt="Photo waiting to be confirmed" /> }<button (click)="drop(x.key, n)" [attr.aria-label]="'Remove ' + m.file.name">×</button></span>
                        }</div>
                        <div class="actions"><ion-button size="small" (click)="confirmMedia(x.key)">Confirm upload and move on</ion-button><ion-button size="small" fill="clear" color="danger" (click)="discard(x.key)">Discard all</ion-button></div>
                      </div>
                    }
                  }
                  <p class="small">{{ it.by }} · {{ when(it.at) }}</p>
                }
              </ion-label>
            </ion-item>
          }
        </ion-list>
      }
      <div class="actions"><ion-button (click)="finish()" [disabled]="done() < items.length || waitingCount() > 0">Finish inspection</ion-button>@if (done() < items.length) { <span class="small muted">{{ items.length - done() }} checks left</span> }@if (waitingCount()) { <span class="small bad">{{ waitingCount() }} photo{{ waitingCount() === 1 ? '' : 's' }} or video{{ waitingCount() === 1 ? '' : 's' }} still to confirm or discard</span> }</div>
    </div>
  } @else if (staff()) {
    <div class="card-pad">
      <div class="row-head"><h2>Site inspection</h2><span class="pill">{{ sop }}</span></div>
      <p class="muted">Walk the building and check each item. When you finish, issues become works in this building, and inspection works that now pass are closed.</p>
      <ion-button (click)="start()">Start site inspection</ion-button>
    </div>
  }

  <div class="card-pad">
    <div class="row-head"><h2>Inspection records</h2><app-period />@if (past().length) { <ion-button fill="outline" size="small" (click)="pdfAll()">All inspections, PDF</ion-button> }</div>
    @for (i of past(); track i.id) {
      <div class="rec" [attr.data-spot]="i.id">
        <div class="row-head"><b>{{ fmtDate(i.completed_at!.slice(0, 10)) }}</b>
          <div class="actions" style="margin:0"><span class="pill success">{{ count(i, 'ok') }} OK</span>@if (count(i, 'issue')) { <span class="pill danger">{{ count(i, 'issue') }} issues</span> }@if (count(i, 'na')) { <span class="pill">{{ count(i, 'na') }} N/A</span> }</div>
        </div>
        <p class="small">Completed by {{ name(i.completed_by) }} {{ when(i.completed_at!) }} · works: {{ i.result?.raised?.length ?? 0 }} raised, {{ i.result?.updated?.length ?? 0 }} updated, {{ i.result?.closed?.length ?? 0 }} closed</p>
        <div class="actions"><ion-button size="small" (click)="pdf(i)">Download PDF</ion-button></div>
        @if (issues(i).length) {
          <p class="lbl">ISSUES FROM THIS INSPECTION</p>
          @for (t of issues(i); track t.id) {
            <div class="iss">
              <div><b>{{ t.title }}</b><br><span class="small muted">{{ stages[t.stage] }} · {{ t.owner_id ? 'Responsible: ' + name(t.owner_id) : 'Nobody responsible yet' }}</span></div>
              <div class="actions" style="margin:0">
                @if (t.stage < 4) {
                  <ion-select interface="popover" placeholder="Assign to" [value]="t.owner_id" (ionChange)="assign(t, $event.detail.value)" aria-label="Assign to">
                    @for (p of colleagues(); track p.id) { <ion-select-option [value]="p.id">{{ p.short_name }} ({{ p.title }})</ion-select-option> }
                  </ion-select>
                }
                @if (t.stage < 4) { <ion-button size="small" fill="outline" (click)="order(t, i)">Raise works order</ion-button> }
                <ion-button size="small" fill="clear" (click)="openT(t)">Open</ion-button>
              </div>
            </div>
          }
        }
        <details><summary>Full record</summary>
          @for (x of items; track x.key) { <p class="small"><b>{{ x.label }}</b>: {{ res(i, x.key) }}@if (i.items[x.key]?.note) { · {{ i.items[x.key].note }} }</p> }
        </details>
      </div>
    } @empty { <p class="muted">No inspections recorded yet.</p> }
  </div>`,
  styles: [`.monthly { border-radius: 12px; padding: 10px 14px; margin: 0 0 12px; font-size: 14px; border: 1px solid var(--line); } .monthly.done { background: var(--good-bg); color: var(--good); border-color: transparent; } .monthly.due { background: var(--warn-bg); color: var(--warn); border-color: transparent; } .monthly .missed { display: block; color: var(--crit); font-weight: 600; margin-top: 4px; } .monthly .std { display: block; font-size: 12px; color: var(--muted); margin-top: 4px; }
    h3 { margin: 16px 0 6px; } ion-item.issue { --background: var(--crit-bg); } ion-segment { margin: 6px 0; max-width: 360px; } .cam { border: 1px solid var(--ion-color-light-shade); border-radius: 8px; padding: 6px 10px; font-size: 13px; cursor: pointer; } .cam input { display: none; }
    .rec { border-top: 1px solid var(--ion-color-light-shade); padding: 12px 0; } .lbl { font-size: 11px; letter-spacing: .06em; color: var(--ion-color-medium); margin: 10px 0 4px; }
    .iss { display: flex; justify-content: space-between; gap: 8px; align-items: center; flex-wrap: wrap; padding: 8px 0; border-bottom: 1px solid var(--ion-color-light); } .iss ion-select { min-width: 160px; } .iss .actions { flex-wrap: nowrap; }
.wait { border: 1px dashed #e2a23b; background: var(--warn-bg); border-radius: 10px; padding: 8px 10px; margin: 6px 0; } .thumbs { display: flex; gap: 8px; flex-wrap: wrap; }
    .th { position: relative; width: 72px; height: 72px; border-radius: 8px; overflow: hidden; background: #ddd; } .th img, .th video { width: 100%; height: 100%; object-fit: cover; }
    .th button { position: absolute; top: 2px; right: 2px; width: 22px; height: 22px; border-radius: 50%; border: 0; background: rgba(0,0,0,.65); color: #fff; font-size: 15px; line-height: 1; cursor: pointer; }
    details summary { cursor: pointer; font-weight: 600; margin-top: 8px; color: var(--ion-color-primary-shade); }`],
})
export class InspectionComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private modal = inject(ModalController);
  /** From a finished inspection's issue: the order is linked to the work and the inspection. */
  async order(t: Task, i: Inspection) {
    await raiseOrder(this.modal, { buildingId: this.b().id, taskId: t.id, inspId: i.id, inspKey: t.insp_key ?? null, scope: t.title.replace(/^Inspection: /, '') + (t.internal_note ? ': ' + t.internal_note : ''),
      heading: t.category === 'Safety' ? 'Fire and safety' : t.category === 'Cleaning' ? 'Cleaning and grounds' : 'Repairs and maintenance', source: `From site inspection ${fmtDate(i.completed_at!.slice(0, 10))}: ${t.title}` });
    this.load();
  }
  /** While inspecting: raise the order now. It is linked to the work this issue becomes when you finish. */
  async orderNow(x: { key: string; label: string; cat: string }) {
    const i = this.open()!, it = i.items[x.key];
    if (!it?.note?.trim()) return this.ui.say('Say what is wrong first, so the order describes it.', true);
    await raiseOrder(this.modal, { buildingId: this.b().id, inspId: i.id, inspKey: x.key, scope: `${x.label}: ${it.note.trim()}`, heading: x.cat === 'Safety' ? 'Fire and safety' : x.cat === 'Cleaning' ? 'Cleaning and grounds' : 'Repairs and maintenance',
      source: `From the site inspection in progress: ${x.label}` });
  }
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly tasks = input<Task[]>([]);
  readonly people = input<Profile[]>([]);
  readonly raisePo = output<string>();
  readonly staff = this.session.staff;
  readonly items = SOP_ITEMS; readonly sections = SOP_SECTIONS; readonly sop = SOP_NAME; readonly stages = STAGES; readonly fmtDate = fmtDate; readonly when = when;
  readonly list = signal<Inspection[]>([]);
  readonly pending = signal<Record<string, File[]>>({});
  readonly native = isNative();
  /** New photos and videos wait here, with thumbnails, until they are confirmed or discarded. */
  readonly waiting = signal<Record<string, { file: File; url: string }[]>>({});
  readonly waitingCount = computed(() => Object.values(this.waiting()).reduce((s, l) => s + l.length, 0));
  private addWaiting(key: string, files: File[]) { this.waiting.set({ ...this.waiting(), [key]: [...(this.waiting()[key] ?? []), ...files.map(file => ({ file, url: URL.createObjectURL(file) }))] }); }
  drop(key: string, n: number) { const l = [...(this.waiting()[key] ?? [])]; const [m] = l.splice(n, 1); if (m) URL.revokeObjectURL(m.url); this.waiting.set({ ...this.waiting(), [key]: l }); }
  async discard(key: string) {
    const n = this.waiting()[key]?.length ?? 0; if (!n) return;
    if (!await this.ui.sure('Discard these?', [['Photos and videos', String(n)], ['What happens', 'They are removed from this check. Nothing is uploaded.']], 'Yes, discard')) return;
    this.waiting()[key].forEach(m => URL.revokeObjectURL(m.url)); this.waiting.set({ ...this.waiting(), [key]: [] }); this.ui.say('Discarded');
  }
  /** Confirms the waiting photos for this check, then jumps to the next check without a result, which flashes. */
  confirmMedia(key: string) {
    const l = this.waiting()[key] ?? []; if (!l.length) return;
    if (!this.open()?.items[key]) { this.ui.say('Mark this check OK, Issue or N/A first.', true); return; }
    this.pending.set({ ...this.pending(), [key]: [...(this.pending()[key] ?? []), ...l.map(m => m.file)] }); l.forEach(m => URL.revokeObjectURL(m.url));
    this.waiting.set({ ...this.waiting(), [key]: [] }); this.ui.say(`${l.length} confirmed`);
    const i = this.open()!, at = SOP_ITEMS.findIndex(x => x.key === key), next = [...SOP_ITEMS.slice(at + 1), ...SOP_ITEMS.slice(0, at)].find(x => !i.items[x.key]);
    if (next) setTimeout(() => { const el = document.getElementById('chk-' + next.key); if (!el) return; el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }, 50);
  }
  async snap(key: string) { try { const f = await nativePhoto(); if (f) this.addWaiting(key, [f]); } catch { this.ui.say('The camera was closed.'); } }
  // V15.3: one inspection a month is the standard
  private readonly m0 = today().slice(0, 8) + '01';
  readonly monthDone = computed(() => this.list().filter(i => i.status === 'Completed' && (i.completed_at ?? '') >= this.m0).sort((a, z) => (z.completed_at ?? '').localeCompare(a.completed_at ?? ''))[0] ?? null);
  readonly missedLast = computed(() => { const p = new Date(this.m0 + 'T00:00:00Z'); p.setUTCMonth(p.getUTCMonth() - 1); const s = p.toISOString().slice(0, 10); return this.list().some(i => i.status === 'Completed' && (i.completed_at ?? '') < s) && !this.list().some(i => i.status === 'Completed' && (i.completed_at ?? '') >= s && (i.completed_at ?? '') < this.m0); });
  monthName() { return new Date(this.m0 + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  lastMonthName() { const p = new Date(this.m0 + 'T00:00:00Z'); p.setUTCMonth(p.getUTCMonth() - 1); return p.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  nextMonth() { const p = new Date(this.m0 + 'T00:00:00Z'); p.setUTCMonth(p.getUTCMonth() + 1); return p.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }); }
  monthEnd() { const p = new Date(this.m0 + 'T00:00:00Z'); p.setUTCMonth(p.getUTCMonth() + 1); p.setUTCDate(0); return p.toISOString().slice(0, 10); }
  daysLeft() { return Math.max(0, Math.round((Date.parse(this.monthEnd()) - Date.parse(today())) / 864e5)); }
  readonly open = computed(() => this.list().find(i => i.status === 'In progress') ?? null);
  private period = inject(Period);
  readonly past = computed(() => this.list().filter(i => i.status === 'Completed' && this.period.in(i.completed_at)).sort((a, z) => (z.completed_at ?? '').localeCompare(a.completed_at ?? '')));
  readonly done = computed(() => Object.keys(this.open()?.items ?? {}).length);
  readonly colleagues = computed(() => this.people().filter(p => isStaff(p) && p.role !== 'admin'));
  private off = this.api.onChange(t => { if (t === 'inspections' || t === 'all') this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { this.list.set(await this.api.list<Inspection>('inspections', this.b().id)); }
  bySec(sec: string) { return this.items.filter(x => x.sec === sec); }
  name(id: string | null) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'Someone'; }
  count(i: Inspection, st: CheckResult) { return Object.values(i.items).filter(x => x.st === st).length; }
  res(i: Inspection, k: string) { const it = i.items[k]; return it ? RES[it.st] : 'Not checked'; }
  issues(i: Inspection) { const ids = [...new Set([...(i.result?.raised ?? []), ...(i.result?.updated ?? [])])]; return ids.map(id => this.tasks().find(t => t.id === id)).filter((t): t is Task => !!t); }

  async start() { if (await this.ui.run(() => this.api.insert<Inspection>('inspections', { building_id: this.b().id }))) this.load(); }
  private async save(key: string, patch: { st?: CheckResult; note?: string }) {
    const i = this.open()!; const prev = i.items[key] ?? { st: 'ok' as CheckResult, note: '' };
    const items = { ...i.items, [key]: { ...prev, ...patch, by: this.session.label(), at: new Date().toISOString() } };
    this.list.set(this.list().map(x => x.id === i.id ? { ...x, items } : x));
    await this.ui.run(() => this.api.update<Inspection>('inspections', i.id, { items }));
  }
  mark(key: string, st: CheckResult) { if (st && st !== this.open()?.items[key]?.st) this.save(key, { st }); }
  note(key: string, v: any) { if (this.open()?.items[key]) this.save(key, { note: String(v ?? '').slice(0, 140) }); }
  pics(key: string, e: Event) {
    const el = e.target as HTMLInputElement, files = [...(el.files ?? [])].filter(f => f.size <= 10 * 1024 * 1024); el.value = '';
    const big = [...(el.files ?? [])].length - files.length; if (big) this.ui.say(`${big} file${big === 1 ? ' is' : 's are'} over 10 MB and ${big === 1 ? 'was' : 'were'} left out.`, true);
    this.addWaiting(key, files);
  }
  async finish() {
    if (this.waitingCount()) return this.ui.say('Confirm or discard the photos and videos still waiting first.', true);
    const i = this.open()!, vals = Object.entries(i.items);
    const noNote = vals.filter(([, v]) => v.st === 'issue' && !v.note.trim()).map(([k]) => SOP_ITEMS.find(x => x.key === k)!.label);
    if (noNote.length) return this.ui.say('Say what is wrong for: ' + noNote.join(', '), true);
    const iss = vals.filter(([, v]) => v.st === 'issue').length;
    if (!await this.ui.sure('Finish the inspection?', [['Building', this.b().name], ['Results', `${vals.filter(([, v]) => v.st === 'ok').length} OK, ${iss} issues, ${vals.filter(([, v]) => v.st === 'na').length} N/A`], ['What happens', 'Issues become works here. Inspection works that now pass are closed.']], 'Yes, finish')) return;
    const r = { raised: [] as string[], updated: [] as string[], closed: [] as string[], evidence: null as string | null };
    const ok = await this.ui.run(async () => {
      for (const x of SOP_ITEMS) {
        const it = i.items[x.key], open = this.tasks().find(t => t.insp_key === x.key && t.stage < 4);
        if (it?.st === 'issue') {
          let id: string;
          if (open) { await this.api.addNote(open.id, ('Still an issue at site inspection: ' + it.note).slice(0, 140)); await this.api.updateTask(open.id, { insp_id: i.id }); r.updated.push(id = open.id); }
          else {
            const t = await this.api.createTask({ building_id: this.b().id, title: 'Inspection: ' + x.label, category: x.cat, priority: HIGH_KEYS.includes(x.key) ? 'High' : 'Medium', due: addDays(today(), HIGH_KEYS.includes(x.key) ? 3 : 14),
              visibility: 'Internal', description: null, internal_note: it.note, owner_id: null, source: 'Raised from site inspection', insp_key: x.key, insp_id: i.id });
            r.raised.push(id = t.id);
          }
          for (const f of this.pending()[x.key] ?? []) await this.api.addFile(id, f);
          for (const po of (await this.api.list<PurchaseOrder>('purchase_orders', this.b().id)).filter(p => p.insp_id === i.id && p.insp_key === x.key && !p.task_id)) await this.api.update<PurchaseOrder>('purchase_orders', po.id, { task_id: id }).catch(() => undefined);
        } else if (it?.st === 'ok' && open) {
          await this.api.updateTask(open.id, { stage: 4 }); await this.api.addNote(open.id, 'Checked OK at site inspection.'); r.closed.push(open.id);
          for (const f of this.pending()[x.key] ?? []) await this.api.addFile(open.id, f);
        }
      }
      // Photos and videos on checks that passed or do not apply are kept as evidence, in one completed record for this inspection.
      const ev = SOP_ITEMS.filter(x => i.items[x.key] && i.items[x.key].st !== 'issue' && !(i.items[x.key].st === 'ok' && r.closed.some(id => this.tasks().find(t => t.id === id)?.insp_key === x.key)) && (this.pending()[x.key] ?? []).length);
      if (ev.length) {
        const t = await this.api.createTask({ building_id: this.b().id, title: 'Site inspection evidence, ' + fmtDate(today()), category: 'Compliance', priority: 'Low', due: today(), visibility: 'Internal', description: null,
          internal_note: 'Photos and videos taken on checks that passed or did not apply.', owner_id: this.session.me()?.id ?? null, source: 'Raised from site inspection', insp_id: i.id });
        for (const x of ev) {
          await this.api.addNote(t.id, `${x.label}: ${i.items[x.key].st === 'ok' ? 'OK' : 'N/A'}${i.items[x.key].note ? ', ' + i.items[x.key].note : ''}`.slice(0, 140));
          for (const f of this.pending()[x.key]) await this.api.addFile(t.id, new File([f], `${x.label} - ${f.name}`.slice(0, 120), { type: f.type }));
        }
        await this.api.updateTask(t.id, { stage: 4 }); r.evidence = t.id;
      }
      await this.api.update<Inspection>('inspections', i.id, { status: 'Completed', completed_by: this.session.me()!.id, completed_at: new Date().toISOString(), result: r });
      return true;
    });
    if (ok) { this.pending.set({}); this.ui.say(`Inspection saved. ${r.raised.length} raised, ${r.updated.length} updated, ${r.closed.length} closed.`); this.load(); }
  }
  async assign(t: Task, to: string) {
    if (!to || to === t.owner_id) return;
    const p = this.people().find(x => x.id === to);
    const ok = await this.ui.run(() => this.api.updateTask(t.id, { owner_id: to }), `${p?.short_name} is now responsible`);
    if (ok && to !== this.session.me()?.id) await this.api.notify(to, `${this.session.label()} made you responsible for ${t.title} at ${this.b().name}`, t.id).catch(() => undefined);
  }
  openT(t: Task) { openTask(this.modal, t, this.people()); }

  private sectionsFor(i: Inspection): PdfSection[] {
    return [
      { title: 'Checklist', head: ['Area', 'Result', 'Note', 'Checked by'], body: SOP_ITEMS.map(x => { const it = i.items[x.key]; return [x.label, it ? RES[it.st] : 'Not checked', it?.note ?? '', it ? `${it.by}, ${when(it.at)}` : '']; }) },
      { title: 'Works raised or updated', head: ['Work', 'Stage', 'Responsible', 'Due'], body: this.issues(i).map(t => [t.title, STAGES[t.stage], t.owner_id ? this.name(t.owner_id) : 'Not assigned', t.due ? fmtDate(t.due) : '']) },
      { title: 'Closed at this inspection', head: ['Work'], body: (i.result?.closed ?? []).map(id => [this.tasks().find(t => t.id === id)?.title ?? id]) },
    ];
  }
  /** The report in JFM's own layout, with each check's photo. */
  async pdf(i: Inspection) { await this.ui.run(() => inspectionPdf(this.api, this.b(), i, this.tasks(), this.session.label())); }
  pdfTable(i: Inspection) {
    tablePdf('Site_inspection_' + fileSafe(this.b().name) + '_' + i.completed_at!.slice(0, 10), 'Site inspection, ' + this.b().name,
      `Completed by ${this.name(i.completed_by)} on ${fmtDate(i.completed_at!.slice(0, 10))} · ${this.count(i, 'ok')} OK, ${this.count(i, 'issue')} issues, ${this.count(i, 'na')} not applicable`, this.session.label(), this.sectionsFor(i));
  }
  pdfAll() {
    const L = this.past();
    tablePdf('Site_inspections_' + fileSafe(this.b().name) + '_' + this.period.file() + '_' + today(), 'Site inspections, ' + this.b().name, `${this.period.name()} · ${L.length} inspection${L.length === 1 ? '' : 's'}`, this.session.label(), [
      { title: 'Summary', head: ['Date', 'Completed by', 'OK', 'Issues', 'N/A', 'Raised', 'Updated', 'Closed'], body: L.map(i => [fmtDate(i.completed_at!.slice(0, 10)), this.name(i.completed_by), this.count(i, 'ok'), this.count(i, 'issue'), this.count(i, 'na'), i.result?.raised.length ?? 0, i.result?.updated.length ?? 0, i.result?.closed.length ?? 0]) },
      ...L.map(i => ({ title: 'Issues, ' + fmtDate(i.completed_at!.slice(0, 10)), head: ['Area', 'Note', 'Work', 'Responsible'], body: SOP_ITEMS.filter(x => i.items[x.key]?.st === 'issue').map(x => { const t = this.issues(i).find(t => t.insp_key === x.key); return [x.label, i.items[x.key].note, t?.title ?? '', t?.owner_id ? this.name(t.owner_id) : 'Not assigned']; }) })),
    ]);
  }
}
