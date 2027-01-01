import { signal } from '@angular/core';
import { Router } from '@angular/router';
import { spotlight } from './spot';

/** V23.3: one way to open a link to an exact item (notifications, set up steps, search). The router ignores a link to the
    address you are already on, so pages also listen here and always switch to the right tab and show the item. */
export const arrival = signal<{ url: string; n: number }>({ url: '', n: 0 });

export async function openLink(router: Router, url: string) {
  await router.navigateByUrl(url);
  arrival.set({ url, n: arrival().n + 1 });
  spotlight(linkParam('spot', url));
}
/** A value from a link, or from the address the page was opened on. */
export function linkParam(k: string, url = location.href): string | null {
  const q = url.split('?').slice(1).join('?'); return q ? new URLSearchParams(q.split('#')[0]).get(k) : null;
}
export const linkPath = (url: string) => url.split(/[?#]/)[0];
