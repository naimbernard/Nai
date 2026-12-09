import { Component, inject } from '@angular/core';
import { Period, PERIODS } from './period';

/** Period filter: one compact pill, label and choice together. */
@Component({
  selector: 'app-period',
  template: `<label class="per"><span>Period</span>
    <select [value]="p.value()" (change)="p.set($any($event.target).value)" aria-label="Period">
      @for (o of opts; track o[0]) { <option [value]="o[0]" [selected]="o[0] === p.value()">{{ o[1] }}</option> }
    </select></label>`,
  styles: [`
    :host { display: inline-flex; max-width: 100%; }
    .per { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 6px 0 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--muted); font: 600 13px var(--body); cursor: pointer; max-width: 100%; }
    .per:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    select { appearance: none; -webkit-appearance: none; border: 0; background: transparent url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%23888'/%3E%3C/svg%3E") no-repeat right 10px center; color: var(--ink); font: 600 14px var(--body); padding: 8px 28px 8px 0; cursor: pointer; outline: none; min-width: 0; text-overflow: ellipsis; }
    select option { color: #222; background: #fff; }
  `],
})
export class PeriodComponent { readonly p = inject(Period); readonly opts = PERIODS; }
