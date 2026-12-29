import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { Block, Col, missing, Vals } from './official-forms';

interface Sec { title: string; blocks: Block[]; left: number; }
/** V22.1: fills in any official form from its definition. Only the parts a person answers are shown; the wording is on the PDF. */
@Component({
  selector: 'app-form-editor',
  imports: [FormsModule, IonButton, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  @for (s of secs(); track s.title; let i = $index) {
    <details [open]="i === 0">
      <summary><span>{{ s.title }}</span><span [class]="s.left ? 'pill warning' : 'pill success'">{{ s.left ? s.left + ' to fill in' : 'Done' }}</span></summary>
      @for (b of s.blocks; track $index) {
        @if (b.t === 'b') { <h4>{{ b.x }}</h4> }
        @if (b.t === 'kv') { <div class="fg">@for (r of b.rows; track r.k) { @if (!skip().includes(r.k)) {
          @if (r.type === 'choice') { <div class="ch"><p class="q">{{ r.l }}</p><div class="opts">@for (o of r.opts; track o) { <button type="button" class="chip" [class.on]="v()[r.k] === o" (click)="set(r.k, o)">{{ o }}</button> }</div>
            @if ((v()[r.k] ?? '').endsWith(':') || (r.also && v()[r.k] === 'Yes')) { <ion-input fill="outline" [label]="r.also ? 'Brief description' : 'Details'" labelPlacement="stacked" [ngModel]="v()[r.k + '_w']" (ngModelChange)="set(r.k + '_w', $event)" /> }</div> }
          @else if (r.type === 'area') { <div><p class="q">{{ r.l }}</p><ion-textarea fill="outline" [ngModel]="v()[r.k]" (ngModelChange)="set(r.k, $event)" [autoGrow]="true" [placeholder]="r.hint || 'N/A if it does not apply'" [attr.aria-label]="r.l" maxlength="2000" /></div> }
          @else { <div><p class="q">{{ r.l }}</p><ion-input fill="outline" [type]="r.type === 'date' ? 'date' : 'text'" [ngModel]="v()[r.k]" (ngModelChange)="set(r.k, $event)" [placeholder]="r.hint || 'N/A if it does not apply'" [attr.aria-label]="r.l" /></div> } } }</div> }
        @if (b.t === 'q') { <div class="ch"><p class="q">{{ b.x }}</p><div class="opts">@for (o of b.opts; track o) { <button type="button" class="chip" [class.on]="v()[b.k] === o" (click)="set(b.k, o)">{{ o }}</button> }</div></div> }
        @if (b.t === 'text') { <ion-textarea class="tx" fill="outline" [ngModel]="v()[b.k]" (ngModelChange)="set(b.k, $event)" [autoGrow]="true" [placeholder]="b.hint || (b.optional ? 'Optional' : '')" [attr.aria-label]="b.hint || s.title" maxlength="6000" /> }
        @if (b.t === 'grid') {
          @for (p of b.preset ?? []; track $index; let n = $index) { <div class="rw"><p class="q"><b>{{ p[b.cols[0].k] }}</b></p><div class="fg sm">@for (c of asks(b.cols, p); track c.k) { @if (c.opts) { <ion-select fill="outline" [label]="c.h" labelPlacement="stacked" interface="popover" [ngModel]="cell(b.k, n, c.k)" (ngModelChange)="put(b.k, n, c.k, $event, b.preset!.length)">@for (o of c.opts; track o) { <ion-select-option [value]="o">{{ o }}</ion-select-option> }</ion-select>@if ((cell(b.k, n, c.k) ?? '').endsWith(':')) { <ion-input fill="outline" label="Who" labelPlacement="stacked" [ngModel]="cell(b.k, n, c.k + '_w')" (ngModelChange)="put(b.k, n, c.k + '_w', $event, b.preset!.length)" /> } }
            @else { <ion-input fill="outline" [label]="c.h" labelPlacement="stacked" placeholder="N/A if it does not apply" [ngModel]="cell(b.k, n, c.k)" (ngModelChange)="put(b.k, n, c.k, $event, b.preset!.length)" /> } }</div></div> }
          @for (r of added(b); track $index; let n = $index) { <div class="rw"><div class="fg sm">@for (c of b.cols; track c.k) { @if (c.opts) { <ion-select fill="outline" [label]="c.h" labelPlacement="stacked" interface="popover" [ngModel]="r[c.k]" (ngModelChange)="put(b.k, n + len(b), c.k, $event, len(b))">@for (o of c.opts; track o) { <ion-select-option [value]="o">{{ o }}</ion-select-option> }</ion-select> } @else { <ion-input fill="outline" [label]="c.h" labelPlacement="stacked" [ngModel]="r[c.k]" (ngModelChange)="put(b.k, n + len(b), c.k, $event, len(b))" /> } }</div><ion-button size="small" fill="clear" color="danger" (click)="drop(b.k, n + len(b))">Remove</ion-button></div> }
          @if (b.more) { <ion-button size="small" fill="outline" (click)="add(b.k, len(b))">{{ b.more }}</ion-button> }
        }
      }
    </details>
  }`,
  styles: [`details { border: 1px solid var(--line); border-radius: 12px; padding: 4px 14px; margin: 8px 0; } summary { display: flex; justify-content: space-between; align-items: center; gap: 10px; cursor: pointer; min-height: 44px; font-weight: 600; list-style: none; } summary::-webkit-details-marker { display: none; }
    h4 { margin: 14px 0 6px; font: 700 14px var(--display); } .q { margin: 0 0 5px; font-size: 13px; } .fg { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px 12px; margin: 10px 0 14px; align-items: start; } .fg.sm { grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); margin: 6px 0; gap: 12px; } .rw { border-top: 1px solid var(--line); padding: 10px 0; } .tx { margin: 10px 0 14px; } .ch { margin-bottom: 10px; }
    .opts { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; } .chip { border: 1px solid var(--line); background: transparent; color: inherit; border-radius: 999px; padding: 6px 13px; min-height: 40px; font: 600 13px var(--body); cursor: pointer; } .chip.on { background: var(--brand); color: var(--charcoal, #3a3e42); border-color: transparent; }`],
})
export class FormEditorComponent {
  readonly blocks = input.required<Block[]>(); readonly v = model.required<Vals>(); readonly skip = input<string[]>([]);
  readonly secs = computed<Sec[]>(() => {
    const out: Sec[] = [], v = this.v(), sk = this.skip(); let cur: Sec = { title: 'About this form', blocks: [], left: 0 };
    const end = () => { if (cur.blocks.some(b => ['kv', 'q', 'text', 'grid'].includes(b.t) && !(b.t === 'kv' && b.rows.every(r => sk.includes(r.k))) && !(b.t === 'grid' && sk.includes(b.k)))) out.push({ ...cur, blocks: cur.blocks.filter((b, i, L) => b.t !== 'b' || ['kv', 'q', 'text', 'grid'].includes(L.slice(i + 1).find(x => x.t !== 'p')?.t ?? '')), left: missing(cur.blocks, v).length }); };
    for (const b of this.blocks()) { if (b.t === 'bar' || (b.t === 'b' && b.x === 'Declaration')) { end(); cur = { title: b.x, blocks: [], left: 0 }; } else cur.blocks.push(b); } end(); return out;
  });
  asks(cols: Col[], p: Record<string, string>) { return cols.filter(c => !(c.k in p)); }
  len(b: Block) { return b.t === 'grid' ? b.preset?.length ?? 0 : 0; }
  added(b: Block) { return b.t === 'grid' ? ((this.v()[b.k] ?? []) as any[]).slice(this.len(b)) : []; }
  cell(k: string, i: number, c: string) { return this.v()[k]?.[i]?.[c]; }
  set(k: string, x: any) { this.v.update(v => ({ ...v, [k]: x })); }
  put(k: string, i: number, c: string, x: any, base: number) { const L = [...((this.v()[k] ?? []) as any[])]; while (L.length < Math.max(base, i + 1)) L.push({}); for (let j = 0; j < L.length; j++) L[j] ??= {}; L[i] = { ...L[i], [c]: x }; this.set(k, L); }
  add(k: string, base: number) { const L = [...((this.v()[k] ?? []) as any[])]; while (L.length < base) L.push({}); L.push({}); this.set(k, L); }
  drop(k: string, i: number) { this.set(k, ((this.v()[k] ?? []) as any[]).filter((_, j) => j !== i)); }
}
