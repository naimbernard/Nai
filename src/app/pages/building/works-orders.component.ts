import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, ModalController } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building, Contractor, Invoice, Profile, PurchaseOrder } from '../../core/models';
import { Session } from '../../core/session';
import { openApproval } from '../../shared/approval-detail.component';
import { CO } from '../../shared/company';
import { fmtDate } from '../../shared/format';
import { concerns, serial } from '../../shared/fresh';
import { openLink } from '../../shared/goto';
import { PriceOfferComponent } from '../../shared/price-offer.component';
import { worksOrderPdf } from '../../shared/works-order-pdf';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0);
/** V23.5: every works order of the building on its Works tab, to find by number and download at any time. A number that belongs
 *  to another of your buildings is found too. */
@Component({
  selector: 'app-works-orders',
  imports: [IonButton, PriceOfferComponent],
  template: `
  <div class="card-pad">
    <h2>Works orders ({{ q() ? found().length + ' found' : all().length }})</h2>
    @for (p of shown(); track p.id) {
      <div class="wo" [attr.data-spot]="p.id">
        <div class="tx" role="button" tabindex="0" (click)="open(p)" (keydown.enter)="open(p)"><b>{{ p.ref }}</b> · {{ con(p) }} · {{ gbp(p.amount) }} + VAT <span [class]="'pill ' + tone(p)">{{ p.status }}</span>
          <p class="small">{{ p.scope }}</p><p class="small muted">Raised {{ fmtDate(p.created_at.slice(0, 10)) }} by {{ who(p.raised_by) }}{{ p.needed_by ? ' · needed by ' + fmtDate(p.needed_by) : '' }}</p>@if (p.cx_offer) { <app-price-offer (click)="$event.stopPropagation()" [po]="p" [con]="con(p)" (done)="load()" /> }</div>
        <div class="actions" style="margin:0">@if (p.status !== 'Rejected' && p.status !== 'Cancelled') { <ion-button size="small" (click)="pdf(p)">Download PDF</ion-button> }<ion-button size="small" fill="outline" (click)="open(p)">Details</ion-button></div>
      </div>
    } @empty { <p class="muted small">{{ q() ? 'No works order at ' + b().name + ' matches "' + q() + '".' : 'No works orders raised yet.' }}</p> }
    @if (found().length > shown().length) { <ion-button size="small" fill="clear" (click)="more.set(more() + 20)">Show more ({{ found().length - shown().length }})</ion-button> }
    @if (others().length) {
      <h3>At your other buildings</h3>
      @for (p of others(); track p.id) { <div class="wo"><div class="tx"><b>{{ p.ref }}</b> · {{ con(p) }} · {{ gbp(p.amount) }} + VAT <span [class]="'pill ' + tone(p)">{{ p.status }}</span><p class="small muted">{{ bName(p.building_id) }} · {{ p.scope }}</p></div>
        <div class="actions" style="margin:0">@if (p.status !== 'Rejected' && p.status !== 'Cancelled') { <ion-button size="small" (click)="pdf(p)">Download PDF</ion-button> }<ion-button size="small" fill="outline" (click)="goto(p)">Open</ion-button></div></div> }
    }
  </div>`,
  styles: [`.wo { display: flex; justify-content: space-between; align-items: center; gap: 8px 16px; flex-wrap: wrap; padding: 12px 0; border-top: 1px solid var(--line); } .tx { flex: 1 1 320px; min-width: 0; cursor: pointer; font-size: 14.5px; } .tx p { margin: 3px 0 0; overflow-wrap: anywhere; } h3 { margin: 16px 0 4px; font-size: 15px; } .pill { margin-left: 6px; }`],
})
export class WorksOrdersComponent implements OnDestroy {
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private modal = inject(ModalController); private session = inject(Session); private router = inject(Router);
  readonly b = input.required<Building>(); readonly people = input<Profile[]>([]); readonly query = input('');
  /** V23.11: the orders, for the works above to show their number. */
  readonly loaded = output<PurchaseOrder[]>();
  readonly gbp = gbp; readonly fmtDate = fmtDate; readonly more = signal(8);
  readonly all = signal<PurchaseOrder[]>([]); readonly cons = signal<Contractor[]>([]); readonly blds = signal<Building[]>([]); readonly others = signal<PurchaseOrder[]>([]);
  readonly q = computed(() => this.query().trim());
  readonly found = computed(() => { const w = this.q().toLowerCase().replace(/^(works )?order\s*/, '').split(/\s+/).filter(Boolean); return w.length ? this.all().filter(p => { const t = `${p.ref} ${this.con(p)} ${p.scope} ${p.quote_ref ?? ''} ${p.heading}`.toLowerCase(); return w.every(x => t.includes(x)); }) : this.all(); });
  readonly shown = computed(() => this.found().slice(0, this.more()));
  private off = this.api.onChange((t, i) => { if (['purchase_orders', 'contractors', 'all'].includes(t) && concerns(i, this.b().id)) this.load(); });
  private id = computed(() => this.b().id); private tm?: ReturnType<typeof setTimeout>;
  constructor() {
    effect(() => { this.id(); this.load(); });
    effect(() => { const n = /[A-Za-z]{0,3}\d{3,}/.exec(this.q())?.[0], id = this.id(); clearTimeout(this.tm); if (!n) { this.others.set([]); return; }
      this.tm = setTimeout(async () => { const [L, B] = await Promise.all([this.api.findOrders(n).catch(() => []), this.blds().length ? this.blds() : this.api.buildings().catch(() => [])]); if (this.q().includes(n)) { this.blds.set(B); this.others.set(L.filter(p => p.building_id !== id)); } }, 250); });
  }
  ngOnDestroy() { this.off(); clearTimeout(this.tm); }
  async load() { const [L, C] = await Promise.all([this.api.list<PurchaseOrder>('purchase_orders', this.id()), this.api.contractors().catch(() => this.cons())]); this.cons.set(C); this.loaded.emit(L); this.all.set(L.slice().sort((a, z) => z.created_at.localeCompare(a.created_at))); }
  con(p: PurchaseOrder) { return this.cons().find(c => c.id === p.contractor_id)?.name ?? 'Contractor'; }
  who(id: string | null) { return this.people().find(x => x.id === id)?.short_name ?? CO.short; }
  bName(id: string) { return this.blds().find(x => x.id === id)?.name ?? ''; }
  tone(p: PurchaseOrder) { return p.status === 'Awaiting approval' ? 'warning' : p.status === 'Rejected' || p.status === 'Cancelled' ? 'danger' : p.status === 'Invoiced' ? 'success' : 'info'; }
  pdf(p: PurchaseOrder) {
    const me = this.people().find(x => x.id === p.raised_by) ?? this.session.me(), ok = this.people().find(x => x.id === p.decided_by);
    return worksOrderPdf({ p, b: p.building_id === this.b().id ? this.b() : this.blds().find(x => x.id === p.building_id) ?? this.b(), c: this.cons().find(c => c.id === p.contractor_id) ?? null, issuedBy: { name: me?.full_name ?? CO.short, phone: me?.phone ?? null, email: (me as any)?.email ?? null }, authorisedBy: p.decided_by && p.decided_by !== p.raised_by && ok ? `${ok.short_name} (${ok.title})` : null });
  }
  async open(p: PurchaseOrder) {
    const inv = await this.api.list<Invoice>('invoices', p.building_id).catch(() => []);
    if (await openApproval(this.modal, { po: p, b: this.b(), orders: this.all(), contractors: this.cons(), people: this.people(), invoices: inv })) this.load();
  }
  goto(p: PurchaseOrder) { openLink(this.router, `/buildings/${p.building_id}?tab=accounts&spot=${p.id}`); }
}
