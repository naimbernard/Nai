/** On phones (no hover), the card nearest the middle of the screen glows while scrolling, as on V12. */
export function startScrollGlow() {
  if (matchMedia('(hover: hover)').matches) return;
  let raf = 0, last: Element | null = null;
  const pick = () => {
    raf = 0; const mid = innerHeight / 2; let best: Element | null = null, d = Infinity;
    document.querySelectorAll('.card-pad, ion-list.card, .tile').forEach(el => { const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return; const x = Math.abs((r.top + r.bottom) / 2 - mid); if (x < d) { d = x; best = el; } });
    if (best !== last) { last?.classList.remove('glow'); (best as Element | null)?.classList.add('glow'); last = best; }
  };
  const soon = () => { if (!raf) raf = requestAnimationFrame(pick); };
  // Scroll events stay inside Ionic's content, so follow the finger, then the glide after it lifts.
  document.addEventListener('touchmove', soon, { passive: true });
  document.addEventListener('touchend', () => [120, 300, 600, 1000].forEach(t => setTimeout(soon, t)), { passive: true });
}
