import { Component, computed, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { CO } from '../../shared/company';
import { CONTRACT_SERVICES } from '../../shared/contract-services';
import { fmtDate, today } from '../../shared/format';
import { serial } from '../../shared/fresh';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0);
/** V23.4: a contractor's own contracts, a renewal price for one that is ending, and asking to quote for a new one. */
@Component({
  selector: 'app-cx-contracts',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <section class="cc">
    <div class="hd"><h2>Ask to quote for a contract</h2>@if (!open() && blds().length) { <ion-button (click)="start()">Ask to quote</ion-button> }</div>
    <p class="mut">Would you like the cleaning, maintenance or another contract at a building you work at? Ask here. {{ co.short }} is told straight away and can ask you for a price.</p>
    @if (!blds().length && loaded()) { <p class="mut">You have no buildings with {{ co.short }} yet. Send them a message on the Messages tab and say what you do.</p> }
    @if (open()) {
      <div class="lbl">What would you like to quote for?</div>
      <div class="svcs" role="group" aria-label="Service">@for (s of services; track s.t) { <button type="button" [class.on]="f.service === s.t" (click)="f.service = s.t">{{ s.t }}</button> }</div>
      <div class="form">
        <ion-input fill="outline" label="Service" labelPlacement="stacked" [(ngModel)]="f.service" maxlength="120" placeholder="Choose above or type your own" />
        <ion-select fill="outline" label="Building" labelPlacement="stacked" interface="popover" [(ngModel)]="f.b">@for (x of blds(); track x.id) { <ion-select-option [value]="x.id">{{ x.name }}</ion-select-option> }</ion-select>
      </div>
      <ion-textarea fill="outline" label="Why you (optional)" labelPlacement="stacked" [(ngModel)]="f.note" [autoGrow]="true" maxlength="1000" placeholder="e.g. We already clean the block next door, and can start in March" />
      <div class="actions"><ion-button (click)="ask()" [disabled]="busy()">Send to {{ co.short }}</ion-button><ion-button fill="clear" (click)="open.set(false)">Cancel</ion-button></div>
    }
    @for (a of asks(); track a.id) {
      <div class="row"><div><b>{{ a.service }}</b><div class="mut">{{ a.b_name }} · {{ a.price ? 'renewal at ' + gbp(a.price) + ' a year · ' : '' }}sent {{ fmtDate(a.created_at.slice(0, 10)) }}</div>@if (a.reason) { <div class="mut">{{ co.short }}: "{{ a.reason }}"</div> }</div>
        @if (a.status === 'Asked') { <button class="pill ok" (click)="toQuotes.emit()">{{ a.price ? 'With ' + co.short : 'Price wanted' }}, {{ a.ref }}</button> } @else { <span class="pill" [class.warn]="a.status === 'Waiting'">{{ a.status === 'Waiting' ? 'With ' + co.short : 'Not this time' }}</span> }</div>
    }
  </section>
  <section class="cc">
    <h2>Your contracts</h2>
    @for (k of live(); track k.id) {
      <div class="ct" [class.soon]="soon(k)">
        <div class="row top"><div><b>{{ k.service }}</b><div class="mut">{{ k.b_name }}{{ k.ref ? ' · ' + k.ref : '' }}</div></div><div class="amt"><b>{{ k.annual_value != null ? gbp(k.annual_value) : 'Not recorded' }}</b><span class="mut">a year + VAT</span></div></div>
        <p>{{ fmtDate(k.start_date) }} to {{ k.end_date ? fmtDate(k.end_date) : 'rolling' }} · {{ k.renewal === 'Fixed term' ? 'fixed term' : k.renewal.toLowerCase() }} · {{ k.notice_days }} days notice @if (soon(k)) { <span class="pill warn">{{ left(k) }}</span> }</p>
        @if (offer() === k.id) {
          <div class="form"><ion-input fill="outline" type="number" min="1" label="Your price a year, before VAT (£)" labelPlacement="stacked" [(ngModel)]="p.price" /></div>
          <ion-textarea fill="outline" label="Note (optional)" labelPlacement="stacked" [(ngModel)]="p.note" [autoGrow]="true" maxlength="1000" placeholder="e.g. Same price held for 12 months" />
          <div class="actions"><ion-button (click)="renew(k)" [disabled]="busy()">Send renewal price</ion-button><ion-button fill="clear" (click)="offer.set(null)">Cancel</ion-button></div>
        } @else if (waiting(k)) { <p class="mut">Your renewal price is with {{ co.short }}.</p> }
        @else if (k.start_date <= today) { <div class="actions"><ion-button size="small" [fill]="soon(k) ? 'solid' : 'outline'" (click)="p = { price: k.annual_value ?? '', note: '' }; offer.set(k.id)">Offer a renewal price</ion-button></div> }
        @else { <p class="mut">Starts {{ fmtDate(k.start_date) }}.</p> }
      </div>
    } @empty { @if (loaded()) { <p class="mut">No contracts recorded yet. When {{ co.short }} accepts your price for one, it appears here.</p> } }
    @if (ended().length) { <p class="mut">Ended: @for (k of ended(); track k.id; let last = $last) { {{ k.service }} at {{ k.b_name }}, {{ fmtDate(k.ended_on || k.end_date) }}{{ last ? '.' : '; ' }} }</p> }
  </section>`,
  styles: [`
    .cc { background: var(--surface, #fff); border: 1px solid var(--line, #e3e5e8); border-radius: 16px; padding: 18px; margin-bottom: 14px; } h2 { margin: 0 0 6px; font-size: 19px; } .hd { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
    .mut { color: var(--ion-color-medium, #6b7075); font-size: 13.5px; margin: 4px 0; } .lbl { font-size: 13.5px; font-weight: 600; margin: 12px 0 6px; }
    .svcs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; } .svcs button { border: 1.5px solid var(--line, #d7dadd); background: transparent; color: inherit; border-radius: 99px; padding: 9px 14px; min-height: 42px; font: 600 13.5px inherit; cursor: pointer; } .svcs button.on { background: #9DC33C; border-color: #9DC33C; color: #1d2a06; }
    .form { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr)); gap: 14px 12px; margin: 10px 0 14px; } .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 0; border-top: 1px solid var(--line, #e3e5e8); } .row.top { border: 0; padding: 0; align-items: flex-start; } .amt { text-align: right; } .amt b { display: block; font-size: 17px; white-space: nowrap; }
    .ct { border: 1px solid var(--line, #e3e5e8); border-radius: 12px; padding: 14px; margin-top: 10px; } .ct.soon { border-left: 4px solid #e0912a; } .ct p { margin: 8px 0 0; font-size: 14px; }
    .pill { border: 0; border-radius: 99px; padding: 5px 11px; font: 600 12.5px inherit; background: #eceef0; color: #444; white-space: nowrap; } .pill.ok { background: #e4f2d0; color: #2f5a0a; cursor: pointer; } .pill.warn { background: #fdf0d9; color: #7a4b00; }
  `],
})
export class CxContractsComponent implements OnDestroy {
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui);
  /** The building picked at the top of the account, if any. */
  readonly only = input<string | null>(null); readonly toQuotes = output<void>();
  readonly co = CO; readonly services = CONTRACT_SERVICES; readonly gbp = gbp; readonly fmtDate = fmtDate; readonly today = today();
  readonly d = signal<any>({ contracts: [], buildings: [], asks: [] }); readonly loaded = signal(false); readonly open = signal(false); readonly offer = signal<string | null>(null); readonly busy = signal(false);
  readonly blds = computed<any[]>(() => this.d().buildings);
  private mine = (L: any[]) => L.filter(x => !this.only() || x.b_name === this.only());
  private over = (k: any) => !!k.ended_on || (k.renewal === 'Fixed term' && !!k.end_date && k.end_date < this.today);
  readonly live = computed<any[]>(() => this.mine(this.d().contracts).filter(k => !this.over(k))); readonly ended = computed<any[]>(() => this.mine(this.d().contracts).filter(this.over).slice(0, 6));
  readonly asks = computed<any[]>(() => this.mine(this.d().asks).slice(0, 8));
  f = { service: '', b: '', note: '' }; p: { price: number | string; note: string } = { price: '', note: '' };
  private off = this.api.onChange(() => { if (!this.open() && !this.offer()) this.load(); });
  constructor() { this.load(); }
  ngOnDestroy() { this.off?.(); }
  async load() { const x = await this.api.cxContracts().catch(() => null); if (x) this.d.set(x); this.loaded.set(true); }
  start() { this.f = { service: '', b: this.blds().find(x => x.name === this.only())?.id ?? (this.blds().length === 1 ? this.blds()[0].id : ''), note: '' }; this.open.set(true); }
  days(k: any) { return k.end_date ? Math.round((Date.parse(k.end_date) - Date.parse(this.today)) / 864e5) : null; }
  soon(k: any) { const n = this.days(k); return n != null && n >= 0 && n <= Math.max(90, k.notice_days); }
  left(k: any) { const n = this.days(k)!; return n === 0 ? 'Ends today' : `Ends in ${n} day${n === 1 ? '' : 's'}`; }
  waiting(k: any) { return this.d().asks.some((a: any) => a.contract_id === k.id && a.status === 'Waiting'); }
  private async go(msg: string, fn: () => Promise<any>) { this.busy.set(true); try { const r = await this.ui.run(fn, msg); if (r) { this.open.set(false); this.offer.set(null); await this.load(); } } finally { this.busy.set(false); } }
  async ask() {
    const b = this.blds().find(x => x.id === this.f.b), s = this.f.service.trim(); if (s.length < 3) return this.ui.say('Choose or type the service.', true); if (!b) return this.ui.say('Choose the building.', true);
    if (!await this.ui.sure('Ask to quote?', [['Service', s], ['Where', b.name], ['Then', `${CO.short} is told. If they want a price, it appears on your Quotes tab.`]], 'Yes, send')) return;
    await this.go(`Sent. ${CO.short} has been told.`, () => this.api.cxQuoteAsk({ building_id: b.id, service: s, note: this.f.note }));
  }
  async renew(k: any) {
    const n = Math.round(+this.p.price * 100) / 100; if (!(n > 0)) return this.ui.say('Enter your price a year.', true);
    if (!await this.ui.sure('Send this renewal price?', [['Contract', `${k.service}, ${k.b_name}`], ['Now', k.annual_value != null ? gbp(k.annual_value) + ' a year' : 'Not recorded'], ['Your price', gbp(n) + ' + VAT a year'], ['Then', `${CO.short} can accept it, or ask others to quote too.`]], 'Yes, send')) return;
    await this.go(`Sent. ${CO.short} has been told.`, () => this.api.cxQuoteAsk({ building_id: k.building_id, service: k.service, note: this.p.note, contract_id: k.id, price: n }));
  }
}
