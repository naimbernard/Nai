import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, CanMatchFn, Router } from '@angular/router';
import { Session } from './session';

export const signedIn: CanActivateFn = async () => {
  const s = inject(Session), r = inject(Router);
  if (!(await s.restore())) return r.parseUrl('/login');
  if (s.me()?.role === 'contractor') return r.parseUrl('/contractor');   // contractors only ever see their own account
  if (s.me()?.rmc) return r.parseUrl('/rmc');                             // V19: an RMC account has its own portal
  return true;
};
/** V21.1: an auditor has their own first page, a building's accounts, and their settings. Nothing else. */
export const auditorHome: CanMatchFn = async () => { const s = inject(Session); await s.restore(); return s.auditor(); };
export const auditorPaths: CanActivateChildFn = async (_r, st) => {
  const s = inject(Session), r = inject(Router); await s.restore(); if (!s.auditor()) return true;
  return /^\/($|\?|settings|buildings\/)/.test(st.url) ? true : r.parseUrl('/');
};
/** V19: the RMC portal: RMC accounts only. */
export const rmcOnly: CanActivateFn = async () => {
  const s = inject(Session), r = inject(Router);
  if (!(await s.restore())) return r.parseUrl('/login');
  return s.me()?.rmc ? true : r.parseUrl('/');
};
/** The contractor's own account: contractors only. */
export const contractorOnly: CanActivateFn = async () => {
  const s = inject(Session), r = inject(Router);
  if (!(await s.restore())) return r.parseUrl('/login');
  return s.me()?.role === 'contractor' ? true : r.parseUrl('/');
};
export const signedOut: CanActivateFn = async () => {
  const s = inject(Session), r = inject(Router);
  return (await s.restore()) ? r.parseUrl('/') : true;
};
