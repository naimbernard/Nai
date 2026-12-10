import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Session } from './session';

export const signedIn: CanActivateFn = async () => {
  const s = inject(Session), r = inject(Router);
  if (!(await s.restore())) return r.parseUrl('/login');
  return s.me()?.role === 'contractor' ? r.parseUrl('/contractor') : true;   // contractors only ever see their own account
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
