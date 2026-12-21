import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonContent, IonInput, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Session } from '../../core/session';
import { enableAlerts, subscribeClosedAlerts } from '../../shared/native';
import { Ui } from '../../shared/ui';
import { worksOrderPdf } from '../../shared/works-order-pdf';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(+n || 0);
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fd = (d: string | null | undefined) => d ? new Date(d.length <= 10 ? d + 'T12:00:00Z' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const ft = (d: string | null | undefined) => d ? new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const daysTo = (d: string | null | undefined) => d ? Math.round((Date.parse(d.slice(0, 10) + 'T12:00:00Z') - Date.parse(todayIso() + 'T12:00:00Z')) / 864e5) : null;
/** An expiry as words and a tone. */
const exp = (d: string | null | undefined): [string, string] => { const n = daysTo(d); return n == null ? ['Not recorded', 'warn'] : n < 0 ? [`Expired ${fd(d)}`, 'bad'] : n <= 30 ? [`Expires in ${n} day${n === 1 ? '' : 's'}`, 'warn'] : [`Valid to ${fd(d)}`, 'ok']; };
const STEPS = ['New', 'Accepted', 'Visit booked', 'On site', 'Job done', 'Invoiced', 'Approved', 'Paid'];
const KINDS = [{ v: 'before', t: 'Before' }, { v: 'after', t: 'After (finished work)' }, { v: 'certificate', t: 'Certificate or report' }, { v: 'other', t: 'Other' }];
type Tab = 'jobs' | 'quotes' | 'done' | 'invoices' | 'messages' | 'company';

/** V17: the contractor's own account, rebuilt in the platform's own style. Jobs with their access details, the full job
 * flow (accept or decline, book the visit, progress, photos, sign off, invoice), invoices from approval to payment,
 * messages, and the company's own insurance, certificates, documents and workers. Every step is checked before it is sent. */
@Component({
  selector: 'app-cx-portal',
  imports: [FormsModule, IonContent, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea, IonSegment, IonSegmentButton],
  template: `
  <ion-content>
    <header class="head">
      <div class="brand">JFM <span>Contractor</span><small>{{ d()?.c?.name }} · {{ d()?.me?.full_name }}</small></div>
      <div class="hr">
        <button class="bell" (click)="bell.set(!bell())" [attr.aria-label]="unread().length + ' new notifications'"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>@if (unread().length) { <b>{{ unread().length }}</b> }</button>
        <ion-button size="small" fill="outline" color="light" (click)="session.signOut()">Sign out</ion-button>
      </div>
    </header>
    <main class="wrap">
      @if (bell()) {
        <section class="card notes">
          <div class="row"><h2>Notifications</h2>@if (unread().length) { <ion-button size="small" fill="clear" (click)="seen()">Mark all as read</ion-button> }</div>
          @for (n of d()?.notes ?? []; track n.id) { <p [class.new]="!n.read_at" [class.urgent]="n.urgent">{{ n.body }}<span class="muted"> · {{ ft(n.created_at) }}</span></p> } @empty { <p class="muted">Nothing yet.</p> }
        </section>
      }
      @if (d() && !d()!.alerts) {
        <section class="card tip">
          <div><b>Get new jobs on your phone</b><p class="small">Alerts for new works orders, messages and payments, even when this page is closed. {{ alertMsg() }}</p></div>
          <ion-button size="small" (click)="alertsOn()">Turn on alerts</ion-button>
        </section>
      }
      @if (d(); as D) {
        <div class="tiles">
          <button class="tile" (click)="tab.set('jobs')"><span>New jobs</span><b [class.hot]="newJobs().length">{{ newJobs().length }}</b></button>
          <button class="tile" (click)="tab.set('jobs')"><span>Open jobs</span><b>{{ open().length }}</b></button>
          <button class="tile" (click)="tab.set('jobs')"><span>Next visit</span><b class="sm">{{ nextVisit() ? ft(nextVisit()!) : 'None booked' }}</b></button>
          <button class="tile" (click)="tab.set('invoices')"><span>Waiting for payment</span><b>{{ gbp(owed()) }}</b></button>
        </div>
        @if (toPrice().length && tab() !== 'quotes') { <button class="card tip qtip" (click)="tab.set('quotes')"><b>{{ toPrice().length }} quote request{{ toPrice().length === 1 ? '' : 's' }} to price</b><span class="small">The next is due {{ fd(toPrice()[0].due_by) }}. Open</span></button> }
        <ion-segment [value]="tab()" (ionChange)="tab.set($any($event.detail.value))" scrollable>
          <ion-segment-button value="jobs">Jobs ({{ open().length }})</ion-segment-button>
          <ion-segment-button value="quotes">Quotes{{ toPrice().length ? ' (' + toPrice().length + ')' : '' }}</ion-segment-button>
          <ion-segment-button value="done">Finished ({{ done().length }})</ion-segment-button>
          <ion-segment-button value="invoices">Invoices</ion-segment-button>
          <ion-segment-button value="messages">Messages</ion-segment-button>
          <ion-segment-button value="company">Your company</ion-segment-button>
        </ion-segment>

        @switch (tab()) {
          @case ('jobs') { @for (p of open(); track p.id) { <div class="card job" [class.on]="sel() === p.id" [class.fresh]="p.cx_status === 'New'">
              <button class="jhead" (click)="pick(p.id)">
                <div><b>Works order {{ p.ref }}</b> <span [class]="'pill ' + tone(p)">{{ label(p) }}</span>
                  <div class="scope">{{ p.scope }}</div>
                  <div class="small muted">{{ p.b_name }}{{ p.needed_by ? ' · needed by ' + fd(p.needed_by) : '' }}{{ p.cx_visit ? ' · visit ' + ft(p.cx_visit) : '' }}</div></div>
                <div class="amt"><b>{{ gbp(p.amount) }}</b><span class="small muted">+ VAT</span></div>
              </button>
              @if (sel() === p.id) { 
                <div class="steps">@for (s of STEPS; track s; let i = $index) { <span [class.done]="i < stepOf(p)" [class.now]="i === stepOf(p)">{{ s }}</span> }</div>
                @if (p.cx_status === 'Declined') { <p class="note">You declined this job: {{ p.cx_declined }}. JFM will send it to someone else.</p> }
                <div class="grid2">
                  <div>
                    <h3>Where</h3>
                    <p>{{ p.b_name }}<br>{{ p.b_addr }}@if (p.b_addr) { <br><a [href]="maps(p)" target="_blank" rel="noopener">Open in Maps</a> }</p>
                    @if (p.b_site; as S) {
                      @if (S.access) { <p><b>Access:</b> {{ S.access }}</p> }
                      @if (S.parking) { <p><b>Parking:</b> {{ S.parking }}</p> }
                      @if (S.contacts) { <p><b>On site:</b> {{ S.contacts }}</p> }
                      @if (S.notes) { <p><b>Notes:</b> {{ S.notes }}</p> }
                    }
                    @if (p.issued_by; as I) { <p class="small"><b>JFM contact:</b> {{ I.name }}@if (I.phone) { · <a [href]="'tel:' + I.phone">{{ I.phone }}</a> }@if (I.email) { · {{ I.email }} }</p> }
                  </div>
                  <div>
                    <h3>The order</h3>
                    <table><tbody>@for (l of lines(p); track $index) { <tr><td>{{ l.d }}</td><td class="n">{{ l.qty }} × {{ gbp(l.price) }}</td></tr> }</tbody>
                      <tfoot><tr><td>Total before VAT</td><td class="n">{{ gbp(net(p)) }}</td></tr></tfoot></table>
                    @if (p.quote_ref) { <p class="small muted">Your quote: {{ p.quote_ref }}</p> }
                    @if (p.terms) { <p class="small muted">Terms: {{ p.terms }}</p> }
                    <ion-button size="small" fill="outline" (click)="pdf(p)">Download works order, PDF</ion-button>
                  </div>
                </div>

                @if (p.cx_status !== 'Declined') {
                  <h3>Next step</h3>
                  @if (p.cx_status === 'New') {
                    <p class="small">Accept the job to see it through, or decline it with a reason so JFM can send it to someone else.</p>
                    <div class="actions"><ion-button (click)="accept(p)" [disabled]="busy()">Accept job</ion-button><ion-button fill="outline" color="danger" (click)="decline(p)" [disabled]="busy()">Decline</ion-button></div>
                  } @else if (p.cx_status === 'Completed') {
                    <p class="small">Signed off by {{ p.cx_signoff?.name }} on {{ ft(p.cx_signoff?.at) }}. Send your invoice to close the order.</p>
                    <div class="form">
                      <ion-input fill="outline" label="Invoice number" labelPlacement="stacked" [(ngModel)]="inv.no" placeholder="e.g. NL-4471" />
                      <ion-input fill="outline" type="date" label="Invoice date" labelPlacement="stacked" [(ngModel)]="inv.date" [max]="today" />
                      <ion-input fill="outline" type="number" label="Amount before VAT (£)" labelPlacement="stacked" [(ngModel)]="inv.amount" min="0" step="0.01" />
                      <label class="file">Invoice PDF<input type="file" accept="application/pdf,.pdf,image/*" (change)="inv.file = $any($event.target).files?.[0] ?? null"></label>
                    </div>
                    @if (+inv.amount > net(p) * 1.1) { <p class="warn small">That is {{ pctOver(p) }}% more than the order. JFM will be told; add a note explaining why.</p> }
                    <ion-textarea fill="outline" label="Note for JFM (optional)" labelPlacement="stacked" [(ngModel)]="inv.note" [autoGrow]="true" maxlength="200" />
                    <div class="actions"><ion-button (click)="invoice(p)" [disabled]="busy()">Send invoice and close order</ion-button></div>
                  } @else {
                    <div class="chips">
                      <button [class.on]="mode() === 'visit'" (click)="mode.set('visit')">{{ p.cx_visit ? 'Change visit' : 'Book visit' }}</button>
                      <button [class.on]="mode() === 'progress'" (click)="mode.set('progress')">Update progress</button>
                      <button [class.on]="mode() === 'photos'" (click)="mode.set('photos')">Add photos</button>
                      <button [class.on]="mode() === 'done'" (click)="mode.set('done')">Job done</button>
                      @if (['Accepted', 'Scheduled'].includes(p.cx_status)) { <button (click)="decline(p)">Decline</button> }
                    </div>
                    @switch (mode()) {
                      @case ('visit') {
                        <div class="form"><ion-input fill="outline" type="datetime-local" label="Date and time" labelPlacement="stacked" [(ngModel)]="visit.at" [min]="nowLocal()" />
                          <ion-input fill="outline" label="Who is coming, anything JFM should know" labelPlacement="stacked" [(ngModel)]="visit.note" maxlength="300" /></div>
                        <div class="actions"><ion-button (click)="book(p)" [disabled]="busy()">Book visit</ion-button></div>
                      }
                      @case ('progress') {
                        <div class="form">
                          <ion-select fill="outline" label="Status" labelPlacement="stacked" interface="popover" [(ngModel)]="prog.st">@for (s of ['On site', 'In progress', 'Waiting for parts']; track s) { <ion-select-option [value]="s">{{ s }}</ion-select-option> }</ion-select>
                          <ion-input fill="outline" type="number" min="0" max="99" label="Percent done" labelPlacement="stacked" [(ngModel)]="prog.pct" />
                        </div>
                        <ion-textarea fill="outline" label="What happened" labelPlacement="stacked" [(ngModel)]="prog.note" [autoGrow]="true" maxlength="500" placeholder="e.g. Parts ordered, back on Thursday" />
                        <div class="actions"><ion-button (click)="progress(p)" [disabled]="busy()">Post update</ion-button></div>
                      }
                      @case ('photos') {
                        <div class="form">
                          <ion-select fill="outline" label="What the photos show" labelPlacement="stacked" interface="popover" [(ngModel)]="photoKind">@for (k of KINDS; track k.v) { <ion-select-option [value]="k.v">{{ k.t }}</ion-select-option> }</ion-select>
                          <label class="file">Photos or files<input type="file" multiple accept="image/*,application/pdf" capture="environment" (change)="addFiles(p, $event)"></label>
                        </div>
                      }
                      @case ('done') {
                        <p class="small">You need at least one photo of the finished work ({{ afterCount(p) }} so far). Say who signed it off on site, for example the concierge.</p>
                        <div class="form"><ion-input fill="outline" label="Signed off by" labelPlacement="stacked" [(ngModel)]="sign.name" placeholder="e.g. Maria, concierge" maxlength="80" />
                          <ion-input fill="outline" label="Note (optional)" labelPlacement="stacked" [(ngModel)]="sign.note" maxlength="300" /></div>
                        <div class="actions"><ion-button (click)="finish(p)" [disabled]="busy()">Job done</ion-button></div>
                      }
                    }
                  }
                }
                @if (p.cx_photos?.length) {
                  <h3>Photos and files ({{ p.cx_photos.length }})</h3>
                  <div class="files">@for (f of p.cx_photos; track f.path) { <button (click)="openFile(f)"><span class="pill">{{ kindName(f.kind) }}</span> {{ f.name }}</button> }</div>
                }
                <h3>History</h3>
                <div class="time">@for (u of (p.cx_updates ?? []).slice().reverse(); track $index) { <div><span class="pill">{{ u.status }}</span> <span class="small muted">{{ ft(u.at) }} · {{ u.by }}</span>@if (u.note) { <div>{{ u.note }}</div> }</div> }</div>
              }
            </div> } @empty { <section class="card muted">No open jobs. New works orders show here as soon as JFM issues them{{ d()!.alerts ? ', and you get an alert' : '' }}.</section> } }
          @case ('done') {
            @for (p of done(); track p.id) {
              <div class="card"><div class="row"><div><b>Works order {{ p.ref }}</b> <span class="pill ok">{{ p.status === 'Issued' ? p.cx_status : 'Closed' }}</span><div class="small">{{ p.scope }} · {{ p.b_name }}</div>
                @if (invFor(p); as v) { <div class="small muted">Invoice {{ v.inv_no }}: {{ invState(v) }}</div> }</div><b>{{ gbp(p.amount) }}</b></div></div>
            } @empty { <section class="card muted">Nothing finished yet.</section> }
          }
          @case ('quotes') {
            @for (q of quotes(); track q.id) {
              <div class="card job" [class.on]="qSel() === q.id" [class.fresh]="q.status === 'Invited' && q.req_status === 'Open'">
                <button class="jhead" (click)="qPick(q)">
                  <div><b>{{ q.title }}</b> <span class="muted small">{{ q.ref }}</span> <span [class]="'pill ' + qTone(q)">{{ qLabel(q) }}</span>
                    <div class="small muted">{{ q.b_name }} · quotes due {{ fd(q.due_by) }}{{ q.needed_by ? ' · job needed by ' + fd(q.needed_by) : '' }}</div></div>
                  @if (q.amount != null && q.status !== 'Declined') { <div class="amt"><b>{{ gbp(q.amount) }}</b><span class="small muted">+ VAT</span></div> }
                </button>
                @if (qSel() === q.id) {
                  <div class="jbody">
                    <p class="scope">{{ q.scope }}</p>
                    <p class="small muted">{{ q.b_addr }}{{ q.by ? ' · asked by ' + q.by : '' }}</p>
                    @if (q.reason) { <p class="small muted">{{ q.reason }}</p> }
                    @if (q.req_status === 'Open' && ['Invited', 'Submitted'].includes(q.status)) {
                      <div class="visit">
                        <h4>Need to see it first?</h4>
                        @if (q.visit_at) { <p class="small"><b>{{ q.visit_ok ? 'Visit confirmed' : 'Visit proposed, waiting for JFM' }}:</b> {{ fdt(q.visit_at) }}{{ q.visit_note ? ' · ' + q.visit_note : '' }}</p> }
                        <p class="small muted">Propose a date and time to visit. JFM confirms it, then you send your price after the visit.</p>
                        <div class="grid2"><ion-input fill="outline" label="Visit date and time" labelPlacement="stacked" type="datetime-local" [(ngModel)]="qv.at" /><ion-input fill="outline" label="Note (optional)" labelPlacement="stacked" [(ngModel)]="qv.note" maxlength="500" placeholder="e.g. Need access to the plant room" /></div>
                        <ion-button size="small" fill="outline" (click)="qVisit(q)" [disabled]="busy() || !qv.at">{{ q.visit_at ? 'Propose a new time' : 'Propose a visit' }}</ion-button>
                      </div>
                    }
                    @if (q.req_status === 'Open' && ['Invited', 'Submitted', 'Declined'].includes(q.status)) {
                      <h4>{{ q.status === 'Submitted' ? 'Change your quote' : 'Your quote' }}</h4>
                      @if (qf.itemise) {
                        @for (l of qf.lines; track $index; let i = $index) {
                          <div class="qline"><ion-input label="Item" labelPlacement="stacked" [(ngModel)]="l.d" /><ion-input label="Qty" labelPlacement="stacked" type="number" min="1" [(ngModel)]="l.qty" /><ion-input label="Price each £" labelPlacement="stacked" type="number" min="0" [(ngModel)]="l.price" /><ion-button fill="clear" size="small" (click)="qf.lines.splice(i, 1)">Remove</ion-button></div>
                        }
                        <div class="actions"><ion-button size="small" fill="outline" (click)="qf.lines.push({ d: '', qty: 1, price: 0 })">Add item</ion-button><span class="small">Total {{ gbp(qTotal()) }} + VAT</span></div>
                      } @else {
                        <ion-input label="Your price, excluding VAT (£)" labelPlacement="stacked" type="number" min="1" [(ngModel)]="qf.amount" />
                      }
                      <ion-button size="small" fill="clear" (click)="qItemise()">{{ qf.itemise ? 'Give one price instead' : 'Break the price into items' }}</ion-button>
                      <div class="grid2"><ion-input label="Quote valid until" labelPlacement="stacked" type="date" [min]="today" [(ngModel)]="qf.valid_until" /><ion-input label="Can start from" labelPlacement="stacked" type="date" [min]="today" [(ngModel)]="qf.start_by" /><ion-input label="How long the job takes" labelPlacement="stacked" [(ngModel)]="qf.takes" maxlength="60" placeholder="e.g. 2 days" /></div>
                      <ion-textarea label="Notes for JFM" labelPlacement="stacked" placeholder="What is included, exclusions, access needed" [(ngModel)]="qf.note" [autoGrow]="true" maxlength="1000" />
                      <label class="file">Quote PDF (optional)<input type="file" accept="application/pdf,.pdf,image/*" (change)="qf.file = $any($event.target).files?.[0] ?? null"></label>
                      <div class="actions"><ion-button (click)="qSend(q)" [disabled]="busy()">{{ q.status === 'Submitted' ? 'Send new quote' : 'Send quote' }}</ion-button>
                        @if (q.status !== 'Declined') { <ion-button fill="outline" color="medium" (click)="qDecline(q)" [disabled]="busy()">Cannot quote</ion-button> }</div>
                    } @else if (q.status === 'Accepted') { <p>JFM accepted this quote. The works order is in your jobs.</p> }
                  </div>
                }
              </div>
            } @empty { <p class="muted card">No quote requests yet. When JFM asks you to price a job it appears here, with an alert.</p> }
          }
          @case ('invoices') {
            <section class="card">
              <h2>Your invoices</h2>
              <div class="scroll"><table class="tb"><thead><tr><th>Invoice</th><th>Job</th><th class="n">Amount</th><th>Sent</th><th>Status</th></tr></thead>
                <tbody>@for (v of D.invoices; track v.id) { <tr><td>{{ v.inv_no }}</td><td>{{ jobRef(v.po_id) }}</td><td class="n">{{ gbp(v.amount) }} + VAT</td><td>{{ fd(v.created_at) }}</td><td><span [class]="'pill ' + invTone(v)">{{ invState(v) }}</span></td></tr> }
                @empty { <tr><td colspan="5" class="muted">No invoices yet.</td></tr> }</tbody></table></div>
              <p class="small muted">You are told when JFM approves an invoice and when it is paid.</p>
            </section>
          }
          @case ('messages') {
            <section class="card">
              <h2>Messages with JFM</h2>
              <div class="msgs">@for (m of D.msgs; track m.id) { <div [class.me]="m.side === 'contractor'"><span class="small muted">{{ m.from_name }} · {{ ft(m.at) }}</span><p>{{ m.body }}</p></div> } @empty { <p class="muted">No messages yet.</p> }</div>
              <ion-textarea fill="outline" label="Message" labelPlacement="stacked" [(ngModel)]="msg" [autoGrow]="true" maxlength="2000" placeholder="Write to the JFM team" />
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
              <p class="small muted">JFM cannot send you work if your public liability insurance has expired. You and JFM are warned 30 days before.</p>
              <div class="form">
                <ion-input fill="outline" label="Insurer" labelPlacement="stacked" [(ngModel)]="ins.insurer" /><ion-input fill="outline" label="Policy number" labelPlacement="stacked" [(ngModel)]="ins.policy" />
                <ion-input fill="outline" type="number" label="Public liability cover (£)" labelPlacement="stacked" [(ngModel)]="ins.pl_cover" /><ion-input fill="outline" type="date" label="Public liability expiry" labelPlacement="stacked" [(ngModel)]="ins.pl_expiry" />
                <ion-input fill="outline" type="number" label="Employers liability cover (£)" labelPlacement="stacked" [(ngModel)]="ins.el_cover" /><ion-input fill="outline" type="date" label="Employers liability expiry" labelPlacement="stacked" [(ngModel)]="ins.el_expiry" />
              </div>
              <p class="small"><span [class]="'pill ' + exp(ins.pl_expiry)[1]">Public liability: {{ exp(ins.pl_expiry)[0] }}</span> <span [class]="'pill ' + exp(ins.el_expiry)[1]">Employers liability: {{ exp(ins.el_expiry)[0] }}</span></p>
              <h3>Certificates and accreditations</h3>
              @for (c of certs; track $index) { <div class="form cert"><ion-input fill="outline" label="Name" labelPlacement="stacked" [(ngModel)]="c.name" /><ion-input fill="outline" label="Number" labelPlacement="stacked" [(ngModel)]="c.number" /><ion-input fill="outline" type="date" label="Expiry" labelPlacement="stacked" [(ngModel)]="c.expiry" /><div class="cx"><span [class]="'pill ' + exp(c.expiry)[1]">{{ exp(c.expiry)[0] }}</span><ion-button size="small" fill="clear" color="danger" (click)="certs.splice($index, 1)">Remove</ion-button></div></div> }
              <ion-button size="small" fill="clear" (click)="certs.push({ name: '', number: '', expiry: '' })">+ Add a certificate</ion-button>
              <h3>Documents</h3>
              <div class="form"><ion-select fill="outline" label="Document" labelPlacement="stacked" interface="popover" [(ngModel)]="docKind">@for (k of ['Insurance certificate', 'Accreditation', 'RAMS', 'Health and safety policy', 'Other']; track k) { <ion-select-option [value]="k">{{ k }}</ion-select-option> }</ion-select>
                <label class="file">Add files<input type="file" multiple accept="application/pdf,image/*" (change)="pickDocs($event)"></label></div>
              @if (newDocs.length) { <p class="small">To upload: @for (f of newDocs; track $index) { <span class="pill">{{ f.kind }}: {{ f.file.name }}</span> }</p> }
              <div class="files">@for (f of D.c.details?.docs ?? []; track f.path) { <button (click)="openFile(f)"><span class="pill">{{ f.kind }}</span> {{ f.name }} <span class="muted">{{ fd(f.at) }}</span></button> }</div>
              <div class="actions"><ion-button (click)="saveCompliance()" [disabled]="busy()">Save insurance, certificates and documents</ion-button></div>
            </section>
            <section class="card">
              <h2>Your workers</h2>
              <p class="small muted">JFM sees this list. Keep names, phone numbers and site cards up to date; you are warned before a site card expires.</p>
              @for (w of workers; track $index) { <div class="form cert"><ion-input fill="outline" label="Name" labelPlacement="stacked" [(ngModel)]="w.name" /><ion-input fill="outline" label="Role" labelPlacement="stacked" [(ngModel)]="w.role" /><ion-input fill="outline" label="Phone" labelPlacement="stacked" [(ngModel)]="w.phone" /><ion-input fill="outline" label="Site card (CSCS etc.)" labelPlacement="stacked" [(ngModel)]="w.card" /><ion-input fill="outline" type="date" label="Card expiry" labelPlacement="stacked" [(ngModel)]="w.card_expiry" /><div class="cx"><ion-button size="small" fill="clear" color="danger" (click)="workers.splice($index, 1)">Remove</ion-button></div></div> }
              <div class="actions"><ion-button size="small" fill="clear" (click)="workers.push({ name: '', role: '', phone: '', card: '', card_expiry: '' })">+ Add a worker</ion-button><ion-button size="small" (click)="saveWorkers()" [disabled]="busy()">Save workers</ion-button></div>
            </section>
          }
        }
      } @else { <section class="card muted">{{ err() || 'Loading your account…' }}</section> }
    </main>
  </ion-content>`,
  styles: [`
    .qtip { display: flex; justify-content: space-between; align-items: center; gap: 10px; width: 100%; text-align: left; border: 0; cursor: pointer; }
    .visit { border: 1px dashed var(--line, #ccc); border-radius: 10px; padding: 8px 12px; margin: 10px 0; } .visit h4 { margin-top: 4px; }
    .jbody { padding: 0 14px 14px; } .jbody h4 { margin: 14px 0 4px; }
    .qline { display: grid; grid-template-columns: 2fr 70px 1fr auto; gap: 8px; align-items: end; }
    :host { --lime: #9DC33C; --char: #3A3E42; }
    .head { position: sticky; top: 0; z-index: 5; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 18px; background: var(--char); color: #fff; border-bottom: 4px solid var(--lime); }
    .brand { font: 700 18px var(--head, Montserrat, sans-serif); } .brand span { color: var(--lime); } .brand small { display: block; font: 400 12.5px var(--body, inherit); opacity: .8; margin-top: 2px; }
    .hr { display: flex; align-items: center; gap: 8px; }
    .bell { position: relative; background: transparent; border: 0; color: #fff; display: grid; place-items: center; cursor: pointer; min-width: 44px; min-height: 44px; }
    .bell b { position: absolute; top: 2px; right: 0; background: #d33; color: #fff; font: 700 11px sans-serif; border-radius: 99px; padding: 1px 6px; }
    .wrap { max-width: 1000px; margin: 0 auto; padding: 16px 14px 60px; }
    .card { background: var(--surface, #fff); border: 1px solid var(--line, #e3e5e8); border-radius: 14px; padding: 16px; margin: 0 0 14px; }
    h2 { font-size: 17px; margin: 0 0 10px; } h3 { font-size: 14.5px; margin: 18px 0 8px; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .muted { color: var(--ion-color-medium, #6b7075); } .small { font-size: 13px; } .warn { color: #a15c00; } .note { background: #fdf0d9; border-radius: 10px; padding: 10px 12px; }
    .notes p { margin: 6px 0; padding: 8px 10px; border-radius: 8px; font-size: 13.5px; } .notes p.new { background: color-mix(in srgb, var(--lime) 16%, transparent); } .notes p.urgent { border-left: 4px solid #d33; }
    .tip { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-color: var(--lime); } .tip p { margin: 4px 0 0; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 0 0 12px; }
    .tile { text-align: left; background: var(--surface, #fff); border: 1px solid var(--line, #e3e5e8); border-radius: 12px; padding: 12px; cursor: pointer; font: inherit; color: inherit; }
    .tile span { display: block; font-size: 12.5px; color: var(--ion-color-medium, #6b7075); } .tile b { font-size: 22px; } .tile b.sm { font-size: 15px; } .tile b.hot { color: #c0392b; }
    ion-segment { margin: 4px 0 14px; }
    .job { padding: 0; overflow: hidden; } .job.fresh { border-left: 5px solid var(--lime); } .job.on { box-shadow: 0 0 0 2px var(--lime) inset; } .job > :not(.jhead) { margin-left: 16px; margin-right: 16px; } .job > :last-child { margin-bottom: 16px; }
    .jhead { display: flex; justify-content: space-between; gap: 12px; width: 100%; text-align: left; background: transparent; border: 0; padding: 14px 16px; cursor: pointer; font: inherit; color: inherit; }
    .scope { margin: 4px 0 2px; } .amt { text-align: right; white-space: nowrap; } .amt span { display: block; }
    .pill { display: inline-block; border-radius: 99px; padding: 2px 9px; font-size: 12px; font-weight: 600; background: #eceef0; color: #444; white-space: nowrap; }
    .pill.ok { background: #e4f2d0; color: #2f5a0a; } .pill.warn { background: #fdf0d9; color: #8a5600; } .pill.bad { background: #fbe1e1; color: #a11c1c; } .pill.info { background: #e6eef7; color: #24507a; }
    .steps { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 10px; } .steps span { font-size: 12px; padding: 4px 8px; border-radius: 6px; background: #f1f2f4; color: #888; }
    .steps span.done { background: #e4f2d0; color: #2f5a0a; } .steps span.now { background: var(--char); color: #fff; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 6px 24px; } .grid2 p { margin: 4px 0 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; } td, th { padding: 6px 4px; border-bottom: 1px solid var(--line, #e3e5e8); text-align: left; vertical-align: top; } tfoot td { font-weight: 700; } .n { text-align: right !important; white-space: nowrap; }
    .form { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 16px 12px; padding-top: 10px; margin-bottom: 10px; align-items: end; }
    .form.cert { border-bottom: 1px solid var(--line, #e3e5e8); padding-bottom: 12px; } .cx { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .file { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--ion-color-medium, #6b7075); } .file input { font: inherit; font-size: 13px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 8px; } .chips button { border: 1px solid var(--line, #d7dadd); background: transparent; color: inherit; border-radius: 99px; padding: 8px 14px; min-height: 40px; font: inherit; font-size: 13px; cursor: pointer; } .chips button.on { background: var(--char); color: #fff; border-color: transparent; }
    .files { display: flex; flex-wrap: wrap; gap: 6px; } .files button { border: 1px solid var(--line, #e3e5e8); background: transparent; border-radius: 8px; padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; color: inherit; }
    .time > div { border-left: 2px solid var(--lime); padding: 2px 0 8px 10px; }
    .msgs { display: flex; flex-direction: column; gap: 8px; max-height: 420px; overflow: auto; margin-bottom: 10px; } .msgs > div { max-width: 80%; background: #eef1f3; border-radius: 12px; padding: 8px 12px; } .msgs > div.me { align-self: flex-end; background: #e4f2d0; } .msgs p { margin: 2px 0 0; }
    .scroll { overflow-x: auto; }
    @media (max-width: 600px) { .head { padding: 10px 12px; } .wrap { padding: 12px 10px 60px; } }
  `],
})
export class CxPortalPage implements OnInit, OnDestroy {
  private api = inject(DataApi); private ui = inject(Ui); readonly session = inject(Session);
  readonly gbp = gbp; readonly fd = fd; readonly ft = ft; readonly exp = exp; readonly STEPS = STEPS; readonly KINDS = KINDS; readonly today = todayIso();
  readonly d = signal<any | null>(null); readonly err = signal(''); readonly busy = signal(false);
  readonly tab = signal<Tab>('jobs'); readonly sel = signal<string | null>(null); readonly mode = signal<'visit' | 'progress' | 'photos' | 'done'>('visit');
  readonly bell = signal(false); readonly alertMsg = signal('');
  readonly quotes = signal<any[]>([]); readonly qSel = signal<string | null>(null);
  readonly toPrice = computed(() => this.quotes().filter(q => q.req_status === 'Open' && q.status === 'Invited').sort((a, z) => String(a.due_by).localeCompare(String(z.due_by))));
  qf: { amount: number | string; itemise: boolean; lines: { d: string; qty: number; price: number }[]; note: string; valid_until: string; start_by: string; takes: string; file: File | null } = { amount: '', itemise: false, lines: [], note: '', valid_until: '', start_by: '', takes: '', file: null };
  qv = { at: '', note: '' };
  fdt(d: string) { return new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  readonly orders = computed<any[]>(() => this.d()?.orders ?? []);
  readonly open = computed(() => this.orders().filter(p => p.status === 'Issued').sort((a, z) => (a.cx_status === 'New' ? 0 : 1) - (z.cx_status === 'New' ? 0 : 1) || String(a.needed_by ?? '9').localeCompare(String(z.needed_by ?? '9'))));
  readonly done = computed(() => this.orders().filter(p => p.status !== 'Issued'));
  readonly newJobs = computed(() => this.open().filter(p => p.cx_status === 'New'));
  readonly unread = computed(() => (this.d()?.notes ?? []).filter((n: any) => !n.read_at));
  readonly nextVisit = computed(() => this.open().map(p => p.cx_visit).filter((v: string) => v && v >= new Date().toISOString()).sort()[0] ?? null);
  readonly owed = computed(() => (this.d()?.invoices ?? []).filter((v: any) => ['Awaiting approval', 'Approved'].includes(v.status)).reduce((n: number, v: any) => n + +v.amount, 0));
  msg = ''; visit = { at: '', note: '' }; prog = { st: 'In progress', pct: 0, note: '' }; sign = { name: '', note: '' }; photoKind = 'after';
  inv: { no: string; date: string; amount: number | string; note: string; file: File | null } = { no: '', date: todayIso(), amount: '', note: '', file: null };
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
      const [d, q] = await Promise.all([this.api.cxPortal(), this.api.cxQuotes().catch(() => this.quotes())]); this.d.set(d); this.quotes.set(q); this.err.set('');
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
    this.sign = { name: '', note: '' }; this.inv = { no: '', date: todayIso(), amount: p ? this.net(p).toFixed(2) : '', note: '', file: null };
  }
  lines(p: any) { return p.lines?.length ? p.lines : [{ d: p.scope, qty: 1, price: +p.amount }]; }
  net(p: any) { return Math.round(this.lines(p).reduce((n: number, l: any) => n + +l.qty * +l.price, 0) * 100) / 100; }
  pctOver(p: any) { return Math.round((+this.inv.amount / this.net(p) - 1) * 100); }
  afterCount(p: any) { return (p.cx_photos ?? []).filter((f: any) => f.kind === 'after').length; }
  kindName(k: string) { return KINDS.find(x => x.v === k)?.t.split(' (')[0] ?? k; }
  maps(p: any) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${p.b_name}, ${p.b_addr}`); }
  nowLocal() { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 16); }
  invFor(p: any) { return (this.d()?.invoices ?? []).find((v: any) => v.po_id === p.id); }
  jobRef(id: string) { const p = this.orders().find(x => x.id === id); return p ? `${p.ref}, ${p.b_name}` : ''; }
  invState(v: any) { return v.status === 'Awaiting approval' ? 'With JFM for approval' : v.status === 'Approved' ? `Approved ${fd(v.decided_at)}, payment follows` : v.status === 'Paid' ? `Paid ${fd(v.paid_on)}` : v.status === 'Rejected' ? `Not approved: ${v.reason ?? ''}` : v.status; }
  invTone(v: any) { return v.status === 'Paid' ? 'ok' : v.status === 'Rejected' ? 'bad' : v.status === 'Approved' ? 'info' : 'warn'; }
  stepOf(p: any) {
    const v = this.invFor(p); if (v?.status === 'Paid') return 7; if (v?.status === 'Approved') return 6; if (p.status !== 'Issued') return 5;
    return ({ New: 0, Accepted: 1, Scheduled: 2, 'On site': 3, 'In progress': 3, 'Waiting for parts': 3, Completed: 4 } as any)[p.cx_status] ?? 0;
  }
  label(p: any) { return p.cx_status === 'New' ? 'New, please accept' : p.cx_status === 'Scheduled' ? 'Visit booked' : p.cx_status === 'Completed' ? 'Done, send invoice' : p.cx_status ?? p.status; }
  tone(p: any) { return p.cx_status === 'New' ? 'info' : p.cx_status === 'Declined' ? 'bad' : p.cx_status === 'Completed' ? 'ok' : p.cx_status === 'Waiting for parts' ? 'warn' : ''; }
  qLabel(q: any) { return q.req_status === 'Cancelled' && q.status !== 'Declined' ? 'Request cancelled' : q.status === 'Invited' ? (q.due_by < this.today ? 'Overdue' : 'To price') : q.status === 'Submitted' ? 'Sent, waiting' : q.status; }
  qTone(q: any) { return q.status === 'Accepted' ? 'success' : q.status === 'Submitted' ? 'info' : q.status === 'Invited' && q.req_status === 'Open' ? 'warning' : 'muted'; }
  qPick(q: any) {
    this.qSel.set(this.qSel() === q.id ? null : q.id);
    const lines = (q.lines ?? []).map((l: any) => ({ ...l }));
    this.qf = { amount: q.amount ?? '', itemise: lines.length > 0, lines, note: q.note ?? '', valid_until: q.valid_until ?? '', start_by: q.start_by ?? '', takes: q.duration ?? '', file: null }; this.qv = { at: '', note: '' };
  }
  qItemise() { this.qf.itemise = !this.qf.itemise; if (this.qf.itemise && !this.qf.lines.length) this.qf.lines = [{ d: '', qty: 1, price: +this.qf.amount || 0 }]; }
  qTotal() { return Math.round(this.qf.lines.reduce((n, l) => n + (+l.qty || 0) * (+l.price || 0), 0) * 100) / 100; }
  async qSend(q: any) {
    const amt = this.qf.itemise ? this.qTotal() : Math.round((+this.qf.amount || 0) * 100) / 100;
    if (!(amt > 0)) { this.ui.say('Enter your price.', true); return; }
    if (!await this.ui.sure(`Send your quote for ${q.title}?`, [['Job', `${q.title} (${q.ref})`], ['Where', q.b_name], ['Price', `${gbp(amt)} + VAT`], ['Valid until', this.qf.valid_until ? fd(this.qf.valid_until) : 'Not given'], ['Can start', this.qf.start_by ? fd(this.qf.start_by) : 'Not given'], ['Takes', this.qf.takes.trim() || 'Not given'], ['Then', 'JFM sees it straight away, next to the other quotes. You hear when they decide.']], 'Yes, send')) return;
    const f = this.qf;
    if (await this.act('Quote sent. JFM has been told.', () => this.api.cxQuoteSubmit(q.id, { amount: amt, lines: f.itemise ? f.lines.map(l => ({ d: l.d, qty: +l.qty, price: +l.price })) : [], note: f.note, valid_until: f.valid_until || null, start_by: f.start_by || null, takes: f.takes.trim() || null, file: f.file }))) this.qSel.set(null);
  }
  async qVisit(q: any) {
    const t = new Date(this.qv.at); if (!this.qv.at || isNaN(+t)) return;
    if (!await this.ui.sure('Propose this visit?', [['Job', `${q.title} (${q.ref})`], ['Where', q.b_name], ['When', this.fdt(t.toISOString())], ['Then', 'JFM confirms it or suggests another time. After the visit, send your price here.']], 'Yes, propose')) return;
    if (await this.act('Visit proposed. JFM has been told.', () => this.api.cxQuoteVisit(q.id, this.qv.at, this.qv.note))) this.qv = { at: '', note: '' };
  }
  async qDecline(q: any) {
    const why = await this.ui.ask('Cannot quote?', 'JFM is told, so they can ask someone else. Say why in a few words.', { placeholder: 'e.g. Fully booked until March' }, 'Tell JFM');
    if (!why) return;
    if (await this.act('JFM has been told.', () => this.api.cxQuoteDecline(q.id, why))) this.qSel.set(null);
  }
  private async act(msg: string, fn: () => Promise<unknown>) {
    this.busy.set(true);
    try { const r = await this.ui.run(fn, msg); if (r !== undefined) await this.load(); return r !== undefined; } finally { this.busy.set(false); }
  }
  async accept(p: any) {
    if (!await this.ui.sure(`Accept works order ${p.ref}?`, [['Job', p.scope], ['Where', p.b_name], ['Value', `${gbp(p.amount)} + VAT`], ['Needed by', p.needed_by ? fd(p.needed_by) : 'No date given'], ['Then', 'JFM is told. Book the visit next.']], 'Yes, accept')) return;
    if (await this.act('Job accepted. JFM has been told.', () => this.api.cxProgress(p.id, 'Accepted', 'Job accepted', 0))) this.mode.set('visit');
  }
  async decline(p: any) {
    const why = await this.ui.ask(`Decline works order ${p.ref}?`, 'Say why, so JFM can send it to someone else straight away.', { placeholder: 'e.g. No engineer free before the date needed' }, 'Decline the job');
    if (why == null) return; if (why.length < 3) { this.ui.say('Say why you cannot take this job.', true); return; }
    await this.act('Job declined. JFM has been told.', () => this.api.cxDecline(p.id, why));
  }
  async book(p: any) {
    if (!this.visit.at) { this.ui.say('Choose the date and time of the visit.', true); return; }
    if (!await this.ui.sure('Book this visit?', [['Job', `${p.ref}, ${p.b_name}`], ['When', ft(this.visit.at)], ['Note', this.visit.note || 'None'], ['Then', 'JFM is told and it goes on the building calendar.']], 'Yes, book it')) return;
    await this.act('Visit booked. JFM has been told.', () => this.api.cxBook(p.id, this.visit.at, this.visit.note));
  }
  async progress(p: any) {
    if (!await this.ui.sure('Post this update?', [['Job', p.ref], ['Status', this.prog.st], ['Done', `${+this.prog.pct || 0}%`], ['Note', this.prog.note || 'None']], 'Yes, post it')) return;
    if (await this.act('Update posted. JFM has been told.', () => this.api.cxProgress(p.id, this.prog.st, this.prog.note, +this.prog.pct || 0))) this.prog.note = '';
  }
  async addFiles(p: any, e: Event) {
    const input = e.target as HTMLInputElement, files = [...(input.files ?? [])]; if (!files.length) return;
    this.busy.set(true);
    try { for (const f of files) { if (f.size > 15e6) { this.ui.say(`${f.name} is over 15 MB.`, true); continue; } await this.api.cxAddFile(p.id, this.photoKind as any, f); } this.ui.say(`${files.length} file${files.length === 1 ? '' : 's'} added`); await this.load(); }
    catch (er: any) { this.ui.say(er?.message ?? 'The file could not be added.', true); } finally { this.busy.set(false); input.value = ''; }
  }
  async finish(p: any) {
    if (!this.afterCount(p)) { this.ui.say('Add at least one photo of the finished work first.', true); this.mode.set('photos'); this.photoKind = 'after'; return; }
    if (!await this.ui.sure(`Mark works order ${p.ref} done?`, [['Signed off by', this.sign.name || 'Not given'], ['Photos', `${(p.cx_photos ?? []).length}`], ['Then', 'JFM is told. Send your invoice next.']], 'Yes, job done')) return;
    await this.act('Job done. JFM has been told.', () => this.api.cxDone(p.id, this.sign.name, this.sign.note));
  }
  async invoice(p: any) {
    const f = this.inv.file, amt = Math.round(+this.inv.amount * 100) / 100;
    if (!this.inv.no.trim()) { this.ui.say('Enter your invoice number.', true); return; }
    if (!(amt > 0)) { this.ui.say('Enter the invoice amount.', true); return; }
    if (!f) { this.ui.say('Attach the invoice as a PDF.', true); return; }
    const over = amt > this.net(p) * 1.1;
    if (!await this.ui.sure('Send this invoice?', [['Invoice', this.inv.no.trim()], ['Job', `${p.ref}, ${p.b_name}`], ['Amount', `${gbp(amt)} + VAT`], ...(over ? [['Over the order', `${this.pctOver(p)}%: JFM is told`] as [string, string]] : []), ['File', f.name], ['Then', 'The order closes and the invoice goes to JFM for approval. You are told when it is approved and paid.']], 'Yes, send it')) return;
    const data = f.size <= 7e5 ? await new Promise<string | null>(r => { const x = new FileReader(); x.onload = () => r(x.result as string); x.onerror = () => r(null); x.readAsDataURL(f); }) : null;
    if (await this.act('Invoice sent. JFM has been told.', () => this.api.cxInvoice(p.id, { inv_no: this.inv.no.trim(), date: this.inv.date, amount: amt, note: this.inv.note, file_name: f.name, file: f, file_data: data } as any))) { this.sel.set(null); this.tab.set('invoices'); }
  }
  async openFile(f: any) {
    const url = await this.api.cxFile(f.path).catch(() => null);
    if (!url) { this.ui.say('That file was not kept in the demo.', true); return; }
    const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; if (url.startsWith('data:')) a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  }
  async pdf(p: any) {
    const c = this.d()!.c;
    await worksOrderPdf({ p, b: { name: p.b_name, site: { address: p.b_addr } } as any, c, issuedBy: { name: p.issued_by?.name ?? 'JFM', phone: p.issued_by?.phone ?? null, email: p.issued_by?.email ?? null } });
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
    if (!await this.ui.sure('Save insurance, certificates and documents?', [['Public liability', pl[0]], ['Certificates', String(this.certs.filter(c => c.name?.trim()).length)], ['New documents', String(this.newDocs.length)], ['Then', 'JFM is told what changed.']], 'Yes, save')) return;
    if (await this.act('Insurance and certificates updated. JFM has been told.', () => this.api.cxCompliance(this.ins, this.certs, this.newDocs))) { this.newDocs = []; await this.load(true); }
  }
  async saveWorkers() {
    if (!await this.ui.sure('Save your workers list?', [['Workers', String(this.workers.filter(w => w.name?.trim()).length)]], 'Yes, save')) return;
    await this.act('Workers updated', () => this.api.cxWorkers(this.workers, this.co));
  }
  async alertsOn() {
    const r = await enableAlerts();
    const extra = r.ok && !r.token ? await subscribeClosedAlerts(await this.api.pushPublicKey().catch(() => null), (a, b, c, d) => this.api.savePush(a, b, c, d)) : '';
    this.alertMsg.set(r.msg + extra); if (r.ok) await this.load();
  }
}
