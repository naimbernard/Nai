import { CO } from './company';
import { Component, computed, inject, Input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonButtons, IonContent, IonHeader, IonInput, IonSelect, IonSelectOption, IonTextarea, IonTitle, IonToolbar, ModalController } from '@ionic/angular';
import { DataApi } from '../core/api';
import { Building, Client, Contractor, LIMIT, SCHEDULES, Schedule, PurchaseOrder, Task, WoLine } from '../core/models';
import { Session } from '../core/session';
import { addDays } from './dates';
import { Decisions } from './decisions';
import { fmtDate, today } from './format';
import { Ui } from './ui';
import { conCode, worksOrderPdf } from './works-order-pdf';

const HEADS = ['Cleaning and grounds', 'Repairs and maintenance', 'Lifts', 'Utilities', 'Insurance', 'Fire and safety', 'Management fee'];
const m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);

/** What the order is raised from, so the form starts filled in and the order stays linked to it. */
export interface OrderFrom {
  buildingId?: string | null; scope?: string; lines?: WoLine[]; heading?: string; contractorId?: string | null; taskId?: string | null;
  schedule?: string | null; emailId?: string | null; inspId?: string | null; inspKey?: string | null; source?: string; contractorEmail?: string | null; contractorName?: string | null;
}

/** Raise a works order in the JFM format, from an email, a site inspection issue, a work or Accounts. */
@Component({
  selector: 'app-raise-order',
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <ion-header><ion-toolbar><ion-title>{{ done() ? 'Works order ' + done()!.ref : 'Raise works order' }}</ion-title><ion-buttons slot="end"><ion-button (click)="close()">{{ done() ? 'Done' : 'Cancel' }}</ion-button></ion-buttons></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    @if (done(); as p) {
      <div class="ok">
        <h2>{{ p.status === 'Issued' ? 'Issued' : 'Sent for approval' }}</h2>
        <p>Works order <b>{{ p.ref }}</b> to <b>{{ con()?.name }}</b>, {{ m2(+p.amount) }} plus VAT, for {{ b()?.name }}.</p>
        <p class="small muted">{{ p.status === 'Issued' ? 'It was emailed to the contractor from the building inbox.' : 'Over ' + m2(limit) + ', so the CEO or a senior manager approves it first. It is emailed to the contractor once approved.' }} Find it at any time on the building's Works tab: search {{ p.ref }} to open it or download it again.</p>
        <div class="actions"><ion-button (click)="pdf(p)">Download works order, PDF</ion-button><ion-button fill="outline" (click)="close()">Done</ion-button></div>
      </div>
    } @else {
      @if (from.source) { <p class="src">{{ from.source }}</p> }
      <div class="grid2">
        @if (!from.buildingId) { <ion-select fill="outline" label="Building" labelPlacement="stacked" interface="popover" [ngModel]="bid()" (ngModelChange)="pickBuilding($event)">@for (x of buildings(); track x.id) { <ion-select-option [value]="x.id">{{ x.name }}</ion-select-option> }</ion-select> }
        <ion-select fill="outline" label="Contractor" labelPlacement="stacked" interface="popover" [(ngModel)]="f.contractor_id">@for (c of contractors(); track c.id) { <ion-select-option [value]="c.id">{{ c.name }}{{ ins(c) === 'Expired' ? ' (insurance expired)' : '' }}</ion-select-option> }</ion-select>
        <ion-input fill="outline" label="Their quote ref" labelPlacement="stacked" [(ngModel)]="f.quote_ref" maxlength="40" placeholder="e.g. 0226" />
        <ion-select fill="outline" label="Budget heading" labelPlacement="stacked" interface="popover" [(ngModel)]="f.heading">@for (h of heads; track h) { <ion-select-option [value]="h">{{ h }}</ion-select-option> }</ion-select>
        <ion-select fill="outline" label="Schedule" labelPlacement="stacked" interface="popover" [(ngModel)]="f.schedule"><ion-select-option value="">No schedule</ion-select-option>@for (x of schedOpts(); track x.v) { <ion-select-option [value]="x.v">{{ x.l }}</ion-select-option> }</ion-select>
        <ion-input fill="outline" label="Deadline date" labelPlacement="stacked" type="date" [min]="today" [(ngModel)]="f.needed_by" />
        @if (b(); as x) { <div class="inv"><span>Invoice to</span><b>{{ f.invoice_to }}</b><em>{{ x.client_id ? "The building's client" : 'No client linked to this building yet' }}</em></div> }
        <ion-select fill="outline" label="For work" labelPlacement="stacked" interface="popover" [(ngModel)]="f.task_id"><ion-select-option [value]="null">Not linked</ion-select-option>@for (t of tasks(); track t.id) { <ion-select-option [value]="t.id">{{ t.ref ? t.ref + ' · ' : '' }}{{ t.title }}</ion-select-option> }</ion-select>
      </div>
      @if (con(); as c) { @if (ins(c) !== 'In date') { <p [class]="ins(c) === 'Expired' ? 'bad' : 'warn'">{{ c.name }}: insurance {{ ins(c) === 'Expired' ? 'expired ' + fmtDate(c.insurance_expiry) + '. Orders are blocked until it is updated.' : ins(c) === 'Not recorded' ? 'not recorded.' : 'ends ' + fmtDate(c.insurance_expiry) + '.' }}</p> }
        <p class="small muted">Customer code {{ code(c) }}{{ c.email ? ' · ' + c.email : ' · no email, so send the PDF yourself' }}{{ c.phone ? ' · ' + c.phone : '' }}</p> }
      <ion-textarea fill="outline" label="Works to be carried out (summary)" labelPlacement="stacked" [(ngModel)]="f.scope" [autoGrow]="true" maxlength="500" />
      <h3>Items</h3>
      <p class="small muted hint">Add one line for each item of work. Quantity times price each (before VAT) gives the line total.</p>
      <div class="lines">
        @for (l of f.lines; track $index; let i = $index) {
          <div class="ln">
            <div class="lnh"><b>Item {{ i + 1 }}</b><button class="x" (click)="f.lines.splice(i, 1)" [disabled]="f.lines.length === 1" [attr.aria-label]="'Remove item ' + (i + 1)" title="Remove this item">×</button></div>
            <ion-input class="d" fill="outline" label="Item and description" labelPlacement="stacked" [(ngModel)]="l.d" placeholder="e.g. Clear blocked drain in the bin store" />
            <ion-input fill="outline" type="number" min="0.1" step="0.5" label="Quantity" labelPlacement="stacked" [(ngModel)]="l.qty" placeholder="1" />
            <ion-input fill="outline" type="number" min="0" step="0.01" label="Price each (£)" labelPlacement="stacked" [(ngModel)]="l.price" placeholder="0.00" />
            <div class="tot"><span>Line total</span><b>{{ m2((+l.qty || 0) * (+l.price || 0)) }}</b></div>
          </div>
        }
        <ion-button class="add" expand="block" fill="outline" (click)="f.lines.push({ d: '', qty: 1, price: null })">+ Add another item</ion-button>
      </div>
      <div class="sum"><span>Sub total</span><b>{{ m2(sub()) }}</b><span>VAT at 20%</span><b>{{ m2(sub() * 0.2) }}</b><span>Grand total</span><b class="gt">{{ m2(sub() * 1.2) }}</b></div>
      <ion-textarea fill="outline" label="Special terms and conditions" labelPlacement="stacked" [(ngModel)]="f.terms" [autoGrow]="true" maxlength="500" placeholder="e.g. Access via the concierge. Work between 9am and 5pm only." />
      <p class="small muted">{{ sub() <= limit ? 'Up to ' + m2(limit) + ' it is issued straight away and emailed to the contractor from the building inbox.' : 'Over ' + m2(limit) + ', so it goes to the CEO or a senior manager to approve first.' }}</p>
      <div class="actions"><ion-button (click)="save()" [disabled]="busy()">Raise works order</ion-button><ion-button fill="clear" (click)="close()">Cancel</ion-button></div>
    }
  </ion-content>`,
  styles: [`
    .src { background: var(--accent-soft); color: var(--ink); border-radius: 10px; padding: 8px 12px; font-size: 13px; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; margin-bottom: 10px; }
    .inv { min-height: 56px; border: 1px dashed var(--line); border-radius: 4px; padding: 7px 16px; display: flex; flex-direction: column; justify-content: center; } .inv span { font-size: 12px; color: var(--muted); } .inv em { font: 12px var(--body); color: var(--muted); }
    h3 { margin: 14px 0 6px; font: 700 15px var(--display); }
    .hint { margin: 0 0 8px; }
    .lines { container-type: inline-size; display: flex; flex-direction: column; gap: 10px; }
    .ln { display: grid; grid-template-columns: minmax(0, 1fr) 110px 170px 120px; gap: 10px; align-items: end; border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px 12px; background: var(--surface); }
    .lnh { grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: center; font-size: 13px; }
    .ln ion-input { --placeholder-color: var(--muted); --placeholder-opacity: .9; --color: var(--ink); --background: var(--surface); --border-color: var(--line); min-height: 56px; }
    .tot { display: flex; flex-direction: column; align-items: flex-end; font-variant-numeric: tabular-nums; } .tot span { font-size: 12px; color: var(--muted); } .tot b { font-size: 16px; }
    .x { border: 0; background: none; font-size: 22px; color: var(--muted); cursor: pointer; width: 34px; height: 34px; border-radius: 50%; } .x:hover:not(:disabled) { background: var(--crit-bg); color: var(--crit); } .x:disabled { opacity: .3; }
    .add { --border-width: 2px; --border-style: dashed; font-weight: 700; margin-top: 2px; }
    @container (max-width: 680px) { .ln { grid-template-columns: 1fr 1fr; } .ln .d { grid-column: 1 / -1; } .tot { grid-column: 1 / -1; flex-direction: row; justify-content: space-between; align-items: baseline; } }
    .sum { display: grid; grid-template-columns: auto auto; justify-content: end; gap: 4px 18px; margin: 12px 0; font-variant-numeric: tabular-nums; } .sum b { text-align: right; } .gt { font-size: 17px; }
    .warn { background: var(--warn-bg); color: var(--warn); border-radius: 9px; padding: 8px 12px; font-size: 13px; } .bad { background: var(--crit-bg); color: var(--crit); border-radius: 9px; padding: 8px 12px; font-size: 13px; }
    .ok h2 { font: 700 20px var(--display); margin: 6px 0; }
  `],
})
export class RaiseOrderComponent implements OnInit {
  private api = inject(DataApi); private ui = inject(Ui); private mc = inject(ModalController); private session = inject(Session); private dec = inject(Decisions);
  @Input() from: OrderFrom = {};
  readonly m2 = m2; readonly fmtDate = fmtDate; readonly heads = HEADS; readonly bSched = signal<Schedule[]>([]);
  readonly schedOpts = computed(() => this.bSched().length ? this.bSched().map(s => ({ v: s.name, l: `Schedule ${s.no} · ${s.name}` })) : SCHEDULES.map(x => ({ v: x, l: x }))); readonly limit = LIMIT; readonly today = today();
  readonly buildings = signal<Building[]>([]); readonly contractors = signal<Contractor[]>([]); readonly tasks = signal<Task[]>([]); readonly clients = signal<Client[]>([]);
  readonly bid = signal<string | null>(null); readonly busy = signal(false); readonly done = signal<PurchaseOrder | null>(null);
  readonly b = computed(() => this.buildings().find(x => x.id === this.bid()) ?? null);
  f: any = { contractor_id: null, quote_ref: '', schedule: 'Schedule B, Block', heading: 'Repairs and maintenance', needed_by: addDays(today(), 14), invoice_to: '', task_id: null, scope: '', terms: '', lines: [{ d: '', qty: 1, price: null }] };
  private tick = signal(0);
  readonly sub = computed(() => { this.tick(); return Math.round((this.f.lines as WoLine[]).reduce((n, l) => n + (+l.qty || 0) * (+l.price || 0), 0) * 100) / 100; });
  con() { return this.contractors().find(c => c.id === this.f.contractor_id) ?? null; }
  code = conCode;
  async ngOnInit() {
    setInterval(() => this.tick.update(n => n + 1), 400);
    const [B, C, K] = await Promise.all([this.api.buildings(), this.api.contractors(), this.api.clients().catch(() => [])]);
    this.buildings.set(B); this.contractors.set(C); this.clients.set(K);
    const fr = this.from;
    this.f.scope = fr.scope ?? ''; if (fr.lines?.length) this.f.lines = fr.lines.map(l => ({ ...l })); else if (fr.scope) this.f.lines = [{ d: fr.scope, qty: 1, price: null }];
    if (fr.heading) this.f.heading = fr.heading;
    if (fr.schedule !== undefined) this.f.schedule = fr.schedule ?? '';
    // Who sent it: the same email address, the same company name, or the same email domain as a contractor on file
    const em = (fr.contractorEmail ?? '').toLowerCase(), dom = em.split('@')[1]?.split('.')[0] ?? '', nm = (fr.contractorName ?? '').toLowerCase().trim(), squash = (x: string) => x.toLowerCase().replace(/[^a-z]/g, '');
    this.f.contractor_id = fr.contractorId ?? C.find(c => em && c.email?.toLowerCase() === em)?.id ?? C.find(c => nm && c.name.toLowerCase() === nm)?.id
      ?? C.find(c => dom.length > 3 && (squash(c.name).startsWith(dom) || (c.email ?? '').toLowerCase().includes(dom)))?.id ?? null;
    this.f.task_id = fr.taskId ?? null;
    await this.pickBuilding(fr.buildingId ?? (B.length === 1 ? B[0].id : null));
  }
  async pickBuilding(id: string | null) {
    this.bid.set(id); if (!id) return;
    const b = this.buildings().find(x => x.id === id);
    this.f.invoice_to = this.clients().find(c => c.id === b?.client_id)?.name ?? b?.name ?? '';
    this.tasks.set((await this.api.tasks({ buildingId: id }).catch(() => [])).filter(t => t.stage < 4));
    // the building's own schedules when it has them; the first one is the default unless one was given
    const S = await this.api.schedules(id).catch(() => [] as Schedule[]); this.bSched.set(S);
    if (S.length && !S.some(s => s.name === this.f.schedule)) this.f.schedule = S[0].name;
  }
  ins(c: Contractor) { if (!c.insurance_expiry) return 'Not recorded'; if (c.insurance_expiry < today()) return 'Expired'; if (c.insurance_expiry <= addDays(today(), 30)) return 'Ends soon'; return 'In date'; }
  close() { this.mc.dismiss(this.done(), this.done() ? 'raised' : 'cancel'); }
  async save() {
    const b = this.b(), c = this.con(), lines: WoLine[] = (this.f.lines as WoLine[]).map(l => ({ d: String(l.d ?? '').trim(), qty: +l.qty, price: (l.price as any) === '' || l.price == null ? NaN : Math.round(+l.price * 100) / 100 }));
    if (!b) return this.ui.say('Choose the building.', true);
    if (!c) return this.ui.say('Choose the contractor.', true);
    if (this.ins(c) === 'Expired') return this.ui.say(`${c.name}'s insurance expired on ${fmtDate(c.insurance_expiry)}. Update it under Accounts, Contractors first.`, true);
    if (lines.some(l => !l.d || !(l.qty > 0) || !(l.price >= 0))) return this.ui.say('Every item needs a description, a quantity and a price each.', true);
    const sub = Math.round(lines.reduce((n, l) => n + l.qty * l.price, 0) * 100) / 100;
    if (!(sub > 0)) return this.ui.say('The order total must be above £0.', true);
    const scope = String(this.f.scope ?? '').trim() || lines[0].d;
    if (!await this.ui.sure('Raise this works order?', [['Building', b.name], ['Contractor', c.name], ['Items', lines.map(l => `${l.d} (${l.qty} × ${m2(l.price)})`).join('; ')], ['Total', `${m2(sub)} + VAT ${m2(sub * 0.2)} = ${m2(sub * 1.2)}`],
      ['Invoice to', this.f.invoice_to], ...(this.f.schedule ? [['Schedule', this.f.schedule] as [string, string]] : []), ['Budget heading', this.f.heading], ['Deadline', this.f.needed_by ? fmtDate(this.f.needed_by) : 'None'], ['What happens', sub <= LIMIT ? `Issued now and emailed to ${c.email ?? 'the contractor'} from the building inbox` : 'Sent to the CEO or a senior manager to approve, then emailed to the contractor']], 'Yes, raise it')) return;
    this.busy.set(true);
    const p = await this.ui.run(() => this.api.insert<PurchaseOrder>('purchase_orders', { building_id: b.id, contractor_id: c.id, task_id: this.f.task_id || null, scope: scope.slice(0, 500), schedule: this.f.schedule || null, heading: this.f.heading, amount: sub, lines,
      needed_by: this.f.needed_by || null, quote_ref: String(this.f.quote_ref ?? '').trim() || null, terms: String(this.f.terms ?? '').trim() || null, invoice_to: String(this.f.invoice_to ?? '').trim() || null,
      email_id: this.from.emailId ?? null, insp_id: this.from.inspId ?? null, insp_key: this.from.inspKey ?? null }), sub <= LIMIT ? 'Works order issued' : 'Works order sent for approval');
    this.busy.set(false); if (!p) return;
    if (p.status === 'Awaiting approval') { const ppl = await this.api.people().catch(() => []); for (const a of ppl.filter(x => (x.role === 'ceo' || x.role === 'senior') && x.id !== this.session.me()?.id)) await this.api.notify(a.id, `${this.session.label()} needs approval for works order ${p.ref}: ${m2(+p.amount)} to ${c.name} at ${b.name}`).catch(() => undefined); }
    if (p.status === 'Issued') await this.dec.emailOrder(p, b, c);
    if (p.task_id) { const t = this.tasks().find(x => x.id === p.task_id); if (t && t.stage < 3 && p.status === 'Issued') await this.api.updateTask(t.id, { stage: 3 }).catch(() => undefined); await this.api.addNote(p.task_id, `Works order ${p.ref} raised: ${c.name}, ${m2(+p.amount)} + VAT`.slice(0, 140)).catch(() => undefined); }
    this.done.set(p);
  }
  pdf(p: PurchaseOrder) { const me = this.session.me(); return worksOrderPdf({ p, b: this.b()!, c: this.con(), issuedBy: { name: me?.full_name ?? CO.short, phone: me?.phone ?? null, email: me?.email ?? null } }); }
}

/** Opens the Raise works order window. Resolves with the order if one was raised. */
export async function raiseOrder(modal: ModalController, from: OrderFrom): Promise<PurchaseOrder | null> {
  const m = await modal.create({ component: RaiseOrderComponent, componentProps: { from }, cssClass: 'side-panel', showBackdrop: true });
  await m.present(); const r = await m.onDidDismiss<PurchaseOrder>(); return r.role === 'raised' ? r.data ?? null : null;
}
