import { unsubscribeClosedAlerts } from '../shared/native';
import { applyPrefs } from '../shared/prefs';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { DataApi } from './api';
import { isFinanceLead, isStaff, isTop, Profile, ROLE_NAME } from './models';

/** Who is signed in, shared by every page. */
@Injectable({ providedIn: 'root' })
export class Session {
  private api = inject(DataApi);
  private router = inject(Router);
  readonly me = signal<Profile | null>(null);
  readonly ready = signal(false);
  readonly staff = computed(() => isStaff(this.me()));
  readonly top = computed(() => isTop(this.me()));
  /** V21.1: an auditor's account: sees the accounts, changes nothing. */
  readonly auditor = computed(() => this.me()?.finance === 'auditor');
  readonly canEdit = computed(() => this.staff() && !this.auditor());
  /** V21: the accountant, the CEO, a senior manager or a master admin. */
  readonly finance = computed(() => isFinanceLead(this.me()));
  readonly label = computed(() => { const m = this.me(); return m ? `${m.short_name} (${m.title || ROLE_NAME[m.role]})` : ''; });

  async restore() { if (!this.ready()) { this.me.set(await this.api.restore()); this.ready.set(true); if (this.me()?.prefs) applyPrefs(this.me()!.prefs); } return this.me(); }
  async signIn(user: string, password: string, keep = false) { this.me.set(await this.api.signIn(user, password, keep)); if (this.me()?.prefs) applyPrefs(this.me()!.prefs); }
  /** Master admins: switch to another account and back. Pages reload so every list follows that account's access. */
  async viewAs(id: string) {
    const was = this.api.viewingFrom();
    try { this.me.set(await this.api.viewAs(id)); }
    catch (e) { if (was && !this.api.viewingFrom()) setTimeout(() => location.reload(), 1800); throw e; } // back as yourself after a failed switch
    await this.router.navigateByUrl('/', { onSameUrlNavigation: 'reload' }); location.reload();
  }
  async backToMe() { this.me.set(await this.api.backToMe()); await this.router.navigateByUrl('/'); location.reload(); }
  async signOut() { if (!this.api.viewingFrom()) await unsubscribeClosedAlerts(ep => this.api.dropPush(ep)); await this.api.signOut(); this.me.set(null); await this.router.navigateByUrl('/login'); }
}
