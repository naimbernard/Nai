import { Injectable, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { VERSION } from '../version';
import { DataApi } from '../core/api';

/** V20.5: always the newest version, on every screen including sign in. version.json is never cached by the browser,
 *  Vercel or the service worker, so it tells the truth within a minute of a release. When it differs: reload at once if
 *  nobody is typing or in a window; otherwise as soon as they finish, with a short banner so it is never a surprise. */
@Injectable({ providedIn: 'root' })
export class Updates {
  private sw = inject(SwUpdate, { optional: true }); private api = inject(DataApi);
  readonly updating = signal(false);
  readonly stuck = signal(false);
  private started = false; private waiting: any = null;
  private busy() {
    const a = document.activeElement as HTMLElement | null;
    return !!document.querySelector('ion-modal, ion-alert, ion-action-sheet, ion-popover') || !!(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT|ION-INPUT|ION-TEXTAREA)$/.test(a.tagName) || a.closest('ion-input, ion-textarea, ion-searchbar')));
  }
  /** V20.7: never a reload loop. A reload for the same new version is allowed once; a second time the old service
      worker and its caches are cleared first; after that it stops and asks for the browser to be reopened. */
  private guard(target: string): 'go' | 'reset' | 'stop' {
    let g: { t: string; n: number; at: number } | null = null;
    try { g = JSON.parse(sessionStorage.getItem('jfm_upd') || 'null'); } catch { g = null; }
    if (!g || g.t !== target || Date.now() - g.at > 5 * 60_000) g = { t: target, n: 0, at: Date.now() };
    g.n++; try { sessionStorage.setItem('jfm_upd', JSON.stringify(g)); } catch { /* private mode */ }
    return g.n === 1 ? 'go' : g.n === 2 ? 'reset' : 'stop';
  }
  private target = '';
  private async take() {
    const step = this.guard(this.target || 'sw');
    if (step === 'stop') { this.updating.set(false); this.stuck.set(true); return; }
    if (step === 'reset') {
      try { for (const r of await navigator.serviceWorker?.getRegistrations?.() ?? []) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); } catch { /* reload anyway */ }
      location.replace(location.pathname + '?fresh=' + Date.now() + location.hash); return;
    }
    try { if (this.sw?.isEnabled) { await this.sw.checkForUpdate().catch(() => false); await this.sw.activateUpdate().catch(() => false); } } catch { /* reload anyway */ }
    location.reload();
  }
  private soon() {
    if (performance.now() < 20_000 || !this.busy()) { this.take(); return; }
    this.updating.set(true);
    this.waiting ??= setInterval(() => { if (!this.busy()) { clearInterval(this.waiting); this.take(); } }, 2000);
  }
  private async check() {
    try {
      const r = await fetch('/version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return;
      const v = (await r.json())?.version; if (v && v !== VERSION) { this.target = v; this.soon(); }
    } catch { /* offline: try again later */ }
  }
  start() {
    if (this.started || !location.protocol.startsWith('http') || (window as any).JFM_HASH) return; this.started = true;
    const go = () => { this.check(); this.sw?.isEnabled && this.sw.checkForUpdate().catch(() => false); };
    go(); setInterval(go, 30e3);
    this.api.onRelease(v => { if (v !== VERSION) this.check(); }); addEventListener('focus', go); addEventListener('online', go);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') go(); });
    if (!this.sw?.isEnabled) return;
    // A failed download of a new version is not a reason to reload: version.json decides when a reload is needed.
    this.sw.versionUpdates.subscribe(e => { if (e.type === 'VERSION_READY') { this.target ||= e.latestVersion.hash; this.soon(); } });
    this.sw.unrecoverable.subscribe(() => { this.target = 'unrecoverable'; this.take(); });
  }
}
