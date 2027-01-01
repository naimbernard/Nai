import { limitText } from './company';
import { Component, computed, inject, Input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonButtons, IonContent, IonHeader, IonInput, IonSelect, IonSelectOption, IonTextarea, IonTitle, IonToolbar, ModalController } from '@ionic/angular';
import { DataApi } from '../core/api';
import { BudgetLine, Building, checkSplits, Schedule, Contractor, Invoice, invParts, LIMIT, Profile, PurchaseOrder, SCHEDULES, yearEndOf, yeMonth } from '../core/models';
import { Session } from '../core/session';
import { fmtDate, today } from './format';
import { Ui } from './ui';

const m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100;
const RETRO = '__retro', OTHER = '__other';
interface Part { heading: string; schedule: string; other: string; amount: number | null; }

/** Enter a supplier invoice, or amend one that is still waiting for approval. Split it across budget headings and schedules.
 *  Every invoice is against a works order: if there was none, one is raised retrospectively from here and marked as such. */
@Component({
  selector: 'app-invoice-edit',
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <ion-header><ion-toolbar><ion-title>{{ inv ? 'Amend invoice ' + (inv.inv_no || '') : 'Add invoice' }}</ion-title><ion-buttons slot="end"><ion-button (click)="close()">Cancel</ion-button></ion-buttons></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    @if (b(); as b) {
      <p class="src">{{ b.name }}@if (inv) { · entered by {{ who(inv.requested_by) }} on {{ fmtDate(inv.created_at.slice(0, 10)) }} · waiting for approval. Every change is kept with your name, the time and your reason. }</p>
      <div class="grid2">
        <ion-select fill="outline" label="Supplier" labelPlacement="stacked" interface="popover" [(ngModel)]="f.contractor_id" (ionChange)="pickSupplier()">@for (c of contractors(); track c.id) { <ion-select-option [value]="c.id">{{ c.name }}</ion-select-option> }<ion-select-option value="">Other supplier</ion-select-option></ion-select>
        @if (!f.contractor_id) { <ion-input fill="outline" label="Supplier name" labelPlacement="stacked" [(ngModel)]="f.supplier" maxlength="120" /> }
        <ion-input fill="outline" label="Invoice number" labelPlacement="stacked" [(ngModel)]="f.inv_no" maxlength="40" placeholder="As printed on the invoice" />
        <ion-input fill="outline" label="Invoice date" labelPlacement="stacked" type="date" [max]="today" [(ngModel)]="f.date" />
        <ion-input fill="outline" label="Total to pay, including VAT (£)" labelPlacement="stacked" type="number" min="0.01" step="0.01" [(ngModel)]="f.amount" (ionInput)="totalChanged()" />
        <ion-input fill="outline" label="VAT in that total (£), 0 if none" labelPlacement="stacked" type="number" min="0" step="0.01" [(ngModel)]="f.vat" (ionInput)="bump()" />
        <ion-select fill="outline" label="Against works order" labelPlacement="stacked" interface="popover" [(ngModel)]="f.po_id" (ionChange)="pickPo()">
          @for (p of orders(); track p.id) { <ion-select-option [value]="p.id">{{ p.ref }}{{ p.retro ? ' (retrospective)' : '' }} · {{ conName(p.contractor_id) }} · {{ m2(+p.amount) }}{{ p.status === 'Invoiced' ? ' · already invoiced' : p.status === 'Awaiting approval' ? ' · waiting for approval' : '' }}</ion-select-option> }
          <ion-select-option [value]="RETRO">No order: raise one retrospectively</ion-select-option>
        </ion-select>
        @if (+(f.amount || 0) > limit) { <ion-select fill="outline" label="Approver (over {{ limitText() }})" labelPlacement="stacked" interface="popover" [(ngModel)]="f.approver_id">@for (p of approvers(); track p.id) { <ion-select-option [value]="p.id">{{ p.short_name }} ({{ p.title }})</ion-select-option> }</ion-select> }
      </div>
      <ion-textarea fill="outline" label="What it is for" labelPlacement="stacked" [(ngModel)]="f.description" [autoGrow]="true" maxlength="500" />
      <ion-select fill="outline" label="Paid from" labelPlacement="stacked" interface="popover" [(ngModel)]="f.fund"><ion-select-option value="SC">Service charge</ion-select-option><ion-select-option value="RF">Reserve fund (major works, replacements)</ion-select-option></ion-select>
      @if (f.po_id === RETRO) {
        <div class="retro">
          <b>Retrospective works order</b>
          <p class="small">The order is raised now, numbered like every other order, marked Retrospective, and linked to this invoice. It takes the supplier, total and headings from the invoice. It is not emailed to the contractor.</p>
          @if (!f.contractor_id) { <p class="small">{{ (f.supplier || 'The supplier').trim() }} is not on the contractors list yet. It will be added, so the order has a contractor.</p> }
          @if (+(f.amount || 0) > limit) { <p class="small">Over {{ m2(limit) }}: the order goes to the CEO or a senior manager first, and the invoice can only be approved after it.</p> }
          <ion-input fill="outline" label="Why there was no order" labelPlacement="stacked" [(ngModel)]="f.retro_reason" maxlength="200" placeholder="e.g. Emergency call out at night" />
        </div>
      }
      @if (poWarn(); as w) { <p class="warn">{{ w }}</p> }

      <h3>Budget headings and schedules</h3>
      <p class="small muted">Portion the total between headings and schedules. Each part counts against its own heading when the invoice is approved.</p>
      <div class="parts">
        @for (p of parts; track $index; let i = $index) {
          <div class="pl">
            <ion-select class="hd" fill="outline" label="Budget heading" labelPlacement="stacked" interface="popover" [(ngModel)]="p.heading" (ionChange)="bump()">@for (h of heads(); track h) { <ion-select-option [value]="h">{{ h }}</ion-select-option> }</ion-select>
            <ion-select fill="outline" label="Schedule" labelPlacement="stacked" interface="popover" [(ngModel)]="p.schedule" (ionChange)="bump()"><ion-select-option value="">{{ bSched().length ? 'First schedule with this heading' : 'No schedule' }}</ion-select-option>@for (s of schedOpts(); track s.v) { <ion-select-option [value]="s.v">{{ s.l }}</ion-select-option> }<ion-select-option [value]="OTHER">Another schedule</ion-select-option></ion-select>
            <ion-input fill="outline" type="number" min="0.01" step="0.01" [(ngModel)]="p.amount" label="Amount (£)" labelPlacement="stacked" (ionInput)="bump()" [disabled]="parts.length === 1" />
            <ion-input fill="outline" type="number" min="0" max="100" step="0.1" [ngModel]="pct(p)" (ngModelChange)="setPct(p, $event)" label="Share %" labelPlacement="stacked" [disabled]="parts.length === 1" />
            <div class="pa">@if (parts.length > 1) { <button class="lnk" type="button" (click)="rest(p)" title="Put what is left on this part">Rest</button><button class="x" type="button" (click)="drop(i)" aria-label="Remove this part">×</button> }</div>
            @if (p.schedule === OTHER) { <ion-input class="span" fill="outline" label="Schedule name" labelPlacement="stacked" [(ngModel)]="p.other" maxlength="60" placeholder="e.g. Schedule 4, Gardens" /> }
          </div>
        }
      </div>
      <div class="actions"><ion-button size="small" fill="outline" (click)="add()" [disabled]="parts.length >= 12">Add a part</ion-button>@if (parts.length > 1) { <ion-button size="small" fill="outline" (click)="even()">Split evenly</ion-button> }</div>
      <p [class]="left() === 0 ? 'okline' : 'bad'">Allocated {{ m2(alloc()) }} of {{ m2(total()) }}@if (left() > 0) { · {{ m2(left()) }} still to allocate }@if (left() < 0) { · {{ m2(-left()) }} too much }</p>

      @if (inv) {
        <ion-input fill="outline" label="Why it is being amended (required)" labelPlacement="stacked" [(ngModel)]="f.note" maxlength="300" placeholder="e.g. Supplier sent a corrected invoice" />
        @if (inv.amend_log?.length) {
          <h3>Amended before</h3>
          @for (a of inv.amend_log; track a.at) { <p class="small">{{ stamp(a.at) }} · {{ who(a.by) }} · {{ a.changed.join(', ') }} · "{{ a.note }}"</p> }
        }
      }
      <div class="actions"><ion-button (click)="save()" [disabled]="busy()">{{ inv ? 'Save amendment' : 'Save invoice' }}</ion-button><ion-button fill="clear" (click)="close()">Cancel</ion-button></div>
    } @else { <p class="muted">Loading…</p> }
  </ion-content>`,
  styles: [`
    .src { background: var(--accent-soft); color: var(--ink); border-radius: 10px; padding: 8px 12px; font-size: 13px; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; margin-bottom: 10px; }
    h3 { margin: 16px 0 4px; font: 700 15px var(--display); }
    .parts { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
    .pl { display: grid; grid-template-columns: minmax(0, 1fr) 120px 90px 76px; gap: 8px; align-items: end; padding: 10px; border: 1px solid var(--line); border-radius: 12px; }
    .pl .hd, .pl .span { grid-column: 1 / -1; }
    .pa { display: flex; gap: 4px; align-items: center; justify-content: flex-end; }
    .lnk { border: 0; background: none; color: var(--accent); font: 600 13px var(--body); cursor: pointer; min-height: 34px; padding: 0 6px; }
    .x { border: 0; background: none; font-size: 20px; color: var(--muted); cursor: pointer; width: 34px; height: 34px; border-radius: 50%; } .x:hover { background: var(--crit-bg); color: var(--crit); }
    @media (max-width: 560px) { .pl { grid-template-columns: 1fr 1fr; } .pl ion-select:nth-child(2) { grid-column: 1 / -1; } .pa { grid-column: 1 / -1; } }
    .retro { background: var(--warn-bg); color: var(--ink); border-left: 3px solid var(--warn); border-radius: 9px; padding: 10px 12px; margin: 10px 0; } .retro p { margin: 4px 0 8px; }
    .warn { background: var(--warn-bg); color: var(--warn); border-radius: 9px; padding: 8px 12px; font-size: 13px; }
    .bad { background: var(--crit-bg); color: var(--crit); border-radius: 9px; padding: 8px 12px; font-size: 13px; font-weight: 600; }
    .okline { background: var(--good-bg); color: var(--good); border-radius: 9px; padding: 8px 12px; font-size: 13px; font-weight: 600; }
  `],
})
export class InvoiceEditComponent implements OnInit {
  private api = inject(DataApi); private ui = inject(Ui); private mc = inject(ModalController); private session = inject(Session);
  @Input() buildingId = ''; @Input() inv: Invoice | null = null; @Input() poId: string | null = null;
  readonly m2 = m2; readonly fmtDate = fmtDate; readonly limit = LIMIT; readonly limitText = limitText; readonly today = today(); readonly RETRO = RETRO; readonly OTHER = OTHER;
  readonly b = signal<Building | null>(null); readonly contractors = signal<Contractor[]>([]); readonly pos = signal<PurchaseOrder[]>([]);
  readonly budget = signal<BudgetLine[]>([]); readonly people = signal<Profile[]>([]); readonly invoices = signal<Invoice[]>([]); readonly busy = signal(false);
  f: any = { contractor_id: '', supplier: '', inv_no: '', date: today(), amount: null, vat: null, po_id: null, approver_id: null, description: '', retro_reason: '', note: '', fund: 'SC' };
  parts: Part[] = [];
  private tick = signal(0);
  bump() { this.tick.update(n => n + 1); }
  readonly total = computed(() => { this.tick(); return r2(+this.f.amount || 0); });
  readonly alloc = computed(() => { this.tick(); return r2(this.parts.reduce((n, p) => n + (+(p.amount ?? 0) || 0), 0)); });
  readonly left = computed(() => r2(this.total() - this.alloc()));
  readonly heads = computed(() => { const ye = yearEndOf(this.f.date || today(), yeMonth(this.b())); this.tick();
    const L = this.budget().filter(h => h.year_end === ye).map(h => h.heading); return [...new Set(L.length ? L : this.budget().map(h => h.heading))]; });
  readonly bSched = signal<Schedule[]>([]);
  /** The building's own schedules when it has them; otherwise the usual list and any used before. */
  readonly schedules = computed(() => this.bSched().length ? this.bSched().map(s => s.name) : [...new Set([...SCHEDULES, ...this.invoices().flatMap(v => invParts(v).map(p => p.schedule ?? '')).filter(Boolean)])]);
  readonly schedOpts = computed(() => this.bSched().length ? this.bSched().map(s => ({ v: s.name, l: `Schedule ${s.no} · ${s.name}` })) : this.schedules().map(x => ({ v: x, l: x })));
  readonly approvers = computed(() => this.people().filter(p => p.role === 'ceo' || p.role === 'senior'));
  readonly orders = computed(() => this.pos().filter(p => p.status === 'Issued' || p.status === 'Awaiting approval' || p.id === this.inv?.po_id || p.id === this.poId || (p.status === 'Invoiced' && this.f.contractor_id && p.contractor_id === this.f.contractor_id))
    .sort((a, z) => z.created_at.localeCompare(a.created_at)));

  async ngOnInit() {
    const id = this.buildingId || this.inv?.building_id || '';
    const [B, C, P, L, H, I, SC] = await Promise.all([this.api.buildings(), this.api.contractors(), this.api.list<PurchaseOrder>('purchase_orders', id), this.api.budget(id), this.api.people().catch(() => []), this.api.list<Invoice>('invoices', id), this.api.schedules(id).catch(() => [])]);
    this.bSched.set(SC);
    this.contractors.set(C); this.pos.set(P); this.budget.set(L); this.people.set(H); this.invoices.set(I);
    const v = this.inv;
    if (v) {
      this.f = { contractor_id: v.contractor_id ?? '', supplier: v.supplier, inv_no: v.inv_no ?? '', date: v.date, amount: +v.amount, vat: v.vat ?? null, po_id: v.po_id, approver_id: v.approver_id, description: v.description ?? '', retro_reason: '', note: '', fund: v.fund ?? 'SC' };
      this.parts = invParts(v).map(p => this.part(p.heading, p.schedule ?? '', p.amount));
    } else {
      this.f.po_id = this.poId; this.parts = [this.part(this.heads()[0] ?? 'Repairs and maintenance', '', null)];
      if (this.poId) this.pickPo();
    }
    this.b.set(B.find(x => x.id === id) ?? null); this.bump();
  }
  private part(heading: string, schedule: string, amount: number | null): Part {
    const known = !schedule || this.schedules().includes(schedule);
    return { heading, schedule: known ? schedule : OTHER, other: known ? '' : schedule, amount };
  }
  who(id: string | null | undefined) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'someone'; }
  stamp(iso: string) { return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
  conName(id: string | null) { return this.contractors().find(c => c.id === id)?.name ?? 'Contractor'; }
  pickSupplier() { const c = this.contractors().find(x => x.id === this.f.contractor_id); if (c) this.f.supplier = c.name; this.bump(); }
  pickPo() {
    const p = this.pos().find(x => x.id === this.f.po_id); this.bump(); if (!p) return;
    this.f.contractor_id = p.contractor_id; this.f.supplier = this.conName(p.contractor_id);
    if (!this.f.amount) { this.f.vat = r2(+p.amount * 0.2); this.f.amount = r2(+p.amount + this.f.vat); this.totalChanged(); }
    if (this.parts.length === 1 && !this.inv) { this.parts[0].heading = p.heading; if (p.schedule) { const known = this.schedules().includes(p.schedule); this.parts[0].schedule = known ? p.schedule : OTHER; this.parts[0].other = known ? '' : p.schedule; } }
    if (!this.f.description) this.f.description = p.scope;
  }
  totalChanged() { if (this.parts.length === 1) this.parts[0].amount = r2(+this.f.amount || 0); this.bump(); }
  pct(p: Part) { const t = this.total(); return t > 0 && p.amount ? Math.round((+p.amount / t) * 1000) / 10 : null; }
  setPct(p: Part, v: any) { const n = +v; if (!(n >= 0)) return; p.amount = r2(this.total() * n / 100); this.bump(); }
  add() { if (this.parts.length === 1) this.parts[0].amount = r2(+this.f.amount || 0); this.parts.push(this.part(this.heads().find(h => !this.parts.some(p => p.heading === h)) ?? this.heads()[0], '', Math.max(0, this.left()) || null)); this.bump(); }
  drop(i: number) { this.parts.splice(i, 1); if (this.parts.length === 1) this.parts[0].amount = this.total(); this.bump(); }
  rest(p: Part) { p.amount = r2((+(p.amount ?? 0) || 0) + this.left()); this.bump(); }
  even() { const n = this.parts.length, t = this.total(), each = Math.floor(t / n * 100) / 100; this.parts.forEach((p, i) => p.amount = i === n - 1 ? r2(t - each * (n - 1)) : each); this.bump(); }
  poWarn() {
    this.tick(); const p = this.pos().find(x => x.id === this.f.po_id); if (!p) return '';
    if (p.status === 'Awaiting approval') return `Works order ${p.ref} is still waiting for approval. The invoice can be entered, but not approved until the order is decided.`;
    return r2(+this.f.amount - (+this.f.vat || 0)) > +p.amount * 1.1 ? `This is more than 10% over works order ${p.ref} (${m2(+p.amount)} before VAT). Check before saving.` : '';
  }
  close(v: Invoice | null = null) { this.mc.dismiss(v, v ? 'saved' : 'cancel'); }

  async save() {
    const b = this.b()!, f = this.f, amount = r2(+f.amount), con = this.contractors().find(c => c.id === f.contractor_id) ?? null;
    const supplier = (con ? con.name : String(f.supplier ?? '')).trim(), invNo = String(f.inv_no ?? '').trim(), retro = f.po_id === RETRO;
    if (!supplier) return this.ui.say('Choose or type the supplier.', true);
    if (!invNo) return this.ui.say('Enter the invoice number from the invoice.', true);
    if (!(amount > 0)) return this.ui.say('Enter the invoice total.', true);
    const vat = f.vat === null || f.vat === undefined || f.vat === '' ? null : r2(+f.vat), net = r2(amount - (vat ?? 0));
    if (vat === null && !(this.inv && this.inv.vat == null)) return this.ui.say('Enter the VAT shown on the invoice, or 0 if there is none.', true);
    if (vat !== null && !(vat >= 0 && vat < amount)) return this.ui.say('The VAT must be less than the total.', true);
    if (!f.date || f.date > today()) return this.ui.say('The invoice date cannot be in the future.', true);
    if (!f.po_id) return this.ui.say('Choose the works order it is against, or raise one retrospectively.', true);
    if (retro && !String(f.retro_reason ?? '').trim()) return this.ui.say('Say why there was no works order.', true);
    if (amount > LIMIT && !f.approver_id) return this.ui.say('Choose who approves it: over ' + limitText() + ' needs the CEO or a senior manager.', true);
    if (this.invoices().some(x => x.id !== this.inv?.id && x.inv_no && x.inv_no.toLowerCase() === invNo.toLowerCase() && ((x.contractor_id && x.contractor_id === f.contractor_id) || x.supplier.toLowerCase() === supplier.toLowerCase())))
      return this.ui.say(`Invoice ${invNo} from ${supplier} is already entered. It cannot be entered twice.`, true);
    const parts = this.parts.map(p => ({ heading: p.heading, schedule: (p.schedule === OTHER ? p.other : p.schedule).trim() || null, amount: r2(+(p.amount ?? 0)) }));
    if (this.parts.some(p => p.schedule === OTHER && !p.other.trim())) return this.ui.say('Type the name of the other schedule.', true);
    const splits = parts.length > 1 || parts[0].schedule ? parts : null;
    try { checkSplits(splits, amount); } catch (e: any) { return this.ui.say(e.message, true); }
    const heading = splits ? [...splits].sort((a, z) => z.amount - a.amount)[0].heading : parts[0].heading;
    const split = (s: { heading: string; schedule: string | null; amount: number }[]) => s.map(p => `${p.heading}${p.schedule ? ' (' + p.schedule + ')' : ''} ${m2(p.amount)}`).join('; ');
    const po = this.pos().find(x => x.id === f.po_id);
    const orderLine = retro ? `New retrospective works order, ${m2(net)} before VAT: ${String(f.retro_reason).trim()}` : `${po?.ref ?? ''}${po?.retro ? ' (retrospective)' : ''}`;
    const v = this.inv;
    let lines: [string, string][];
    if (v) {
      const note = String(f.note ?? '').trim(); if (!note) return this.ui.say('Say why the invoice is being amended.', true);
      const was = invParts(v), now = splits ?? [{ heading, schedule: null, amount }], diff: [string, string][] = [];
      const ch = (label: string, a: any, z: any) => { if (String(a ?? '') !== String(z ?? '')) diff.push([label, `${a || 'None'} → ${z || 'None'}`]); };
      ch('Supplier', v.supplier, supplier); ch('Invoice no.', v.inv_no, invNo); ch('Invoice date', fmtDate(v.date), fmtDate(f.date)); ch('Total', m2(+v.amount), m2(amount)); ch('VAT', v.vat == null ? 'Not stated' : m2(+v.vat), vat === null ? 'Not stated' : m2(vat));
      ch('Works order', this.pos().find(x => x.id === v.po_id)?.ref ?? 'None', retro ? 'New retrospective order' : po?.ref); ch('What it is for', v.description, String(f.description ?? '').trim()); ch('Paid from', (v.fund ?? 'SC') === 'RF' ? 'Reserve fund' : 'Service charge', f.fund === 'RF' ? 'Reserve fund' : 'Service charge');
      ch('Approver', v.approver_id ? this.who(v.approver_id) : '', f.approver_id && amount > LIMIT ? this.who(f.approver_id) : v.approver_id ? this.who(v.approver_id) : '');
      if (split(was) !== split(now)) diff.push(['Headings', `${split(was)} → ${split(now)}`]);
      if (!diff.length) return this.ui.say('Nothing has changed.', true);
      lines = [['Invoice', `${v.supplier} ${v.inv_no ?? ''}, ${b.name}`], ...diff, ['Reason', note], ['What happens', 'The invoice stays waiting for approval with these details. The figures before, your name, the time and your reason are kept on it.']];
      if (!await this.ui.sure('Amend this invoice?', lines, 'Yes, amend it')) return;
    } else {
      lines = [['Building', b.name], ['Supplier', supplier], ['Invoice no.', invNo], ['Total', `${m2(amount)}${vat ? ', including VAT of ' + m2(vat) : ', no VAT'}`], ['Invoice date', fmtDate(f.date)], ['Works order', orderLine], ['Headings', split(splits ?? [{ heading, schedule: null, amount }])], ['Paid from', f.fund === 'RF' ? 'Reserve fund' : 'Service charge'],
        ['What happens', amount > LIMIT ? 'It waits for approval by ' + this.who(f.approver_id) : 'It waits for approval before it counts as spent']];
      if (!await this.ui.sure('Enter this invoice?', lines, 'Yes, enter it')) return;
    }
    this.busy.set(true);
    try {
      let poId = f.po_id as string, cid = con?.id ?? null;
      if (retro) {
        if (!cid) { const c = await this.ui.run(() => this.api.saveContractor({ name: supplier } as Partial<Contractor>)); if (!c) return; cid = c.id; }
        const desc = String(f.description ?? '').trim() || `As invoice ${invNo}`;
        const p = await this.ui.run(() => this.api.insert<PurchaseOrder>('purchase_orders', { building_id: b.id, contractor_id: cid!, scope: `Retrospective: ${desc}`.slice(0, 500), heading, amount: net, retro: true, retro_inv: `${supplier} ${invNo}`.slice(0, 60),
          lines: [{ d: desc.slice(0, 200), qty: 1, price: net }], terms: `Raised retrospectively for invoice ${invNo} from ${supplier}. No order was in place: ${String(f.retro_reason).trim()}`.slice(0, 500), invoice_to: null }));
        if (!p) return; poId = p.id;
        if (p.status === 'Awaiting approval') for (const a of this.approvers().filter(x => x.id !== this.session.me()?.id)) await this.api.notify(a.id, `${this.session.label()} raised retrospective works order ${p.ref} for ${m2(net)} at ${b.name}. It needs your approval.`).catch(() => undefined);
      }
      const row: Partial<Invoice> = { inv_no: invNo, supplier, contractor_id: cid, po_id: poId, heading, splits, description: String(f.description ?? '').trim() || null, amount, vat, date: f.date,
        approver_id: amount > LIMIT ? f.approver_id : v?.approver_id ?? null, fund: f.fund === 'RF' ? 'RF' : 'SC' };
      const saved = v
        ? await this.ui.run(() => this.api.update<Invoice>('invoices', v.id, { ...row, amend_note: String(f.note).trim() }), 'Invoice amended')
        : await this.ui.run(() => this.api.insert<Invoice>('invoices', { ...row, building_id: b.id }), 'Invoice saved');
      if (!saved) return;
      const me = this.session.me()?.id, tell = new Set<string>();
      if (saved.approver_id && saved.approver_id !== me) tell.add(saved.approver_id);
      if (v?.requested_by && v.requested_by !== me) tell.add(v.requested_by);
      for (const id of tell) await this.api.notify(id, v ? `${this.session.label()} amended invoice ${invNo} from ${supplier} at ${b.name}: ${String(f.note).trim()}` : `${this.session.label()} sent you ${m2(amount)} from ${supplier} at ${b.name} to approve`, null, false, '/approvals?spot=' + saved.id).catch(() => undefined);
      this.close(saved);
    } finally { this.busy.set(false); }
  }
}

/** Opens the invoice window: a new invoice, or an amendment to one waiting for approval. Resolves with the saved invoice. */
export async function editInvoice(modal: ModalController, o: { buildingId: string; inv?: Invoice | null; poId?: string | null }): Promise<Invoice | null> {
  const m = await modal.create({ component: InvoiceEditComponent, componentProps: { buildingId: o.buildingId, inv: o.inv ?? null, poId: o.poId ?? null }, cssClass: 'side-panel', showBackdrop: true });
  await m.present(); const r = await m.onDidDismiss<Invoice>(); return r.role === 'saved' ? r.data ?? null : null;
}
