import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { DataApi, PushStatus } from '../core/api';
import { Session } from '../core/session';
import { deviceName, isApple, thisDevice } from './device';
import { enableAlerts, isNative, setAlertsOff, subscribeClosedAlerts, unsubscribeClosedAlerts } from './native';

export type AlertState = 'checking' | 'on' | 'off' | 'blocked' | 'iphone' | 'unsupported' | 'notready';

/** V20.10: alerts on this device, told truthfully. "On" means the live database holds this device and can reach it with the screen off. */
@Injectable({ providedIn: 'root' })
export class Alerts {
  private api = inject(DataApi); private session = inject(Session);
  readonly state = signal<AlertState>('checking');
  readonly status = signal<PushStatus | null>(null);
  readonly busy = signal(false);
  readonly msg = signal('');
  /** Seconds left before a test alert is sent; 0 when none is waiting. */
  readonly count = signal(0);
  private endpoint = '';
  readonly mine = computed(() => this.status()?.devices.find(d => d.endpoint === this.endpoint) ?? null);
  private who = '';

  constructor() {
    effect(() => { const id = this.session.me()?.id ?? ''; if (id !== this.who) { this.who = id; this.msg.set(''); if (id) void this.check(true); else this.state.set('checking'); } });
  }

  private async sub() { try { return await (await navigator.serviceWorker?.getRegistration('/'))?.pushManager?.getSubscription() ?? null; } catch { return null; } }

  /** Where this device stands. With `repair`, a device that was on but fell off the list is quietly put back. */
  async check(repair = false) {
    if (isNative()) { this.state.set('unsupported'); return; }
    const st = await this.api.pushStatus().catch(() => null); this.status.set(st);
    const ios = isApple();
    const app = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
    if (!st?.ready) return this.state.set('notready');
    if (ios && !app) return this.state.set('iphone');
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return this.state.set('unsupported');
    if (Notification.permission === 'denied') return this.state.set('blocked');
    this.endpoint = (await this.sub())?.endpoint ?? '';
    const off = this.offHere(); setAlertsOff(off);
    if (repair && !off && !this.mine() && Notification.permission === 'granted' && !this.api.viewingFrom()) { await this.save(); this.status.set(await this.api.pushStatus().catch(() => st)); }
    if (this.mine() && !off && this.session.me()?.prefs?.phoneAlerts === false && !this.api.viewingFrom()) await this.pref(true).catch(() => null);   // turned off on another device: this one still gets them
    this.state.set(this.mine() && !off ? 'on' : 'off');
  }

  private async save() {
    const r = await subscribeClosedAlerts(await this.api.pushPublicKey().catch(() => null), (a, b, c, d) => this.api.savePush(a, b, c, d));
    this.endpoint = (await this.sub())?.endpoint ?? '';
    return r;
  }
  /** V23.1: on or off is for this device only. Turning alerts off on a laptop leaves the phone alone. */
  private offList(): string[] { try { return JSON.parse(localStorage.getItem('jfm_alerts_off') ?? '[]'); } catch { return []; } }
  offHere() { return this.offList().includes(this.session.me()?.id ?? ''); }
  private setOff(off: boolean) { const id = this.session.me()?.id; if (!id) return; try { localStorage.setItem('jfm_alerts_off', JSON.stringify([...this.offList().filter(x => x !== id), ...(off ? [id] : [])])); } catch { /* fine */ } setAlertsOff(off); }
  /** This person's other devices that get alerts. */
  readonly others = computed(() => (this.status()?.devices ?? []).filter(d => d.endpoint !== this.endpoint).map(d => deviceName(d.device)));
  private async pref(on: boolean) {
    const me = this.session.me(); if (!me || me.prefs?.phoneAlerts === on) return;
    this.session.me.set(await this.api.updateProfile(me.id, { prefs: { ...(me.prefs ?? {}), phoneAlerts: on } }));
  }

  async on() {
    if (this.busy()) return;
    if (this.api.viewingFrom()) { this.msg.set('You are viewing as someone else. Go back to yourself first, so alerts come to you.'); return; }
    this.busy.set(true); this.msg.set('');
    try {
      const r = await enableAlerts();
      if (!r.ok) this.msg.set(r.msg);
      else { this.setOff(false); const x = await this.save(); await this.pref(true); await this.check(); this.msg.set(this.state() === 'on' ? 'Alerts are on. Send yourself a test to be sure.' : x.trim() || 'Alerts could not be turned on for this browser.'); }
      if (!r.ok) await this.check();
    } catch (e: any) { this.msg.set(e?.message ?? 'Alerts could not be turned on.'); }
    this.busy.set(false);
  }
  async off() {
    this.busy.set(true);
    try { await unsubscribeClosedAlerts(ep => this.api.dropPush(ep)); this.setOff(true); await this.check(); if (!this.status()?.devices.length) await this.pref(false); this.msg.set(`Alerts are off on this ${thisDevice()}.${this.others().length ? ' Your other devices still get them.' : ''}`); } catch (e: any) { this.msg.set(e?.message ?? 'Could not turn alerts off.'); }
    this.busy.set(false);
  }

  /** The server waits 10 seconds, so the screen can be locked first; then we read back whether it was delivered. */
  async test() {
    if (this.count()) return;
    this.busy.set(true); this.msg.set('');
    const before = this.mine()?.ok_at ?? '';
    try {
      await this.api.pushTest(this.endpoint, 10);
      this.busy.set(false);
      for (let n = 10; n > 0; n--) { this.count.set(n); await new Promise(r => setTimeout(r, 1000)); }
      this.count.set(0); this.msg.set('Sent. Checking delivery…');
      for (let i = 0; i < 6; i++) {
        await new Promise(r => setTimeout(r, 2000)); this.status.set(await this.api.pushStatus().catch(() => this.status()));
        const d = this.mine();
        if (!d) { this.msg.set('This device is no longer registered. Turn alerts on again.'); await this.check(); return; }
        if (d.error) { this.msg.set(`Not delivered: ${d.error}`); return; }
        if ((d.ok_at ?? '') > before) { this.msg.set(thisDevice() === 'computer' ? 'Delivered to this computer. If you did not see it, check Focus or Do not disturb, and that Windows or Mac settings allow notifications from this browser.' : `Delivered to this ${thisDevice()}. If you did not see it, check Do Not Disturb, Focus and battery saver.`); return; }
      }
      this.msg.set('No answer from the alert service. The send-push function may be missing or out of date on Supabase.');
    } catch (e: any) { this.msg.set(e?.message ?? 'The test could not be sent.'); }
    finally { this.busy.set(false); this.count.set(0); }
  }

  async setup() {
    this.busy.set(true); this.msg.set('');
    try { await this.api.setupPush(); await this.check(); this.msg.set('Alerts are set up for everyone. Now turn them on for this ' + thisDevice() + '.'); } catch (e: any) { this.msg.set(e?.message ?? 'Could not set up alerts.'); }
    this.busy.set(false);
  }
}
