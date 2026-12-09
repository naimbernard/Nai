import { Prefs } from '../core/models';
/** Applies theme and motion settings to the page. Remembered on this device so the first paint is right. */
export function applyPrefs(p?: Prefs | null) {
  if (p) try { localStorage.setItem('jfm_prefs', JSON.stringify(p)); } catch { /* full */ }
  const x: Prefs = p ?? (() => { try { return JSON.parse(localStorage.getItem('jfm_prefs') || '{}'); } catch { return {}; } })();
  const dark = x.theme === 'dark' || ((x.theme ?? 'system') === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('ion-palette-dark', dark);
  document.documentElement.classList.toggle('reduce-motion', !!x.reduceMotion);
}
