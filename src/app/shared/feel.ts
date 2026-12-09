import { Prefs } from '../core/models';

/** Sound and vibration, following the person's settings (kept on this device by applyPrefs). */
const prefs = (): Prefs => { try { return JSON.parse(localStorage.getItem('jfm_prefs') || '{}'); } catch { return {}; } };
let ctx: AudioContext | null = null;
/** Two soft notes, for new work, approvals and mentions. */
export function chime(force = false) {
  if (!force && !prefs().sound) return;
  try {
    ctx = ctx ?? new (window.AudioContext || (window as any).webkitAudioContext)(); const t = ctx.currentTime;
    [[660, 0], [990, .09]].forEach(([f, d]) => { const o = ctx!.createOscillator(), g = ctx!.createGain(); o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(.12, t + d + .015); g.gain.exponentialRampToValueAtTime(.001, t + d + .22); o.connect(g).connect(ctx!.destination); o.start(t + d); o.stop(t + d + .25); });
  } catch { /* no audio */ }
}
/** A short buzz when something is saved. */
export function buzz(ms: number | number[] = 25) { if (prefs().haptics !== 'on') return; try { navigator.vibrate?.(ms); } catch { /* not allowed */ } }
/** A light tick as you slide between options. */
export const tick = () => buzz(12);
/** Phones that can vibrate and have not been asked yet. */
export const shouldAskVibration = () => 'vibrate' in navigator && matchMedia('(pointer: coarse)').matches && !prefs().hapAsked;

const FX: Record<string, [string, string]> = { email: ['Email sent', 'var(--accent)'], created: ['Task created', '#7c3aed'], done: ['Task done', 'var(--good)'] };
/** V13's confirmation: a soft chime and a buzz (if turned on), then a tick that pops in the middle of the screen (Pop-ups, on unless turned off). */
export function confirmFx(type: 'email' | 'created' | 'done', label?: string) {
  chime(); buzz();
  if (prefs().fx === false) return;
  const f = FX[type] ?? FX['done'];
  document.querySelectorAll('.jfm-confirm').forEach(x => x.remove());
  const el = document.createElement('div'); el.className = 'jfm-confirm'; el.setAttribute('aria-hidden', 'true'); el.style.setProperty('--jfm-c', f[1]);
  el.innerHTML = '<svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="13"/><path d="M7.5 13.5l3.6 3.6 7.4-7.6"/></svg><span></span>';
  el.querySelector('span')!.textContent = label || f[0]; document.body.appendChild(el); setTimeout(() => el.remove(), 1050);
}
