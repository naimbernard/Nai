import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Session } from './session';

export const signedIn: CanActivateFn = async () => {
  const s = inject(Session), r = inject(Router);
  return (await s.restore()) ? true : r.parseUrl('/login');
};
export const signedOut: CanActivateFn = async () => {
  const s = inject(Session), r = inject(Router);
  return (await s.restore()) ? r.parseUrl('/') : true;
};
