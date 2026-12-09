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
    const perm = await PushNotifications.requestPermissions(); if (perm.receive !== 'granted') return { ok: false, msg: 'Alerts are turned off for JFM in your phone settings.' };
    const token = await new Promise<string>(res => { PushNotifications.addListener('registration', t => res(t.value)); PushNotifications.addListener('registrationError', () => res('')); PushNotifications.register(); });
    return token ? { ok: true, msg: 'Phone alerts are on.', token } : { ok: false, msg: 'This phone could not register for alerts.' };
  }
  if (!('Notification' in window)) return { ok: false, msg: 'This browser cannot show alerts. On iPhone, add JFM to your Home Screen first.' };
  const r = await Notification.requestPermission();
  return r === 'granted' ? { ok: true, msg: 'Alerts are on while JFM is open, including in the background.' } : { ok: false, msg: 'Alerts were blocked. Allow notifications for this site in the browser settings.' };
}

/** Shows a phone or desktop alert when JFM is in the background and alerts are on. */
export async function alertNow(prefs: Prefs | undefined, title: string, body: string) {
  if (!prefs?.phoneAlerts || isNative() || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) await reg.showNotification(title, { body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'jfm' }); else new Notification(title, { body, icon: 'icon-192.png' }); } catch { /* not allowed */ }
}
