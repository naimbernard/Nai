import { environment } from '../../environments/environment';
/** Read only Outlook (Microsoft 365) connection with Microsoft sign in (PKCE, no secret in the app). Cannot send, change or delete mail. */
const AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0', SCOPES = 'openid profile offline_access User.Read Mail.Read';
const store = { get: (k: string) => { try { return JSON.parse(sessionStorage.getItem('jfm_ol_' + k) || 'null'); } catch { return null; } }, set: (k: string, v: unknown) => { try { v == null ? sessionStorage.removeItem('jfm_ol_' + k) : sessionStorage.setItem('jfm_ol_' + k, JSON.stringify(v)); } catch { /* full */ } } };
const b64u = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n: number) => b64u(crypto.getRandomValues(new Uint8Array(n)));
/** The same redirect V13 used (the site's root), so the Microsoft app registration only needs each site address once, as a Single page application. */
const redirect = () => location.origin + '/';
/** True when this page load is Microsoft coming back from Connect Outlook. */
export const outlookReturning = () => { const u = new URL(location.href); return (u.searchParams.has('code') || u.searchParams.has('error')) && !!store.get('pkce'); };
export interface OlMessage { id: string; subject: string; from: string; email: string; received: string; preview: string; body?: string; webLink: string; read: boolean; }
export const outlookReady = () => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(environment.outlookClientId ?? '');
export async function outlookSignIn() {
  const verifier = rand(48), state = rand(16), challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  store.set('pkce', { verifier, state });
  location.assign(AUTH + '/authorize?' + new URLSearchParams({ client_id: environment.outlookClientId, response_type: 'code', redirect_uri: redirect(), response_mode: 'query', scope: SCOPES, code_challenge: challenge, code_challenge_method: 'S256', state, prompt: 'select_account' }));
}
async function tokenRequest(p: Record<string, string>) {
  const r = await fetch(AUTH + '/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: environment.outlookClientId, scope: SCOPES, ...p }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error_description || j.error || 'Sign in failed');
  store.set('tok', { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + ((j.expires_in || 3600) - 60) * 1000 });
}
/** Call on the inbox page: finishes a Microsoft sign in that has just come back. Returns an error message, or ''. */
export async function outlookHandleRedirect(): Promise<string> {
  const u = new URL(location.href), code = u.searchParams.get('code'), err = u.searchParams.get('error'); if (!code && !err) return '';
  const p = store.get('pkce'); store.set('pkce', null); history.replaceState(null, '', redirect());
  if (err) return 'Outlook sign in was not completed: ' + (u.searchParams.get('error_description') || err);
  if (!p || p.state !== u.searchParams.get('state')) return 'Outlook sign in could not be verified. Please try again.';
  try { await tokenRequest({ grant_type: 'authorization_code', code: code!, redirect_uri: redirect(), code_verifier: p.verifier }); return ''; } catch (e: any) { return 'Outlook sign in failed: ' + e.message; }
}
async function token(): Promise<string | null> {
  const t = store.get('tok'); if (!t) return null; if (Date.now() < t.exp) return t.access; if (!t.refresh) { store.set('tok', null); return null; }
  try { await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh }); return store.get('tok').access; } catch { store.set('tok', null); return null; }
}
export const outlookConnected = () => !!store.get('tok');
export function outlookSignOut() { store.set('tok', null); }
async function graph(path: string) {
  const t = await token(); if (!t) throw new Error('signed-out');
  const r = await fetch('https://graph.microsoft.com/v1.0' + path, { headers: { Authorization: 'Bearer ' + t, Prefer: 'outlook.body-content-type="text"' } });
  if (r.status === 401) { store.set('tok', null); throw new Error('signed-out'); }
  if (!r.ok) throw new Error('Outlook returned an error (' + r.status + ')'); return r.json();
}
/** Emails already turned into tasks, remembered per person on this device (as on V13). */
export const outlookTasked = (who: string): string[] => { try { return JSON.parse(localStorage.getItem('jfm_olTasked_' + who) || '[]'); } catch { return []; } };
export const outlookMarkTasked = (who: string, id: string) => { try { localStorage.setItem('jfm_olTasked_' + who, JSON.stringify([...outlookTasked(who).filter(x => x !== id), id].slice(-500))); } catch { /* full */ } };
export async function outlookMe(): Promise<string> { const j = await graph('/me?$select=displayName,mail,userPrincipalName'); return `${j.displayName} (${j.mail || j.userPrincipalName})`; }
export async function outlookMessages(): Promise<OlMessage[]> {
  const j = await graph('/me/mailFolders/inbox/messages?$top=25&$select=id,subject,from,receivedDateTime,bodyPreview,webLink,isRead&$orderby=receivedDateTime desc');
  return (j.value ?? []).map((m: any) => ({ id: m.id, subject: m.subject || '(no subject)', from: m.from?.emailAddress?.name ?? '', email: m.from?.emailAddress?.address ?? '', received: m.receivedDateTime, preview: m.bodyPreview, webLink: m.webLink, read: m.isRead }));
}
export async function outlookBody(id: string): Promise<string> { const j = await graph(`/me/messages/${encodeURIComponent(id)}?$select=body`); return (j.body?.content ?? '').trim(); }
