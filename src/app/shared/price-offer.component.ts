import { Component, computed, inject, input, output } from '@angular/core';
import { IonButton } from '@ionic/angular';
import { DataApi } from '../core/api';
import { LIMIT, PurchaseOrder } from '../core/models';
import { Session } from '../core/session';
import { fmtDate } from './format';
import { Ui } from './ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0);
/** V23.10: the price a contractor sent back on a works order, for JFM to agree or answer. */
@Component({
  selector: 'app-price-offer',
  imports: [IonButton],
  template: `
  @if (o(); as f) {
    @if (f.status === 'Waiting') {
      <div class="of"><div><b>{{ con() }} asks for {{ gbp(f.amount) }} + VAT</b> instead of {{ gbp(f.was) }} <span class="small">({{ diff(f) }})</span>
        <p class="nt">"{{ f.note }}"</p>@if (f.lines?.length) { <p class="small">@for (l of f.lines; track $index; let last = $last) { {{ l.d }} {{ l.qty }} × {{ gbp(l.price) }}{{ last ? '' : ' · ' }} }</p> }
        @if (f.asked_by) { <p class="small"><b>{{ f.asked_by }} recommends it.</b> {{ top() ? '' : 'Waiting for the CEO or a senior manager.' }}</p> }</div>
        @if (session.canEdit()) { <div class="bt"><ion-button size="small" (click)="yes(f)" [disabled]="!!f.asked_by && !top()">Agree {{ gbp(f.amount) }}</ion-button><ion-button size="small" fill="outline" (click)="no(f)">Not agreed</ion-button></div> }
      </div>
    } @else if (f.status === 'Agreed') { <p class="small muted">Price agreed with {{ con() }} on {{ fmtDate(f.replied_at.slice(0, 10)) }}: {{ gbp(f.amount) }}, was {{ gbp(f.was) }}. "{{ f.note }}"</p> }
    @else if (f.status === 'Declined' && po().status === 'Issued') { <p class="small muted">{{ con() }} asked for {{ gbp(f.amount) }}. Not agreed: "{{ f.reply }}"</p> }
  }`,
  styles: [`.of { display: flex; justify-content: space-between; align-items: center; gap: 10px 16px; flex-wrap: wrap; background: var(--warn-bg); color: var(--ink); border-left: 4px solid var(--warn); border-radius: 10px; padding: 10px 14px; margin: 8px 0; font-size: 14px; } .of > div:first-child { flex: 1 1 260px; } .of p { margin: 4px 0 0; } .nt { font-style: italic; overflow-wrap: anywhere; } .bt { display: flex; gap: 6px; flex-wrap: wrap; }`],
})
export class PriceOfferComponent {
  private api = inject(DataApi); private ui = inject(Ui); readonly session = inject(Session);
  readonly po = input.required<PurchaseOrder>(); readonly con = input('The contractor'); readonly done = output<void>();
  readonly gbp = gbp; readonly fmtDate = fmtDate; readonly o = computed<any>(() => this.po().cx_offer ?? null);
  top() { return ['ceo', 'senior', 'admin'].includes(this.session.me()?.role ?? ''); }
  diff(f: any) { const d = +f.amount - +f.was; return `${gbp(Math.abs(d))} ${d < 0 ? 'less' : 'more'}`; }
  async yes(f: any) {
    const over = +f.amount > +f.was && +f.amount > LIMIT && !this.top();
    if (!await this.ui.sure(over ? 'Ask for approval?' : 'Agree this price?', [['Works order', this.po().ref ?? ''], ['Contractor', this.con()], ['Price', `${gbp(f.amount)} + VAT, was ${gbp(f.was)}`], ['Then', over ? `It is over ${gbp(LIMIT).replace('.00', '')}, so the CEO or a senior manager decides` : 'The works order changes to this price, the job is accepted and the contractor is told']], over ? 'Yes, send for approval' : 'Yes, agree')) return;
    if (await this.ui.run(() => this.api.offerReply(this.po().id, true, ''), over ? 'Sent for approval' : 'Price agreed, contractor told')) this.done.emit();
  }
  async no(f: any) {
    const why = await this.ui.ask('Not agreed?', `${this.con()} is told and can accept at ${gbp(this.po().amount)}, send another price, or decline. Say why, or what you could pay.`, { placeholder: 'e.g. We can go to £600' }, 'Send'); if (!why) return;
    if (await this.ui.run(() => this.api.offerReply(this.po().id, false, why), 'Contractor told')) this.done.emit();
  }
}
