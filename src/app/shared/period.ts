import { Injectable, signal } from '@angular/core';
import { addDays } from './dates';
import { today } from './format';

export const PERIODS: [string, string][] = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months'], ['all', 'All time']];
/** The Period filter: starts on Last 30 days and is remembered while you move between pages. Downloads follow it too. */
@Injectable({ providedIn: 'root' })
export class Period {
  readonly value = signal<string>((() => { try { return sessionStorage.getItem('jfm_period') || '30'; } catch { return '30'; } })());
  set(v: string) { this.value.set(v); try { sessionStorage.setItem('jfm_period', v); } catch { /* private mode */ } }
  from() { const v = this.value(); return v === 'all' ? null : addDays(today(), -Number(v)); }
  name() { return PERIODS.find(p => p[0] === this.value())?.[1] ?? 'All time'; }
  file() { const v = this.value(); return v === 'all' ? 'all_time' : `last_${v}_days`; }
  /** True if the date (or timestamp) falls in the period. Missing dates always show. */
  in(d: string | null | undefined) { const f = this.from(); return !f || !d || d.slice(0, 10) >= f; }
}
