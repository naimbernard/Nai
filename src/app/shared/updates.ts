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
  private started = false; private waiting: any = null;
  private busy() {
    const a = document.activeElement as HTMLElement | null;
    return !!document.querySelector('ion-modal, ion-alert, ion-action-sheet, ion-popover') || !!(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT|ION-INPUT|ION-TEXTAREA)$/.test(a.tagName) || a.closest('ion-input, ion-textarea, ion-searchbar')));
  }
  private async take() {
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
      const v = (await r.json())?.version; if (v && v !== VERSION) this.soon();
    } catch { /* offline: try again later */ }
  }
  start() {
    if (this.started || !location.protocol.startsWith('http') || (window as any).JFM_HASH) return; this.started = true;
    const go = () => { this.check(); this.sw?.isEnabled && this.sw.checkForUpdate().catch(() => false); };
    go(); setInterval(go, 30e3);
    this.api.onRelease(v => { if (v !== VERSION) this.check(); }); addEventListener('focus', go); addEventListener('online', go);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') go(); });
    if (!this.sw?.isEnabled) return;
    this.sw.versionUpdates.subscribe(e => { if (e.type === 'VERSION_READY' || e.type === 'VERSION_INSTALLATION_FAILED') this.soon(); });
    this.sw.unrecoverable.subscribe(() => location.reload());
  }
}
