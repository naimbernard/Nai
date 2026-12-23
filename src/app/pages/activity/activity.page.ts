import { concerns, serial } from '../../shared/fresh';
import { TopComponent } from '../../shared/top.component';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { IonButton, IonButtons, IonContent, IonHeader, IonMenuButton, IonToolbar } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Activity, Building, isTop, LedgerCheck, Profile } from '../../core/models';
import { areaOf, changes, describe, isFinance, isWorks, stamp } from '../../shared/changes';
import { Session } from '../../core/session';
import { live } from '../../shared/live';
import { Ui } from '../../shared/ui';

/** Sync activity, as on V13: every change across your buildings, newest first, filterable by area. */
@Component({
  selector: 'app-activity',
  imports: [TopComponent, IonButton, IonHeader, IonToolbar, IonButtons, IonMenuButton, IonContent],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="Sync activity" sub="Every change, who made it and the exact time the database confirmed it." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      <div class="card-pad lead">
        <h2>The record of truth</h2>
        <p>Works and money are run here now, instead of Asana and Blockman. Every change is written by the database itself with the old and new values, who did it and the time to the second. Entries are sealed in order, so nothing can be edited or removed afterwards without it showing.</p>
        @if (top()) {
          <div class="check">
            @if (check(); as c) {
              @if (c.intact) { <span class="pill ok">✓ Intact</span> <span>{{ c.entries }} changes checked{{ c.last_at ? ', latest ' + stamp(c.last_at) : '' }}.</span> }
              @else { <span class="pill bad">Broken at record {{ c.broken_at }}</span> <span>A past entry was altered outside the platform. Tell your IT contact and the auditor.</span> }
            }
            <ion-button size="small" fill="outline" (click)="verify()" [disabled]="checking()">{{ checking() ? 'Checking…' : 'Check the record now' }}</ion-button>
          </div>
        }
        @if (live.today().length) { <p class="small muted">{{ live.today().length }} of your changes confirmed live this session.</p> }
      </div>
      <div class="card-pad">
        <div class="row-head"><h2>Changes ({{ shown().length }})</h2>
          <div class="filters">
            @for (k of kinds; track k) { <button class="chip" [class.on]="kind() === k" (click)="kind.set(k)">{{ k }}</button> }
            <select [value]="area()" (change)="area.set($any($event.target).value)" aria-label="Area"><option value="">All areas</option>@for (a of areas(); track a) { <option [value]="a">{{ a }}</option> }</select>
          </div></div>
        @for (a of shown(); track a.id) {
          <div class="row">
            <span class="pill">{{ areaOf(a) }}</span> <b>{{ describe(a) }}</b>
            @for (c of diff(a); track c.field) { <div class="chg"><span>{{ c.field }}</span> <s>{{ c.from }}</s> → <b>{{ c.to }}</b></div> }
            <div class="small muted">{{ bname(a.building_id) }}{{ a.building_id ? ' · ' : '' }}{{ who(a.actor_id) }} · <span class="ts">{{ stamp(a.at) }}</span>{{ a.seq ? ' · record ' + a.seq : '' }}</div>
          </div>
        } @empty { <p class="muted">No changes yet.</p> }
      </div>
    </div>
  </ion-content>`,
  styles: [`.row { border-top: 1px solid var(--line); padding: 10px 0; } .lead p { margin: 6px 0; } .check { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 10px; }
    .pill.ok { background: #1f6b45; color: #fff; } .pill.bad { background: #c9414f; color: #fff; } .chg { font-size: 13px; margin: 3px 0 0 4px; } .chg span { color: var(--muted); margin-right: 6px; } .chg s { opacity: .7; margin-right: 4px; } .chg b { margin-left: 4px; } .ts { font-variant-numeric: tabular-nums; }
    .filters { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; } .chip { border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 16px; padding: 5px 12px; font: 13px var(--body); cursor: pointer; } .chip.on { background: var(--brand); border-color: var(--brand); color: #fff; }
    select { font: inherit; padding: 7px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); }`],
})
export class ActivityPage implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private session = inject(Session);
  private ui = inject(Ui);
  readonly live = live; readonly stamp = stamp; readonly describe = describe; readonly areaOf = areaOf;
  readonly kinds = ['All', 'Money', 'Works'] as const;
  readonly kind = signal<'All' | 'Money' | 'Works'>('All');
  readonly list = signal<Activity[]>([]); readonly buildings = signal<Building[]>([]); readonly people = signal<Profile[]>([]); readonly area = signal('');
  readonly top = computed(() => isTop(this.session.me()));
  readonly check = signal<LedgerCheck | null>(null); readonly checking = signal(false);
  readonly areas = computed(() => [...new Set(this.list().map(a => areaOf(a)))].sort());
  readonly shown = computed(() => this.list().filter(a => (!this.area() || areaOf(a) === this.area())
    && (this.kind() === 'All' || (this.kind() === 'Money' ? isFinance(a.table_name) : isWorks(a.table_name)))));
  private off?: () => void;
  async ngOnInit() { await this.load(); this.off = this.api.onChange(t => { if (t !== 'notifications' && t !== 'notice_reads' && t !== 'poll_votes') this.load(); }); }
  ngOnDestroy() { this.off?.(); }
  async load() { const [a, b, p] = await Promise.all([this.api.activity({ limit: 300 }), this.api.buildings(), this.api.people()]); this.list.set(a); this.buildings.set(b); this.people.set(p); }
  async verify() { this.checking.set(true); try { this.check.set(await this.api.verifyLedger()); } catch (e: any) { this.check.set(null); this.ui.say(e?.message ?? 'Could not check the record.', true); } finally { this.checking.set(false); } }
  diff(a: Activity) { return changes(a, id => this.people().find(p => p.id === id)?.short_name ?? 'someone'); }
  bname(id: string | null) { return this.buildings().find(b => b.id === id)?.name ?? ''; }
  who(id: string | null) { const p = this.people().find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'The system'; }
}
