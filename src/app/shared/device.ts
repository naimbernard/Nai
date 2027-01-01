/** V23.1: what someone is using right now, so words about "this phone" show on phones and "this computer" on laptops and PCs. */
export type Device = 'phone' | 'tablet' | 'computer';
const touchMac = () => navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;   // an iPad says it is a Mac
export function deviceOf(ua: string): Device { return /iPad/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'tablet' : /iPhone|iPod|Android|Mobile/.test(ua) ? 'phone' : 'computer'; }
export const thisDevice = (): Device => touchMac() ? 'tablet' : deviceOf(navigator.userAgent);
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || touchMac();
/** "iPhone", "Android phone", "Windows computer", "Mac": for the list of someone's own devices. */
export function deviceName(ua: string | null): string {
  const u = ua ?? ''; if (!u) return 'Another device';
  return /iPhone|iPod/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? `Android ${deviceOf(u)}` : /Windows/.test(u) ? 'Windows computer' : /Macintosh/.test(u) ? 'Mac' : /CrOS/.test(u) ? 'Chromebook' : /Linux/.test(u) ? 'Linux computer' : 'Another device';
}
