import { concerns, serial } from '../../shared/fresh';
import { untracked } from '@angular/core';
import { isMine } from '../../shared/mine';
import { Component, computed, effect, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { live, LiveComponent } from '../../shared/live';
import { Decisions } from '../../shared/decisions';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IonContent, IonMenu, IonMenuToggle, IonRouterOutlet, IonSplitPane } from '@ionic/angular';
import { BellComponent } from '../../shared/bell.component';
import { DataApi } from '../../core/api';
import { StaffLink, Building, ComplianceItem, Email, Invoice, isStaff, isTop, KeyDate, Profile, ROLE_NAME , PurchaseOrder, Contract, Complaint } from '../../core/models';
import { VERSION } from '../../version';
import { Ui } from '../../shared/ui';
import { Session } from '../../core/session';
import { today } from '../../shared/format';
import { addDays } from '../../shared/dates';

/** Tables the side menu's red counts depend on; other changes do not recount. */
const Shell_COUNTED = new Set(['emails', 'tasks', 'compliance', 'invoices', 'purchase_orders', 'key_dates', 'complaints', 'contracts', 'contractors', 'profiles']);

@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterLinkActive, IonSplitPane, IonMenu, IonContent, IonMenuToggle, IonRouterOutlet, BellComponent, LiveComponent],
  template: `
  <ion-split-pane contentId="main" when="lg">
    <ion-menu contentId="main" class="jfm-menu">
      <ion-content>
        <aside>
          <p class="brand">JFM <span>Platform</span></p>
          <nav>
            <ion-menu-toggle [autoHide]="false">
              <a routerLink="/" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }">{{ session.staff() ? 'Portfolio' : 'Home' }}</a>
              @if (session.staff()) {
                <a routerLink="/inbox" routerLinkActive="on">Inbox @if (count().inbox) { <span class="badge">{{ count().inbox }}</span> }</a>
                <a routerLink="/my-tasks" routerLinkActive="on">My tasks @if (count().mine) { <span class="badge">{{ count().mine }}</span> }</a>
                <a routerLink="/notice-boards" routerLinkActive="on">Notice boards @if (count().cmp) { <span class="badge" title="New maintenance issues from residents">{{ count().cmp }}</span> }</a>
                <a routerLink="/approvals" routerLinkActive="on">Invoice approvals @if (count().appr) { <span class="badge" title="Invoices and orders waiting for you">{{ count().appr }}</span> }</a>
                <a routerLink="/insurance" routerLinkActive="on">Insurance renewals @if (count().ins) { <span class="badge" [class.warn]="!count().insBad" [title]="count().insBad ? 'Lapsed or no policy recorded' : 'Renewals due within 60 days'">{{ count().ins }}</span> }</a>
                @if (top()) {
                  <a routerLink="/clients" routerLinkActive="on">My clients @if (renewing()) { <span class="badge warn" title="Contracts renewing within 60 days">{{ renewing() }}</span> }</a>
                  <a routerLink="/team" routerLinkActive="on">Team @if (noLead()) { <span class="badge warn" title="Buildings with no lead">{{ noLead() }}</span> }</a>
                }
                <a routerLink="/activity" routerLinkActive="on">Sync activity</a>
                <a routerLink="/integrations" routerLinkActive="on">Integrations</a>
              }
            </ion-menu-toggle>
            @if (!session.staff()) {
              <p class="navhead">YOUR BUILDING</p>
              <ion-menu-toggle [autoHide]="false">@for (b of buildings(); track b.id) { <a class="bld" [routerLink]="['/buildings', b.id]" routerLinkActive="on">{{ b.name }} @if (count().b[b.id]) { <span class="badge">{{ count().b[b.id] }}</span> }</a> }</ion-menu-toggle>
            } @else {
              @if (mineB().length) {
                <p class="navhead">MY BUILDINGS</p>
                <ion-menu-toggle [autoHide]="false">@for (b of mineB(); track b.id) { <a class="bld" [routerLink]="['/buildings', b.id]" routerLinkActive="on">{{ b.name }} @if (count().b[b.id]) { <span class="badge">{{ count().b[b.id] }}</span> }</a> }</ion-menu-toggle>
              }
              <button class="navhead allb" (click)="toggleAll()" [attr.aria-expanded]="allOpen()">{{ mineB().length ? 'ALL BUILDINGS' : 'BUILDINGS' }} ({{ buildings().length }}) <span>{{ allOpen() ? '▾' : '▸' }}</span></button>
              @if (allOpen()) {
                @if (buildings().length > 8) { <input class="bfind" type="search" placeholder="Find a building" [value]="bq()" (input)="bq.set($any($event.target).value)" aria-label="Find a building" /> }
                <ion-menu-toggle [autoHide]="false">@for (b of allB(); track b.id) { <a class="bld" [routerLink]="['/buildings', b.id]" routerLinkActive="on">{{ b.name }} @if (count().b[b.id]) { <span class="badge">{{ count().b[b.id] }}</span> }</a> } @empty { <p class="nob">No building matches.</p> }</ion-menu-toggle>
              }
            }
            <p class="ver">Version {{ version.replace('V', '') }}</p>
          </nav>
          <div class="foot">
            @if (isAdmin() || from()) {
              <select class="viewas" aria-label="View as another account" (change)="viewAs($any($event.target).value)">
                <option value="">{{ from() ? 'Switch to another account' : 'View as another account' }}</option>
                @for (p of others(); track p.id) { <option [value]="p.id">{{ p.short_name }} · {{ p.title || roleName(p) }}</option> }
              </select>
            }
            <ion-menu-toggle [autoHide]="false"><a class="settingsbtn" routerLink="/settings" routerLinkActive="on"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>User settings</a></ion-menu-toggle>
          </div>
        </aside>
      </ion-content>
    </ion-menu>
    <div id="main" class="mainwrap">
      @if (switches().length) {
        <div class="switchbar" role="group" aria-label="Switch view">
          <span class="swl">View as</span>
          @if (from()) { <button class="sw" (click)="session.backToMe()">Me ({{ fromName() }})</button> } @else { <button class="sw on" aria-pressed="true">Me</button> }
          @for (x of switches(); track x.id) {
            <button class="sw" [class.on]="x.id === session.me()?.id" [attr.aria-pressed]="x.id === session.me()?.id" [disabled]="switching()" (click)="switchTo(x.id)">{{ x.label }}</button>
          }
        </div>
      }
      @if (from()) { <div class="bar viewing">Viewing as <b>{{ session.label() }}</b>, with their access. <button (click)="session.backToMe()">Back to {{ fromName() }}</button></div> }
      @if (offline()) { <div class="bar off">Offline. Changes will not save until you are back online.</div> }
      <ion-router-outlet />
    </div>
  </ion-split-pane>
  @if (session.staff()) { <app-bell /> }
  <app-live />`,
  styles: [`
    .switchbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 8px 76px 8px 16px; background: var(--charcoal); color: #fff; font-size: 13px; }
    .switchbar .swl { opacity: .7; margin-right: 4px; }
    .switchbar .sw { border: 1px solid rgba(255,255,255,.25); background: transparent; color: #fff; border-radius: 999px; padding: 5px 12px; font: inherit; cursor: pointer; min-height: 32px; }
    .switchbar .sw.on { background: var(--brand); border-color: transparent; color: var(--charcoal); font-weight: 600; cursor: default; }
    .switchbar .sw:disabled:not(.on) { opacity: .5; cursor: wait; }
    ion-split-pane { --side-width: 250px; --side-min-width: 250px; --side-max-width: 250px; --border: 0; }
    .jfm-menu { --background: var(--side); --width: 250px; } .jfm-menu ion-content { --background: var(--side); }
    aside { min-height: 100%; padding: 22px 14px 18px; display: flex; flex-direction: column; color: var(--side-ink); }
    .brand { font: 700 20px var(--display); color: #fff; margin: 0 0 14px 6px; } .brand span { color: var(--brand); }
    nav { display: flex; flex-direction: column; gap: 2px; flex: 1; } nav ion-menu-toggle { display: flex; flex-direction: column; gap: 2px; }
    nav a, .settingsbtn { display: flex; justify-content: space-between; align-items: center; gap: 8px; color: var(--side-ink); text-decoration: none; border-radius: 8px; padding: 10px 12px; font: 14px var(--body); cursor: pointer; position: relative; transition: background .2s; }
    nav a:hover, .settingsbtn:hover { background: var(--side-on); }
    nav a.on, .settingsbtn.on { background: var(--side-on); color: #fff; font-weight: 600; box-shadow: inset 3px 0 0 var(--brand); }
    .navhead { font-size: 11px; letter-spacing: .08em; opacity: .65; margin: 16px 0 4px 12px; }
    .allb { display: flex; justify-content: space-between; align-items: center; width: calc(100% - 12px); background: transparent; border: 0; color: var(--side-ink); font-family: var(--body); text-align: left; padding: 8px 8px 8px 0; cursor: pointer; border-radius: 6px; } .allb:hover { opacity: 1; }
    .bfind { margin: 2px 4px 6px; padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.06); color: #fff; font: 13px var(--body); }
    .nob { font-size: 12.5px; opacity: .6; margin: 4px 12px; }
    .badge { background: #c9414f; color: #fff; border-radius: 10px; font-size: 11px; font-weight: 700; padding: 1px 7px; } .badge.warn { background: #e2a23b; color: #2c2100; }
    .ver { font-size: 11px; opacity: .55; margin: 18px 0 0 12px; }
    .foot { border-top: 1px solid rgba(255,255,255,.1); padding-top: 12px; margin-top: 12px; }
    .settingsbtn { justify-content: flex-start; gap: 10px; } .settingsbtn svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; }
    .mainwrap { position: relative; display: flex; flex-direction: column; height: 100%; flex: 1 1 auto; width: 100%; min-width: 0; } .mainwrap ion-router-outlet { position: relative; flex: 1; }
    .bar { padding: 6px 16px; font-size: 13px; text-align: center; z-index: 5; } .bar.viewing { background: #3d4a22; color: #fff; } .bar.viewing button { margin-left: 10px; background: var(--brand); color: var(--charcoal); border: 0; border-radius: 14px; padding: 4px 12px; font-weight: 700; cursor: pointer; }
    .bar.off { background: #9b1c1c; color: #fff; }
    .viewas { margin: 0 0 8px; width: 100%; background: rgba(255,255,255,.08); color: var(--side-ink); border: 1px solid rgba(255,255,255,.15); border-radius: 8px; padding: 7px; font: 13px var(--body); } .viewas option { color: #222; }`],
})
export class ShellComponent implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  readonly api = inject(DataApi);
  readonly session = inject(Session);
  readonly buildings = signal<Building[]>([]);
  /** V19.7: everyone working sees every building. Their own come first; the rest are under All buildings. */
  readonly links = signal<StaffLink[]>([]);
  readonly mineB = computed(() => this.buildings().filter(b => isMine(b, this.session.me(), this.links())));
  readonly bq = signal('');
  private allPref = signal<boolean | null>((() => { try { const v = localStorage.getItem('jfm_all_b'); return v == null ? null : v === '1'; } catch { return null; } })());
  readonly allOpen = computed(() => this.allPref() ?? !this.mineB().length);
  readonly allB = computed(() => { const q = this.bq().trim().toLowerCase(), M = new Set(this.mineB().map(b => b.id)); return this.buildings().filter(b => !M.has(b.id) && (!q || b.name.toLowerCase().includes(q))); });
  toggleAll() { this.allPref.set(!this.allOpen()); try { localStorage.setItem('jfm_all_b', this.allOpen() ? '1' : '0'); } catch { /* fine */ } }
  readonly top = computed(() => isTop(this.session.me()) && this.session.me()?.role !== 'kcm' && this.session.me()?.role !== 'staff');
  readonly renewing = signal(0);
  private ui = inject(Ui);
  readonly version = VERSION; readonly roleName = (p: Profile) => ROLE_NAME[p.role];
  readonly people = signal<Profile[]>([]);
  readonly from = signal(this.api.viewingFrom());
  readonly isAdmin = computed(() => this.session.me()?.role === 'admin');
  readonly others = computed(() => this.people().filter(p => p.role !== 'admin' && p.id !== this.session.me()?.id && p.active !== false).sort((a, z) => (isStaff(z) ? 1 : 0) - (isStaff(a) ? 1 : 0) || a.short_name.localeCompare(z.short_name)));
  readonly fromName = computed(() => this.people().find(p => p.id === this.from())?.short_name ?? 'me');
  readonly offline = signal(!navigator.onLine);
  async viewAs(id: string) { if (!id) return; try { await this.session.viewAs(id); } catch (e: any) { this.ui.say(e.message, true); } }
  /** The quick switch at the top for master admins: CEO, Kadri, an account manager and a tenant.
   * Kept for the browser tab, so it still shows while you look through someone else's eyes. */
  readonly switching = signal(false);
  readonly switches = computed<{ id: string; label: string }[]>(() => {
    if (!this.isAdmin() && !this.from()) return [];
    const ps = this.people(), pick = (f: (p: Profile) => boolean) => ps.find(p => p.active !== false && f(p));
    const l = [['CEO', pick(p => p.role === 'ceo')], ['Kadri', pick(p => p.short_name === 'Kadri') ?? pick(p => p.role === 'kcm')],
      ['Account manager', pick(p => /account manager/i.test(p.title ?? '')) ?? pick(p => p.role === 'staff')], ['Tenant', pick(p => p.role === 'tenant')]] as [string, Profile | undefined][];
    const found = l.filter(x => x[1]).map(([label, p]) => ({ id: p!.id, label }));
    if (this.isAdmin() && !this.from() && found.length) { try { sessionStorage.setItem('jfm_switch', JSON.stringify(found)); } catch { /* fine */ } return found; }
    try { return JSON.parse(sessionStorage.getItem('jfm_switch') || '[]'); } catch { return []; }
  });
  async switchTo(id: string) {
    if (id === this.session.me()?.id || this.switching()) return;
    this.switching.set(true); try { await this.session.viewAs(id); } catch (e: any) { this.ui.say(e.message, true); this.switching.set(false); }
  }
  readonly noLead = computed(() => this.buildings().filter(b => !b.lead_id).length);
  private off?: () => void;
  /** V19.3: when a new version is pushed, offer to reload instead of keeping the old one until a second reload. */
  private sw = inject(SwUpdate, { optional: true });
  private watchUpdates() {
    const sw = this.sw; if (!sw?.isEnabled) return;
    sw.versionUpdates.subscribe(async e => {
      if (e.type !== 'VERSION_READY') return;
      // Just opened: take the newest version straight away, before anyone has typed anything.
      if (performance.now() < 20_000) { await sw.activateUpdate().catch(() => 0); location.reload(); return; }
      if (await this.ui.sure('A new version of JFM is ready', [['What', 'New features and fixes have just gone live.'], ['Then', 'JFM reloads in a second. Anything you have saved stays.']], 'Reload now')) { await sw.activateUpdate().catch(() => 0); location.reload(); }
    });
    const check = () => sw.checkForUpdate().catch(() => false);
    check(); setInterval(check, 5 * 60e3); addEventListener('focus', check);
  }
  async ngOnInit() {
    this.watchUpdates();
    if (this.session.staff()) { this.api.setupCheck().catch(() => 0); this.api.inspectionCheck().catch(() => 0); this.api.cxChecks().catch(() => 0); } // V15.2 CEO set up reminders; V15.3 monthly inspection work
    addEventListener('online', () => this.offline.set(false)); addEventListener('offline', () => this.offline.set(true));
    if (this.isAdmin() || this.from()) this.people.set(await this.api.people());
    await this.load(); this.inited = true;
    addEventListener('focus', () => { if (!this.buildings().length || (this.session.staff() && !this.links().length)) this.load(); });
    this.off = this.api.onChange(t => { if (t === 'buildings' || t === 'building_staff' || t === 'clients' || t === 'all') this.load(); else if (Shell_COUNTED.has(t)) this.recount(); }); }
  /** The database confirms each of your own money and works changes back to you, live, with its time. */
  private offMine?: () => void;
  private mine = effect(() => { const id = this.session.me()?.id; this.offMine?.(); this.offMine = undefined; live.reset(); if (id) this.offMine = this.api.onMyActivity(a => live.confirm(a)); });
  ngOnDestroy() { this.off?.(); this.offMine?.(); }
  /** Red counts as on V13: unread emails, my tasks due, and what needs attention in each building. */
  readonly count = signal<{ inbox: number; mine: number; appr: number; ins: number; insBad: number; cmp: number; cx: number; b: Record<string, number> }>({ inbox: 0, mine: 0, appr: 0, ins: 0, insBad: 0, cmp: 0, cx: 0, b: {} });
  private dec = inject(Decisions);
  private countTimer: any;
  private recount() { clearTimeout(this.countTimer); this.countTimer = setTimeout(() => this.doCount(), 1200); }
  private async doCount() {
    if (!this.session.staff()) return;
    const B = this.buildings(), t = today(), soon = addDays(t, 14);
    try {
      const [mineE, bE, tasks, comp, inv, keys] = await Promise.all([this.api.emails(null), Promise.all(B.map(b => this.api.emails(b.id))), this.api.tasks({}),
        Promise.all(B.map(b => this.api.list<ComplianceItem>('compliance', b.id))), Promise.all(B.map(b => this.api.list<Invoice>('invoices', b.id))), Promise.all(B.map(b => this.api.list<KeyDate>('key_dates', b.id)))]);
      const [pos, cts] = await Promise.all([Promise.all(B.map(b => this.api.list<PurchaseOrder>('purchase_orders', b.id).catch(() => []))), Promise.all(B.map(b => this.api.list<Contract>('contracts', b.id).catch(() => [])))]);
      const appr = inv.flat().filter(v => v.status === 'Awaiting approval' && this.dec.canDecideInvoice(v)).length + pos.flat().filter(p => p.status === 'Awaiting approval' && this.dec.canDecideOrder(p)).length;
      const cmp = (await Promise.all(B.map(b => this.api.list<Complaint>('complaints', b.id).catch(() => [])))).flat().filter(c => c.status === 'Received').length;
      const insBad = B.filter((bl, i) => { const c = cts[i].find(x => x.service === 'Buildings insurance policy' && !x.ended_on); return !c || (c.end_date ?? '') < t; }).length;
      const ins = B.filter((bl, i) => { const c = cts[i].find(x => x.service === 'Buildings insurance policy' && !x.ended_on); return !c || (c.end_date ?? '') <= addDays(t, 60); }).length;
      const cx = (await this.api.contractors().catch(() => [])).filter(c => !c.insurance_expiry || c.insurance_expiry <= addDays(t, 30)).length;
      const me = this.session.me()?.id, unread = (L: Email[]) => L.filter(e => e.dir === 'in' && !e.read_at).length;
      const mine = tasks.filter(x => x.stage < 4 && ((!x.building_id && x.due && x.due <= t) || (x.assign?.status === 'Sent' && x.assign.to === me))).length;
      const b: Record<string, number> = {};
      B.forEach((bl, i) => {
        b[bl.id] = tasks.filter(x => x.building_id === bl.id && x.stage < 4 && ((x.due && x.due < t) || x.priority === 'Critical')).length
          + comp[i].filter(c => !c.due || c.due < t).length + inv[i].filter(v => v.status === 'Awaiting approval').length + keys[i].filter(k => k.kind === 'Key date' && k.date <= soon).length;
      });
      this.count.set({ inbox: unread(mineE) + bE.reduce((s2, L) => s2 + unread(L), 0), mine, appr, ins, insBad, cmp, cx, b });
    } catch { /* counts are a nicety */ }
  }
  /** V20.4: the menu follows your account. If it was drawn before your account had fully loaded, or the first answer came
      back empty, it loads again by itself instead of waiting for a refresh. */
  private inited = false; private lastMe = '';
  private followMe = effect(() => { const k = `${this.session.me()?.id ?? ''}|${this.session.staff()}`; untracked(() => { if (this.inited && k !== this.lastMe) this.load(); }); });
  private tries = 0; private seq = 0;
  private async load() {
    this.lastMe = `${this.session.me()?.id ?? ''}|${this.session.staff()}`; const n = ++this.seq;
    const B = await this.api.buildings().catch(() => [] as Building[]);
    if (n !== this.seq) return;
    this.buildings.set(B); this.recount();
    if (!B.length && this.session.me() && this.tries < 4) { const t = ++this.tries; setTimeout(() => this.load(), 700 * t * t); } else if (B.length) this.tries = 0;
    if (this.session.staff() && this.people().length === 0 && (this.isAdmin() || this.from())) this.people.set(await this.api.people().catch(() => []));
    if (this.session.staff()) this.links.set(await this.api.staffLinks().catch(() => []));
    if (this.top()) { const soon = addDays(today(), 60); this.renewing.set((await this.api.clients().catch(() => [])).filter(c => c.renewal && c.renewal <= soon).length); }
  }
}
