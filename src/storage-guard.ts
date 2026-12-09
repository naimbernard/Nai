/** Some browsers refuse storage inside an embedded page (for example a preview opened from a phone app). The app then keeps its
 *  data in memory for the visit instead of stopping with a blank screen. Runs before anything else. */
function memoryStore(): Storage {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, clear: () => m.clear(), getItem: k => m.has(k) ? m.get(k)! : null, key: i => [...m.keys()][i] ?? null,
    removeItem: k => { m.delete(k); }, setItem: (k, v) => { m.set(k, String(v)); } } as Storage;
}
for (const name of ['localStorage', 'sessionStorage'] as const) {
  let ok = false;
  try { const s = window[name]; s.setItem('__jfm_t', '1'); s.removeItem('__jfm_t'); ok = true; } catch { /* refused */ }
  if (!ok) try { Object.defineProperty(window, name, { value: memoryStore(), configurable: true }); } catch { /* leave it */ }
}
export {};
