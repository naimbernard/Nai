import { arrival, linkParam, openLink } from '../../shared/goto';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, inject, OnDestroy, OnInit, signal, effect, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { spotlight } from '../../shared/spot';
import { IonButton, IonButtons, IonContent, IonHeader, IonMenuButton, IonToolbar, ModalController } from '@ionic/angular';
import { editInvoice } from '../../shared/invoice-edit.component';
import { openApproval } from '../../shared/approval-detail.component';
import { DataApi } from '../../core/api';
import { Building, Contractor, Invoice, invParts, LIMIT, Profile, PurchaseOrder } from '../../core/models';
import { Session } from '../../core/session';
import { Decisions } from '../../shared/decisions';
import { fmtDate, today } from '../../shared/format';
import { TopComponent } from '../../shared/top.component';

const m2 = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
type Row<T> = T & { b: Building };

/** Every invoice and order waiting for a decision, across all the buildings you work on. */
@Component({
  selector: 'app-approvals',
  imports: [TopComponent, RouterLink, IonHeader, IonToolbar, IonButtons, IonMenuButton, IonContent, IonButton],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="Invoice approvals" sub="Invoices and orders waiting for a decision, across all your buildings. Tap a box to jump to it, or tap any invoice or order for its full breakdown." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      <div class="tiles three">
        <button class="tile" [class.alert]="mineCount()" (click)="goTile(0)"><span>Waiting for you</span><b>{{ mineCount() }}</b></button>
        <button class="tile" (click)="goTile(1)"><span>Invoices waiting</span><b>{{ inv().length }} · {{ m2(sum(inv())) }}</b></button>
        <button class="tile" (click)="goTile(2)"><span>Orders waiting</span><b>{{ po().length }} · {{ m2(sum(po())) }}</b></button>
      </div>
      <div class="chips">
        <button class="chip" [class.on]="!bf()" (click)="bf.set('')">All buildings ({{ allInv().length + allPo().length }})</button>
        @for (b of buildings(); track b.id) { <button class="chip" [class.on]="bf() === b.id" (click)="bf.set(b.id)">{{ b.name }} ({{ countFor(b.id) }})</button> }
        <button class="chip" [class.on]="onlyMine()" (click)="onlyMine.set(!onlyMine())">Only mine to decide</button>
      </div>

      <div class="card-pad" id="apInv">
        <h2>Invoices waiting ({{ inv().length }})</h2>
        <p class="muted small">Up to {{ m2(limit) }} any staff member on the building can approve. Above that it goes to the named CEO or senior manager.</p>
        @for (v of inv(); track v.id) {
          <div class="item clk" [attr.data-spot]="v.id" [class.big]="+v.amount > limit" (click)="openInv(v, $event)">
            <div class="main">
              <div class="top"><b>{{ v.supplier }}</b><span class="amt">{{ m2(+v.amount) }}</span></div>
              <div class="small">Invoice <b>{{ v.inv_no || 'no number' }}</b> · dated {{ fmtDate(v.date) }}@if (poOf(v.po_id); as p) { · works order <b>{{ p.ref }}</b>{{ p.retro ? ' (retrospective)' : '' }} {{ p.scope }} } @else { · <span class="nopo">No works order: amend it to link one or raise one retrospectively</span> }</div>
              <div class="small">@for (p of parts(v); track $index) { <span class="part">{{ p.heading }}{{ p.schedule ? ' · ' + p.schedule : '' }}@if (parts(v).length > 1) { <b>{{ m2(p.amount) }}</b> }</span> }</div>
              @if (v.amended_at) { <div class="small amended">Amended by {{ who(v.amended_by ?? null) }} on {{ stamp(v.amended_at) }}: "{{ v.amend_note }}"</div> }
              @if (v.description) { <div class="small muted">{{ v.description }}</div> }
              <div class="small muted"><a [routerLink]="['/buildings', v.b.id]">{{ v.b.name }}</a> · entered by {{ who(v.requested_by) }} · waiting {{ waited(v.created_at) }}{{ +v.amount > limit ? ' · for ' + (v.approver_id ? who(v.approver_id) : 'the CEO or a senior manager') : '' }}</div>
            </div>
            <div class="act">
              <ion-button size="small" fill="outline" (click)="amend(v)">{{ v.po_id ? 'Amend' : 'Amend and add works order' }}</ion-button>
              @if (dec.canDecideInvoice(v)) { <ion-button size="small" (click)="decideInv(v, true)" [disabled]="!v.po_id">Approve</ion-button><ion-button size="small" fill="outline" color="danger" (click)="decideInv(v, false)">Reject</ion-button> }
              @else { <span class="pill warning">Waiting for {{ v.approver_id ? who(v.approver_id) : 'a manager' }}</span> }
            </div>
          </div>
        } @empty { <p class="muted">Nothing waiting. Every invoice has been decided.</p> }
      </div>

      <div class="card-pad" id="apPo">
        <h2>Orders waiting ({{ po().length }})</h2>
        <p class="muted small">Orders over {{ m2(limit) }} need the CEO or a senior manager before they are issued.</p>
        @for (p of po(); track p.id) {
          <div class="item big clk" [attr.data-spot]="p.id" (click)="openPo(p, $event)">
            <div class="main">
              <div class="top"><b>{{ p.ref }} · {{ conName(p.contractor_id) }}</b><span class="amt">{{ m2(+p.amount) }} + VAT</span></div>
              <div class="small">{{ p.scope }} · {{ p.schedule ? p.schedule + ' · ' : '' }}{{ p.heading }}{{ p.needed_by ? ' · needed by ' + fmtDate(p.needed_by) : '' }}</div>
              <div class="small muted"><a [routerLink]="['/buildings', p.b.id]">{{ p.b.name }}</a> · raised by {{ who(p.raised_by) }} · waiting {{ waited(p.created_at) }}</div>
            </div>
            <div class="act">
              @if (dec.canDecideOrder(p)) { <ion-button size="small" (click)="decidePo(p, true)">Approve</ion-button><ion-button size="small" fill="outline" color="danger" (click)="decidePo(p, false)">Reject</ion-button> }
              @else { <span class="pill warning">Waiting for the CEO or a senior manager</span> }
            </div>
          </div>
        } @empty { <p class="muted">No orders waiting.</p> }
      </div>

      <div class="card-pad">
        <h2>Decided in the last 14 days</h2>
        @for (v of recent(); track v.id) { <p class="small"><span [class]="'pill ' + (v.status === 'Rejected' ? 'danger' : 'success')">{{ v.status === 'Rejected' ? 'Rejected' : 'Approved' }}</span> {{ v.b.name }} · {{ v.supplier }} {{ v.inv_no || '' }} · <b>{{ m2(+v.amount) }}</b> · {{ who(v.decided_by) }}, {{ v.decided_at ? fmtDate(v.decided_at.slice(0, 10)) : '' }}{{ v.reason ? ' · ' + v.reason : '' }}</p> }
        @empty { <p class="muted small">None.</p> }
      </div>
    </div>
  </ion-content>`,
  styles: [`
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 14px; }
    .chip { border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 999px; padding: 6px 12px; font: 13px var(--body); cursor: pointer; } .chip.on { background: var(--brand); border-color: var(--brand); color: var(--on-brand, #fff); }
    .item { display: flex; gap: 12px; justify-content: space-between; align-items: center; flex-wrap: wrap; padding: 12px 0; border-top: 1px solid var(--line); }
    .item.big { border-left: 3px solid var(--warn); padding-left: 10px; } .main { flex: 1 1 320px; min-width: 0; } .top { display: flex; justify-content: space-between; gap: 10px; }
    .part { display: inline-block; background: var(--accent-soft); border-radius: 999px; padding: 2px 9px; margin: 3px 4px 0 0; font-size: 12px; } .amended { color: var(--warn); margin-top: 2px; } .nopo { color: var(--crit); font-weight: 600; }
    button.tile { text-align: left; font: inherit; color: inherit; cursor: pointer; } button.tile:hover { box-shadow: 0 0 0 2px var(--brand); }
    .card-pad.flash { box-shadow: 0 0 0 3px var(--brand); transition: box-shadow .3s; } .item.clk { cursor: pointer; border-radius: 8px; } .item.clk:hover { background: var(--accent-soft); }
    .amt { font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; } .act { display: flex; gap: 6px; flex-wrap: wrap; } .small a { color: var(--accent); font-weight: 600; text-decoration: none; }
  `],
})
export class ApprovalsPage implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private modal = inject(ModalController);
  readonly session = inject(Session);
  readonly dec = inject(Decisions);
  readonly m2 = m2; readonly fmtDate = fmtDate; readonly limit = LIMIT;
  readonly buildings = signal<Building[]>([]); readonly people = signal<Profile[]>([]); readonly contractors = signal<Contractor[]>([]);
  readonly invoices = signal<Row<Invoice>[]>([]); readonly orders = signal<Row<PurchaseOrder>[]>([]);
  readonly bf = signal(''); readonly onlyMine = signal(false);
  readonly allInv = computed(() => this.invoices().filter(v => v.status === 'Awaiting approval'));
  readonly allPo = computed(() => this.orders().filter(p => p.status === 'Awaiting approval'));
  readonly inv = computed(() => this.allInv().filter(v => (!this.bf() || v.building_id === this.bf()) && (!this.onlyMine() || this.dec.canDecideInvoice(v))).sort((a, z) => a.created_at.localeCompare(z.created_at)));
  readonly po = computed(() => this.allPo().filter(p => (!this.bf() || p.building_id === this.bf()) && (!this.onlyMine() || this.dec.canDecideOrder(p))).sort((a, z) => a.created_at.localeCompare(z.created_at)));
  readonly mineCount = computed(() => this.allInv().filter(v => this.dec.canDecideInvoice(v)).length + this.allPo().filter(p => this.dec.canDecideOrder(p)).length);
  readonly recent = computed(() => { const since = new Date(Date.now() - 14 * 864e5).toISOString();
    return this.invoices().filter(v => v.decided_at && v.decided_at >= since && (v.status !== 'Awaiting approval') && (!this.bf() || v.building_id === this.bf())).sort((a, z) => z.decided_at!.localeCompare(a.decided_at!)).slice(0, 20); });
  private off?: () => void;
  private router = inject(Router); private placed = ''; private ready = false;
  constructor() { effect(() => { arrival(); untracked(() => this.place()); }); }
  /** V23.3: opened for one invoice or order: clear the filters and show it. If it has been decided since, open it in the building's accounts. */
  private place() {
    const s = linkParam('spot'), key = s + ':' + arrival().n; if (!s || !this.ready || key === this.placed || !location.href.includes('/approvals')) return; this.placed = key;
    if (this.allInv().some(v => v.id === s) || this.allPo().some(p => p.id === s)) { this.bf.set(''); this.onlyMine.set(false); spotlight(s); return; }
    const x = this.invoices().find(v => v.id === s) ?? this.orders().find(p => p.id === s); if (x) openLink(this.router, `/buildings/${x.building_id}?tab=accounts&spot=${s}`);
  }
  async ngOnInit() { await this.load(); this.off = this.api.onChange(t => { if (['invoices', 'purchase_orders', 'all'].includes(t)) this.load(); }); }
  ngOnDestroy() { this.off?.(); }
  async load() {
    const [B, P, C] = await Promise.all([this.api.buildings(), this.api.people().catch(() => []), this.api.contractors().catch(() => [])]);
    const [I, O] = await Promise.all([Promise.all(B.map(b => this.api.list<Invoice>('invoices', b.id).catch(() => []))), Promise.all(B.map(b => this.api.list<PurchaseOrder>('purchase_orders', b.id).catch(() => [])))]);
    this.buildings.set(B); this.people.set(P); this.contractors.set(C);
    this.invoices.set(B.flatMap((b, i) => I[i].map(v => ({ ...v, b })))); this.orders.set(B.flatMap((b, i) => O[i].map(p => ({ ...p, b }))));
    this.ready = true; this.place();
  }
  sum(L: { amount: number }[]) { return L.reduce((s, x) => s + +x.amount, 0); }
  countFor(b: string) { return this.allInv().filter(v => v.building_id === b).length + this.allPo().filter(p => p.building_id === b).length; }
  who(id: string | null) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'someone'; }
  conName(id: string | null) { return this.contractors().find(c => c.id === id)?.name ?? 'Contractor'; }
  poOf(id: string | null) { return id ? this.orders().find(p => p.id === id) ?? null : null; }
  waited(iso: string) { const d = Math.floor((Date.parse(today() + 'T12:00:00Z') - Date.parse(iso)) / 864e5); return d <= 0 ? 'since today' : d === 1 ? '1 day' : d + ' days'; }
  parts(v: Invoice) { return invParts(v); }
  goTile(k: number) {
    this.onlyMine.set(k === 0);
    setTimeout(() => { const c = document.getElementById(k === 2 ? 'apPo' : 'apInv'); if (!c) return; c.scrollIntoView({ behavior: 'smooth', block: 'start' }); c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1600); }, 60);
  }
  private skip(ev: Event) { return !!(ev.target as HTMLElement)?.closest?.('ion-button, a, button'); }
  async openInv(v: Row<Invoice>, ev: Event) { if (this.skip(ev)) return; const { b, ...inv } = v;
    if (await openApproval(this.modal, { inv: inv as Invoice, b, orders: this.orders(), contractors: this.contractors(), people: this.people() })) this.load(); }
  async openPo(p: Row<PurchaseOrder>, ev: Event) { if (this.skip(ev)) return; const { b, ...po } = p;
    if (await openApproval(this.modal, { po: po as PurchaseOrder, b, orders: this.orders(), contractors: this.contractors(), people: this.people() })) this.load(); }
  stamp(iso: string) { return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  async amend(v: Row<Invoice>) { const { b, ...inv } = v; if (await editInvoice(this.modal, { buildingId: b.id, inv: inv as Invoice })) this.load(); }
  async decideInv(v: Row<Invoice>, yes: boolean) { if (await this.dec.invoice(v, yes, v.b)) this.load(); }
  async decidePo(p: Row<PurchaseOrder>, yes: boolean) { if (await this.dec.order(p, yes, p.b, this.contractors().find(c => c.id === p.contractor_id) ?? null)) this.load(); }
}
