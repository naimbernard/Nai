import { Component, computed, input, output } from '@angular/core';
import { IonItem } from '@ionic/angular';
import { STAGES, Task } from '../core/models';
import { dueText, PRIORITY_COLOR } from './format';
import { kindOf } from './work-kind';

@Component({
  selector: 'app-task-card',
  imports: [IonItem],
  template: `
  <ion-item button detail="false" lines="none" (click)="open.emit()" [class.done]="task().stage === 4" [class.crit]="task().priority === 'Critical' && task().stage < 4">
    @if (canTick()) {
      <button slot="start" class="tick" [class.on]="task().stage === 4" [attr.aria-label]="task().stage === 4 ? 'Reopen ' + task().title : 'Mark ' + task().title + ' done'"
        (click)="$event.stopPropagation(); tick.emit()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
    }
    <div class="tkb">
      <h4>{{ task().title }}</h4>
      <p class="meta"><span [class]="'due ' + due().tone">{{ due().text }}</span> · {{ stage() }}@if (task().priority === 'High' || task().priority === 'Critical') { · <span [class]="'pr ' + task().priority">{{ task().priority }} priority</span> }@if (buildingName()) { · {{ buildingName() }} }</p>
      <div class="bar slim"><span [style.width.%]="(task().stage + 1) * 20"></span></div>
      <div class="foot"><span class="small muted">{{ task().ref ? task().ref + ' · ' : '' }}{{ isTask() ? 'Task' : task().category }}@if (order() !== null) { · <span [class.wo]="order()">{{ order() ? 'Works order ' + order() : 'No order yet' }}</span> } · {{ task().visibility === 'Residents' ? 'All residents' : 'Staff only' }}</span><span class="det">Details</span></div>
    </div>
  </ion-item>`,
  styles: [`
    :host { display: block; }
    ion-item { --background: var(--surface); --border-radius: 12px; --padding-start: 16px; --inner-padding-end: 16px; --min-height: 0; border: 1px solid var(--line); border-radius: 12px; margin: 10px 0; --ripple-color: transparent; transition: border-color .2s, box-shadow .2s; }
    ion-item:hover { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent) inset; }
    ion-item.crit { border-left: 4px solid var(--crit); }
    .tkb { flex: 1; min-width: 0; padding: 14px 0; }
    h4 { margin: 2px 0 4px; font: 600 16px/1.35 var(--body); color: var(--ink); white-space: normal; }
    .meta { margin: 0; font-size: 13px; color: var(--muted); }
    .tick { flex: none; width: 36px; height: 36px; border-radius: 50%; border: 2px solid var(--muted); background: transparent; color: transparent; display: grid; place-items: center; cursor: pointer; margin: 14px 14px 0 0; align-self: flex-start; transition: background .15s, border-color .15s, color .15s; padding: 0; }
    .tick svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
    .tick:hover { border-color: var(--good); color: var(--good); } .tick.on { background: var(--good); border-color: var(--good); color: var(--bg); }
    .due.danger { color: var(--crit); font-weight: 600; } .due.warning { color: var(--warn); font-weight: 600; } .due.success { color: var(--good); }
    .pr { font-weight: 600; } .pr.Critical { color: var(--crit); } .pr.High { color: var(--warn); }
    .bar { background: var(--line); height: 5px; border-radius: 8px; overflow: hidden; margin: 8px 0 4px; } .bar span { display: block; height: 100%; background: var(--brand); }
    .wo { color: var(--ink); font-weight: 600; }
    .foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .det { background: var(--accent-soft); color: var(--accent); border-radius: 8px; padding: 4px 12px; font: 600 12px var(--body); }
    .done h4 { text-decoration: line-through; opacity: .6; }`],
})
export class TaskCardComponent {
  readonly task = input.required<Task>();
  readonly canTick = input(false);
  readonly buildingName = input<string | null>(null);
  /** V23.11: the works order number, '' for a work without one, null to leave it out. */
  readonly order = input<string | null>(null);
  readonly isTask = computed(() => !!this.task().building_id && kindOf(this.task()) === 'Task');
  readonly open = output<void>();
  readonly tick = output<void>();
  readonly due = computed(() => dueText(this.task().due, this.task().stage === 4));
  readonly stage = computed(() => STAGES[this.task().stage]);
  readonly color = computed(() => PRIORITY_COLOR[this.task().priority]);
}
