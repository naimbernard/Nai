import { Component, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { spotlight } from '../../shared/spot';
import { serial } from '../../shared/fresh';
import { BUILDING_STEPS, left, Step, stepUrl } from '../../shared/setup-steps';
/** V23: what this building still needs before it is ready. Gone once nothing is missing. */
@Component({
  selector: 'app-setup-card', imports: [IonButton],
  template: `@if (todo().length) { <div class="card-pad"><div class="h"><h2>Building set up</h2><span class="pill warning">{{ n - todo().length }} of {{ n }}</span></div>
    @for (s of todo(); track s.k) { <div class="r"><div><b>{{ s.n }}</b><div class="wy">{{ s.why }} For: {{ s.who.toLowerCase() === 'ceo' ? 'CEO' : s.who.toLowerCase() }}.</div></div><ion-button size="small" fill="outline" (click)="go(s)" [attr.aria-label]="s.btn + ': ' + s.n">{{ s.btn }}</ion-button></div> }</div> }`,
  styles: [`.wy { font-size: 13px; color: var(--muted); } ion-button { white-space: nowrap; flex: none; } .h { display: flex; justify-content: space-between; align-items: center; } .h h2 { margin: 0 0 6px; } .r { display: flex; justify-content: space-between; align-items: center; gap: 12px; border-top: 1px solid var(--line); padding: 9px 0; }`],
})
export class SetupCardComponent implements OnDestroy {
  private readonly _serial = serial(this, 'load' as any); private api = inject(DataApi); private router = inject(Router);
  readonly b = input.required<string>(); readonly todo = signal<Step[]>([]); readonly n = BUILDING_STEPS.length;
  private off = this.api.onChange(t => { if (['buildings', 'units', 'budget_lines', 'building_forms', 'compliance', 'bank_accounts', 'apportionments', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); } ngOnDestroy() { this.off(); }
  async load() { const s = await this.api.setupStatus().catch(() => null), me = s?.buildings.find(x => x.id === this.b()); this.todo.set(me ? left(BUILDING_STEPS, me.steps) : []); }
  async go(s: Step) { await this.router.navigateByUrl(stepUrl(s, this.b())); spotlight(s.spot); }
}
