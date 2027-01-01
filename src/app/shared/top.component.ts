import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { DataApi } from '../core/api';
import { Building } from '../core/models';
import { Session } from '../core/session';
import { Ui } from './ui';
import { openLink } from './goto';

/** The page heading as on V13: big title, a line under it, Go to, Reset demo and Sign out. */
@Component({
  selector: 'app-top',
  template: `
  <div class="top">
    <div class="tl"><h1>{{ title() }}</h1>@if (sub()) { <p class="muted">{{ sub() }}</p> }</div>
    <div class="controls">
      <label class="goto">Go to
        <select (change)="go($any($event.target).value)" [value]="here()" aria-label="Go to">
          <option value="/">{{ session.auditor() ? 'Accounts to audit' : 'Portfolio' }}</option>
          @if (session.canEdit()) { <option value="/inbox">Inbox</option><option value="/my-tasks">My tasks</option> }
          @for (b of buildings(); track b.id) { <option [value]="'/buildings/' + b.id">{{ b.name }}</option> }
          <option value="/settings">User settings</option>
        </select>
      </label>
      @if (api.demo) { <button class="lightbtn" (click)="reset()">Reset demo</button> }
      <button class="lightbtn" (click)="session.signOut()">Sign out</button>
    </div>
  </div>
  @if (api.demo && session.staff()) {
    <div class="banners"><div class="demo" role="note"><span class="dot"></span><b>Demo</b><span class="txt">@if (noDb) { The live database is not set up yet, so this runs as the demo. } Changes stay on this device, figures are fictional and nothing is really sent. The live version shares every change with everyone in seconds.</span></div></div>
  }`,
  styles: [`
    :host { display: block; flex: 1; min-width: 0; }
    .top { display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; flex-wrap: wrap; padding: 6px 70px 6px 12px; }
    h1 { font: 700 26px var(--display); margin: 0 0 2px; color: var(--ink); } .tl p { margin: 0; font-size: 14px; }
    .controls { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; }
    .goto { display: flex; flex-direction: column; gap: 3px; font-weight: 600; font-size: 12px; color: var(--ink); }
    select { font: inherit; font-size: 13px; color: var(--ink); background: var(--surface); padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; min-width: 170px; }
    .banners { padding: 10px 70px 2px 12px; }
    .demo { display: flex; align-items: baseline; gap: 8px; padding: 8px 12px; border-radius: 10px; background: var(--warn-bg); color: var(--warn); font-size: 13px; line-height: 1.4; }
    .demo b { font-weight: 700; } .dot { width: 8px; height: 8px; border-radius: 50%; background: #e2a23b; flex: none; transform: translateY(-1px); }
    @media (max-width: 860px) { .banners { padding: 6px 12px 0 0; } .demo .txt { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; } }
    .lightbtn { border: 0; background: var(--accent-soft); color: var(--accent); padding: 9px 14px; border-radius: 8px; font: 600 13px var(--body); cursor: pointer; }
    @media (max-width: 860px) { .controls { display: none; } .top { padding-right: 60px; } h1 { font-size: 22px; } }`],
})
export class TopComponent implements OnInit {
  readonly api = inject(DataApi);
  readonly session = inject(Session);
  readonly noDb = !!(window as any).__jfmNoDb;
  private router = inject(Router);
  private ui = inject(Ui);
  readonly title = input.required<string>();
  readonly sub = input<string>('');
  readonly buildings = signal<Building[]>([]);
  readonly here = computed(() => this.router.url.split('?')[0]);
  async ngOnInit() { this.buildings.set(await this.api.buildings().catch(() => [])); }
  go(url: string) { if (url) openLink(this.router, url); }
  async reset() {
    if (!await this.ui.sure('Reset the demo?', [['What happens', 'Every change made on this device goes back to the starting demo data.']], 'Yes, reset')) return;
    (this.api as any).reset?.(); location.reload();
  }
}
