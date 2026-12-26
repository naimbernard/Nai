import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Activity } from '../core/models';
import { describe, isFinance, isWorks, stamp } from './changes';
import { tick } from './feel';

/** Which saves are money (instead of Blockman) or works (instead of Asana), and the table each one writes. */
const TRACK: Record<string, (args: any[]) => string | null> = {
  createTask: () => 'tasks', updateTask: () => 'tasks',
  addStep: () => 'task_steps', setStep: () => 'task_steps', deleteStep: () => 'task_steps',
  addNote: () => 'task_notes', addFile: () => 'task_files',
  applyAccounts: () => 'accounts_versions', saveBankAccount: () => 'bank_accounts', saveContractor: () => 'contractors',
  insert: a => a[0], update: a => a[0], remove: a => a[0],
};
const WAIT = 8000;

type Pending = { id: number; table: string; timer?: ReturnType<typeof setTimeout> };
export type Confirmed = { text: string; at: string; more: number; area: 'Money' | 'Works'; seq: number | null };

/**
 * Every money or works change is confirmed back by the database itself, with its exact time.
 * A save that the database has not confirmed within a few seconds is flagged, never assumed.
 */
class LiveHub {
  private n = 0;
  private pending: Pending[] = [];
  private batch: Activity[] = [];
  private flushT?: ReturnType<typeof setTimeout>;
  private hideT?: ReturnType<typeof setTimeout>;
  readonly last = signal<Confirmed | null>(null);
  readonly waiting = signal(0);
  readonly unconfirmed = signal<string | null>(null);
  readonly today = signal<Confirmed[]>([]);

  /** Wraps the data service so every tracked save waits for its confirmation. */
  wrap<T extends object>(api: T): T {
    return new Proxy(api, {
      get: (t, k) => {
        const v = Reflect.get(t, k, t);
        if (typeof v !== 'function') return v;
        const table = typeof k === 'string' ? TRACK[k] : undefined;
        if (!table) return v.bind(t);
        return (...args: any[]) => {
          const tb = table(args);
          if (!tb || !(isFinance(tb) || isWorks(tb))) return v.apply(t, args);
          const p: Pending = { id: ++this.n, table: tb };
          this.pending.push(p); this.waiting.set(this.pending.length);
          const out = v.apply(t, args) as Promise<unknown>;
          Promise.resolve(out).then(() => {
            if (!this.pending.includes(p)) return;
            p.timer = setTimeout(() => { this.drop(p); this.unconfirmed.set('Saved, but the database has not confirmed it yet. Check your connection before relying on it; it appears in Sync activity once confirmed.'); }, WAIT);
          }, () => this.drop(p));
          return out;
        };
      },
    });
  }
  private drop(p: Pending) { clearTimeout(p.timer); this.pending = this.pending.filter(x => x !== p); this.waiting.set(this.pending.length); }

  /** The database has written one of your changes. */
  confirm(a: Activity) {
    if (!(isFinance(a.table_name) || isWorks(a.table_name))) return;
    const p = this.pending.find(x => x.table === a.table_name) ?? this.pending.find(x => isWorks(x.table) === isWorks(a.table_name));
    if (p) this.drop(p);
    if (!this.pending.length) this.unconfirmed.set(null);
    this.batch.push(a);
    clearTimeout(this.flushT); this.flushT = setTimeout(() => this.flush(), 400);
  }
  private flush() {
    const list = this.batch; this.batch = []; if (!list.length) return;
    const main = list.find(a => a.table_name === 'tasks' || a.table_name === 'invoices' || a.table_name === 'accounts_versions') ?? list[0];
    const newest = list.reduce((m, a) => (a.at > m.at ? a : m), list[0]);
    const c: Confirmed = { text: describe(main), at: newest.at, more: list.length - 1, area: isFinance(main.table_name) ? 'Money' : 'Works', seq: newest.seq ?? null };
    this.last.set(c); this.today.update(l => [c, ...l].slice(0, 30)); tick();
    clearTimeout(this.hideT); this.hideT = setTimeout(() => this.last.set(null), 7000);
  }
  reset() { this.pending.forEach(p => clearTimeout(p.timer)); this.pending = []; this.waiting.set(0); this.unconfirmed.set(null); this.last.set(null); this.today.set([]); }
}
export const live = new LiveHub();

/** The confirmation strip: green when the database confirms, amber when it has not. */
@Component({
  selector: 'app-live',
  template: `
    @if (live.unconfirmed(); as u) {
      <button class="live warn" role="alert" (click)="live.unconfirmed.set(null)"><b>Not confirmed live</b><span>{{ u }}</span></button>
    } @else if (live.last(); as c) {
      <button class="live ok" role="status" (click)="open()" title="Open Sync activity">
        <b>✓ Confirmed live · {{ c.area }}</b>
        <span>{{ c.text }}{{ c.more ? ' and ' + c.more + ' more' : '' }}</span>
        <small>{{ stamp(c.at) }}{{ c.seq ? ' · record ' + c.seq : '' }}</small>
      </button>
    }`,
  /* V20.8: no grey "Saving… waiting for the database" strip. Changes show at once; the green confirmation follows,
     and the amber warning still appears if the database has not confirmed a save within 8 seconds. */
  styles: [`
    :host { position: fixed; left: 50%; transform: translateX(-50%); bottom: calc(76px + env(safe-area-inset-bottom)); z-index: 30000; width: min(560px, calc(100vw - 24px)); pointer-events: none; }
    .live { pointer-events: auto; width: 100%; display: flex; flex-direction: column; gap: 2px; text-align: left; border: 0; border-radius: 12px; padding: 10px 14px; font: 13px var(--body); box-shadow: 0 8px 24px rgba(0,0,0,.18); cursor: pointer; animation: up .25s ease-out; }
    .live b { font-weight: 700; font-size: 12px; letter-spacing: .02em; } .live small { opacity: .8; font-size: 12px; font-variant-numeric: tabular-nums; }
    .ok { background: #1f6b45; color: #fff; } .warn { background: #e2a23b; color: #2c2100; } .wait { background: var(--surface); color: var(--ink); border: 1px solid var(--line); cursor: default; }
    @keyframes up { from { transform: translateY(8px); opacity: 0; } to { transform: none; opacity: 1; } }
  `],
})
export class LiveComponent {
  readonly live = live;
  readonly stamp = stamp;
  private router = inject(Router);
  open() { this.live.last.set(null); this.router.navigate(['/activity']); }
}
