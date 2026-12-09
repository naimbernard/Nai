import { Component, computed, input, output, signal } from '@angular/core';

export interface TaOption { value: string; label: string; hint?: string; disabled?: boolean; }

/** Type part of a name, then arrow down and Enter (or tap). Escape clears. Used on Team to add people and buildings. */
@Component({
  selector: 'app-typeahead',
  template: `
  <div class="ta">
    <input [placeholder]="placeholder()" [attr.aria-label]="placeholder()" [value]="q()" (input)="q.set($any($event.target).value); at.set(0); open.set(true)"
      (focus)="open.set(true)" (blur)="later()" (keydown)="key($event)" role="combobox" [attr.aria-expanded]="open() && shown().length > 0" autocomplete="off" />
    @if (open() && shown().length) {
      <ul role="listbox">
        @for (o of shown(); track o.value; let i = $index) {
          <li role="option" [class.on]="i === at()" [class.off]="o.disabled" [attr.aria-selected]="i === at()" (mousedown)="$event.preventDefault(); pick(o)">{{ o.label }}@if (o.hint) { <span>{{ o.hint }}</span> }</li>
        }
      </ul>
    }
  </div>`,
  styles: [`.ta { position: relative; display: inline-block; min-width: 220px; } input { width: 100%; border: 1px dashed var(--ion-color-medium); border-radius: 16px; padding: 5px 12px; font: inherit; font-size: 13px; background: transparent; color: inherit; }
    ul { position: absolute; z-index: 20; left: 0; right: 0; top: calc(100% + 4px); margin: 0; padding: 4px; list-style: none; background: var(--ion-background-color, #fff); border: 1px solid var(--ion-color-light-shade); border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.12); max-height: 260px; overflow: auto; }
    li { padding: 7px 10px; border-radius: 8px; cursor: pointer; font-size: 14px; } li span { color: var(--ion-color-medium); margin-left: 6px; font-size: 12px; } li.on { background: rgba(157,195,60,.2); } li.off { opacity: .45; cursor: default; }`],
})
export class TypeaheadComponent {
  readonly options = input<TaOption[]>([]);
  readonly placeholder = input('Type to search');
  readonly chosen = output<string>();
  readonly q = signal(''); readonly at = signal(0); readonly open = signal(false);
  readonly shown = computed(() => { const q = this.q().trim().toLowerCase(); return this.options().filter(o => !q || (o.label + ' ' + (o.hint ?? '')).toLowerCase().includes(q)).sort((a, z) => +!!a.disabled - +!!z.disabled).slice(0, 12); });
  later() { setTimeout(() => this.open.set(false), 150); }
  key(e: KeyboardEvent) {
    const n = this.shown().length;
    if (e.key === 'ArrowDown') { e.preventDefault(); this.open.set(true); this.at.set(n ? (this.at() + 1) % n : 0); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.at.set(n ? (this.at() - 1 + n) % n : 0); }
    else if (e.key === 'Enter') { e.preventDefault(); const o = this.shown()[this.at()]; if (o) this.pick(o); }
    else if (e.key === 'Escape') { this.q.set(''); this.open.set(false); }
  }
  pick(o: TaOption) { if (o.disabled) return; this.chosen.emit(o.value); this.q.set(''); this.at.set(0); this.open.set(false); }
}
