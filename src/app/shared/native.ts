import { CO } from './company';
import { isApple } from './device';
import { Capacitor } from '@capacitor/core';
import { Prefs } from '../core/models';

/** True inside the iPhone or Android app. */
export const isNative = () => Capacitor.isNativePlatform();

/** Opens the phone camera in the native app and returns the photo as a file. On the web the file input with capture does this instead. */
export async function nativePhoto(): Promise<File | null> {
  if (!isNative()) return null;
  const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
  const p = await Camera.getPhoto({ resultType: CameraResultType.Uri, source: CameraSource.Camera, quality: 80, saveToGallery: false });
  if (!p.webPath) return null;
  const blob = await (await fetch(p.webPath)).blob();
  return new File([blob], `photo-${Date.now()}.${p.format || 'jpeg'}`, { type: blob.type || 'image/jpeg' });
}

/** Phone alerts. Asks permission and, in the native app, registers for push. Returns a message for the person. */
export async function enableAlerts(): Promise<{ ok: boolean; msg: string; token?: string }> {
  if (isNative()) {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const perm = await PushNotifications.requestPermissions(); if (perm.receive !== 'granted') return { ok: false, msg: 'Alerts are turned off for ' + CO.short + ' in your phone settings.' };
    const token = await new Promise<string>(res => { PushNotifications.addListener('registration', t => res(t.value)); PushNotifications.addListener('registrationError', () => res('')); PushNotifications.register(); });
    return token ? { ok: true, msg: 'Phone alerts are on.', token } : { ok: false, msg: 'This phone could not register for alerts.' };
  }
  if (!('Notification' in window)) return { ok: false, msg: isApple() ? 'Add ' + CO.short + ' to your Home Screen first, then open it from there.' : 'This browser cannot show alerts. Use Chrome or Edge.' };
  const r = await Notification.requestPermission();
  if (r !== 'granted') return { ok: false, msg: 'Alerts were blocked. Allow notifications for this site in the browser settings.' };
  return { ok: true, msg: 'Alerts are on while ' + CO.short + ' is open, including in the background.' };
}

/** V15.2: subscribes this browser to alerts that arrive when JFM is closed. Needs the public key from the live database. */
export async function subscribeClosedAlerts(publicKey: string | null, save: (ep: string, key: string, auth: string, device: string) => Promise<void>): Promise<string> {
  if (isNative()) return '';
  if (!publicKey) return ' Alerts when ' + CO.short + ' is closed are not set up on this database yet; a master admin can switch them on in Settings.';
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return isApple() ? ' Add ' + CO.short + ' to your Home Screen and turn alerts on from there.' : ' This browser cannot get alerts when ' + CO.short + ' is closed. Use Chrome or Edge.';
  try {
    const reg = (await navigator.serviceWorker.getRegistration('/')) ?? await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready;
    const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - publicKey.length % 4) % 4)), c => c.charCodeAt(0));
    let old = await reg.pushManager.getSubscription();
    const was = old?.options.applicationServerKey ? new Uint8Array(old.options.applicationServerKey) : null;
    if (old && was && (was.length !== key.length || was.some((x, i) => x !== key[i]))) { await old.unsubscribe(); old = null; }   // made with earlier keys: it would never arrive
    const sub = old ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const j = sub.toJSON() as any; await save(sub.endpoint, j.keys.p256dh, j.keys.auth, navigator.userAgent.slice(0, 120));
    return ' You will also get them when ' + CO.short + ' is closed.';
  } catch { return ' Alerts when ' + CO.short + ' is closed could not be turned on for this browser.'; }
}

/** Stops alerts when closed on this browser. */
export async function unsubscribeClosedAlerts(drop: (ep: string) => Promise<void>) {
  try { const reg = await navigator.serviceWorker?.getRegistration('/'); const sub = await reg?.pushManager.getSubscription(); if (sub) { await drop(sub.endpoint).catch(() => null); await sub.unsubscribe(); } } catch { /* nothing to stop */ }
}

/** V23.1: this person turned alerts off on this device. */
let offHere = false;
export function setAlertsOff(v: boolean) { offHere = v; }

/** Shows a phone or desktop alert when JFM is in the background and alerts are on. */
export async function alertNow(prefs: Prefs | undefined, title: string, body: string) {
  if (!prefs?.phoneAlerts || offHere || isNative() || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (await reg?.pushManager?.getSubscription()) return;   // the server's alert reaches this device: not twice
    if (reg) await reg.showNotification(title, { body, icon: 'icon-192.png', badge: 'badge-96.png', tag: 'jfm' }); else new Notification(title, { body, icon: 'icon-192.png' }); } catch { /* not allowed */ }
}
