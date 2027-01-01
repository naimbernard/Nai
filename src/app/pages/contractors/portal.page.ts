import { CxContractsComponent } from './cx-contracts.component';
import { monthsText } from '../../shared/contract-services';
import { spotlight } from '../../shared/spot';
import { thisDevice } from '../../shared/device';
import { CO } from '../../shared/company';
import { applyPrefs } from '../../shared/prefs';
import { concerns, serial } from '../../shared/fresh';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonContent, IonInput, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Session } from '../../core/session';
import { AlertsComponent } from '../../shared/alerts-panel.component';
import { Ui } from '../../shared/ui';
import { worksOrderPdf } from '../../shared/works-order-pdf';
import { WhenPicker } from '../../shared/when-picker.component';
import { Ico } from '../../shared/ico.component';
import { vatText } from '../../core/models';

const cover = (n: unknown) => +(n as number) > 0 ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(+(n as number)) : '';
const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0);
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fd = (d: string | null | undefined) => d ? new Date(d.length <= 10 ? d + 'T12:00:00Z' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const ft = (d: string | null | undefined) => d ? new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const daysTo = (d: string | null | undefined) => d ? Math.round((Date.parse(d.slice(0, 10) + 'T12:00:00Z') - Date.parse(todayIso() + 'T12:00:00Z')) / 864e5) : null;
/** An expiry as words and a tone. */
const exp = (d: string | null | undefined): [string, string] => { const n = daysTo(d); return n == null ? ['Not recorded', 'warn'] : n < 0 ? [`Expired ${fd(d)}`, 'bad'] : n <= 30 ? [`Expires in ${n} day${n === 1 ? '' : 's'}`, 'warn'] : [`Valid to ${fd(d)}`, 'ok']; };
const STEPS = ['New', 'Accepted', 'Visit booked', 'On site', 'Job done', 'Invoiced', 'Approved', 'Paid'];
const KINDS = [{ v: 'before', t: 'Before' }, { v: 'after', t: 'After (finished work)' }, { v: 'certificate', t: 'Certificate or report' }, { v: 'other', t: 'Other' }];
type Tab = 'jobs' | 'quotes' | 'contracts' | 'done' | 'invoices' | 'messages' | 'company';

/** V17: the contractor's own account, rebuilt in the platform's own style. Jobs with their access details, the full job
 * flow (accept or decline, book the visit, progress, photos, sign off, invoice), invoices from approval to payment,
 * messages, and the company's own insurance, certificates, documents and workers. Every step is checked before it is sent. */
@Component({
  selector: 'app-cx-portal',
  imports: [CxContractsComponent, AlertsComponent, FormsModule, IonContent, IonButton, IonInput, IonTextarea, WhenPicker, Ico],
  template: `
  <ion-content>
    <header class="head">
      <div class="brand"><div>{{ firm.short }} <span>Contractor</span></div><small>{{ d()?.c?.name }} · {{ d()?.me?.full_name }}</small></div>
      <div class="hr">
        <button class="bell" (click)="bell.set(!bell())" [class.on]="bell()" [attr.aria-label]="unread().length + ' new notifications'"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>@if (unread().length) { <b>{{ unread().length }}</b> }</button>
        <button class="menu-btn" (click)="menu.set(!menu())" [attr.aria-expanded]="menu()" aria-haspopup="menu" aria-label="Menu: settings and sign out">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Menu</span>
        </button>
      </div>
      @if (menu()) {
        <div class="menu-shade" (click)="menu.set(false)"></div>
        <div class="menu" role="menu" (keydown.escape)="menu.set(false)">
          <div class="mh"><b>{{ d()?.me?.full_name }}</b><small>{{ d()?.c?.name }}</small></div>
          <div class="mlabel">Appearance</div>
          <div class="mseg" role="radiogroup" aria-label="Appearance">
            @for (o of themes; track o[0]) { <button role="radio" [attr.aria-checked]="theme() === o[0]" [class.on]="theme() === o[0]" (click)="setTheme(o[0])">{{ o[1] }}</button> }
          </div>
          <button role="menuitem" class="mi" (click)="menu.set(false); showAlerts.set(!showAlerts())">Alerts on this {{ dev }}</button>
          <button role="menuitem" class="mi" (click)="menu.set(false); go('company')">Your company and insurance</button>
          <a role="menuitem" class="mi" href="/privacy" target="_blank" rel="noopener">Privacy notice</a>
          <button role="menuitem" class="mi out" (click)="menu.set(false); session.signOut()">Sign out</button>
        </div>
      }
    </header>
    <main class="wrap">
      @if (bell()) {
        <section class="card notes">
          <div class="row"><h2>Notifications</h2><div class="actions" style="margin:0">@if (unread().length) { <ion-button size="small" fill="clear" (click)="seen()">Mark all as read</ion-button> }<button class="xbtn" (click)="bell.set(false)" aria-label="Close notifications"><app-ico name="x" /></button></div></div>
          @for (n of d()?.notes ?? []; track n.id) { <button class="note1" (click)="openNote(n)" [class.new]="!n.read_at" [class.urgent]="n.urgent">{{ n.body }}<span class="muted"> · {{ ft(n.created_at) }}</span></button> } @empty { <p class="muted">Nothing yet.</p> }
        </section>
      }
      @if (d(); as D) {
        <div class="hello"><h1>{{ greet() }}, {{ first() }}</h1><p class="muted">{{ summary() }}</p></div>
        @if (showAlerts()) { <app-alerts [heading]="'Get new jobs on this ' + dev" /> }
        @if (bList().length > 1) {
          <div class="bpick" role="radiogroup" aria-label="Building">
            <button role="radio" [attr.aria-checked]="!bFilter()" [class.on]="!bFilter()" (click)="bFilter.set(null)"><b>All buildings</b><small>{{ bList().length }} buildings</small></button>
            @for (x of bList(); track x.name) {
              <button role="radio" [attr.aria-checked]="bFilter() === x.name" [class.on]="bFilter() === x.name" (click)="bFilter.set(x.name)"><b><app-ico name="pin" [size]="13" /> {{ x.name }}</b><small>{{ x.jobs }} job{{ x.jobs === 1 ? '' : 's' }} · {{ x.quotes }} to price{{ x.unpaid ? ' · ' + x.unpaid + ' unpaid' : '' }}</small></button>
            }
          </div>
          @if (bFilter()) { <p class="bnow">Showing <b>{{ bFilter() }}</b> only. <button class="linkish" (click)="bFilter.set(null)">Show all buildings</button></p> }
        }
        <div class="tiles">
          <button class="tile" [class.hot]="newJobs().length" (click)="go('jobs')"><i><app-ico name="new" /></i><span>New jobs</span><b>{{ newJobs().length }}</b><em>{{ newJobs().length ? 'Accept or decline' : 'Nothing waiting' }}</em></button>
          <button class="tile" [class.hot]="toPrice().length" (click)="go('quotes')"><i><app-ico name="quote" /></i><span>Quotes to price</span><b>{{ toPrice().length }}</b><em>{{ toPrice().length ? 'Next due ' + fd(toPrice()[0].due_by) : 'Nothing to price' }}</em></button>
          <button class="tile" (click)="go('jobs')"><i><app-ico name="cal" /></i><span>Next visit</span><b class="sm">{{ nextVisit() ? ft(nextVisit()!) : 'None booked' }}</b><em>{{ open().length }} open job{{ open().length === 1 ? '' : 's' }}</em></button>
          <button class="tile" (click)="go('invoices')"><i><app-ico name="pound" /></i><span>Waiting for payment</span><b>{{ gbp(owed()) }}</b><em>{{ unpaid().length ? 'Paid? Tap to tell ' + firm.short  : 'Nothing waiting' }}</em></button>
        </div>
        @if (unpaid().length && tab() !== 'invoices') {
          <button class="paidbar" (click)="go('invoices')"><span class="pb-i"><app-ico name="pound" [size]="22" /></span><span class="pb-t"><b>Been paid?</b><span>{{ unpaid().length === 1 ? 'Invoice ' + unpaid()[0].inv_no + ', ' + gbp(unpaid()[0].amount) : unpaid().length + ' invoices, ' + gbp(owed()) }}. Tap here, then press the green button.</span></span><span class="pb-go">Mark as paid</span></button>
        }
        <nav class="tabs" role="tablist">
          @for (t of tabs(); track t.v) { <button role="tab" [class.on]="tab() === t.v" [attr.aria-selected]="tab() === t.v" (click)="tab.set(t.v)"><app-ico [name]="t.i" [size]="16" />{{ t.t }}@if (t.n) { <b [class.hot]="t.hot">{{ t.n }}</b> }</button> }
        </nav>

        @switch (tab()) {
          @case ('jobs') { @for (p of open(); track p.id) { <div class="card job" [attr.data-spot]="p.id" [class.on]="sel() === p.id" [class.fresh]="p.cx_status === 'New'">
              <button class="jhead" (click)="pick(p.id)" [attr.aria-expanded]="sel() === p.id">
                <div class="jmain">
                  <div class="jtop"><span [class]="'pill ' + tone(p)">{{ label(p) }}</span><span class="ref">Works order {{ p.ref }}</span></div>
                  <div class="scope">{{ p.scope }}</div>
                  <div class="meta"><span><app-ico name="pin" [size]="14" />{{ p.b_name }}</span>@if (p.needed_by) { <span [class.late]="(daysTo(p.needed_by) ?? 9) < 3"><app-ico name="clock" [size]="14" />Needed by {{ fd(p.needed_by) }}</span> }@if (p.cx_visit) { <span><app-ico name="cal" [size]="14" />Visit {{ ft(p.cx_visit) }}</span> }</div>
                </div>
                <div class="amt"><b>{{ gbp(p.amount) }}</b><span class="small muted">+ VAT</span><span class="chev" aria-hidden="true">{{ sel() === p.id ? '▴' : '▾' }}</span></div>
              </button>
              @if (sel() === p.id) {
                <ol class="stepper">@for (s of STEPS; track s; let i = $index) { <li [class.done]="i < stepOf(p)" [class.now]="i === stepOf(p)"><i>@if (i < stepOf(p)) { <app-ico name="check" [size]="12" /> } @else { {{ i + 1 }} }</i><span>{{ s }}</span></li> }</ol>
                @if (p.cx_status === 'Declined') { <p class="note">You declined this job: {{ p.cx_declined }}. {{ firm.short }} will send it to someone else.</p> }

                @if (p.cx_status !== 'Declined') {
                  <section class="next">
                    <div class="nhead"><span class="ntag">Next step</span><b>{{ nextText(p) }}</b></div>
                    @if (p.cx_offer?.status === 'Waiting' && pay() !== p.id) {
                      <p class="vstate"><app-ico name="clock" [size]="16" /><span><b>You asked for {{ gbp(p.cx_offer.amount) }} + VAT</b> instead of {{ gbp(p.cx_offer.was) }}. "{{ p.cx_offer.note }}"<br>{{ firm.short }} has been told and will agree it or come back to you.</span></p>
                      <div class="actions"><ion-button (click)="priceStart(p)" [disabled]="busy()">Edit my price</ion-button>@if (p.cx_status === 'New') { <ion-button fill="outline" (click)="accept(p)" [disabled]="busy()">Accept at {{ gbp(p.amount) }}</ion-button><ion-button fill="outline" color="danger" (click)="decline(p)" [disabled]="busy()">Decline</ion-button> }</div>
                    } @else if (pay() === p.id) {
                      <p class="small">Send back the price you think is fair, with a comment. {{ firm.short }} agrees it or tells you why not. Nothing changes until then.</p>
                      @if (pf.itemise) {
                        @for (l of pf.lines; track $index; let i = $index) {
                          <div class="qline"><ion-input fill="outline" label="Item" labelPlacement="stacked" [(ngModel)]="l.d" placeholder="e.g. Labour, 1 day" /><ion-input fill="outline" label="Qty" labelPlacement="stacked" type="number" min="1" [(ngModel)]="l.qty" /><ion-input fill="outline" label="Price each £" labelPlacement="stacked" type="number" min="0" [(ngModel)]="l.price" /><button class="xbtn" (click)="pf.lines.splice(i, 1)" aria-label="Remove item"><app-ico name="x" /></button></div>
                        }
                        <div class="actions"><ion-button size="small" fill="outline" (click)="pf.lines.push({ d: '', qty: 1, price: 0 })">+ Add item</ion-button></div>
                      } @else { <div class="price"><span>£</span><input type="number" min="1" step="0.01" inputmode="decimal" [(ngModel)]="pf.amount" aria-label="Your fair price, excluding VAT (£)" /><em>+ VAT</em></div> }
                      <p class="small">Your price <b>{{ gbp(payTotal()) }}</b> + VAT. The order is {{ gbp(p.amount) }}.</p>
                      <button class="link" (click)="payItemise(p)">{{ pf.itemise ? 'Give one price instead' : 'Break the price into items' }}</button>
                      <ion-textarea fill="outline" label="Comment for {{ firm.short }}" labelPlacement="stacked" [(ngModel)]="pf.note" [autoGrow]="true" maxlength="500" placeholder="Why this is a fair price, e.g. it needs two people and a pump" />
                      <div class="actions"><ion-button (click)="paySend(p)" [disabled]="busy()">Send my price</ion-button><ion-button fill="outline" (click)="pay.set(null)">Cancel</ion-button></div>
                    } @else if (p.cx_status === 'New') {
                      @if (p.cx_offer?.status === 'Declined') { <p class="vstate"><app-ico name="msg" [size]="16" /><span><b>{{ firm.short }} did not agree {{ gbp(p.cx_offer.amount) }}:</b> "{{ p.cx_offer.reply }}"</span></p> }
                      <p class="small">Accept it at this price, send back a price you think is fair, or decline it with a reason so {{ firm.short }} can send it to someone else.</p>
                      <div class="actions"><ion-button (click)="accept(p)" [disabled]="busy()">Accept at {{ gbp(p.amount) }}</ion-button><ion-button fill="outline" (click)="priceStart(p)" [disabled]="busy()">Change the price</ion-button><ion-button fill="outline" color="danger" (click)="decline(p)" [disabled]="busy()">Decline</ion-button></div>
                    } @else if (p.cx_status === 'Completed') {
                      <p class="small">Signed off by {{ p.cx_signoff?.name }} on {{ ft(p.cx_signoff?.at) }}. Send your invoice to close the order.</p>
                      <div class="form">
                        <ion-input fill="outline" label="Invoice number" labelPlacement="stacked" [(ngModel)]="inv.no" placeholder="e.g. NL-4471" />
                        <ion-input fill="outline" type="date" label="Invoice date" labelPlacement="stacked" [(ngModel)]="inv.date" [max]="today" />
                        <ion-input fill="outline" type="number" label="Amount before VAT (£)" labelPlacement="stacked" [(ngModel)]="inv.amount" (ngModelChange)="vatAuto()" min="0" step="0.01" />
                        <ion-input fill="outline" type="number" label="VAT (£), 0 if not registered" labelPlacement="stacked" [(ngModel)]="inv.vat" (ngModelChange)="vatMine = true" min="0" step="0.01" />
                        <p class="invtotal">Total to pay <b>{{ gbp((+inv.amount || 0) + (+(inv.vat ?? 0) || 0)) }}</b></p>
                      </div>
                      <label class="upload" [class.has]="inv.file"><app-ico [name]="inv.file ? 'check' : 'up'" /><span>{{ inv.file ? inv.file.name : 'Attach the invoice (PDF or photo)' }}</span><input type="file" accept="application/pdf,.pdf,image/*" (change)="inv.file = $any($event.target).files?.[0] ?? null"></label>
                      @if (+inv.amount > net(p) * 1.1) { <p class="warn small">That is {{ pctOver(p) }}% more than the order. {{ firm.short }} will be told; add a note explaining why.</p> }
                      <ion-textarea fill="outline" label="Note for {{ firm.short }} (optional)" labelPlacement="stacked" [(ngModel)]="inv.note" [autoGrow]="true" maxlength="200" />
                      <div class="actions"><ion-button (click)="invoice(p)" [disabled]="busy()">Send invoice and close order</ion-button></div>
                    } @else {
                        <ol class="fin" aria-label="To finish this job">
                          @for (c of toFinish(p); track c.t) { <li [class.ok]="c.ok"><i>@if (c.ok) { <app-ico name="check" [size]="12" /> } @else { {{ $index + 1 }} }</i><span>{{ c.t }}</span>@if (!c.ok && c.go) { <button class="link" (click)="goStep(c.go)">{{ c.b }}</button> }</li> }
                        </ol>
                      <div class="acts">
                        @for (a of acts(p); track a.v) { <button [class.on]="mode() === a.v" [class.ready]="a.v === 'done' && afterCount(p) > 0 && mode() !== 'done'" (click)="mode.set(a.v)" [attr.aria-pressed]="mode() === a.v"><app-ico [name]="a.i" [size]="20" /><b>{{ a.t }}</b><small>{{ a.h }}</small></button> }
                      </div>
                      @switch (mode()) {
                        @case ('visit') {
                          <app-when label="Day of the visit" [(value)]="visit.at" />
                          <ion-input fill="outline" label="Who is coming, anything {{ firm.short }} should know (optional)" labelPlacement="stacked" [(ngModel)]="visit.note" maxlength="300" placeholder="e.g. Two engineers, van needs parking" />
                          <div class="actions"><ion-button (click)="book(p)" [disabled]="busy() || !visit.at">{{ p.cx_visit ? 'Change the visit' : 'Book visit' }}</ion-button>@if (['Accepted', 'Scheduled'].includes(p.cx_status)) { <ion-button fill="clear" color="danger" (click)="decline(p)" [disabled]="busy()">Decline the job</ion-button><ion-button fill="clear" (click)="priceStart(p)" [disabled]="busy()">Change the price</ion-button> }</div>
                        }
                        @case ('progress') {
                          <div class="lbl">Where the job is</div>
                          <div class="seg">@for (s of PROG; track s) { <button [class.on]="prog.st === s" (click)="prog.st = s">{{ s }}</button> }</div>
                          <div class="lbl">How much is done: <b>{{ +prog.pct || 0 }}%</b></div>
                          <div class="pct"><input type="range" min="0" max="99" step="1" [(ngModel)]="prog.pct" aria-label="Percent done" />@for (n of [25, 50, 75, 90]; track n) { <button [class.on]="+prog.pct === n" (click)="prog.pct = n">{{ n }}%</button> }</div>
                          <ion-textarea fill="outline" label="What happened" labelPlacement="stacked" [(ngModel)]="prog.note" [autoGrow]="true" maxlength="500" placeholder="e.g. Parts ordered, back on Thursday" />
                          <div class="actions"><ion-button (click)="progress(p)" [disabled]="busy()">Post update</ion-button></div>
                        }
                        @case ('photos') {
                          <div class="lbl">What the photos show</div>
                          <div class="seg">@for (k of KINDS; track k.v) { <button [class.on]="photoKind === k.v" (click)="photoKind = k.v">{{ k.t }}</button> }</div>
                          <label class="upload big" [class.busy]="busy()"><app-ico name="camera" [size]="22" /><span>{{ busy() ? 'Uploading…' : 'Take a photo or choose files' }}</span><input type="file" multiple accept="image/*,application/pdf" capture="environment" (change)="addFiles(p, $event)" [disabled]="busy()"></label>
                          <p class="small muted">Up to 15 MB each. They are added straight away and {{ firm.short }} can see them.</p>
                        }
                        @case ('done') {
                          <p class="small" [class.warn]="!afterCount(p)">@if (afterCount(p)) { <app-ico name="check" [size]="14" /> {{ afterCount(p) }} photo{{ afterCount(p) === 1 ? '' : 's' }} of the finished work. } @else { You need at least one photo of the finished work first (Add photos, then After). }</p>
                          <div class="form"><ion-input fill="outline" label="Signed off on site by" labelPlacement="stacked" [(ngModel)]="sign.name" placeholder="e.g. Maria, concierge" maxlength="80" />
                            <ion-input fill="outline" label="Note (optional)" labelPlacement="stacked" [(ngModel)]="sign.note" maxlength="300" /></div>
                          <div class="actions"><ion-button (click)="finish(p)" [disabled]="busy()">Mark the job done</ion-button></div>
                        }
                      }
                    }
                  </section>
                }

                <div class="grid2">
                  <div class="box">
                    <h3><app-ico name="pin" [size]="16" /> Where</h3>
                    <p><b>{{ p.b_name }}</b><br>{{ p.b_addr }}</p>
                    @if (p.b_addr) { <a class="lbtn" [href]="maps(p)" target="_blank" rel="noopener"><app-ico name="pin" [size]="14" /> Open in Maps</a> }
                    @if (p.b_site; as S) {
                      <dl>
                        @if (S.access) { <dt>Access</dt><dd>{{ S.access }}</dd> }
                        @if (S.parking) { <dt>Parking</dt><dd>{{ S.parking }}</dd> }
                        @if (S.contacts) { <dt>On site</dt><dd>{{ S.contacts }}</dd> }
                        @if (S.notes) { <dt>Notes</dt><dd>{{ S.notes }}</dd> }
                      </dl>
                    }
                    @if (p.issued_by; as I) { <p class="small contact"><b>{{ firm.short }} contact:</b> {{ I.name }}@if (I.phone) { · <a [href]="'tel:' + I.phone">{{ I.phone }}</a> }@if (I.email) { · {{ I.email }} }</p> }
                  </div>
                  <div class="box">
                    <h3><app-ico name="quote" [size]="16" /> The order</h3>
                    <table><tbody>@for (l of lines(p); track $index) { <tr><td>{{ l.d }}</td><td class="n">{{ l.qty }} × {{ gbp(l.price) }}</td></tr> }</tbody>
                      <tfoot><tr><td>Total before VAT</td><td class="n">{{ gbp(net(p)) }}</td></tr></tfoot></table>
                    @if (p.quote_ref) { <p class="small muted">Your quote: {{ p.quote_ref }}</p> }
                    @if (p.terms) { <p class="small muted">Terms: {{ p.terms }}</p> }
                    <button class="lbtn" (click)="pdf(p)"><app-ico name="down" [size]="14" /> Download works order, PDF</button>
                  </div>
                </div>
                @if (p.cx_photos?.length) {
                  <h3>Photos and files ({{ p.cx_photos.length }})</h3>
                  <div class="files">@for (f of p.cx_photos; track f.path) { <button (click)="openFile(f)"><span class="pill">{{ kindName(f.kind) }}</span> {{ f.name }}</button> }</div>
                }
                <h3>History</h3>
                <div class="time">@for (u of (p.cx_updates ?? []).slice().reverse(); track $index) { <div><span class="pill">{{ u.status }}</span> <span class="small muted">{{ ft(u.at) }} · {{ u.by }}</span>@if (u.note) { <div>{{ u.note }}</div> }</div> } @empty { <p class="small muted">Nothing yet.</p> }</div>
              }
            </div> } @empty { <section class="card empty"><app-ico name="jobs" [size]="28" /><p>No open jobs. New works orders show here as soon as {{ firm.short }} issues them{{ d()!.alerts ? ', and you get an alert' : '' }}.</p></section> } }
          @case ('done') {
            @for (p of done(); track p.id) {
              <div class="card lrow" [attr.data-spot]="p.id"><div><div class="jtop"><span class="pill ok">{{ p.status === 'Issued' ? p.cx_status : 'Closed' }}</span><span class="ref">Works order {{ p.ref }}</span></div><div class="scope">{{ p.scope }}</div><div class="meta"><span><app-ico name="pin" [size]="14" />{{ p.b_name }}</span></div>
                @if (invFor(p); as v) { <div class="small muted">Invoice {{ v.inv_no }}: {{ invState(v) }}</div> }</div><div class="amt"><b>{{ gbp(p.amount) }}</b><span class="small muted">+ VAT</span></div></div>
            } @empty { <section class="card empty"><app-ico name="check" [size]="28" /><p>Nothing finished yet.</p></section> }
          }
          @case ('quotes') {
            @if (qLive().length) {
              <div class="qbar">
                <div class="seg" role="group" aria-label="Show">@for (x of qShows(); track x.k) { <button [class.on]="qShow() === x.k" [attr.aria-pressed]="qShow() === x.k" (click)="qShow.set(x.k)">{{ x.t }} ({{ x.n }})</button> }</div>
                <div class="seg" role="group" aria-label="Order"><span class="sb">Sort</span><button [class.on]="qSort() === 'due'" (click)="setSort('due')">Due date</button><button [class.on]="qSort() === 'new'" (click)="setSort('new')">Most recent</button></div>
              </div>
            }
            @for (q of qList(); track q.id) {
              <div class="card job" [attr.data-spot]="q.id" [class.on]="qSel() === q.id" [class.fresh]="q.status === 'Invited' && q.req_status === 'Open'">
                <button class="jhead" (click)="qPick(q)" [attr.aria-expanded]="qSel() === q.id">
                  <div class="jmain">
                    <div class="jtop"><span [class]="'pill ' + qTone(q)">{{ qLabel(q) }}</span><span class="ref">{{ q.kind === 'Contract' ? 'Contract quote' : 'Quote request' }} {{ q.ref }}</span></div>
                    <div class="scope">{{ q.title }}</div>
                    <div class="meta"><span><app-ico name="pin" [size]="14" />{{ q.b_name }}</span><span [class.late]="q.status === 'Invited' && (daysTo(q.due_by) ?? 9) < 2"><app-ico name="clock" [size]="14" />Quotes due {{ fd(q.due_by) }}{{ dueIn(q) }}</span><span>Asked {{ fd(q.invited_at) }}</span>@if (q.kind === 'Contract') { <span><app-ico name="cal" [size]="14" />{{ terms(q) }}</span> } @else if (q.needed_by) { <span><app-ico name="cal" [size]="14" />Job needed by {{ fd(q.needed_by) }}</span> }@if (q.visit_at) { <span><app-ico name="eye" [size]="14" />Visit {{ fdt(q.visit_at) }}{{ q.visit_ok ? ', confirmed' : ', waiting' }}</span> }</div>
                  </div>
                  <div class="amt">@if (q.amount != null && q.status !== 'Declined') { <b>{{ gbp(q.amount) }}</b><span class="small muted">+ VAT{{ q.kind === 'Contract' ? ' a year' : '' }}</span> }<span class="chev" aria-hidden="true">{{ qSel() === q.id ? '▴' : '▾' }}</span></div>
                </button>
                @if (qSel() === q.id) {
                  <div class="jbody">
                    <div class="box"><h3>What to price</h3><p class="scope">{{ q.scope }}</p>
                      @if (q.kind === 'Contract') { <p class="small"><b>Give one price for a full year.</b> {{ q.terms.visits ? q.terms.visits + '. ' : '' }}{{ terms(q) }}, {{ q.terms.renewal === 'Fixed term' ? 'then it ends' : 'then it ' + q.terms.renewal.toLowerCase() }}, {{ q.terms.notice_days }} days notice.</p> }
                      <p class="small muted">{{ q.b_addr }}{{ q.by ? ' · asked by ' + q.by : '' }}</p>
                      @if (q.reason) { <p class="small muted">{{ q.reason }}</p> }</div>
                    @if (q.req_status === 'Open' && ['Invited', 'Submitted', 'Declined'].includes(q.status)) {
                      @if (q.visit_at) { <p class="vstate" [class.ok]="q.visit_ok"><app-ico [name]="q.visit_ok ? 'check' : 'clock'" [size]="16" /><span><b>{{ q.visit_ok ? 'Visit confirmed' : 'Visit proposed, waiting for ' + firm.short }}:</b> {{ fdt(q.visit_at) }}{{ q.visit_note ? ' · ' + q.visit_note : '' }}</span></p> }
                      @if (q.status === 'Submitted') { <p class="vstate"><app-ico name="check" [size]="16" /><span><b>You sent {{ gbp(q.amount) }} + VAT{{ q.kind === 'Contract' ? ' a year' : '' }}.</b>{{ q.note ? ' "' + q.note + '"' : '' }} You can edit it until {{ firm.short }} decides.</span></p> }
                      <div class="lbl">{{ q.status === 'Submitted' ? 'Change something?' : 'How do you want to answer?' }}</div>
                      <div class="route">
                        <button [class.on]="qMode() === 'price'" (click)="qMode.set('price')"><app-ico name="pound" [size]="20" /><b>{{ q.status === 'Submitted' ? 'Edit my quote' : 'Send my price' }}</b><small>{{ q.status === 'Submitted' ? 'Change the price, dates or comment' : 'I can price it now' }}</small></button>
                        @if (q.status !== 'Declined') { <button [class.on]="qMode() === 'visit'" (click)="qMode.set('visit')"><app-ico name="eye" [size]="20" /><b>{{ q.visit_at ? 'Change the visit' : 'Visit first' }}</b><small>I need to see it before I price</small></button> }
                        @if (q.status !== 'Declined') { <button class="no" (click)="qDecline(q)" [disabled]="busy()"><app-ico name="x" [size]="20" /><b>Cannot quote</b><small>Tell {{ firm.short }} so they ask someone else</small></button> }
                      </div>
                      @if (qMode() === 'visit') {
                        <section class="next">
                          <p class="small muted">Choose when you would like to visit. {{ firm.short }} confirms it or asks for another time. After the visit, come back here and send your price.</p>
                          <app-when label="Day of the visit" [(value)]="qv.at" />
                          <ion-input fill="outline" label="Note for {{ firm.short }} (optional)" labelPlacement="stacked" [(ngModel)]="qv.note" maxlength="500" placeholder="e.g. Need access to the plant room" />
                          <div class="actions"><ion-button (click)="qVisit(q)" [disabled]="busy() || !qv.at">{{ q.visit_at ? 'Propose this new time' : 'Propose this visit' }}</ion-button></div>
                        </section>
                      } @else {
                        <section class="next">
                          @if (qf.itemise) {
                            @for (l of qf.lines; track $index; let i = $index) {
                              <div class="qline"><ion-input fill="outline" label="Item" labelPlacement="stacked" [(ngModel)]="l.d" placeholder="e.g. Labour, 1 day" /><ion-input fill="outline" label="Qty" labelPlacement="stacked" type="number" min="1" [(ngModel)]="l.qty" /><ion-input fill="outline" label="Price each £" labelPlacement="stacked" type="number" min="0" [(ngModel)]="l.price" /><button class="xbtn" (click)="qf.lines.splice(i, 1)" aria-label="Remove item"><app-ico name="x" /></button></div>
                            }
                            <div class="actions"><ion-button size="small" fill="outline" (click)="qf.lines.push({ d: '', qty: 1, price: 0 })">+ Add item</ion-button></div>
                            <div class="total"><span>Total</span><b>{{ gbp(qTotal()) }}</b><span class="muted">+ VAT</span></div>
                          } @else {
                            <div class="price"><span>£</span><input type="number" min="1" step="0.01" inputmode="decimal" [(ngModel)]="qf.amount" placeholder="0.00" aria-label="Your price, excluding VAT (£)" /><em>+ VAT{{ q.kind === 'Contract' ? ' a year' : '' }}</em></div>
                          }
                          <button class="link" (click)="qItemise()">{{ qf.itemise ? 'Give one price instead' : 'Break the price into items' }}</button>
                          <div class="form">
                            <ion-input fill="outline" label="Can start from" labelPlacement="stacked" type="date" [min]="today" [(ngModel)]="qf.start_by" />
                            @if (q.kind !== 'Contract') { <ion-input fill="outline" label="How long the job takes" labelPlacement="stacked" [(ngModel)]="qf.takes" maxlength="60" placeholder="e.g. 2 days" /> }
                            <ion-input fill="outline" label="Quote valid until" labelPlacement="stacked" type="date" [min]="today" [(ngModel)]="qf.valid_until" />
                          </div>
                          <ion-textarea fill="outline" label="Comment for {{ firm.short }}" labelPlacement="stacked" placeholder="What is included, exclusions, access needed" [(ngModel)]="qf.note" [autoGrow]="true" maxlength="1000" />
                          <label class="upload" [class.has]="qf.file"><app-ico [name]="qf.file ? 'check' : 'up'" /><span>{{ qf.file ? qf.file.name : 'Attach your quote PDF (optional)' }}</span><input type="file" accept="application/pdf,.pdf,image/*" (change)="qf.file = $any($event.target).files?.[0] ?? null"></label>
                          <div class="actions"><ion-button (click)="qSend(q)" [disabled]="busy()">{{ q.status === 'Submitted' ? 'Send updated quote' : 'Send quote' }}</ion-button></div>
                        </section>
                      }
                    } @else if (q.status === 'Accepted') { <p class="vstate ok"><app-ico name="check" [size]="16" /><span>{{ firm.short }} accepted this quote. The works order will appear in Jobs once it is issued.</span></p> }
                  </div>
                }
              </div>
            } @empty { <section class="card empty"><app-ico name="quote" [size]="28" /><p>{{ qLive().length ? 'Nothing here. Choose All to see every quote.' : 'Nothing to price right now.' }} When {{ firm.short }} asks you to price a job it appears here, with an alert.</p></section> }
            @if (qPast().length) { <button class="linkish past" (click)="showPast.set(!showPast())">{{ showPast() ? 'Hide earlier quotes' : 'Earlier quotes not taken forward (' + qPast().length + ')' }}</button> }
          }
          @case ('contracts') { <app-cx-contracts [only]="bFilter()" (toQuotes)="tab.set('quotes')" /> }
          @case ('invoices') {
            <section class="card">
              <h2>Your invoices</h2>
              @if (unpaid().length) {
                <p class="paidhelp"><b>When the money reaches your bank, press the green button.</b> {{ firm.short }} is told straight away.</p>
                @for (v of unpaid(); track v.id) {
                  <div class="paycard" [attr.data-spot]="v.id">
                    <div class="pc-top"><div><b class="pc-no">Invoice {{ v.inv_no }}</b><div class="small muted">{{ jobRef(v.po_id) }} · sent {{ fd(v.created_at) }}</div></div><div class="pc-amt">{{ gbp(v.amount) }}<span>{{ vatText(v) }}</span></div></div>
                    <span [class]="'pill ' + invTone(v)">{{ invState(v) }}</span>
                    <button class="paybtn" (click)="paid(v)" [disabled]="busy()"><app-ico name="check" [size]="24" />I've been paid {{ gbp(v.amount) }}</button>
                    <label class="pc-date">Paid on <input type="date" [max]="today" [min]="v.date" [(ngModel)]="paidOn[v.id]" /></label>
                  </div>
                }
                <h3>All invoices</h3>
              }
              @for (v of invs(); track v.id) {
                <div class="irow" [attr.data-spot]="v.id"><div><b>{{ v.inv_no }}</b><div class="small muted">{{ jobRef(v.po_id) }} · sent {{ fd(v.created_at) }}</div></div><div class="amt"><b>{{ gbp(v.amount) }}</b><span class="small muted">{{ vatText(v) }}</span></div><span [class]="'pill ' + invTone(v)">{{ invState(v) }}</span></div>
              } @empty { <p class="muted">No invoices yet.</p> }
              <p class="small muted">You are told when {{ firm.short }} approves an invoice and when it is paid.</p>
            </section>
          }
          @case ('messages') {
            <section class="card">
              <h2>Messages with {{ firm.short }}</h2>
              <div class="msgs">@for (m of D.msgs; track m.id) { <div [class.me]="m.side === 'contractor'"><span class="small muted">{{ m.from_name }} · {{ ft(m.at) }}</span><p>{{ m.body }}</p></div> } @empty { <p class="muted">No messages yet.</p> }</div>
              <ion-textarea fill="outline" label="Message" labelPlacement="stacked" [(ngModel)]="msg" [autoGrow]="true" maxlength="2000" placeholder="Write to the {{ firm.short }} team" />
              <div class="actions"><ion-button (click)="send()" [disabled]="busy() || !msg.trim()">Send</ion-button></div>
            </section>
          }
          @case ('company') {
            <section class="card">
              <h2>Contact details</h2>
              <div class="form"><ion-input fill="outline" label="Main contact" labelPlacement="stacked" [(ngModel)]="co.contact" /><ion-input fill="outline" label="Phone" labelPlacement="stacked" [(ngModel)]="co.phone" /><ion-input fill="outline" type="email" label="Email" labelPlacement="stacked" [(ngModel)]="co.email" /></div>
              <div class="actions"><ion-button size="small" (click)="saveContact()" [disabled]="busy()">Save contact details</ion-button></div>
            </section>
            <section class="card">
              <h2>Insurance</h2>
              <div class="insum"><div [class]="'insrow ' + exp(ins.pl_expiry)[1]"><b>Public liability</b><span>{{ cover(ins.pl_cover) || 'Cover not recorded' }}</span><span [class]="'pill ' + exp(ins.pl_expiry)[1]">{{ exp(ins.pl_expiry)[0] }}</span></div><div [class]="'insrow ' + exp(ins.el_expiry)[1]"><b>Employers liability</b><span>{{ cover(ins.el_cover) || 'Cover not recorded' }}</span><span [class]="'pill ' + exp(ins.el_expiry)[1]">{{ exp(ins.el_expiry)[0] }}</span></div></div>
              <p class="small muted">{{ firm.short }} cannot send you work if your public liability insurance has expired. You and {{ firm.short }} are warned 30 days before.</p>
              <div class="form">
                <ion-input fill="outline" label="Insurer" labelPlacement="stacked" [(ngModel)]="ins.insurer" /><ion-input fill="outline" label="Policy number" labelPlacement="stacked" [(ngModel)]="ins.policy" />
                <ion-input fill="outline" type="number" inputmode="numeric" label="Public liability cover (£)" labelPlacement="stacked" [helperText]="cover(ins.pl_cover)" [(ngModel)]="ins.pl_cover" /><ion-input fill="outline" type="date" label="Public liability expiry" labelPlacement="stacked" [(ngModel)]="ins.pl_expiry" />
                <ion-input fill="outline" type="number" inputmode="numeric" label="Employers liability cover (£)" labelPlacement="stacked" [helperText]="cover(ins.el_cover)" [(ngModel)]="ins.el_cover" /><ion-input fill="outline" type="date" label="Employers liability expiry" labelPlacement="stacked" [(ngModel)]="ins.el_expiry" />
              </div>
              <h3>Certificates and accreditations</h3>
              @for (c of certs; track $index) { <div class="form cert"><ion-input fill="outline" label="Name" labelPlacement="stacked" [(ngModel)]="c.name" /><ion-input fill="outline" label="Number" labelPlacement="stacked" [(ngModel)]="c.number" /><ion-input fill="outline" type="date" label="Expiry" labelPlacement="stacked" [(ngModel)]="c.expiry" /><div class="cx"><span [class]="'pill ' + exp(c.expiry)[1]">{{ exp(c.expiry)[0] }}</span><ion-button size="small" fill="clear" color="danger" (click)="certs.splice($index, 1)">Remove</ion-button></div></div> }
              <ion-button size="small" fill="clear" (click)="certs.push({ name: '', number: '', expiry: '' })">+ Add a certificate</ion-button>
              <h3>Documents</h3>
              <div class="lbl">Type of document</div>
              <div class="seg">@for (k of DOCS; track k) { <button [class.on]="docKind === k" (click)="docKind = k">{{ k }}</button> }</div>
              <label class="upload"><app-ico name="up" /><span>Add {{ docKind.toLowerCase() }} files</span><input type="file" multiple accept="application/pdf,image/*" (change)="pickDocs($event)"></label>
              @if (newDocs.length) { <p class="small">To upload: @for (f of newDocs; track $index) { <span class="pill">{{ f.kind }}: {{ f.file.name }}</span> }</p> }
              <div class="files">@for (f of D.c.details?.docs ?? []; track f.path) { <button (click)="openFile(f)"><span class="pill">{{ f.kind }}</span> {{ f.name }} <span class="muted">{{ fd(f.at) }}</span></button> }</div>
              <div class="actions"><ion-button (click)="saveCompliance()" [disabled]="busy()">Save insurance, certificates and documents</ion-button></div>
            </section>
            <section class="card">
              <h2>Your workers</h2>
              <p class="small muted">{{ firm.short }} sees this list. Keep names, phone numbers and site cards up to date; you are warned before a site card expires.</p>
              @for (w of workers; track $index) { <div class="form cert"><ion-input fill="outline" label="Name" labelPlacement="stacked" [(ngModel)]="w.name" /><ion-input fill="outline" label="Role" labelPlacement="stacked" [(ngModel)]="w.role" /><ion-input fill="outline" label="Phone" labelPlacement="stacked" [(ngModel)]="w.phone" /><ion-input fill="outline" label="Site card (CSCS etc.)" labelPlacement="stacked" [(ngModel)]="w.card" /><ion-input fill="outline" type="date" label="Card expiry" labelPlacement="stacked" [(ngModel)]="w.card_expiry" /><div class="cx"><ion-button size="small" fill="clear" color="danger" (click)="workers.splice($index, 1)">Remove</ion-button></div></div> }
              <div class="actions"><ion-button size="small" fill="clear" (click)="workers.push({ name: '', role: '', phone: '', card: '', card_expiry: '' })">+ Add a worker</ion-button><ion-button size="small" (click)="saveWorkers()" [disabled]="busy()">Save workers</ion-button></div>
            </section>
          }
        }
      } @else { <section class="card muted">{{ err() || 'Loading your account…' }}</section> }
    </main>
  </ion-content>
`,
  styles: [`
    :host { --lime: #9DC33C; --char: #3A3E42; --soft: color-mix(in srgb, var(--lime) 14%, transparent); }
    .bpick { display: flex; gap: 8px; overflow-x: auto; padding: 2px 2px 10px; margin: 0 0 6px; scrollbar-width: thin; }
    .bpick button { flex: none; display: grid; gap: 2px; text-align: left; min-width: 150px; padding: 10px 12px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface); color: inherit; font: inherit; cursor: pointer; }
    .bpick button b { font-size: 14px; display: flex; align-items: center; gap: 4px; } .bpick button small { color: var(--muted); font-size: 12px; }
    .bpick button.on { border: 2px solid var(--lime); background: var(--soft); } .bnow { margin: 0 0 10px; font-size: 14px; } .linkish { border: 0; background: none; color: var(--accent); text-decoration: underline; cursor: pointer; font: inherit; }
    .past { display: block; margin: 12px auto 0; }
    .menu-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--lime); color: #1d2410; font: 700 15px var(--body, inherit); cursor: pointer; }
    .menu-shade { position: fixed; inset: 0; z-index: 40; }
    .menu { position: absolute; right: 12px; top: calc(100% + 6px); z-index: 41; width: min(300px, calc(100vw - 24px)); background: var(--surface, #fff); color: var(--ink, #222); border: 1px solid var(--line); border-radius: 16px; padding: 8px; box-shadow: 0 18px 48px rgba(0,0,0,.35); display: grid; gap: 2px; }
    .menu .mh { display: grid; padding: 8px 10px 10px; border-bottom: 1px solid var(--line); margin-bottom: 4px; } .menu .mh small { color: var(--muted); }
    .menu .mlabel { font-size: 12px; font-weight: 700; color: var(--muted); padding: 6px 10px 2px; text-transform: uppercase; letter-spacing: .04em; }
    .mseg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; padding: 4px 6px 8px; } .mseg button { min-height: 38px; border: 1px solid var(--line); border-radius: 10px; background: transparent; color: inherit; font: inherit; cursor: pointer; } .mseg button.on { background: var(--lime); color: #1d2410; border-color: var(--lime); font-weight: 700; }
    .menu .mi { display: block; width: 100%; text-align: left; min-height: 46px; padding: 0 12px; border: 0; border-radius: 10px; background: transparent; color: inherit; font: 600 15px var(--body, inherit); text-decoration: none; line-height: 46px; cursor: pointer; } .menu .mi:hover { background: var(--soft); }
    .menu .mi.out { color: var(--crit); border-top: 1px solid var(--line); border-radius: 0 0 10px 10px; margin-top: 4px; }
    .head { position: sticky; top: 0; z-index: 5; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 18px; background: var(--char); color: #fff; border-bottom: 4px solid var(--lime); }
    .brand { font: 700 18px var(--head, Montserrat, sans-serif); } .brand span { color: var(--lime); } .brand small { display: block; font: 400 12.5px var(--body, inherit); opacity: .8; margin-top: 2px; }
    .hr { display: flex; align-items: center; gap: 8px; }
    .bell { position: relative; background: transparent; border: 0; color: #fff; display: grid; place-items: center; cursor: pointer; min-width: 44px; min-height: 44px; border-radius: 10px; } .bell.on { background: rgba(255,255,255,.12); }
    .bell b { position: absolute; top: 2px; right: 0; background: #d33; color: #fff; font: 700 11px sans-serif; border-radius: 99px; padding: 1px 6px; }
    .wrap { max-width: 1000px; margin: 0 auto; padding: 18px 14px 80px; }
    .hello h1 { font: 700 22px var(--head, Montserrat, sans-serif); margin: 2px 0 2px; color: var(--ion-text-color, #1f2326); } .hello p { margin: 0 0 14px; font-size: 14px; }
    .card { background: var(--surface, #fff); border: 1px solid var(--line, #e3e5e8); border-radius: 14px; padding: 16px; margin: 0 0 12px; }
    h2 { font-size: 17px; margin: 0 0 10px; } h3 { display: flex; align-items: center; gap: 6px; font-size: 14.5px; margin: 18px 0 8px; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .muted { color: var(--ion-color-medium, #6b7075); } .small { font-size: 13px; } .warn { color: #a15c00; } .note { background: #fdf0d9; color: #6b4300; border-radius: 10px; padding: 10px 12px; }
    .xbtn { border: 0; background: transparent; color: inherit; min-width: 40px; min-height: 40px; border-radius: 8px; cursor: pointer; display: grid; place-items: center; } .xbtn:hover { background: var(--soft); }
    .notes p { margin: 6px 0; padding: 8px 10px; border-radius: 8px; font-size: 13.5px; } .note1 { display: block; width: 100%; text-align: left; border: 0; border-left: 4px solid transparent; background: transparent; color: inherit; font: inherit; font-size: 13.5px; margin: 6px 0; padding: 11px 12px; border-radius: 8px; cursor: pointer; } .note1:hover { background: color-mix(in srgb, currentColor 7%, transparent); } .note1.new { background: var(--soft); font-weight: 600; } .note1.urgent { border-left-color: #d33; } .notes p.new { background: var(--soft); } .notes p.urgent { border-left: 4px solid #d33; }
    .tip { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-color: var(--lime); background: var(--soft); } .tip p { margin: 4px 0 0; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin: 0 0 16px; }
    .tile { position: relative; text-align: left; background: var(--surface, #fff); border: 1px solid var(--line, #e3e5e8); border-radius: 14px; padding: 14px 14px 12px; cursor: pointer; font: inherit; color: inherit; display: flex; flex-direction: column; gap: 2px; transition: border-color .15s, transform .15s; }
    .tile:hover { border-color: var(--lime); transform: translateY(-1px); }
    .tile i { position: absolute; top: 12px; right: 12px; width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; background: var(--soft); color: #4f6b12; font-style: normal; }
    .tile span { font-size: 12.5px; color: var(--ion-color-medium, #6b7075); } .tile b { font: 700 24px var(--head, Montserrat, sans-serif); } .tile b.sm { font-size: 15px; padding: 5px 0 4px; } .tile em { font-style: normal; font-size: 12px; color: var(--ion-color-medium, #6b7075); }
    .tile.hot { border-color: var(--lime); box-shadow: 0 0 0 1px var(--lime) inset; } .tile.hot b { color: #b5321f; } .tile.hot i { background: var(--lime); color: #fff; }
    .tabs { display: flex; gap: 4px; overflow-x: auto; margin: 0 0 14px; padding: 4px; background: color-mix(in srgb, var(--line, #e3e5e8) 45%, transparent); border-radius: 12px; }
    .tabs button { flex: 1 0 auto; display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 0; background: transparent; color: var(--ion-color-medium, #5d6268); font: 600 13.5px inherit; padding: 10px 12px; border-radius: 9px; cursor: pointer; white-space: nowrap; min-height: 42px; }
    .tabs button.on { background: var(--surface, #fff); color: inherit; box-shadow: 0 1px 3px rgba(0,0,0,.12); }
    .tabs button b { background: var(--line, #d7dadd); color: inherit; border-radius: 99px; padding: 1px 7px; font-size: 11.5px; } .tabs button b.hot { background: #d33; color: #fff; }
    .job { padding: 0; overflow: hidden; transition: box-shadow .15s; } .job.fresh { border-left: 5px solid var(--lime); } .job.on { box-shadow: 0 0 0 2px var(--lime) inset, 0 6px 18px rgba(0,0,0,.06); }
    .job > :not(.jhead) { margin-left: 16px; margin-right: 16px; } .job > :last-child:not(.jhead) { margin-bottom: 16px; }
    .jhead { display: flex; justify-content: space-between; gap: 12px; width: 100%; text-align: left; background: transparent; border: 0; padding: 14px 16px; cursor: pointer; font: inherit; color: inherit; }
    .jhead:hover { background: color-mix(in srgb, var(--lime) 6%, transparent); }
    .jtop { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; } .ref { font-size: 12.5px; color: var(--ion-color-medium, #6b7075); font-weight: 600; }
    .scope { margin: 6px 0 4px; font-size: 15.5px; font-weight: 600; line-height: 1.3; }
    .meta { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; color: var(--ion-color-medium, #6b7075); } .meta span { display: inline-flex; align-items: center; gap: 4px; } .meta .late { color: #b5321f; font-weight: 600; }
    .amt { text-align: right; white-space: nowrap; display: flex; flex-direction: column; align-items: flex-end; } .amt b { font-size: 16px; } .chev { margin-top: 6px; font-size: 13px; color: var(--ion-color-medium, #6b7075); }
    .insum { display: grid; gap: 8px; margin: 4px 0 10px; } .insrow { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; align-items: center; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line, #3a3d42); border-left: 4px solid #9cc43d; } .insrow.warn { border-left-color: #e0a030; } .insrow.bad { border-left-color: #d64545; } .insrow b { font-size: 14px; } .insrow > span:not(.pill) { grid-column: 1; font-size: 15px; font-weight: 600; } .insrow .pill { grid-column: 2; grid-row: 1 / span 2; }
    .pill { display: inline-block; border-radius: 99px; padding: 3px 10px; font-size: 12px; font-weight: 600; background: #eceef0; color: #444; white-space: nowrap; }
    .pill.ok, .pill.success { background: #e4f2d0; color: #2f5a0a; } .pill.warn, .pill.warning { background: #fdf0d9; color: #8a5600; } .pill.bad { background: #fbe1e1; color: #a11c1c; } .pill.info { background: #e6eef7; color: #24507a; }
    .stepper { list-style: none; display: flex; padding: 2px 0 6px; margin: 2px 0 12px; overflow-x: auto; counter-reset: s; }
    .stepper li { flex: 1 0 74px; display: flex; flex-direction: column; align-items: center; gap: 5px; position: relative; font-size: 11.5px; color: var(--ion-color-medium, #8a8f94); text-align: center; }
    .stepper li::before { content: ''; position: absolute; top: 12px; left: -50%; width: 100%; height: 2px; background: var(--line, #e3e5e8); z-index: 0; } .stepper li:first-child::before { display: none; }
    .stepper li.done::before, .stepper li.now::before { background: var(--lime); }
    .stepper i { position: relative; z-index: 1; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; font: 700 11.5px sans-serif; background: var(--surface, #fff); border: 2px solid var(--line, #d7dadd); }
    .stepper li.done i { background: var(--lime); border-color: var(--lime); color: #fff; } .stepper li.now i { background: var(--char); border-color: var(--char); color: #fff; box-shadow: 0 0 0 4px var(--soft); } .stepper li.now { color: inherit; font-weight: 700; }
    .next { border: 1.5px solid var(--lime); background: color-mix(in srgb, var(--lime) 6%, var(--surface, #fff)); border-radius: 14px; padding: 14px; margin: 4px 0 12px; }
    .nhead { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; } .nhead b { font-size: 15px; }
    .ntag { background: var(--char); color: #fff; font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; padding: 3px 8px; border-radius: 6px; }
    .acts, .route { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin: 10px 0 12px; }
    .acts button, .route button { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-align: left; padding: 12px; border-radius: 12px; border: 1.5px solid var(--line, #d7dadd); background: var(--surface, #fff); color: inherit; font: inherit; cursor: pointer; min-height: 84px; }
    .acts button b, .route button b { font-size: 14px; } .acts button small, .route button small { font-size: 12px; color: var(--ion-color-medium, #6b7075); line-height: 1.3; }
    .acts button.on, .route button.on { border-color: var(--char); background: var(--char); color: #fff; } .acts button.on small, .route button.on small { color: #dfe8cc; }
    .acts button.ready { border-color: var(--lime); background: color-mix(in srgb, var(--lime) 22%, var(--surface, #fff)); } .acts button.ready small { color: #3d5a0b; font-weight: 600; }
    .fin { list-style: none; margin: 8px 0 4px; padding: 0; display: grid; gap: 6px; } .fin li { display: flex; align-items: center; gap: 8px; font-size: 13.5px; flex-wrap: wrap; }
    .fin i { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font: 700 11px sans-serif; border: 2px solid var(--line, #d7dadd); background: var(--surface, #fff); font-style: normal; }
    .fin li.ok { color: var(--ion-color-medium, #6b7075); } .fin li.ok i { background: var(--lime); border-color: var(--lime); color: #fff; } .fin .link { padding: 0; }
    .route button.no { border-style: dashed; } .route button.no:hover { border-color: #c0392b; color: #a11c1c; }
    .lbl { font-size: 12.5px; font-weight: 600; color: var(--ion-color-medium, #6b7075); text-transform: uppercase; letter-spacing: .04em; margin: 10px 0 6px; } .lbl b { color: var(--ion-text-color, #222); font-size: 14px; text-transform: none; }
    .seg { display: flex; flex-wrap: wrap; gap: 6px; } .seg button, .pct button { border: 1.5px solid var(--line, #d7dadd); background: var(--surface, #fff); color: inherit; border-radius: 99px; padding: 8px 14px; min-height: 40px; font: 600 13px inherit; cursor: pointer; }
    .qbar { display: flex; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; margin: 2px 0 12px; } .seg .sb { align-self: center; font-size: 13px; color: var(--ion-color-medium, #6b7075); }
    .seg button.on, .pct button.on { background: var(--char); border-color: var(--char); color: #fff; }
    .pct { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; } .pct input[type=range] { flex: 1 1 200px; accent-color: var(--lime); height: 28px; }
    .upload { position: relative; display: flex; align-items: center; gap: 10px; padding: 12px 14px; margin: 8px 0; border: 1.5px dashed var(--line, #c9cdd1); border-radius: 12px; cursor: pointer; font-size: 14px; font-weight: 600; }
    .upload:hover { border-color: var(--lime); background: var(--soft); } .upload.has { border-style: solid; border-color: var(--lime); background: var(--soft); } .upload.big { padding: 22px 16px; justify-content: center; font-size: 15px; }
    .upload input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; } .upload.busy { opacity: .6; }
    .price { display: flex; align-items: center; gap: 8px; border: 1.5px solid var(--line, #c9cdd1); border-radius: 12px; padding: 6px 14px; background: var(--surface, #fff); max-width: 340px; }
    .price:focus-within { border-color: var(--lime); box-shadow: 0 0 0 3px var(--soft); } .price span { font: 700 22px var(--head, Montserrat, sans-serif); color: var(--ion-color-medium, #6b7075); }
    .price input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: inherit; font: 700 26px var(--head, Montserrat, sans-serif); padding: 6px 0; } .price em { font-style: normal; color: var(--ion-color-medium, #6b7075); font-size: 13px; }
    .total { display: flex; align-items: baseline; gap: 8px; margin: 6px 0; } .total b { font: 700 22px var(--head, Montserrat, sans-serif); }
    ion-button[color=danger]::part(native) { color: var(--crit, #c0392b); } .link { border: 0; background: transparent; color: var(--accent, #4f6b12); font: 600 13.5px inherit; padding: 8px 0; cursor: pointer; text-decoration: underline; }
    .vstate { display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; border-radius: 10px; background: #fdf0d9; color: #6b4300; font-size: 13.5px; margin: 10px 0; } .vstate.ok { background: #e4f2d0; color: #2f5a0a; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 12px; } .grid2 p { margin: 4px 0 8px; }
    .box { border: 1px solid var(--line, #e3e5e8); border-radius: 12px; padding: 4px 14px 12px; } .box h3 { margin-top: 10px; }
    dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; margin: 10px 0; font-size: 13.5px; } dt { font-weight: 700; } dd { margin: 0; }
    .contact { border-top: 1px solid var(--line, #e3e5e8); padding-top: 8px; }
    .lbtn { display: inline-flex; align-items: center; gap: 6px; border: 1.5px solid var(--line, #d7dadd); border-radius: 99px; padding: 7px 12px; font: 600 13px inherit; color: inherit; background: transparent; text-decoration: none; cursor: pointer; margin: 4px 0; } .lbtn:hover { border-color: var(--lime); background: var(--soft); }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; } td, th { padding: 6px 4px; border-bottom: 1px solid var(--line, #e3e5e8); text-align: left; vertical-align: top; } tfoot td { font-weight: 700; } .n { text-align: right !important; white-space: nowrap; }
    .invtotal { margin: 0; font-size: 15px; align-self: center; } .invtotal b { font-size: 19px; display: block; }
    .form { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 16px 12px; padding-top: 10px; margin-bottom: 10px; align-items: end; }
    .form.cert { border-bottom: 1px solid var(--line, #e3e5e8); padding-bottom: 12px; } .cx { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; align-items: center; }
    .files { display: flex; flex-wrap: wrap; gap: 6px; } .files button { border: 1px solid var(--line, #e3e5e8); background: transparent; border-radius: 8px; padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; color: inherit; }
    .time > div { border-left: 2px solid var(--lime); padding: 2px 0 10px 12px; }
    .msgs { display: flex; flex-direction: column; gap: 8px; max-height: 420px; overflow: auto; margin-bottom: 10px; } .msgs > div { max-width: 80%; background: #eef1f3; color: #222; border-radius: 12px; padding: 8px 12px; } .msgs > div.me { align-self: flex-end; background: #e4f2d0; } .msgs p { margin: 2px 0 0; }
    .jbody { padding: 0 0 4px; } .jbody .box { margin-bottom: 6px; }
    .qline { display: grid; grid-template-columns: 2fr 80px 1fr 40px; gap: 8px; align-items: end; margin-bottom: 8px; }
    .lrow { display: flex; justify-content: space-between; gap: 12px; }
    .paidbar { display: flex; align-items: center; gap: 14px; width: 100%; margin: 0 0 14px; padding: 14px 16px; border: 0; border-radius: 16px; background: #2f7d1e; color: #fff; text-align: left; font: inherit; cursor: pointer; box-shadow: 0 6px 18px rgba(47,125,30,.28); }
    .paidbar .pb-i { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: rgba(255,255,255,.18); flex: none; }
    .paidbar .pb-t { display: grid; gap: 2px; flex: 1; } .paidbar .pb-t b { font-size: 18px; } .paidbar .pb-t span { font-size: 14px; opacity: .92; }
    .paidbar .pb-go { flex: none; background: #fff; color: #2f7d1e; font-weight: 800; border-radius: 99px; padding: 10px 18px; font-size: 15px; }
    .paidhelp { font-size: 15px; margin: 0 0 12px; }
    .paycard { display: grid; gap: 10px; padding: 16px; margin: 0 0 14px; border-radius: 16px; border: 2px solid #9dc33c; background: rgba(157,195,60,.08); }
    .pc-top { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; } .pc-no { font-size: 17px; }
    .pc-amt { font-size: 26px; font-weight: 800; text-align: right; line-height: 1.1; } .pc-amt span { display: block; font-size: 12px; font-weight: 600; opacity: .7; }
    .paycard .pill { justify-self: start; }
    .paybtn { display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; min-height: 64px; border: 0; border-radius: 14px; background: #2f9e1e; color: #fff; font: 800 20px var(--body, inherit); cursor: pointer; box-shadow: 0 6px 16px rgba(47,158,30,.3); }
    .paybtn:active { transform: scale(.98); } .paybtn:disabled { opacity: .5; }
    .pc-date { display: flex; align-items: center; gap: 8px; font-size: 13px; opacity: .8; justify-self: center; } .pc-date input { font: inherit; padding: 4px 8px; border-radius: 8px; border: 1px solid var(--line, #ccc); background: transparent; color: inherit; }
    @media (max-width: 600px) { .paidbar { flex-wrap: wrap; } .paidbar .pb-go { width: 100%; text-align: center; } }
    .irow { display: grid; grid-template-columns: 1fr auto auto; gap: 6px 14px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--line, #e3e5e8); }
    .empty { display: flex; align-items: center; gap: 14px; color: var(--ion-color-medium, #6b7075); } .empty p { margin: 0; }
    @media (max-width: 600px) { .head { padding: 10px 12px; } .wrap { padding: 12px 10px 80px; } .hello h1 { font-size: 19px; } .tiles { grid-template-columns: 1fr 1fr; } .tile b { font-size: 20px; }
      .irow { grid-template-columns: 1fr auto; } .irow .pill { grid-column: 1 / -1; justify-self: start; } .qline { grid-template-columns: 1fr 70px; } .qline > :first-child { grid-column: 1 / -1; } .tabs button { flex: 0 0 auto; } }
  `],
})
export class CxPortalPage implements OnInit, OnDestroy {
  readonly firm = CO;
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); readonly session = inject(Session);
  readonly gbp = gbp; readonly cover = cover; readonly fd = fd; readonly ft = ft; readonly exp = exp; readonly STEPS = STEPS; readonly KINDS = KINDS; readonly today = todayIso(); readonly daysTo = daysTo;
  readonly PROG = ['On site', 'In progress', 'Waiting for parts']; readonly DOCS = ['Insurance certificate', 'Accreditation', 'RAMS', 'Health and safety policy', 'Other'];
  readonly qMode = signal<'price' | 'visit'>('price');
  readonly d = signal<any | null>(null); readonly err = signal(''); readonly busy = signal(false);
  readonly tab = signal<Tab>('jobs'); readonly sel = signal<string | null>(null); readonly mode = signal<'visit' | 'progress' | 'photos' | 'done'>('visit');
  readonly bell = signal(false); readonly showAlerts = signal(false); readonly dev = thisDevice();
  readonly quotesAll = signal<any[]>([]);
  readonly quotes = computed(() => this.quotesAll().filter(q => this.inB(q.b_name))); readonly qSel = signal<string | null>(null);
  /** V20.9: Quotes holds only quotes still in play. Once an accepted quote's works order arrives it lives in Jobs, then Finished once closed.
   *  Quotes not chosen, declined or cancelled fold away under "Earlier quotes". */
  readonly qLive = computed(() => this.quotes().filter(q => q.status === 'Accepted' ? q.kind !== 'Contract' && !this.hasOrder(q) : q.req_status === 'Open'));
  /** The works order raised from this quote has reached the contractor (one over the limit waits for JFM's approval first). */
  hasOrder(q: any) { return this.allOrders().some(p => p.quote_ref === q.ref); }
  readonly qPast = computed(() => this.quotes().filter(q => q.status !== 'Accepted' && q.req_status !== 'Open'));
  readonly showPast = signal(false);
  /** V23.5: the quotes pipeline: what to price, what is sent and waiting, by due date or most recent. */
  readonly qShow = signal<'all' | 'price' | 'sent'>('all');
  readonly qSort = signal<'due' | 'new'>((() => { try { return localStorage.getItem('jfm_cx_qsort') === 'new' ? 'new' : 'due'; } catch { return 'due'; } })());
  setSort(s: 'due' | 'new') { this.qSort.set(s); try { localStorage.setItem('jfm_cx_qsort', s); } catch { /* kept for this visit only */ } }
  private qIs(q: any, k: string) { return k === 'all' || (k === 'price' ? q.status === 'Invited' : q.status === 'Submitted' || q.status === 'Accepted'); }
  readonly qShows = computed(() => ([['all', 'All'], ['price', 'To price'], ['sent', 'Sent, waiting']] as const).map(([k, t]) => ({ k, t, n: this.qLive().filter(q => this.qIs(q, k)).length })));
  readonly qList = computed(() => {
    const by = (L: any[]) => L.slice().sort((a, z) => this.qSort() === 'due' ? String(a.due_by).localeCompare(String(z.due_by)) || String(z.invited_at).localeCompare(String(a.invited_at)) : String(z.invited_at).localeCompare(String(a.invited_at)));
    const live = by(this.qLive().filter(q => this.qIs(q, this.qShow()))); return this.showPast() ? [...live, ...by(this.qPast())] : live;
  });
  dueIn(q: any) { const n = this.daysTo(q.due_by); return q.status !== 'Invited' || n == null ? '' : n < 0 ? ', overdue' : n === 0 ? ', today' : n === 1 ? ', tomorrow' : `, in ${n} days`; }
  readonly toPrice = computed(() => this.quotes().filter(q => q.req_status === 'Open' && q.status === 'Invited').sort((a, z) => String(a.due_by).localeCompare(String(z.due_by))));
  qf: { amount: number | string; itemise: boolean; lines: { d: string; qty: number; price: number }[]; note: string; valid_until: string; start_by: string; takes: string; file: File | null } = { amount: '', itemise: false, lines: [], note: '', valid_until: '', start_by: '', takes: '', file: null };
  qv = { at: '', note: '' };
  readonly tabs = computed(() => [
    { v: 'jobs' as Tab, t: 'Jobs', i: 'jobs', n: this.open().length, hot: this.newJobs().length > 0 },
    { v: 'quotes' as Tab, t: 'Quotes', i: 'quote', n: this.toPrice().length, hot: this.toPrice().length > 0 },
    { v: 'contracts' as Tab, t: 'Contracts', i: 'quote', n: 0, hot: false },
    { v: 'done' as Tab, t: 'Finished', i: 'check', n: this.done().length, hot: false },
    { v: 'invoices' as Tab, t: 'Invoices', i: 'pound', n: this.unpaid().length, hot: this.unpaid().length > 0 },
    { v: 'messages' as Tab, t: 'Messages', i: 'msg', n: 0, hot: false },
    { v: 'company' as Tab, t: 'Your company', i: 'co', n: 0, hot: false }]);
  greet() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
  first() { return String(this.d()?.me?.full_name ?? '').split(' ')[0] || 'there'; }
  summary() {
    const a: string[] = [], n = this.newJobs().length, q = this.toPrice().length, done = this.open().filter(p => p.cx_status === 'Completed').length;
    if (n) a.push(`${n} new job${n === 1 ? '' : 's'} to accept`); if (q) a.push(`${q} quote${q === 1 ? '' : 's'} to price`); if (done) a.push(`${done} invoice${done === 1 ? '' : 's'} to send`);
    return a.length ? 'Waiting for you: ' + a.join(', ') + '.' : 'Nothing waiting for you right now.';
  }
  /** V20.9: one Menu button (settings and sign out) instead of a faint Sign out link. */
  readonly menu = signal(false);
  readonly themes = [['system', 'Device'], ['light', 'Light'], ['dark', 'Dark']] as const;
  readonly theme = signal<string>((() => { try { return JSON.parse(localStorage.getItem('jfm_prefs') || '{}').theme ?? 'system'; } catch { return 'system'; } })());
  setTheme(t: string) {
    let p: any = {}; try { p = JSON.parse(localStorage.getItem('jfm_prefs') || '{}'); } catch { p = {}; }
    p.theme = t; applyPrefs(p); this.theme.set(t);
    const me = this.session.me(); if (me) this.api.updateProfile(me.id, { prefs: { ...((me as any).prefs ?? {}), theme: t } } as any).catch(() => undefined);
  }
  go(t: Tab) { this.tab.set(t); if (t === 'jobs' && this.newJobs()[0] && !this.sel()) this.pick(this.newJobs()[0].id); if (t === 'quotes' && this.toPrice()[0] && !this.qSel()) this.qPick(this.toPrice()[0]); }
  /** V19.9: what is still needed to finish a job, ticked off as it is done. */
  toFinish(p: any) {
    return [{ t: p.cx_visit ? `Visit booked, ${ft(p.cx_visit)}` : 'Book the visit', ok: !!p.cx_visit, go: 'visit', b: 'Book it' },
      { t: ['On site', 'In progress', 'Waiting for parts'].includes(p.cx_status) ? `Progress posted: ${p.cx_status}${p.cx_pct ? ', ' + p.cx_pct + '%' : ''}` : 'Tell ' + CO.short + ' you are on site', ok: ['On site', 'In progress', 'Waiting for parts'].includes(p.cx_status), go: 'progress', b: 'Update progress' },
      { t: this.afterCount(p) ? `${this.afterCount(p)} photo${this.afterCount(p) === 1 ? '' : 's'} of the finished work` : 'Add a photo of the finished work (After)', ok: this.afterCount(p) > 0, go: 'after', b: 'Add it' },
      { t: 'Job done: who signed it off on site', ok: false, go: 'done', b: 'Finish' }];
  }
  goStep(g: string) { if (g === 'after') { this.mode.set('photos'); this.photoKind = 'after'; } else this.mode.set(g as any); }
  nextText(p: any) {
    return this.pay() === p.id ? 'Send back your price' : p.cx_offer?.status === 'Waiting' ? 'Waiting for ' + CO.short + ' to answer your price' : p.cx_status === 'New' ? 'Accept, change the price or decline' : p.cx_status === 'Completed' ? 'Send your invoice' : p.cx_status === 'Accepted' ? 'Book the visit' : p.cx_status === 'Scheduled' ? `Visit booked for ${ft(p.cx_visit)}. Tap Update progress when you are on site` : !this.afterCount(p) ? 'Add a photo of the finished work, then tap Job done' : 'Ready to finish: tap Job done and say who signed it off';
  }
  acts(p: any) {
    return [{ v: 'visit' as const, i: 'cal', t: p.cx_visit ? 'Change visit' : 'Book visit', h: p.cx_visit ? ft(p.cx_visit) : 'Choose a day and time' },
      { v: 'progress' as const, i: 'progress', t: 'Update progress', h: p.cx_pct ? `${p.cx_pct}% done so far` : 'On site, in progress, parts' },
      { v: 'photos' as const, i: 'camera', t: 'Add photos', h: `${(p.cx_photos ?? []).length} added` },
      { v: 'done' as const, i: 'flag', t: 'Job done', h: this.afterCount(p) ? 'Ready: tap to finish' : 'Needs a photo of the finished work' }];
  }
  fdt(d: string) { return new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  /** V20.9: a contractor working across several buildings picks one, or sees all. Every list, tile and count follows. */
  readonly allOrders = computed<any[]>(() => this.d()?.orders ?? []);
  readonly bFilter = signal<string | null>(null);
  inB(name: string | null | undefined) { const f = this.bFilter(); return !f || name === f; }
  readonly bList = computed(() => {
    const m = new Map<string, { name: string; jobs: number; quotes: number; unpaid: number }>();
    const add = (n: string) => { if (n && !m.has(n)) m.set(n, { name: n, jobs: 0, quotes: 0, unpaid: 0 }); return m.get(n); };
    for (const p of this.allOrders()) { const e = add(p.b_name); if (e && p.status === 'Issued') e.jobs++; }
    for (const q of this.quotesAll()) { const e = add(q.b_name); if (e && q.req_status === 'Open' && q.status === 'Invited') e.quotes++; }
    for (const v of this.d()?.invoices ?? []) { const p = this.allOrders().find(x => x.id === v.po_id); if (p && ['Awaiting approval', 'Approved'].includes(v.status) && !v.cx_received_on) { const e = add(p.b_name); if (e) e.unpaid++; } }
    return [...m.values()].sort((a, z) => (z.jobs + z.quotes) - (a.jobs + a.quotes) || a.name.localeCompare(z.name));
  });
  readonly orders = computed<any[]>(() => this.allOrders().filter(p => this.inB(p.b_name)));
  readonly invs = computed<any[]>(() => (this.d()?.invoices ?? []).filter((v: any) => this.inB(this.allOrders().find(x => x.id === v.po_id)?.b_name)));
  readonly open = computed(() => this.orders().filter(p => p.status === 'Issued').sort((a, z) => (a.cx_status === 'New' ? 0 : 1) - (z.cx_status === 'New' ? 0 : 1) || String(a.needed_by ?? '9').localeCompare(String(z.needed_by ?? '9'))));
  readonly done = computed(() => this.orders().filter(p => p.status !== 'Issued'));
  readonly newJobs = computed(() => this.open().filter(p => p.cx_status === 'New' && p.cx_offer?.status !== 'Waiting'));
  readonly unread = computed(() => (this.d()?.notes ?? []).filter((n: any) => !n.read_at));
  readonly nextVisit = computed(() => this.open().map(p => p.cx_visit).filter((v: string) => v && v >= new Date().toISOString()).sort()[0] ?? null);
  readonly unpaid = computed(() => this.invs().filter((v: any) => ['Awaiting approval', 'Approved'].includes(v.status) && !v.cx_received_on));
  readonly owed = computed(() => this.unpaid().reduce((n: number, v: any) => n + +v.amount, 0));
  paidOn: Record<string, string> = {};
  msg = ''; visit = { at: '', note: '' }; prog = { st: 'In progress', pct: 0, note: '' }; sign = { name: '', note: '' }; photoKind = 'after';
  inv: { no: string; date: string; amount: number | string; vat: number | string | null; note: string; file: File | null } = { no: '', date: todayIso(), amount: '', vat: '', note: '', file: null };
  co = { contact: '', phone: '', email: '' }; ins: any = {}; certs: any[] = []; workers: any[] = []; docKind = 'Insurance certificate'; newDocs: { kind: string; file: File }[] = [];
  private off?: () => void; private tm?: any;

  async ngOnInit() {
    await this.api.cxChecks().catch(() => 0);
    await this.load(true);
    this.off = this.api.onChange(() => { if (!this.editing()) this.load(); });
    this.tm = setInterval(() => { if (!this.editing()) this.load(); }, 30e3);
  }
  ngOnDestroy() { this.off?.(); clearInterval(this.tm); }
  private editing() { const a = document.activeElement as HTMLElement | null; return !!a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) || this.busy(); }
  async load(first = false) {
    try {
      const [d, q] = await Promise.all([this.api.cxPortal(), this.api.cxQuotes().catch(() => this.quotesAll())]); this.d.set(d); this.quotesAll.set(q); this.err.set('');
      if (first) {
        const c = d.c, x = c.details ?? {};
        this.co = { contact: x.contact ?? '', phone: c.phone ?? '', email: c.email ?? '' };
        this.ins = { insurer: x.ins?.insurer ?? '', policy: x.ins?.policy ?? '', pl_cover: x.ins?.pl_cover ?? '', pl_expiry: x.ins?.pl_expiry ?? c.insurance_expiry ?? '', el_cover: x.ins?.el_cover ?? '', el_expiry: x.ins?.el_expiry ?? '' };
        this.certs = (x.certs ?? []).map((z: any) => ({ ...z, expiry: z.expiry ?? '' })); this.workers = (c.workers ?? []).map((w: any) => ({ ...w, card_expiry: w.card_expiry ?? '' }));
        if (!this.sel() && this.newJobs()[0]) this.sel.set(this.newJobs()[0].id);
      }
    } catch (e: any) { this.err.set(e?.message ?? 'Your account could not be loaded.'); }
  }
  pick(id: string) {
    this.sel.set(this.sel() === id ? null : id); const p = this.open().find(x => x.id === id);
    this.mode.set(p?.cx_visit ? 'progress' : 'visit'); this.visit = { at: '', note: '' }; this.prog = { st: p?.cx_status && ['On site', 'In progress', 'Waiting for parts'].includes(p.cx_status) ? p.cx_status : 'In progress', pct: p?.cx_pct ?? 0, note: '' };
    this.sign = { name: '', note: '' }; this.inv = { no: '', date: todayIso(), amount: p ? this.net(p).toFixed(2) : '', vat: p ? (this.net(p) * 0.2).toFixed(2) : '', note: '', file: null }; this.vatMine = false;
  }
  lines(p: any) { return p.lines?.length ? p.lines : [{ d: p.scope, qty: 1, price: +p.amount }]; }
  net(p: any) { return Math.round(this.lines(p).reduce((n: number, l: any) => n + +l.qty * +l.price, 0) * 100) / 100; }
  /** VAT follows the amount at 20% until the contractor types their own figure. */
  vatMine = false; vatAuto() { if (!this.vatMine) this.inv.vat = ((+this.inv.amount || 0) * 0.2).toFixed(2); }
  readonly vatText = vatText;
  pctOver(p: any) { return Math.round((+this.inv.amount / this.net(p) - 1) * 100); }
  afterCount(p: any) { return (p.cx_photos ?? []).filter((f: any) => f.kind === 'after').length; }
  kindName(k: string) { return KINDS.find(x => x.v === k)?.t.split(' (')[0] ?? k; }
  maps(p: any) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${p.b_name}, ${p.b_addr}`); }
  nowLocal() { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 16); }
  invFor(p: any) { return (this.d()?.invoices ?? []).find((v: any) => v.po_id === p.id); }
  jobRef(id: string) { const p = this.allOrders().find(x => x.id === id); return p ? `${p.ref}, ${p.b_name}` : ''; }
  invState(v: any) { return v.cx_received_on && v.status !== 'Paid' ? `You said paid ${fd(v.cx_received_on)}. ${CO.short} to approve` : v.status === 'Awaiting approval' ? 'With ' + CO.short + ' for approval' : v.status === 'Approved' ? `Approved ${fd(v.decided_at)}, payment follows` : v.status === 'Paid' ? `Paid ${fd(v.paid_on)}` : v.status === 'Rejected' ? `Not approved: ${v.reason ?? ''}` : v.status; }
  invTone(v: any) { return v.status === 'Paid' || v.cx_received_on ? 'ok' : v.status === 'Rejected' ? 'bad' : v.status === 'Approved' ? 'info' : 'warn'; }
  stepOf(p: any) {
    const v = this.invFor(p); if (v?.status === 'Paid') return 7; if (v?.status === 'Approved') return 6; if (p.status !== 'Issued') return 5;
    return ({ New: 0, Accepted: 1, Scheduled: 2, 'On site': 3, 'In progress': 3, 'Waiting for parts': 3, Completed: 4 } as any)[p.cx_status] ?? 0;
  }
  label(p: any) { return p.cx_offer?.status === 'Waiting' ? 'Your price sent, waiting' : p.cx_status === 'New' && p.cx_offer?.status === 'Declined' ? 'Price not agreed' : p.cx_status === 'New' ? 'New, please accept' : p.cx_status === 'Scheduled' ? 'Visit booked' : p.cx_status === 'Completed' ? 'Done, send invoice' : p.cx_status ?? p.status; }
  tone(p: any) { return p.cx_status === 'New' ? 'info' : p.cx_status === 'Declined' ? 'bad' : p.cx_status === 'Completed' ? 'ok' : p.cx_status === 'Waiting for parts' ? 'warn' : ''; }
  qLabel(q: any) { return q.req_status === 'Cancelled' && q.status !== 'Declined' ? 'Request cancelled' : q.status === 'Invited' ? (q.due_by < this.today ? 'Overdue' : 'To price') : q.status === 'Submitted' ? 'Sent, waiting' : q.status; }
  qTone(q: any) { return q.status === 'Accepted' ? 'success' : q.status === 'Submitted' ? 'info' : q.status === 'Invited' && q.req_status === 'Open' ? 'warning' : 'muted'; }
  terms(q: any) { const t = q.terms ?? {}; return `${monthsText(t.months)} from ${fd(t.start)}`; }
  /** V23.3: tapping a notification opens the job, quote, contract, invoice or message it is about. */
  async openNote(n: any) {
    this.bell.set(false); this.bFilter.set(null); const m: string = n.body ?? '';
    if (!n.read_at) this.api.markRead([n.id]).then(() => this.load()).catch(() => undefined);
    const q = this.quotesAll().find(x => new RegExp('\\b' + x.ref + '\\b').test(m)), v = (this.d()?.invoices ?? []).find((x: any) => x.inv_no && m.includes('Invoice ' + x.inv_no + ' ')), p = this.allOrders().find(x => new RegExp('order ' + x.ref + '\\b').test(m));
    let spot = '';
    if (/^Message from /.test(m)) this.tab.set('messages'); else if (/^You have the .* contract at |not asking for quotes/.test(m)) this.tab.set('contracts');
    else if (p) { const done = p.status !== 'Issued'; this.tab.set(done ? 'done' : 'jobs'); if (!done && this.sel() !== p.id) this.pick(p.id); spot = p.id; }
    else if (q) { if (!this.qLive().includes(q)) this.showPast.set(true); this.qShow.set('all'); this.tab.set('quotes'); if (this.qSel() !== q.id) this.qPick(q); spot = q.id; }
    else if (v) { this.tab.set('invoices'); spot = v.id; } else if (/expire|upload/i.test(m)) this.tab.set('company');
    if (spot) spotlight(spot); else setTimeout(() => document.querySelector('nav.tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  }
  qPick(q: any) {
    this.qSel.set(this.qSel() === q.id ? null : q.id);
    const lines = (q.lines ?? []).map((l: any) => ({ ...l }));
    this.qf = { amount: q.amount ?? '', itemise: lines.length > 0, lines, note: q.note ?? '', valid_until: q.valid_until ?? '', start_by: q.start_by ?? '', takes: q.duration ?? '', file: null }; this.qv = { at: '', note: '' };
    this.qMode.set('price');
  }
  qItemise() { this.qf.itemise = !this.qf.itemise; if (this.qf.itemise && !this.qf.lines.length) this.qf.lines = [{ d: '', qty: 1, price: +this.qf.amount || 0 }]; }
  qTotal() { return Math.round(this.qf.lines.reduce((n, l) => n + (+l.qty || 0) * (+l.price || 0), 0) * 100) / 100; }
  async qSend(q: any) {
    const amt = this.qf.itemise ? this.qTotal() : Math.round((+this.qf.amount || 0) * 100) / 100;
    if (!(amt > 0)) { this.ui.say('Enter your price.', true); return; }
    if (!await this.ui.sure(`Send your quote for ${q.title}?`, [[q.kind === 'Contract' ? 'Contract' : 'Job', `${q.title} (${q.ref})`], ['Where', q.b_name], ['Price', `${gbp(amt)} + VAT${q.kind === 'Contract' ? ' a year' : ''}`], ['Valid until', this.qf.valid_until ? fd(this.qf.valid_until) : 'Not given'], ['Can start', this.qf.start_by ? fd(this.qf.start_by) : 'Not given'], ...(q.kind === 'Contract' ? [] : [['Takes', this.qf.takes.trim() || 'Not given'] as [string, string]]), ['Then', CO.short + ' sees it straight away, next to the other quotes. You hear when they decide.']], 'Yes, send')) return;
    const f = this.qf;
    if (await this.act('Quote sent. ' + CO.short + ' has been told.', () => this.api.cxQuoteSubmit(q.id, { amount: amt, lines: f.itemise ? f.lines.map(l => ({ d: l.d, qty: +l.qty, price: +l.price })) : [], note: f.note, valid_until: f.valid_until || null, start_by: f.start_by || null, takes: f.takes.trim() || null, file: f.file }))) this.qSel.set(null);
  }
  async qVisit(q: any) {
    const t = new Date(this.qv.at); if (!this.qv.at || isNaN(+t)) return;
    if (!await this.ui.sure('Propose this visit?', [['Job', `${q.title} (${q.ref})`], ['Where', q.b_name], ['When', this.fdt(t.toISOString())], ['Then', CO.short + ' confirms it or suggests another time. After the visit, send your price here.']], 'Yes, propose')) return;
    if (await this.act('Visit proposed. ' + CO.short + ' has been told.', () => this.api.cxQuoteVisit(q.id, this.qv.at, this.qv.note))) { this.qv = { at: '', note: '' }; this.qMode.set('price'); }
  }
  async qDecline(q: any) {
    const why = await this.ui.ask('Cannot quote?', CO.short + ' is told, so they can ask someone else. Say why in a few words.', { placeholder: 'e.g. Fully booked until March' }, 'Tell ' + CO.short);
    if (!why) return;
    if (await this.act(CO.short + ' has been told.', () => this.api.cxQuoteDecline(q.id, why))) this.qSel.set(null);
  }
  async paid(v: any) {
    const day = this.paidOn[v.id] || this.today, late = v.status !== 'Approved';
    if (!await this.ui.sure(`Paid ${gbp(v.amount)}?`, [['Invoice', `${v.inv_no}, ${this.jobRef(v.po_id)}`], ['Amount', `${gbp(v.amount)} ${vatText(v)}`], ['Paid on', fd(day)], ['What happens', late ? CO.short + ' is told you have been paid and approves the invoice.' : 'The invoice is marked as paid and ' + CO.short + ' is told.']], 'Yes, I have been paid')) return;
    await this.act(late ? 'Thanks. ' + CO.short + ' has been told you were paid.' : 'Marked as paid. ' + CO.short + ' has been told.', () => this.api.cxPaid(v.id, day).then(() => true));
  }
  private async act(msg: string, fn: () => Promise<unknown>) {
    this.busy.set(true);
    try { const r = await this.ui.run(fn, msg); if (r !== undefined) await this.load(); return r !== undefined; } finally { this.busy.set(false); }
  }
  /** V23.10: send the job back with the price they think is fair, and why. */
  readonly pay = signal<string | null>(null);
  pf: { amount: number | string; itemise: boolean; lines: { d: string; qty: number; price: number }[]; note: string } = { amount: '', itemise: false, lines: [], note: '' };
  priceStart(p: any) { const o = p.cx_offer?.status === 'Waiting' ? p.cx_offer : null, L = o ? o.lines ?? [] : this.lines(p).length > 1 ? this.lines(p) : []; this.pf = { amount: o?.amount ?? p.amount, itemise: L.length > 0, lines: L.map((l: any) => ({ ...l })), note: o?.note ?? '' }; this.pay.set(p.id); }
  payItemise(p: any) { this.pf.itemise = !this.pf.itemise; if (this.pf.itemise && !this.pf.lines.length) this.pf.lines = this.lines(p).map((l: any) => ({ ...l })); }
  payTotal() { return this.pf.itemise ? Math.round(this.pf.lines.reduce((n, l) => n + (+l.qty || 0) * (+l.price || 0), 0) * 100) / 100 : Math.round((+this.pf.amount || 0) * 100) / 100; }
  async paySend(p: any) {
    const amt = this.payTotal(), note = this.pf.note.trim(); if (!(amt > 0)) return this.ui.say('Enter your price.', true); if (amt === +p.amount) return this.ui.say('That is the same as the order. Accept the job instead.', true); if (note.length < 3) return this.ui.say('Add a comment saying why, so ' + CO.short + ' can decide.', true);
    if (!await this.ui.sure('Send this price?', [['Works order', `${p.ref}, ${p.b_name}`], ['Your price', `${gbp(amt)} + VAT, instead of ${gbp(p.amount)}`], ['Comment', note], ['Then', CO.short + ' is told. If they agree, the job is yours at this price.']], 'Yes, send')) return;
    if (await this.act('Price sent. ' + CO.short + ' has been told.', () => this.api.cxOffer(p.id, { amount: amt, lines: this.pf.itemise ? this.pf.lines.map(l => ({ d: l.d, qty: +l.qty, price: +l.price })) : [], note }))) this.pay.set(null);
  }
  async accept(p: any) {
    if (!await this.ui.sure(`Accept works order ${p.ref}?`, [['Job', p.scope], ['Where', p.b_name], ['Value', `${gbp(p.amount)} + VAT`], ['Needed by', p.needed_by ? fd(p.needed_by) : 'No date given'], ['Then', CO.short + ' is told. Book the visit next.']], 'Yes, accept')) return;
    if (await this.act('Job accepted. ' + CO.short + ' has been told.', () => this.api.cxProgress(p.id, 'Accepted', 'Job accepted', 0))) this.mode.set('visit');
  }
  async decline(p: any) {
    const why = await this.ui.ask(`Decline works order ${p.ref}?`, 'Say why, so ' + CO.short + ' can send it to someone else straight away.', { placeholder: 'e.g. No engineer free before the date needed' }, 'Decline the job');
    if (why == null) return; if (why.length < 3) { this.ui.say('Say why you cannot take this job.', true); return; }
    await this.act('Job declined. ' + CO.short + ' has been told.', () => this.api.cxDecline(p.id, why));
  }
  async book(p: any) {
    if (!this.visit.at) { this.ui.say('Choose the date and time of the visit.', true); return; }
    if (!await this.ui.sure('Book this visit?', [['Job', `${p.ref}, ${p.b_name}`], ['When', ft(this.visit.at)], ['Note', this.visit.note || 'None'], ['Then', CO.short + ' is told and it goes on the building calendar.']], 'Yes, book it')) return;
    if (await this.act('Visit booked. ' + CO.short + ' has been told.', () => this.api.cxBook(p.id, this.visit.at, this.visit.note))) { this.visit = { at: '', note: '' }; this.mode.set('progress'); }
  }
  async progress(p: any) {
    if (!await this.ui.sure('Post this update?', [['Job', p.ref], ['Status', this.prog.st], ['Done', `${+this.prog.pct || 0}%`], ['Note', this.prog.note || 'None']], 'Yes, post it')) return;
    if (await this.act('Update posted. ' + CO.short + ' has been told.', () => this.api.cxProgress(p.id, this.prog.st, this.prog.note, +this.prog.pct || 0))) this.prog.note = '';
  }
  async addFiles(p: any, e: Event) {
    const input = e.target as HTMLInputElement, files = [...(input.files ?? [])]; if (!files.length) return;
    this.busy.set(true);
    try { for (const f of files) { if (f.size > 15e6) { this.ui.say(`${f.name} is over 15 MB.`, true); continue; } await this.api.cxAddFile(p.id, this.photoKind as any, f); } this.ui.say(`${files.length} file${files.length === 1 ? '' : 's'} added`); await this.load(); }
    catch (er: any) { this.ui.say(er?.message ?? 'The file could not be added.', true); } finally { this.busy.set(false); input.value = ''; }
  }
  async finish(p: any) {
    if (!this.afterCount(p)) { this.ui.say('Add at least one photo of the finished work first.', true); this.mode.set('photos'); this.photoKind = 'after'; return; }
    if (!await this.ui.sure(`Mark works order ${p.ref} done?`, [['Signed off by', this.sign.name || 'Not given'], ['Photos', `${(p.cx_photos ?? []).length}`], ['Then', CO.short + ' is told. Send your invoice next.']], 'Yes, job done')) return;
    await this.act('Job done. ' + CO.short + ' has been told.', () => this.api.cxDone(p.id, this.sign.name, this.sign.note));
  }
  async invoice(p: any) {
    const f = this.inv.file, amt = Math.round(+this.inv.amount * 100) / 100, vat = Math.round((+(this.inv.vat ?? 0) || 0) * 100) / 100;
    if (!this.inv.no.trim()) { this.ui.say('Enter your invoice number.', true); return; }
    if (!(amt > 0)) { this.ui.say('Enter the invoice amount.', true); return; }
    if (vat < 0 || this.inv.vat === null || this.inv.vat === '') { this.ui.say('Enter the VAT, or 0 if you are not registered.', true); return; }
    if (!f) { this.ui.say('Attach the invoice as a PDF.', true); return; }
    const over = amt > this.net(p) * 1.1;
    if (!await this.ui.sure('Send this invoice?', [['Invoice', this.inv.no.trim()], ['Job', `${p.ref}, ${p.b_name}`], ['Before VAT', gbp(amt)], ['VAT', gbp(vat)], ['Total to pay', gbp(amt + vat)], ...(over ? [['Over the order', `${this.pctOver(p)}%: ${CO.short} is told`] as [string, string]] : []), ['File', f.name], ['Then', 'The order closes and the invoice goes to ' + CO.short + ' for approval. You are told when it is approved and paid.']], 'Yes, send it')) return;
    const data = f.size <= 7e5 ? await new Promise<string | null>(r => { const x = new FileReader(); x.onload = () => r(x.result as string); x.onerror = () => r(null); x.readAsDataURL(f); }) : null;
    if (await this.act('Invoice sent. ' + CO.short + ' has been told.', () => this.api.cxInvoice(p.id, { inv_no: this.inv.no.trim(), date: this.inv.date, amount: amt, vat, note: this.inv.note, file_name: f.name, file: f, file_data: data } as any))) { this.sel.set(null); this.tab.set('invoices'); }
  }
  async openFile(f: any) {
    const url = await this.api.cxFile(f.path).catch(() => null);
    if (!url) { this.ui.say('That file was not kept in the demo.', true); return; }
    const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; if (url.startsWith('data:')) a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  }
  async pdf(p: any) {
    const c = this.d()!.c;
    await worksOrderPdf({ p, b: { name: p.b_name, site: { address: p.b_addr } } as any, c, issuedBy: { name: p.issued_by?.name ?? CO.short, phone: p.issued_by?.phone ?? null, email: p.issued_by?.email ?? null } });
  }
  async send() { if (await this.act('Message sent', () => this.api.cxMsg(this.msg.trim()))) this.msg = ''; }
  async seen() { await this.api.cxSeen(); await this.load(); }
  pickDocs(e: Event) { const i = e.target as HTMLInputElement; this.newDocs.push(...[...(i.files ?? [])].map(file => ({ kind: this.docKind, file }))); i.value = ''; }
  async saveContact() {
    if (!await this.ui.sure('Save your contact details?', [['Main contact', this.co.contact || 'Not given'], ['Phone', this.co.phone || 'Not given'], ['Email', this.co.email || 'Not given']], 'Yes, save')) return;
    await this.act('Contact details saved', () => this.api.cxWorkers(this.workers, this.co));
  }
  async saveCompliance() {
    const pl = exp(this.ins.pl_expiry);
    if (!await this.ui.sure('Save insurance, certificates and documents?', [['Public liability', pl[0]], ['Certificates', String(this.certs.filter(c => c.name?.trim()).length)], ['New documents', String(this.newDocs.length)], ['Then', CO.short + ' is told what changed.']], 'Yes, save')) return;
    if (await this.act('Insurance and certificates updated. ' + CO.short + ' has been told.', () => this.api.cxCompliance(this.ins, this.certs, this.newDocs))) { this.newDocs = []; await this.load(true); }
  }
  async saveWorkers() {
    if (!await this.ui.sure('Save your workers list?', [['Workers', String(this.workers.filter(w => w.name?.trim()).length)]], 'Yes, save')) return;
    await this.act('Workers updated', () => this.api.cxWorkers(this.workers, this.co));
  }
}
