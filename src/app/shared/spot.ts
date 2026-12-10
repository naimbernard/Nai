/** Takes you to one item after switching tab: scrolls it into view and highlights it for a few seconds. */
export function spotlight(id: string | null | undefined) {
  if (!id) return;
  const t0 = Date.now();
  const find = () => {
    const el = document.querySelector(`[data-spot="${CSS.escape(id)}"]`) as HTMLElement | null;
    if (!el) { if (Date.now() - t0 < 4000) setTimeout(find, 120); return; }
    document.querySelectorAll('.spot').forEach(x => x.classList.remove('spot'));
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('spot');
    setTimeout(() => el.classList.remove('spot'), 5000);
  };
  setTimeout(find, 60);
}
