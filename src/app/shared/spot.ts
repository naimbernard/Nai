/** Takes you to one item after switching tab: scrolls it into view and highlights it for a few seconds. Waits for the page
    to load, ignores pages kept in the background, and scrolls again if something above it loads late (not if you scroll). */
let turn = 0;
export function spotlight(id: string | null | undefined) {
  if (!id) return;
  const me = ++turn, t0 = Date.now(); let touched = false;
  const stop = () => touched = true, ev = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  const look = () => [...document.querySelectorAll<HTMLElement>(`[data-spot="${CSS.escape(id)}"]`)].find(e => e.getClientRects().length && !e.closest('.ion-page-hidden')) ?? null;
  const show = (el: HTMLElement) => {
    document.querySelectorAll('.spot').forEach(x => { if (x !== el) x.classList.remove('spot'); });
    el.classList.add('spot'); el.scrollIntoView({ behavior: 'smooth', block: el.offsetHeight > innerHeight * .8 ? 'start' : 'center' });
  };
  const find = () => {
    if (me !== turn) return;
    const el = look();
    if (!el) { if (Date.now() - t0 < 12000) setTimeout(find, 120); return; }
    show(el); ev.forEach(e => addEventListener(e, stop, { once: true, passive: true, capture: true }));
    for (const t of [700, 1500, 2600]) setTimeout(() => {
      if (me !== turn) return; const e = look(); if (!e) return;
      const r = e.getBoundingClientRect(), seen = r.top < innerHeight - 60 && r.bottom > 110;
      if (!e.classList.contains('spot') || (!seen && !touched)) { if (touched) e.classList.add('spot'); else show(e); }
    }, t);
    setTimeout(() => { ev.forEach(e => removeEventListener(e, stop, true)); if (me === turn) document.querySelectorAll('.spot').forEach(x => x.classList.remove('spot')); }, 6000);
  };
  setTimeout(find, 60);
}
