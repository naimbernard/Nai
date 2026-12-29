import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonButton, IonButtons, IonContent, IonHeader, IonInput, IonMenuButton, IonTextarea, IonTitle, IonToolbar } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { SetupStatus } from '../../core/models';
import { Session } from '../../core/session';
import { CO, Company, setCompany } from '../../shared/company';
import { serial } from '../../shared/fresh';
import { Book, downloadBook, readBook } from '../../shared/setup-book';
import { BUILDING_STEPS, COMPANY_STEPS, left, ready, Step, stepUrl } from '../../shared/setup-steps';
import { spotlight } from '../../shared/spot';
import { Ui } from '../../shared/ui';

const gbp = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
/** V23: the one way any company is set up. Ticks come from the data, so nobody marks anything as done by hand. */
@Component({
  selector: 'app-setup',
  imports: [FormsModule, IonHeader, IonToolbar, IonButtons, IonMenuButton, IonTitle, IonContent, IonButton, IonInput, IonTextarea],
  template: `
  <ion-header class="phone"><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><ion-title>Company set up</ion-title></ion-toolbar></ion-header>
  <ion-content><div class="page">
    <h1>Company set up</h1>
    @if (st(); as S) {
      <p class="muted">{{ coLeft().length || bReady() < S.buildings.length ? 'Work down the list. Each step ticks itself once it is really done.' : 'Everything is set up.' }}</p>
      <div class="tiles"><div class="tile"><span>Company steps</span><b>{{ CS.length - coLeft().length }} of {{ CS.length }}</b></div><div class="tile"><span>Buildings ready</span><b>{{ bReady() }} of {{ S.buildings.length }}</b></div></div>

      <div class="card-pad"><h2>1. The company</h2>
        @for (s of CS; track s.k; let i = $index) {
          <div class="st"><span class="tk" [class.ok]="S.company[s.k]">{{ S.company[s.k] ? '✓' : i + 1 }}</span><div class="gr"><b>{{ s.n }}</b><div class="wy">{{ s.why }}</div></div><ion-button size="small" [fill]="S.company[s.k] ? 'clear' : 'outline'" (click)="open(s)" [attr.aria-label]="s.n">{{ S.company[s.k] ? (s.k === 'buildings' ? 'Add more' : 'Change') : s.btn }}</ion-button></div>
          @if (s.k === 'details' && form()) {
            <div class="box"><div class="fg">
              <ion-input fill="outline" label="Short name, used in messages" labelPlacement="stacked" [(ngModel)]="f.short" maxlength="20" /><ion-input fill="outline" label="Trading name, on letterheads" labelPlacement="stacked" [(ngModel)]="f.trading" maxlength="80" />
              <ion-input fill="outline" label="Legal name" labelPlacement="stacked" [(ngModel)]="f.legal" maxlength="100" /><ion-input fill="outline" label="Company number" labelPlacement="stacked" [(ngModel)]="f.number" maxlength="12" />
              <ion-input fill="outline" label="Phone" labelPlacement="stacked" [(ngModel)]="f.tel" maxlength="30" /><ion-input fill="outline" label="Email" labelPlacement="stacked" type="email" [(ngModel)]="f.email" maxlength="100" />
              <ion-input fill="outline" label="Email for supplier invoices" labelPlacement="stacked" type="email" [(ngModel)]="f.invoices" maxlength="100" /><ion-input fill="outline" label="Website" labelPlacement="stacked" [(ngModel)]="f.web" maxlength="100" />
              <ion-input fill="outline" label="Payment references start with" labelPlacement="stacked" [ngModel]="f.ref" (ngModelChange)="f.ref = ($event ?? '').toUpperCase()" maxlength="6" /><ion-input fill="outline" label="CEO approves above (£)" labelPlacement="stacked" type="number" min="0" [(ngModel)]="f.limit" />
            </div><ion-textarea class="ta" fill="outline" label="Office address, one line each" labelPlacement="stacked" [(ngModel)]="f.address" [autoGrow]="true" maxlength="300" />
            <p class="small muted">Leaseholders will quote, for example, <b>{{ f.ref || '...' }} OAK 12</b> when they pay. It cannot change once payments have come in.</p>
            <div class="actions"><ion-button (click)="save()" [disabled]="busy()">Save details</ion-button><ion-button fill="clear" (click)="form.set(false)">Cancel</ion-button></div></div>
          }
          @if (s.k === 'logo' && logo()) { <div class="box"><p class="small">A PNG or JPG on a white background, under 300 KB.</p>@if (co.logo) { <img class="lg" [src]="co.logo" alt="Current logo" /> }<input type="file" accept="image/png,image/jpeg" (change)="pickLogo($event)" aria-label="Choose a logo" /></div> }
          @if (s.k === 'buildings' && bookOpen()) {
            <div class="box"><p class="small"><b>1.</b> Download the workbook and fill it in. <b>2.</b> Upload it. <b>3.</b> Check what will be added, then say yes.</p>
              <div class="actions"><ion-button fill="outline" (click)="blank()" [disabled]="busy()">Download the workbook</ion-button><ion-button (click)="fi.click()" [disabled]="busy()">Upload it</ion-button><input #fi type="file" accept=".xlsx" hidden (change)="read($event)" /></div>
              @if (book(); as B) {
                @if (B.problems.length) { <div class="bad"><b>{{ B.problems.length }} thing{{ B.problems.length === 1 ? '' : 's' }} to fix in the workbook. Nothing has been saved.</b><ul>@for (p of B.problems.slice(0, 25); track $index) { <li>{{ p }}</li> }</ul>@if (B.problems.length > 25) { and {{ B.problems.length - 25 }} more }</div> }
                @else { <div class="okb"><b>Ready to add</b><table><tr><td>New buildings</td><td>{{ newB().length }}</td></tr><tr><td>Rows for buildings already here</td><td>{{ B.buildings.length - newB().length }} (only blanks are filled in)</td></tr><tr><td>Flats in the workbook</td><td>{{ B.flats.length }}</td></tr><tr><td>Owed by leaseholders</td><td>{{ gbp(B.owed) }}</td></tr><tr><td>In credit</td><td>{{ gbp(-B.credit) }}</td></tr><tr><td>In the bank</td><td>{{ gbp(B.bank) }}</td></tr></table>
                  <p class="small">Check the last three against your old system before you go on. Opening balances go into the ledger and cannot be typed over later.</p><ion-button (click)="add()" [disabled]="busy()">Add them</ion-button></div> }
              }</div>
          }
        }
      </div>

      <div class="card-pad"><h2>2. Each building</h2>
        <p class="small muted">The same ten steps for every building. Tap one that is missing to go straight to it.</p>
        @for (b of blds(); track b.id) {
          <div class="bl"><div class="bh"><b>{{ b.name }}</b><span [class]="b.left.length ? 'pill warning' : 'pill success'">{{ b.left.length ? (BS.length - b.left.length) + ' of ' + BS.length : 'Ready' }}</span></div>
            <div class="pb" role="progressbar" [attr.aria-valuenow]="BS.length - b.left.length" aria-valuemin="0" [attr.aria-valuemax]="BS.length" [attr.aria-label]="b.name + ' set up'"><i [style.width.%]="(BS.length - b.left.length) / BS.length * 100"></i></div>
            @if (b.left.length) { <div class="chips">@for (s of b.left; track s.k) { <button type="button" class="chip" (click)="go(url(s, b.id))" [title]="s.why + ' Who: ' + s.who">{{ s.n }}</button> }</div> }
            @if (b.flats && b.emails < b.flats) { <p class="small muted">{{ b.flats - b.emails }} of {{ b.flats }} flats have no leaseholder email. They get everything by post.</p> }</div>
        } @empty { <p class="muted">No buildings yet. Add them in step 4 above.</p> }
      </div>
    } @else { <p class="muted">Loading…</p> }
  </div></ion-content>`,
  styles: [`.phone { display: none; } @media (max-width: 991px) { .phone { display: block; } h1 { display: none; } } ion-button { white-space: nowrap; flex: none; } .page { max-width: 900px; margin: 0 auto; padding: 22px 18px 80px; } h1 { font: 700 26px var(--display); margin: 0 0 4px; } h2 { margin-top: 0; }
    .wy { font-size: 13px; color: var(--muted); } .st { display: flex; gap: 12px; align-items: center; padding: 11px 0; border-top: 1px solid var(--line); } .gr { flex: 1; min-width: 0; } .tk { width: 28px; height: 28px; flex: none; border-radius: 50%; display: grid; place-items: center; font: 700 13px var(--body); border: 1.5px solid var(--line); } .tk.ok { background: var(--brand); border-color: transparent; color: var(--charcoal, #3a3e42); }
    .box { border: 1px solid var(--line); border-radius: 12px; padding: 16px 14px; margin: 4px 0 14px; } .fg { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 16px 12px; } .ta { margin-top: 16px; } .lg { max-width: 200px; max-height: 80px; display: block; margin: 8px 0; background: #fff; padding: 6px; border-radius: 6px; }
    .bad { background: var(--warn-bg); color: var(--ink); border-radius: 10px; padding: 12px; margin-top: 12px; font-size: 13px; } .bad ul { margin: 6px 0 0; padding-left: 18px; } .okb { border: 1px solid var(--brand); border-radius: 10px; padding: 12px; margin-top: 12px; } .okb td { padding: 4px 14px 4px 0; font-size: 14px; }
    .bl { padding: 12px 0; border-top: 1px solid var(--line); } .bh { display: flex; justify-content: space-between; align-items: center; } .pb { height: 6px; border-radius: 3px; background: var(--line); margin: 8px 0; overflow: hidden; } .pb i { display: block; height: 100%; background: var(--brand); }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; } .chip { border: 1px solid var(--line); background: transparent; color: inherit; border-radius: 999px; padding: 6px 12px; min-height: 40px; font: 600 13px var(--body); cursor: pointer; }`],
})
export class SetupPage implements OnInit, OnDestroy {
  private readonly _serial = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui); private router = inject(Router); readonly session = inject(Session);
  readonly CS = COMPANY_STEPS; readonly BS = BUILDING_STEPS; readonly co = CO; readonly gbp = gbp; readonly url = stepUrl;
  readonly st = signal<SetupStatus | null>(null); readonly busy = signal(false); readonly form = signal(false); readonly logo = signal(false); readonly bookOpen = signal(false); readonly book = signal<Book | null>(null);
  f: Company = { ...CO };
  readonly coLeft = computed(() => left(COMPANY_STEPS, this.st()?.company ?? {})); readonly bReady = computed(() => this.st() ? ready(this.st()!) : 0);
  readonly blds = computed(() => (this.st()?.buildings ?? []).map(b => ({ ...b, left: left(BUILDING_STEPS, b.steps) })).sort((a, z) => z.left.length - a.left.length || a.name.localeCompare(z.name)));
  readonly newB = computed(() => { const have = new Set((this.st()?.buildings ?? []).map(b => b.name.toLowerCase())); return (this.book()?.buildings ?? []).filter(b => !have.has(String(b['name']).trim().toLowerCase())); });
  private off = this.api.onChange(t => { if (['buildings', 'units', 'budget_lines', 'building_forms', 'compliance', 'bank_accounts', 'apportionments', 'profiles', 'all'].includes(t)) this.load(); });
  ngOnInit() { this.load(); } ngOnDestroy() { this.off(); }
  async load() { this.st.set(await this.api.setupStatus().catch(() => null)); }
  async go(u: string) { await this.router.navigateByUrl(u); spotlight(new URL(u, location.origin).searchParams.get('spot')); }
  private ceo() { const ok = ['ceo', 'admin'].includes(this.session.me()?.role ?? ''); if (!ok) this.ui.say('Only the CEO or a master admin can do this step.', true); return ok; }
  open(s: Step) { if (s.link) { this.go(s.link); return; } if (!this.ceo()) return; if (s.k === 'details') { this.f = { ...CO }; this.form.set(!this.form()); } if (s.k === 'logo') this.logo.set(!this.logo()); if (s.k === 'buildings') this.bookOpen.set(!this.bookOpen()); }
  private async store(d: Partial<Company>, say: string) { this.busy.set(true); const ok = await this.ui.run(() => this.api.companySave(d).then(() => true), say); if (ok) { const i = await this.api.companyInfo().catch(() => null); setCompany(i); try { localStorage.setItem('jfm_company', JSON.stringify(i)); } catch { /* fine */ } await this.load(); } this.busy.set(false); return ok; }
  async save() {
    const f = this.f, d = { short: f.short?.trim(), trading: f.trading?.trim(), legal: f.legal?.trim(), number: f.number?.trim() ?? '', address: (f.address ?? '').trim(), tel: f.tel?.trim() ?? '', email: f.email?.trim(), web: f.web?.trim() ?? '', invoices: f.invoices?.trim() ?? '', ref: f.ref?.trim(), limit: +f.limit };
    if (!d.short || !d.trading || !d.legal || !d.address || !d.email || !d.tel) { this.ui.say('Fill in the names, address, phone and email.', true); return; } if (!/^[A-Z0-9]{2,6}$/.test(d.ref)) { this.ui.say('The payment reference must start with 2 to 6 letters or numbers.', true); return; }
    if (!await this.ui.sure('Save the company details?', [['Legal name', d.legal], ['Address', d.address.replace(/\n+/g, ', ')], ['Payment references', `${d.ref} OAK 12`], ['CEO approves above', gbp(d.limit)], ['Then', 'New letters, orders, demands and messages use these from now on. Ones already sent stay as they were.']], 'Yes, save them')) return;
    if (await this.store(d, 'Company details saved')) this.form.set(false);
  }
  pickLogo(e: Event) { const i = e.target as HTMLInputElement, file = i.files?.[0]; i.value = ''; if (!file) return; if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > 300 * 1024) { this.ui.say('Use a PNG or JPG under 300 KB.', true); return; } const r = new FileReader(); r.onload = async () => { if (await this.store({ logo: String(r.result) }, 'Logo saved')) this.logo.set(false); }; r.readAsDataURL(file); }
  async blank() { this.busy.set(true); try { await downloadBook(null); } catch { this.ui.say('The workbook could not be made. Try again.', true); } this.busy.set(false); }
  async read(e: Event) { const i = e.target as HTMLInputElement, file = i.files?.[0]; i.value = ''; if (!file) return; this.busy.set(true); this.book.set(null); const B = await this.ui.run(() => readBook(file, (this.st()?.buildings ?? []).map(b => b.name))); if (B) this.book.set(B); this.busy.set(false); }
  async add() {
    const B = this.book()!; if (!await this.ui.sure('Add these buildings and flats?', [['New buildings', this.newB().map(b => b['name']).join(', ') || 'None'], ['Flats', String(B.flats.length)], ['Owed by leaseholders', gbp(B.owed)], ['In the bank', gbp(B.bank)], ['Then', 'Each building shows what is still missing.']], 'Yes, add them')) return;
    this.busy.set(true); const r = await this.ui.run(() => this.api.setupImport({ buildings: B.buildings, flats: B.flats })); this.busy.set(false); if (r) { this.ui.say(`${r.buildings} building${r.buildings === 1 ? '' : 's'} and ${r.flats} flat${r.flats === 1 ? '' : 's'} added`); this.book.set(null); this.bookOpen.set(false); await this.load(); }
  }
}
