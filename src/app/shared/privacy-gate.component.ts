import { CO } from './company';
import { Component, effect, inject, signal } from '@angular/core';
import { DataApi } from '../core/api';
import { Session } from '../core/session';

/** V20: before anyone uses the platform, they read and accept the privacy notice (and staff the rules for staff).
 * Shown again whenever the CEO makes a real change to the notice. */
@Component({
  selector: 'app-privacy-gate',
  template: `
  @if (show()) {
    <div class="gate" role="dialog" aria-modal="true" aria-labelledby="pgh">
      <div class="box">
        <h1 id="pgh">Before you start</h1>
        <p class="lead">Please read how your information is used{{ p()?.staff ? ', and the rules for staff' : '' }}.</p>
        @if (p()?.staff) {
          <section class="rules"><h2>Rules for everyone working at {{ co.short }}</h2>
            <ul><li>You can open every building, so you can cover for a colleague. Only open a building's records when your work needs it.</li>
              <li>Never share residents' details, door codes, key safe or alarm codes outside {{ co.short }}, or with other residents.</li>
              <li>PEEP information is for keeping people safe in an emergency only.</li>
              <li>Every change you make is recorded with your name and the time, and cannot be removed.</li>
              <li>If information goes to the wrong person, tell your manager the same day.</li></ul></section>
        }
        <pre class="notice">{{ p()?.body }}</pre>
        <label class="ok"><input type="checkbox" [checked]="tick()" (change)="tick.set($any($event.target).checked)" /> I have read this{{ p()?.staff ? ' and will follow the rules for staff' : '' }}</label>
        <div class="row"><button class="go" [disabled]="!tick() || busy()" (click)="accept()">{{ busy() ? 'Saving…' : 'Continue' }}</button><button class="out" (click)="session.signOut()">Sign out</button></div>
        @if (err()) { <p class="err">{{ err() }}</p> }
      </div>
    </div>
  }`,
  styles: [`
    .gate { position: fixed; inset: 0; z-index: 99999; background: rgba(30, 33, 36, .72); display: grid; place-items: center; padding: 16px; }
    .box { background: var(--surface, #fff); color: var(--ion-text-color, #1f2326); border-radius: 16px; max-width: 720px; width: 100%; max-height: 92vh; overflow: auto; padding: 22px; border-top: 6px solid var(--brand, #9DC33C); }
    h1 { font: 700 22px var(--head, Montserrat, sans-serif); margin: 0 0 4px; } .lead { margin: 0 0 12px; color: var(--muted, #6b7075); }
    .rules { border: 1.5px solid var(--brand, #9DC33C); border-radius: 12px; padding: 10px 14px; margin-bottom: 12px; } .rules h2 { font-size: 15px; margin: 4px 0 6px; } .rules ul { margin: 0; padding-left: 18px; } .rules li { margin: 4px 0; font-size: 14px; }
    .notice { white-space: pre-wrap; font: 14px/1.5 var(--body, inherit); background: color-mix(in srgb, var(--line, #e3e5e8) 30%, transparent); border-radius: 12px; padding: 14px; margin: 0 0 12px; max-height: 44vh; overflow: auto; }
    .ok { display: flex; gap: 10px; align-items: center; font-weight: 600; margin: 8px 0 14px; cursor: pointer; } .ok input { width: 22px; height: 22px; accent-color: var(--brand, #9DC33C); }
    .row { display: flex; gap: 10px; flex-wrap: wrap; } .go { background: var(--brand, #9DC33C); color: #fff; border: 0; border-radius: 10px; padding: 12px 22px; font: 700 15px var(--body); cursor: pointer; min-height: 46px; } .go:disabled { opacity: .45; cursor: not-allowed; }
    .out { background: transparent; border: 1px solid var(--line, #d7dadd); border-radius: 10px; padding: 12px 18px; font: 600 14px var(--body); cursor: pointer; color: inherit; } .err { color: #a11c1c; }
  `],
})
export class PrivacyGateComponent {
  readonly co = CO;
  private api = inject(DataApi); readonly session = inject(Session);
  readonly p = signal<any>(null); readonly show = signal(false); readonly tick = signal(false); readonly busy = signal(false); readonly err = signal('');
  private seen = '';
  constructor() {
    effect(() => { const me = this.session.me(); const k = me ? me.id : ''; if (k !== this.seen) { this.seen = k; this.check(); } });
  }
  async check() {
    if (!this.session.me() || this.api.viewingFrom()) { this.show.set(false); return; }
    try { const p = await this.api.privacyGet(); this.p.set(p); this.tick.set(false); this.show.set(!!p && !p.accepted); } catch { this.show.set(false); }
  }
  async accept() {
    this.busy.set(true); this.err.set('');
    try { await this.api.privacyAccept(this.p().version); this.show.set(false); } catch (e: any) { this.err.set(e?.message ?? 'Could not save. Try again.'); await this.check(); }
    this.busy.set(false);
  }
}
