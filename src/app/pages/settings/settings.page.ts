import { TopComponent } from '../../shared/top.component';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonButtons, IonContent, IonHeader, IonInput, IonMenuButton, IonSegment, IonSegmentButton, IonLabel, IonSelect, IonSelectOption, IonTitle, IonToggle, IonToolbar } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { DemandSettings, isStaff, Prefs, Profile } from '../../core/models';
import { Session } from '../../core/session';
import { applyPrefs } from '../../shared/prefs';
import { enableAlerts, isNative, subscribeClosedAlerts, unsubscribeClosedAlerts } from '../../shared/native';
import { Ui } from '../../shared/ui';
import { chime, confirmFx } from '../../shared/feel';
import { outlookConnected, outlookReady, outlookSignIn, outlookSignOut } from '../../shared/outlook';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';

/** Settings: look and feel, away and cover, phone number. Saved to your profile so they follow you to any device. */
@Component({
  selector: 'app-settings',
  imports: [TopComponent, RouterLink, FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton, IonContent, IonSegment, IonSegmentButton, IonLabel, IonToggle, IonButton, IonInput, IonSelect, IonSelectOption],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="User settings" sub="These settings apply to you only." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      <div class="card-pad setpanel">
        @if (!sec()) {
          <h2>{{ me()?.full_name }}</h2>
          <p class="muted small">{{ me()?.title }}. Look and feel follow you to any device you sign in on.</p>
          <div class="setlist">
            @for (x of sections(); track x.key) {
              <button class="setitem" (click)="sec.set(x.key)"><span class="seticon" [style.--ic]="x.color" [innerHTML]="icon(x.icon)"></span><span class="setitxt"><b>{{ x.title }}</b><span class="muted">{{ x.sum }}</span></span><span class="chev" aria-hidden="true">›</span></button>
            }
          </div>
        } @else {
          <button class="back" (click)="sec.set(null)"><span aria-hidden="true">‹</span> Back to User settings</button>
          <h3 class="sethead"><span class="seticon" [style.--ic]="cur()!.color" [innerHTML]="icon(cur()!.icon)"></span>{{ cur()!.title }}</h3>
          @switch (sec()) {
            @case ('app') {
              <p class="setgroup">PHONE APP</p>
              <p class="small">@if (native) { You are using the JFM app. } @else if (installed) { JFM is installed on this device. } @else { Install JFM like an app: on iPhone, tap Share then Add to Home Screen. On Android or a computer, use Install app in the browser menu. }</p>
              @if (canInstall()) { <ion-button size="small" (click)="install()">Install now</ion-button> }
              @if (me()?.role === 'admin') {
                <p class="setgroup">ALERTS WHEN JFM IS CLOSED</p>
                <p class="small">Master admins switch this on once for everyone. It needs the send-push function on Supabase.</p>
                <ion-button size="small" fill="outline" (click)="setupPush()">Set up alerts when JFM is closed</ion-button>
              }
              <p class="setgroup">ALERTS</p>
              <div class="setrow"><span class="grow"><b>Phone alerts</b><span class="muted">Work sent to you, approvals, mentions, reminders and notices, while JFM is open or in the background.</span></span>
                <button class="switch" role="switch" [attr.aria-checked]="!!p().phoneAlerts" (click)="alerts(!p().phoneAlerts)" aria-label="Phone alerts"></button></div>
              @if (alertMsg()) { <p class="muted small">{{ alertMsg() }}</p> }
            }
            @case ('away') {
              <p class="muted small">While you are away, colleagues cannot send you work and see who covers for you.</p>
              <div class="setrow"><span class="grow"><b>I am away</b><span class="muted">{{ me()?.away ? 'Marked away' : 'Not set' }}</span></span><button class="switch" role="switch" [attr.aria-checked]="!!me()?.away" (click)="away(!me()?.away)" aria-label="I am away"></button></div>
              <label class="lbl">Who covers for me
                <select [value]="me()?.cover_id ?? ''" (change)="cover($any($event.target).value)"><option value="">Nobody chosen</option>@for (c of colleagues(); track c.id) { <option [value]="c.id">{{ c.short_name }} ({{ c.title }})</option> }</select></label>
            }
            @case ('outlook') {
              <p class="muted small">Connect your Microsoft 365 or Outlook account to see your real emails on Inbox and turn them into tasks. The platform can only read your inbox. It cannot send, change or delete anything.</p>
              @if (!olReady) { <p class="warn">Outlook needs the Microsoft app ID in the settings file.</p> }
              @else if (olOn()) { <p><span class="pill success">Connected · read only</span></p><div class="actions"><ion-button size="small" routerLink="/inbox">Open Inbox</ion-button><ion-button size="small" fill="clear" color="danger" (click)="olOff()">Disconnect</ion-button></div> }
              @else { <ion-button (click)="olConnect()">Connect Outlook</ion-button> }
            }
            @case ('notifications') {
              <p class="setgroup">IN APP</p>
              <div class="setrow"><span class="grow"><b>Pop-ups</b><span class="muted">Show a quick tick when an email is sent or a task is created or completed.</span></span><button class="switch" role="switch" [attr.aria-checked]="p().fx !== false" (click)="fx(p().fx === false)" aria-label="Pop-ups"></button></div>
            }
            @case ('sound') {
              <p class="setgroup">FEEDBACK</p>
              <div class="setrow"><span class="grow"><b>Sound</b><span class="muted">Play a soft chime when an action is confirmed, new work arrives or a reminder is due.</span></span><button class="switch" role="switch" [attr.aria-checked]="!!p().sound" (click)="sound(!p().sound)" aria-label="Sound"></button></div>
              <div class="setrow"><span class="grow"><b>Vibration</b><span class="muted">{{ canVibrate ? 'Vibrate when an action is confirmed, and tick between options as you slide.' : 'Not supported by this browser.' }}</span></span><button class="switch" role="switch" [disabled]="!canVibrate" [attr.aria-checked]="p().haptics === 'on'" (click)="vibe(p().haptics !== 'on')" aria-label="Vibration"></button></div>
            }
            @case ('appearance') {
              <p class="setgroup">THEME</p>
              <div class="setrow"><span class="grow"><b>Appearance</b><span class="muted">Match this device, or always light or dark.</span></span>
                <div class="tseg" role="radiogroup" aria-label="Appearance">@for (o of themes; track o[0]) { <button role="radio" [attr.aria-checked]="(p().theme ?? 'system') === o[0]" [class.on]="(p().theme ?? 'system') === o[0]" (click)="set({ theme: $any(o[0]) })">{{ o[1] }}</button> }</div></div>
            }
            @case ('accessibility') {
              <p class="setgroup">MOTION</p>
              <div class="setrow"><span class="grow"><b>Reduce motion</b><span class="muted">Turns off sliding, glowing and pop animations across the platform. Pop-ups still show, without moving.</span></span><button class="switch" role="switch" [attr.aria-checked]="!!p().reduceMotion" (click)="set({ reduceMotion: !p().reduceMotion })" aria-label="Reduce motion"></button></div>
              <div class="setrow"><span class="grow"><b>Check your work</b><span class="muted">A confirm step before every important change. Always on.</span></span><button class="switch" role="switch" aria-checked="true" disabled aria-label="Check your work"></button></div>
            }
            @case ('demands') {
              <p class="small">Every residential service charge demand must go with the <b>Summary of tenants' rights and obligations</b> (Service Charges (Summary of Rights and Obligations, and Transitional Provision) (England) Regulations 2007). Paste the exact wording your demands use now, from legislation.gov.uk or your current Blockman demand. It prints on its own page in at least 10 point type.</p>
              @if (canSummary()) {
                <label class="lbl">Summary of tenants' rights and obligations<textarea rows="14" [(ngModel)]="summary" maxlength="20000" style="font: inherit; font-size: 13px; padding: 10px; border: 1px solid var(--line); border-radius: 8px;"></textarea></label>
                <ion-button size="small" (click)="saveSummary()">Save summary</ion-button>
              } @else { <p class="small muted">Only the CEO, a senior manager or a master admin can change it.</p> @if (dset()?.summary) { <pre style="white-space: pre-wrap; font: 12px var(--body);">{{ dset()!.summary }}</pre> } }
              @if (dset()?.at) { <p class="small muted">Last changed{{ dset()?.by ? ' by ' + dset()!.by : '' }} on {{ dset()!.at!.slice(0, 10) }}.</p> }
              <p class="setgroup">GROUND RENT NOTICES</p>
              <p class="small">A ground rent notice must be in the prescribed form (Commonhold and Leasehold Reform Act 2002, section 166, and the Landlord and Tenant (Notice of Rent) (England) Regulations 2004). Paste the notes for leaseholders exactly as prescribed, from legislation.gov.uk or your current notice. They print on their own page with every ground rent notice.</p>
              @if (canSummary()) {
                <label class="lbl">Notes for ground rent notices<textarea rows="10" [(ngModel)]="grNotes" maxlength="20000" style="font: inherit; font-size: 13px; padding: 10px; border: 1px solid var(--line); border-radius: 8px;"></textarea></label>
                <ion-button size="small" (click)="saveGrNotes()">Save notes</ion-button>
              } @else if (dset()?.gr_notes) { <pre style="white-space: pre-wrap; font: 12px var(--body);">{{ dset()!.gr_notes }}</pre> }
              @if (dset()?.gr_at) { <p class="small muted">Last changed{{ dset()?.gr_by ? ' by ' + dset()!.gr_by : '' }} on {{ dset()!.gr_at!.slice(0, 10) }}.</p> }
            }
            @case ('privacy') {
              @if (pv(); as P) {
                @if (P.draft) { <p class="small" style="background:#fdf0d9;color:#5e3b00;border-radius:8px;padding:8px 10px">This is still a draft. JFM's data protection lead should check it before real residents use the platform.</p> }
                <p class="small muted">Version {{ P.version }}{{ P.by ? ', last changed by ' + P.by : '' }} on {{ P.at?.slice(0, 10) }}.{{ P.accepted_at ? ' You accepted it on ' + P.accepted_at.slice(0, 10) + '.' : '' }}@if (P.count) { {{ P.count.accepted }} of {{ P.count.all }} people have accepted this version. }</p>
                @if (canPrivacy()) {
                  <label class="lbl">Privacy notice, shown to every resident, contractor and member of staff before they start<textarea rows="18" [(ngModel)]="pvText" maxlength="40000" style="font: inherit; font-size: 13px; padding: 10px; border: 1px solid var(--line); border-radius: 8px;"></textarea></label>
                  <label class="small" style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" [(ngModel)]="pvAgain" /> Ask everyone to read and accept it again (for a real change, not a typo)</label>
                  <label class="small" style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" [(ngModel)]="pvFinal" /> Checked by our data protection lead (no longer a draft)</label>
                  <ion-button size="small" (click)="savePrivacy()">Save privacy notice</ion-button>
                } @else { <pre style="white-space: pre-wrap; font: 13px/1.5 var(--body);">{{ P.body }}</pre> }
              } @else { <p class="muted">Loading…</p> }
            }
            @case ('details') {
              <p>{{ me()?.full_name }} · {{ me()?.title }}</p>
              <label class="lbl">Phone<input type="tel" [(ngModel)]="phone" /></label>
              <div class="actions"><ion-button size="small" (click)="savePhone()">Save phone</ion-button><ion-button size="small" fill="clear" color="danger" (click)="session.signOut()">Sign out</ion-button></div>
            }
          }
        }
      </div>
    </div>
  </ion-content>`,
  styles: [`
    .page { max-width: 720px; margin: 0 auto; } .setpanel h2 { margin: 0 0 2px; }
    .setlist { margin-top: 14px; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
    .setitem { display: flex; align-items: center; gap: 14px; width: 100%; text-align: left; background: var(--surface); color: var(--ink); border: 0; border-top: 1px solid var(--line); padding: 14px 16px; font: inherit; cursor: pointer; transition: background .2s; }
    .setitem:first-child { border-top: 0; } .setitem:hover { background: var(--accent-soft); }
    .seticon { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 10px; background: var(--ic, var(--accent)); color: #fff; flex: none; box-shadow: 0 2px 6px rgba(0,0,0,.15); }
    .seticon ::ng-deep svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    .setitxt { flex: 1; display: flex; flex-direction: column; } .setitxt .muted { font-size: 12px; } .chev { font-size: 22px; color: var(--muted); line-height: 1; }
    .back { display: inline-flex; align-items: center; gap: 8px; border: 0; background: var(--accent-soft); color: var(--accent); font: 700 15px var(--body); padding: 11px 18px 11px 14px; border-radius: 999px; cursor: pointer; margin-bottom: 18px; transition: background .15s, transform .15s; }
    .back span { font-size: 24px; line-height: .8; margin-top: -2px; } .back:hover { background: var(--accent); color: var(--on-accent); } .back:active { transform: scale(.97); }
    .sethead { display: flex; align-items: center; gap: 12px; margin: 0 0 16px; font: 700 20px var(--display); }
    .setgroup { font-size: 11px; letter-spacing: .08em; color: var(--muted); font-weight: 700; margin: 14px 0 2px; }
    .setrow { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-top: 1px solid var(--line); padding: 14px 0; } .grow { flex: 1; min-width: 0; } .grow b { display: block; } .grow .muted { display: block; font-size: 13px; }
    .switch { position: relative; flex: none; width: 52px; height: 30px; border-radius: 999px; border: 2px solid var(--line); background: transparent; padding: 0; cursor: pointer; transition: background .25s, border-color .25s; }
    .switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: var(--muted); box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .25s cubic-bezier(.3,1.3,.5,1), background .25s; }
    .switch[aria-checked="true"] { background: var(--brand); border-color: var(--brand); } .switch[aria-checked="true"]::after { transform: translateX(22px); background: #fff; } .switch[disabled] { opacity: .5; cursor: not-allowed; }
    .tseg { display: inline-flex; background: var(--accent-soft); border-radius: 999px; padding: 3px; gap: 2px; } .tseg button { border: 0; background: transparent; color: var(--accent); font: 600 13px var(--body); padding: 7px 14px; border-radius: 999px; cursor: pointer; transition: background .25s, color .25s; } .tseg button.on { background: var(--brand); color: var(--on-brand); }
    .lbl { display: flex; flex-direction: column; gap: 4px; font-weight: 600; font-size: 12px; margin: 12px 0; }
    .lbl select, .lbl input { font: inherit; font-size: 14px; color: var(--ink); background: var(--surface); padding: 9px 10px; border: 1px solid var(--line); border-radius: 8px; }`],
})
export class SettingsPage implements OnInit {
  private api = inject(DataApi);
  private ui = inject(Ui);
  readonly session = inject(Session);
  readonly me = this.session.me; readonly staff = this.session.staff;
  readonly people = signal<Profile[]>([]);
  /* V20: privacy notice */
  readonly pv = signal<any>(null); pvText = ''; pvAgain = true; pvFinal = false;
  canPrivacy() { return ['ceo', 'admin'].includes(this.me()?.role ?? ''); }
  async loadPrivacy() { const p = await this.api.privacyGet().catch(() => null); this.pv.set(p); if (p) { this.pvText = p.body; this.pvFinal = !p.draft; } }
  async savePrivacy() {
    if (!await this.ui.sure('Save the privacy notice?', [['Version', this.pvAgain ? `${this.pv().version + 1}: everyone reads and accepts it again on their next visit` : `${this.pv().version}: a correction, nobody is asked again`], ['Status', this.pvFinal ? 'Checked, no longer a draft' : 'Still a draft']], 'Yes, save')) return;
    if (await this.ui.run(() => this.api.privacySet(this.pvText, this.pvAgain, this.pvFinal).then(() => true), 'Privacy notice saved')) this.loadPrivacy();
  }
  readonly dset = signal<DemandSettings | null>(null); summary = ''; grNotes = '';
  readonly canSummary = computed(() => ['ceo', 'senior', 'admin'].includes(this.me()?.role ?? ''));
  async saveSummary() {
    if (!await this.ui.sure('Save the summary of rights?', [['Used on', 'Every residential demand from now on'], ['Length', `${this.summary.trim().length} characters`]], 'Yes, save it')) return;
    if (await this.ui.run(() => this.api.setDemandSummary(this.summary).then(() => true), 'Summary saved')) this.dset.set(await this.api.demandSettings());
  }
  async saveGrNotes() {
    if (!await this.ui.sure('Save the notes for ground rent notices?', [['Used on', 'Every ground rent notice from now on'], ['Length', `${this.grNotes.trim().length} characters`]], 'Yes, save them')) return;
    if (await this.ui.run(() => this.api.setGroundRentNotes(this.grNotes).then(() => true), 'Notes saved')) this.dset.set(await this.api.demandSettings());
  }
  readonly p = computed<Prefs>(() => this.me()?.prefs ?? {});
  readonly colleagues = computed(() => this.people().filter(x => isStaff(x) && x.id !== this.me()?.id && x.role !== 'admin' && !x.away));
  phone = '';
  readonly native = isNative(); readonly installed = matchMedia('(display-mode: standalone)').matches;
  readonly alertMsg = signal(''); readonly canInstall = signal(!!(window as any).__jfmInstall);
  async install() { const e = (window as any).__jfmInstall; if (!e) return; e.prompt(); await e.userChoice; (window as any).__jfmInstall = null; this.canInstall.set(false); }
  async alerts(on: boolean) {
    if (!on) { this.set({ phoneAlerts: false }); await unsubscribeClosedAlerts(ep => this.api.dropPush(ep)); this.alertMsg.set('Phone alerts are off.'); return; }
    const r = await enableAlerts();
    const extra = r.ok && !r.token ? await subscribeClosedAlerts(await this.api.pushPublicKey().catch(() => null), (a, b, c, d) => this.api.savePush(a, b, c, d)) : '';
    this.alertMsg.set(r.msg + extra);
    if (r.ok) await this.save({ prefs: { ...this.p(), phoneAlerts: true, ...(r.token ? { pushToken: r.token } as any : {}) } }); else this.set({ phoneAlerts: false });
  }
  async setupPush() {
    const r = await this.ui.run(() => this.api.setupPush());
    if (r) this.ui.say(r.already ? 'Alerts when JFM is closed were already set up.' : 'Alerts when JFM is closed are set up. Each person turns Phone alerts on to get them.');
  }
  private route = inject(ActivatedRoute);
  async ngOnInit() { this.loadPrivacy(); this.route.queryParamMap.subscribe(q => { const k = q.get('sec'); if (k) this.sec.set(k); }); if (this.staff()) this.api.demandSettings().then(d => { this.dset.set(d); this.summary = d.summary ?? ''; this.grNotes = d.gr_notes ?? ''; }).catch(() => null); this.people.set(await this.api.people()); this.phone = this.me()?.phone ?? ''; }
  private async save(patch: Partial<Profile>, done?: string) { const r = await this.ui.run(() => this.api.updateProfile(this.me()!.id, patch), done); if (r) { this.session.me.set(r); applyPrefs(r.prefs); } }
  set(x: Prefs) { this.save({ prefs: { ...this.p(), ...x } }); }
  away(on: boolean) { this.save({ away: on, cover_id: on ? this.me()?.cover_id ?? null : null }, on ? 'You are marked away' : 'Welcome back'); }
  cover(id: string) { this.save({ cover_id: id || null }, 'Cover saved'); }
  readonly canVibrate = 'vibrate' in navigator;
  readonly themes = [['system', 'Device'], ['light', 'Light'], ['dark', 'Dark']];
  readonly sec = signal<string | null>(null);
  readonly olReady = outlookReady(); readonly olOn = signal(outlookConnected());
  olConnect() { outlookSignIn(); }
  olOff() { outlookSignOut(); this.olOn.set(false); this.ui.say('Outlook disconnected'); }
  fx(on: boolean) { this.set({ fx: on }); if (on) setTimeout(() => confirmFx('done', 'Pop-ups on'), 250); }
  /** The list as on V13, each with a one line summary. */
  readonly sections = computed(() => {
    const p = this.p(), me = this.me(), L = [
      { key: 'app', title: 'Phone app and alerts', icon: 'bell', color: '#4f7312', sum: (this.installed || this.native ? 'Installed' : 'Not installed') + ' · Alerts ' + (p.phoneAlerts ? 'on' : 'off') },
      ...(this.staff() ? [{ key: 'away', title: 'Away and cover', icon: 'away', color: '#4f7312', sum: me?.away ? 'Away' + (me.cover_id ? ', cover ' + (this.people().find(x => x.id === me.cover_id)?.short_name ?? '') : '') : 'Not set' },
        { key: 'outlook', title: 'Outlook', icon: 'mail', color: '#0f6cbd', sum: this.olOn() ? 'Connected, read only' : 'Not connected' }] : []),
      { key: 'notifications', title: 'Notifications', icon: 'bell', color: '#e5484d', sum: 'Pop-ups ' + (p.fx === false ? 'off' : 'on') },
      { key: 'sound', title: 'Sound & haptics', icon: 'sound', color: '#d6409f', sum: 'Sound ' + (p.sound ? 'on' : 'off') + ' · Vibration ' + (this.canVibrate ? (p.haptics === 'on' ? 'on' : 'off') : 'not supported') },
      { key: 'appearance', title: 'Appearance', icon: 'sun', color: '#3e63dd', sum: ({ system: 'Match device', light: 'Light', dark: 'Dark' } as Record<string, string>)[p.theme ?? 'system'] },
      { key: 'accessibility', title: 'Accessibility', icon: 'access', color: '#30a46c', sum: 'Reduce motion ' + (p.reduceMotion ? 'on' : 'off') },
      ...(this.staff() ? [{ key: 'demands', title: 'Demands: summary of rights and ground rent notes', icon: 'mail', color: '#8e4ec6', sum: this.dset()?.summary ? 'Entered' + (this.dset()?.by ? ' by ' + this.dset()!.by : '') : 'Not entered yet' }] : []),
      { key: 'privacy', title: 'Privacy notice', icon: 'access', color: '#0d74ce', sum: this.pv() ? 'Version ' + this.pv().version + (this.pv().draft ? ', draft' : '') : '' },
      { key: 'details', title: 'Your details', icon: 'user', color: '#6e56cf', sum: me?.phone ? 'Phone ' + me.phone : 'Add your phone' },
    ];
    return L;
  });
  readonly cur = computed(() => this.sections().find(x => x.key === this.sec()) ?? null);
  private san = inject(DomSanitizer);
  icon(k: string) {
    const P: Record<string, string> = { bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>', away: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
      sound: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
      access: '<circle cx="12" cy="4.5" r="1.8"/><path d="M5 8.5h14M12 8.5v5l-3 7M12 13.5l3 7"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>' };
    return this.san.bypassSecurityTrustHtml(`<svg viewBox="0 0 24 24">${P[k] ?? ''}</svg>`);
  }
  sound(on: boolean) { this.set({ sound: on }); if (on) chime(true); }
  vibe(on: boolean) { this.set({ haptics: on ? 'on' : 'off', hapAsked: true }); if (on) try { navigator.vibrate?.([30, 60, 30]); } catch { /* not allowed */ } }
  savePhone() { this.save({ phone: this.phone.trim() || null }, 'Phone saved'); }
}
