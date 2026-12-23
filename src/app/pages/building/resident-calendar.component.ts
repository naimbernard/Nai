import { concerns, serial } from '../../shared/fresh';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { DataApi } from '../../core/api';
import { Building } from '../../core/models';
import { fmtDate, today } from '../../shared/format';

interface REv { id: string; kind: string; title: string; details: string | null; date: string; ends: string | null; every: string | null; blocks: string | null; work?: boolean; }

/** V19: a resident's calendar: events the team has shared with them (whole building or their block) and works due. */
@Component({
  selector: 'app-resident-calendar',
  template: `
  <div class="card-pad">
    <h2>{{ b().name }} calendar</h2>
    <p class="muted small">Dates the team has shared with you: works, access needed, consultations and meetings.</p>
    @if (now().length) {
      <h3>Happening now</h3>
      @for (e of now(); track e.id) { <ng-container [ngTemplateOutlet]="row" [ngTemplateOutletContext]="{ $implicit: e }" /> }
    }
    @for (g of groups(); track g.m) {
      <h3>{{ g.m }}</h3>
      @for (e of g.ev; track e.id) {
        <div class="ev" [class.work]="e.work">
          <div class="dt"><b>{{ day(e.date) }}</b><span>{{ mon(e.date) }}</span></div>
          <div class="bd"><div><b>{{ e.title }}</b> <span class="pill">{{ e.kind }}</span></div>
            <div class="small muted">{{ e.ends ? 'From ' + fmtDate(e.date) + ' to ' + fmtDate(e.ends) + ' (' + days(e) + ' days)' : fmtDate(e.date) }}{{ e.every === 'year' ? ' · every year' : '' }}{{ e.blocks ? ' · ' + e.blocks : '' }}</div>
            @if (e.details) { <p class="small">{{ e.details }}</p> }</div>
        </div>
      }
    } @empty { @if (!now().length) { <p class="muted">Nothing on the calendar at the moment.</p> } }
  </div>
  <ng-template #row let-e>
    <div class="ev live"><div class="dt"><b>{{ left(e) }}</b><span>days left</span></div>
      <div class="bd"><div><b>{{ e.title }}</b> <span class="pill">{{ e.kind }}</span></div>
        <div class="small muted">From {{ fmtDate(e.date) }} to {{ fmtDate(e.ends) }}{{ e.blocks ? ' · ' + e.blocks : '' }}</div>
        <div class="bar"><span [style.width.%]="done(e)"></span></div>
        @if (e.details) { <p class="small">{{ e.details }}</p> }</div></div>
  </ng-template>`,
  imports: [NgTemplateOutlet],
  styles: [`h3 { font-size: 14px; margin: 16px 0 6px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
    .ev { display: flex; gap: 12px; padding: 10px 0; border-top: 1px solid var(--line); } .ev.live { border: 1px solid var(--accent); border-radius: 10px; padding: 10px; margin-bottom: 6px; }
    .dt { width: 52px; flex: none; text-align: center; background: var(--surface-2, rgba(127,127,127,.08)); border-radius: 8px; padding: 4px 0; display: flex; flex-direction: column; } .dt b { font-size: 18px; } .dt span { font-size: 11px; color: var(--muted); text-transform: uppercase; }
    .ev.work .dt { background: color-mix(in srgb, var(--accent) 14%, transparent); } .bd { flex: 1; } .bd p { margin: 4px 0 0; } .pill { margin-left: 4px; }
    .bar { height: 6px; border-radius: 99px; background: var(--line); overflow: hidden; margin: 6px 0 0; } .bar span { display: block; height: 100%; background: var(--accent); }`],
})
export class ResidentCalendarComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  readonly b = input.required<Building>();
  readonly list = signal<REv[]>([]); readonly fmtDate = fmtDate;
  readonly now = computed(() => this.list().filter(e => e.ends && e.date <= today() && e.ends >= today()));
  readonly groups = computed(() => {
    const up = this.list().filter(e => (e.ends ?? e.date) >= today() && !(e.ends && e.date <= today())), out: { m: string; ev: REv[] }[] = [];
    for (const e of up) { const m = new Date(e.date + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); let g = out.find(x => x.m === m); if (!g) out.push(g = { m, ev: [] }); g.ev.push(e); }
    return out;
  });
  private off = this.api.onChange(t => { if (['key_dates', 'tasks', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { this.list.set(await this.api.residentCalendar(this.b().id).catch(() => [])); }
  day(d: string) { return +d.slice(8, 10); }
  mon(d: string) { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'short' }); }
  days(e: REv) { return Math.round((Date.parse(e.ends! + 'T12:00:00Z') - Date.parse(e.date + 'T12:00:00Z')) / 864e5) + 1; }
  left(e: REv) { return Math.max(0, Math.round((Date.parse(e.ends! + 'T12:00:00Z') - Date.parse(today() + 'T12:00:00Z')) / 864e5)); }
  done(e: REv) { const t = this.days(e); return Math.min(100, Math.round(((t - this.left(e)) / t) * 100)); }
}
