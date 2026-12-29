import { CO } from '../../shared/company';
import { RouterLink } from '@angular/router';
import { Component, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AlertController, IonContent } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Session } from '../../core/session';
import { SlideVerifyComponent } from '../../shared/slide-verify.component';
import { shouldAskVibration } from '../../shared/feel';
import { applyPrefs } from '../../shared/prefs';
import { Ui } from '../../shared/ui';
import { VERSION } from '../../version';

/** Sign in, laid out as on V13: the charcoal side with what the platform does, the form on the right. */
@Component({
  selector: 'app-login',
  imports: [RouterLink, FormsModule, IonContent, SlideVerifyComponent],
  template: `
  <ion-content>
    <div class="login">
      <div class="lside">
        <div>
          <p class="brand">{{ co.short }} <span>Platform</span></p>
          <h2>Every building, one place.</h2>
          <p>Works, accounts, compliance, legal and resident updates, all under the building name.</p>
          <ul class="lfeat"><li>Update once, and Outlook and residents all hear about it</li><li>Approvals and arrears in one view</li><li>Residents see what matters to them</li></ul>
        </div>
        <p class="lfoot">{{ version }}{{ demo ? ' · Demo only. Fictional data and simulated sign in.' : '' }}</p>
      </div>
      <div class="lmain">
        <div class="lcard">
          <h1>Sign in</h1>
          <p class="muted">Use your {{ co.short }} account to continue.</p>
          <form (ngSubmit)="go()" novalidate>
            <label for="lUser">{{ demo ? 'Username' : 'Email' }}</label>
            <input id="lUser" name="user" [(ngModel)]="user" autocomplete="username" autocapitalize="none" spellcheck="false" [placeholder]="demo ? 'e.g. kadri' : 'Your work email'" />
            <label for="lPass">Password</label>
            <div class="pw"><input id="lPass" name="pw" [type]="show() ? 'text' : 'password'" [(ngModel)]="pw" autocomplete="current-password" /><button type="button" class="pwtoggle" (click)="show.set(!show())" [attr.aria-pressed]="show()">{{ show() ? 'Hide' : 'Show' }}</button></div>
            <input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true" [(ngModel)]="web" />
            <label id="hvLabel">Verify you are human</label>
            <app-slide-verify [(ok)]="human" />
            <div class="lrow"><label class="check"><input type="checkbox" name="keep" [(ngModel)]="keep" /> Keep me signed in on this device</label><button class="link" type="button" (click)="forgot()">Forgot password?</button></div>
            <p class="lerr" [class.info]="info()" role="alert">{{ error() }}</p>
            <button class="wide" id="lBtn" type="submit" [disabled]="busy() || locked()">{{ busy() ? 'Signing in…' : 'Sign in' }}</button>
          </form>
          <p class="small"><a routerLink="/privacy" class="plink">How we use your information (privacy notice)</a></p>
          @if (demo) {
            <details class="demo"><summary>Demo accounts</summary>
              <p class="small muted">Every demo account uses the password <b>jfm2026</b>.</p>
              <table><thead><tr><th>Username</th><th>Who</th></tr></thead><tbody>
                <tr><td>dana</td><td>CEO, all buildings</td></tr><tr><td>alex</td><td>Senior manager, everything the CEO sees</td></tr>
                <tr><td>kadri</td><td>Key client manager, assigned buildings</td></tr><tr><td>naim, marc</td><td>Master admins, view as any account</td></tr>
                <tr><td colspan="2" class="muted small">Employees added in Team also use jfm2026.</td></tr>
                <tr><td>flat42.patel</td><td>Leaseholder, Saffron Square</td></tr><tr><td>flat18.reed</td><td>Tenant, Saffron Square</td></tr>
              </tbody></table>
            </details>
          }
        </div>
      </div>
    </div>
    @if (welcome(); as w) { <div class="welcome"><div><p class="wsmall">{{ w[0] }}</p><p class="wbig">{{ w[1] }}</p></div></div> }
  </ion-content>`,
  styles: [`
    .login { min-height: 100%; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); background: var(--bg); }
    .lside { background: var(--side); color: var(--side-ink); padding: 44px 48px; display: flex; flex-direction: column; justify-content: space-between; gap: 28px; }
    .brand { font: 700 20px var(--display); color: #fff; margin: 0; } .brand span { color: var(--brand); }
    .lside h2 { font: 700 36px/1.15 var(--display); color: #fff; margin: 0 0 14px; max-width: 13ch; } .lside p { max-width: 38ch; margin: 0; }
    .lfeat { list-style: none; padding: 0; margin: 22px 0 0; display: flex; flex-direction: column; gap: 10px; }
    .lfeat li { display: flex; gap: 10px; align-items: center; } .lfeat li::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--brand); flex: none; }
    .lfoot { font-size: 12px; opacity: .65; }
    .lmain { display: grid; place-items: center; padding: 32px 16px; } .lcard { width: 100%; max-width: 400px; }
    h1 { font: 700 26px var(--display); margin: 0 0 4px; } .lcard form { margin-top: 20px; }
    label { display: block; font-weight: 600; font-size: 12px; }
    input:not([type=checkbox]) { font: inherit; color: var(--ink); background: var(--surface); width: 100%; padding: 9px 10px; border: 1px solid var(--line); border-radius: 8px; margin: 5px 0 12px; transition: border-color .3s, box-shadow .3s; }
    input:focus { border-color: var(--brand); box-shadow: 0 0 0 4px rgba(157,195,60,.22); outline: none; }
    .pw { position: relative; } .pw input { padding-right: 70px; }
    .pwtoggle { position: absolute; right: 6px; top: 10px; border: 0; background: transparent; color: var(--accent); font: 600 13px var(--body); padding: 6px 8px; border-radius: 6px; cursor: pointer; }
    .hp { position: absolute !important; left: -9999px; width: 1px; height: 1px; opacity: 0; }
    .lrow { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin: -2px 0 12px; }
    .check { display: flex; gap: 8px; align-items: center; font-weight: 400; font-size: 13px; } .link { border: 0; background: none; color: var(--accent); font: 600 13px var(--body); cursor: pointer; padding: 0; }
    .lerr { min-height: 20px; color: var(--crit); font-size: 13px; margin: 0 0 10px; } .lerr.info { color: var(--muted); }
    .wide { width: 100%; padding: 13px; font: 600 14px var(--body); border: 0; border-radius: 8px; background: var(--brand); color: var(--on-brand); cursor: pointer; } .wide[disabled] { opacity: .5; cursor: not-allowed; }
    .demo { margin-top: 22px; border-top: 1px solid var(--line); padding-top: 12px; } .demo summary { cursor: pointer; color: var(--accent); font-weight: 600; } .demo table { font-size: 13px; }
    .welcome { pointer-events: none; position: fixed; inset: 0; z-index: 9998; display: grid; place-items: center; text-align: center; padding: 20px; background: var(--side); color: #fff; animation: wOut 1.6s ease forwards; }
    .wsmall { margin: 0; color: var(--side-ink); font-size: 15px; } .wbig { margin: 6px 0 0; font: 700 34px/1.2 var(--display); }
    @keyframes wOut { 0% { opacity: 0; } 12% { opacity: 1; } 75% { opacity: 1; } 100% { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .welcome { animation: none; } }
    @media (max-width: 860px) { .login { grid-template-columns: 1fr; } .lside { padding: 22px 20px; gap: 0; } .lside h2 { font-size: 26px; margin-top: 16px; } .lfeat, .lfoot, .lside p:not(.brand) { display: none; } }`],
})
export class LoginPage {
  readonly co = CO;
  private session = inject(Session);
  private router = inject(Router);
  private ui = inject(Ui);
  private alert = inject(AlertController);
  private api = inject(DataApi);
  readonly demo = this.api.demo;
  readonly version = VERSION;
  user = ''; pw = ''; human = false; keep = false; web = '';
  busy = signal(false); error = signal(''); info = signal(false); locked = signal(false); show = signal(false);
  readonly welcome = signal<[string, string] | null>(null);
  private slider = viewChild.required(SlideVerifyComponent);
  /** Wrong tries on this device; five in a row locks sign in for 30 seconds. */
  private fails = 0; private lockUntil = 0;
  private err(m: string, info = false) { this.error.set(m); this.info.set(info); }
  forgot() {
    if (this.demo || !/@/.test(this.user)) return this.err(this.demo ? 'Ask your ' + CO.short + ' administrator to reset it. The live version emails you a reset link.' : 'Type your email above, then press Forgot password again.', true);
    this.api.resetPassword(this.user.trim()).then(() => this.err('If that email has an account, a reset link is on its way.', true)).catch(() => this.err('Could not send the reset email. Try again in a minute.'));
  }
  async go() {
    if (Date.now() < this.lockUntil) return this.err(`Too many attempts. Try again in ${Math.ceil((this.lockUntil - Date.now()) / 1000)} seconds.`);
    if (!this.user.trim() || !this.pw) return this.err('Enter your ' + (this.demo ? 'username' : 'email') + ' and password.');
    if (!this.human) return this.err('Slide the handle to verify you are human first.');
    if (this.web) return this.err('Sign in failed. Refresh the page and try again.');
    this.busy.set(true); this.err('');
    try {
      await this.session.signIn(this.user.trim(), this.pw, this.keep); this.fails = 0; this.pw = '';
      const me = this.session.me()!; this.welcome.set(this.session.staff() ? [`Hello ${me.short_name}!`, 'Ready to work?'] : [`Hello ${me.short_name}!`, 'Welcome home.']);
      setTimeout(() => this.welcome.set(null), 1600);
      await this.router.navigateByUrl('/');
      if (shouldAskVibration()) setTimeout(() => this.askVibration(), 1700);
    } catch {
      this.fails++; this.pw = '';
      if (this.fails >= 5) {
        this.fails = 0; this.lockUntil = Date.now() + 30000; this.locked.set(true); this.slider().reset();
        this.err('Too many attempts. Try again in 30 seconds.'); setTimeout(() => { this.locked.set(false); this.err(''); }, 30000);
      } else { if (this.fails % 3 === 0) this.slider().reset(); this.err(this.demo ? "That username and password don't match. Check them and try again." : "That email and password don't match. Check them and try again."); }
    } finally { this.busy.set(false); }
  }
  /** Asked once per person on a phone. */
  private async askVibration() {
    const a = await this.alert.create({ header: 'Allow vibration?', message: 'A short buzz when something is saved, and a light tick as you slide between options. You can change this any time in User settings, Sound and haptics.', cssClass: 'vib', buttons: [{ text: 'Not now', role: 'cancel' }, { text: 'Allow', role: 'confirm' }] });
    await a.present(); const yes = (await a.onDidDismiss()).role === 'confirm';
    const me = this.session.me(); if (!me) return;
    const prefs = { ...(me.prefs ?? {}), haptics: yes ? 'on' as const : 'off' as const, hapAsked: true };
    const r = await this.api.updateProfile(me.id, { prefs }).catch(() => null); if (r) this.session.me.set(r); applyPrefs(prefs);
    if (yes) { try { navigator.vibrate?.([30, 60, 30]); } catch { /* fine */ } this.ui.say('Vibration on'); } else this.ui.say('Vibration off. You can turn it on in User settings, Sound and haptics.');
  }
}
