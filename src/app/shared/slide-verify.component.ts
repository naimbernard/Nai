import { Component, ElementRef, model, signal, viewChild } from '@angular/core';
import { tick } from './feel';

/** "Slide to verify": drag the handle to the end (or use the arrow keys) before signing in. */
@Component({
  selector: 'app-slide-verify',
  template: `
  <div #track class="slider" [class.ok]="ok()" [class.drag]="dragging()" role="slider" tabindex="0" aria-labelledby="hvLabel" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="pct()" [attr.aria-valuetext]="ok() ? 'Verified' : 'Not verified'"
    (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up()" (pointercancel)="up()" (keydown)="key($event)">
    <div class="lit" [style.width]="'calc(' + pct() + '% - ' + pct() * 0.5 + 'px + 50px)'"></div>
    <span class="txt">{{ ok() ? 'I am not a robot ✓' : 'Slide to verify' }}</span>
    <div class="knob" [style.left]="'calc(' + pct() + '% - ' + pct() * 0.54 + 'px + 4px)'"><span class="kface">{{ ok() ? '✓' : '›' }}</span></div>
  </div>`,
  styles: [`
    .slider { position: relative; height: 50px; margin: 6px 0 18px; border-radius: 12px; border: 1.5px solid var(--line); background: var(--surface); overflow: hidden; touch-action: pan-y; user-select: none; outline-offset: 2px; transition: border-color .4s, background .4s; }
    .slider:focus-visible { outline: 2px solid var(--accent); }
    .lit { position: absolute; inset: 0 auto 0 0; background: var(--accent-soft); transition: width .3s ease, background .4s; }
    .slider.drag .lit, .slider.drag .knob { transition: none; }
    .txt { position: absolute; inset: 0; display: grid; place-items: center; font-weight: 600; font-size: 13px; color: var(--muted); pointer-events: none; }
    .knob { position: absolute; top: 3px; width: 46px; height: 42px; cursor: grab; touch-action: none; z-index: 2; transition: left .3s ease; }
    .kface { position: absolute; inset: 0; border-radius: 9px; background: color-mix(in srgb, var(--brand) 45%, var(--surface)); color: var(--surface); display: grid; place-items: center; font-size: 22px; transition: transform .3s cubic-bezier(.3,1.6,.5,1), box-shadow .45s, background-color .4s, color .4s; }
    @media (hover: hover) { .slider:not(.ok):not(.drag) .knob:hover .kface { background: color-mix(in srgb, var(--brand) 72%, var(--surface)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 35%, transparent), 0 0 20px color-mix(in srgb, var(--brand) 55%, transparent); } }
    .slider.drag .knob { cursor: grabbing; } .slider.drag .kface { background: var(--brand); color: var(--on-brand); transform: scale(1.14); box-shadow: 0 8px 20px color-mix(in srgb, var(--brand) 50%, transparent); }
    .slider.ok { border-color: var(--good); } .slider.ok .lit { background: var(--good-bg); } .slider.ok .txt { color: var(--good); }
    .slider.ok .knob { cursor: default; } .slider.ok .kface { background: var(--good); color: #fff; }`],
})
export class SlideVerifyComponent {
  readonly ok = model(false);
  readonly pct = signal(0); readonly dragging = signal(false);
  private track = viewChild.required<ElementRef<HTMLElement>>('track');
  private x0 = 0; private last = 0;
  /** Puts the handle back, for example after wrong passwords. */
  reset() { this.ok.set(false); this.pct.set(0); }
  down(e: PointerEvent) { if (this.ok()) return; this.dragging.set(true); this.x0 = this.track().nativeElement.getBoundingClientRect().left; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); this.move(e); }
  move(e: PointerEvent) {
    if (!this.dragging()) return; const w = this.track().nativeElement.clientWidth || 1;
    const p = Math.max(0, Math.min(100, ((e.clientX - this.x0 - 24) / (w - 48)) * 100)); this.pct.set(p);
    if (Math.floor(p / 20) !== this.last) { this.last = Math.floor(p / 20); tick(); }
  }
  up() { if (!this.dragging()) return; this.dragging.set(false); if (this.pct() >= 92) this.done(); else this.pct.set(0); }
  key(e: KeyboardEvent) {
    if (this.ok()) return;
    if (e.key === 'End' || e.key === 'Enter') { e.preventDefault(); this.done(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); this.pct.set(Math.min(100, this.pct() + 25)); if (this.pct() >= 100) this.done(); }
    else if (e.key === 'ArrowLeft' || e.key === 'Home') { e.preventDefault(); this.pct.set(0); }
  }
  private done() { this.pct.set(100); this.ok.set(true); try { navigator.vibrate?.(20); } catch { /* fine */ } }
}
