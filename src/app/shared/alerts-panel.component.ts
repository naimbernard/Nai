import { CO } from './company';
import { Component, computed, inject, input, signal } from '@angular/core';
import { DataApi } from '../core/api';
import { Session } from '../core/session';
import { Alerts } from './alerts';
import { thisDevice } from './device';

/** V20.10: turn on, test and check phone and computer alerts. `prompt` is the bar offered after signing in; without it, the full panel. */
@Component({
  selector: 'app-alerts',
  template: `
  @if (!prompt()) {
    <div class="panel">
      <div class="top"><b>{{ heading() || 'Alerts on this ' + dev }}</b><span class="st" [class.good]="a.state() === 'on' && !a.mine()?.error" [class.bad]="a.state() === 'blocked' || !!a.mine()?.error">{{ label() }}</span></div>
      <p>{{ text() }}</p>
      <div class="acts">
        @if (a.state() === 'off') { <button class="go" [disabled]="a.busy()" (click)="a.on()">Turn on for this {{ dev }}</button> }
        @if (a.state() === 'on') {
          <button class="go" [disabled]="a.busy() || !!a.count()" (click)="a.test()">{{ a.count() ? (dev === 'computer' ? 'Minimise this window now: ' : 'Lock your screen now: ') + a.count() : 'Send me a test alert' }}</button>
          <button class="no" [disabled]="a.busy()" (click)="a.off()">Turn off on this {{ dev }}</button>
        }
        @if (a.state() === 'notready' && admin()) { <button class="go" [disabled]="a.busy()" (click)="a.setup()">Set up alerts for everyone</button> }
      </div>
      @if (a.others().length) { <p class="tot">You also get alerts on: {{ a.others().join(', ') }}.</p> }
      @if (a.msg()) { <p class="msg" role="status">{{ a.msg() }}</p> }
      @if (a.status()?.all; as t) { <p class="tot">Everyone: {{ t.people }} {{ t.people === 1 ? 'person' : 'people' }} on {{ t.devices }} {{ t.devices === 1 ? 'device' : 'devices' }}{{ t.failing ? ', ' + t.failing + ' failing' : '' }}.</p> }
    </div>
  } @else if (ask()) {
    <div class="bar" role="region" aria-label="Turn on alerts">
      <div><b>{{ a.state() === 'iphone' ? 'Get ' + co.short + ' alerts on this ' + dev : 'Get alerts on this ' + dev }}</b>
        <p>{{ a.state() === 'iphone' ? 'Tap Share, then Add to Home Screen. Open ' + co.short + ' from the new icon and turn alerts on.' : dev === 'computer' ? 'They pop up in the corner of your screen, even with ' + co.short + ' closed.' : 'Know straight away, even with the screen off and ' + co.short + ' closed.' }}</p>
        @if (a.msg()) { <p class="msg" role="status">{{ a.msg() }}</p> }</div>
      <div class="acts">@if (a.state() === 'off') { <button class="go" [disabled]="a.busy()" (click)="a.on()">Turn on</button> }<button class="no" (click)="later()">Later</button></div>
    </div>
  }`,
  styles: [`
    b { font: 700 15px var(--body); } p { margin: 4px 0 0; font-size: 13px; color: var(--muted); } .msg { color: inherit; font-weight: 600; }
    .panel { border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; margin: 8px 0; } .top { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .st { font: 700 12px var(--body); padding: 4px 10px; border-radius: 999px; background: var(--warn-bg); color: var(--warn); white-space: nowrap; } .st.good { background: var(--good-bg); color: var(--good); } .st.bad { background: var(--bad-bg, #fbe3e5); color: var(--danger); }
    .acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 10px; }
    button { min-height: 44px; border-radius: 10px; padding: 0 16px; font: 700 14px var(--body); cursor: pointer; } button:disabled { opacity: .6; cursor: default; }
    .go { border: 0; background: var(--brand); color: var(--on-brand); } .no { border: 1px solid var(--line); background: transparent; color: inherit; } .tot { margin-top: 10px; }
    .bar { position: fixed; z-index: 900; left: 50%; transform: translateX(-50%); bottom: max(16px, env(safe-area-inset-bottom)); width: min(560px, calc(100vw - 24px)); box-sizing: border-box; display: flex; justify-content: space-between; align-items: center; gap: 14px; flex-wrap: wrap;
      background: var(--surface); color: var(--ink); border: 2px solid var(--brand); border-radius: 14px; padding: 12px 16px; box-shadow: 0 8px 28px rgba(0,0,0,.28); }
    .bar > div:first-child { flex: 1 1 240px; } .bar .acts { margin: 0; }
  `],
})
export class AlertsComponent {
  readonly co = CO;
  readonly a = inject(Alerts); private api = inject(DataApi); private session = inject(Session);
  readonly prompt = input(false); /** Not called title: the browser shows that as a pop up when the mouse rests on it. */ readonly heading = input(''); readonly dev = thisDevice();
  readonly admin = computed(() => this.session.me()?.role === 'admin');
  private readonly snoozed = signal(this.wait());
  /** Offered after signing in, once the privacy notice is out of the way, and never to someone who turned alerts off. */
  readonly ask = computed(() => { const me = this.session.me(); return !!me && !this.snoozed() && ['off', 'iphone'].includes(this.a.state()) && !this.a.offHere() && !this.api.viewingFrom(); });
  private wait() { try { return +(localStorage.getItem('jfm_alerts_later') ?? 0) > Date.now(); } catch { return false; } }
  later() { this.snoozed.set(true); try { localStorage.setItem('jfm_alerts_later', String(Date.now() + 3 * 864e5)); } catch { /* asked again next time */ } }
  label() { return this.a.mine()?.error ? 'Failing' : ({ checking: 'Checking', on: 'On', off: 'Off', blocked: 'Blocked', iphone: 'One step left', unsupported: 'Not available', notready: this.admin() ? 'Not set up' : 'Waiting for ' + CO.short } as Record<string, string>)[this.a.state()]; }
  text() {
    switch (this.a.state()) {
      case 'on': return this.a.mine()?.error ? `The last alert did not reach this ${this.dev}: ${this.a.mine()!.error}` : this.dev === 'computer' ? 'Alerts pop up in the corner of this screen, even with ' + CO.short + ' closed. Keep your browser running in the background: if you quit it completely, they wait until you open it again.' : `Alerts reach this ${this.dev} with the screen off and ${CO.short} closed.`;
      case 'off': return this.dev === 'computer' ? 'Get a pop up in the corner of this screen for every alert, even with ' + CO.short + ' closed.' : `Get alerts on this ${this.dev}, even with the screen off and ${CO.short} closed.`;
      case 'blocked': return 'This browser is blocking ' + CO.short + '. Tap the icon beside the web address, open Site settings and allow Notifications, then come back here.';
      case 'iphone': return 'Tap Share, then Add to Home Screen. Open ' + CO.short + ' from the new icon and turn alerts on there.';
      case 'unsupported': return this.dev === 'computer' ? 'This browser cannot receive alerts. Use Chrome or Edge.' : 'This browser cannot receive alerts. Use Chrome or Safari.';
      case 'notready': return this.admin() ? 'Switch alerts on once for everyone. Then each person turns them on for each phone and computer they use.' : `${CO.short} has not switched alerts on yet. There is nothing for you to do: you will be offered them here once it has. Until then, every notification is under the bell.`;
      default: return 'Checking this device…';
    }
  }
}
