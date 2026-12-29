import './storage-guard';
import { outlookHandleRedirect, outlookReturning } from './app/shared/outlook';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { startScrollGlow } from './app/shared/glow';
import { syncClock } from './app/shared/format';
import { environment } from './environments/environment';

/** Plan C: if the live database has not been set up yet (or V14's tables are missing), run as the demo instead of failing. */
async function databaseReady() {
  const url = environment.supabaseUrl, key = environment.supabaseAnonKey;
  if (!url || !key) return true;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(`${url}/rest/v1/organisations?select=id&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: ctl.signal });
    clearTimeout(t);
    if (r.ok) return true;
    const body = await r.text();
    return !(r.status === 404 || /PGRST205|42P01|Could not find the table|does not exist/.test(body));
  } catch { return true; } // offline or slow: start live, the offline bar explains
}

// Coming back from Connect Outlook: finish the Microsoft sign in first, then open Inbox.
(async () => {
  if (outlookReturning()) { const e = await outlookHandleRedirect(); if (e) sessionStorage.setItem('jfm_ol_err', e); history.replaceState(null, '', '/inbox'); }
  if (!await databaseReady()) {
    if (environment.companyShort !== 'JFM') { document.body.textContent = 'This platform is not set up yet. Please contact your provider.'; return; } // only JFM's site has a demo to fall back on
    (window as any).__jfmNoDb = true;
  }
  bootstrapApplication(App, appConfig).catch((err) => console.error(err));
})();

// Keep the browser's install prompt so Settings can offer Install now.
window.addEventListener('beforeinstallprompt', (e: Event) => { e.preventDefault(); (window as any).__jfmInstall = e; });

startScrollGlow(); syncClock();
