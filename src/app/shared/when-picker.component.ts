import { Component, computed, effect, input, model, signal } from '@angular/core';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nowHm = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** V19.6: a clear date and time choice for visits. A row of days to tap, a grid of times, and a plain summary
 * ("Monday 22 December at 10:00"). Another date or time can still be typed. The value is 'YYYY-MM-DDTHH:mm',
 * local time, the same as the browser's date and time box, so nothing else changes. */
@Component({
  selector: 'app-when',
  template: `
  <div class="when">
    <div class="lbl">{{ label() }}</div>
    <div class="days" role="group" aria-label="Day">
      @for (d of days(); track d.iso) {
        <button type="button" class="day" [class.on]="date() === d.iso" [class.we]="d.we" (click)="setDate(d.iso)" [attr.aria-pressed]="date() === d.iso">
          <small>{{ d.top }}</small><b>{{ d.n }}</b><small>{{ d.mon }}</small>
        </button>
      }
      <label class="day other" [class.on]="date() && !inRow()">
        <small>Another</small><b>+</b><small>{{ date() && !inRow() ? short(date()) : 'date' }}</small>
        <input type="date" [min]="today" [value]="date()" (change)="setDate($any($event.target).value)" aria-label="Another date" />
      </label>
    </div>
    <div class="lbl">Time</div>
    <div class="slots" role="group" aria-label="Time">
      @for (t of slots; track t) {
        <button type="button" [class.on]="time() === t" [disabled]="past(t)" (click)="setTime(t)" [attr.aria-pressed]="time() === t">{{ t }}</button>
      }
      <label class="othert" [class.on]="time() && !slots.includes(time())">
        <span>{{ time() && !slots.includes(time()) ? time() : 'Other time' }}</span>
        <input type="time" step="900" [value]="time()" (change)="setTime($any($event.target).value)" aria-label="Other time" />
      </label>
    </div>
    <div class="sum" [class.ok]="value()" [class.bad]="isPast()">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
      <span>{{ isPast() ? 'That time has passed. Choose a later time.' : value() ? sentence() : !date() ? 'Tap a day, then a time' : 'Now tap a time' }}</span>
    </div>
  </div>`,
  styles: [`
    .when { display: flex; flex-direction: column; gap: 8px; margin: 6px 0 10px; }
    .lbl { font-size: 12.5px; font-weight: 600; color: var(--ion-color-medium, #6b7075); text-transform: uppercase; letter-spacing: .04em; }
    .days { display: flex; gap: 6px; overflow-x: auto; padding: 2px 2px 6px; scroll-snap-type: x proximity; }
    .day { flex: 0 0 62px; scroll-snap-align: start; position: relative; display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 8px 4px; border-radius: 12px;
      border: 1.5px solid var(--line, #d7dadd); background: var(--surface, #fff); color: inherit; font: inherit; cursor: pointer; }
    .day small { font-size: 11.5px; color: var(--ion-color-medium, #6b7075); } .day b { font-size: 20px; line-height: 1.15; }
    .day.we { background: color-mix(in srgb, var(--line, #d7dadd) 30%, transparent); }
    .day.on { background: var(--char, #3A3E42); border-color: var(--char, #3A3E42); color: #fff; } .day.on small { color: #e7f2cf; }
    .day:focus-visible, .slots button:focus-visible { outline: 3px solid var(--lime, #9DC33C); outline-offset: 2px; }
    .other { border-style: dashed; } .other input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
    .slots { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 6px; }
    .slots button, .othert { position: relative; min-height: 42px; border-radius: 10px; border: 1.5px solid var(--line, #d7dadd); background: var(--surface, #fff); color: inherit;
      font: 600 14px/1 inherit; cursor: pointer; display: grid; place-items: center; }
    .slots button.on, .othert.on { background: var(--char, #3A3E42); border-color: var(--char, #3A3E42); color: #fff; }
    .slots button:disabled { opacity: .35; cursor: not-allowed; text-decoration: line-through; }
    .othert { grid-column: span 2; border-style: dashed; font-weight: 500; } .othert input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
    .sum { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 10px; font-size: 14px; background: color-mix(in srgb, var(--line, #d7dadd) 35%, transparent); color: var(--ion-color-medium, #6b7075); }
    .sum.ok { background: color-mix(in srgb, var(--lime, #9DC33C) 20%, transparent); color: inherit; font-weight: 600; }
    .sum.bad { background: #fbe1e1; color: #a11c1c; }
  `],
})
export class WhenPicker {
  readonly value = model<string>('');
  readonly label = input('Day');
  readonly date = signal(''); readonly time = signal('');
  readonly today = iso(new Date());
  readonly slots = ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'];
  readonly days = computed(() => Array.from({ length: 14 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() + i);
    return { iso: iso(d), n: d.getDate(), mon: d.toLocaleDateString('en-GB', { month: 'short' }), we: d.getDay() === 0 || d.getDay() === 6,
      top: i === 0 ? 'Today' : i === 1 ? 'Tmrw' : d.toLocaleDateString('en-GB', { weekday: 'short' }) };
  }));
  readonly inRow = computed(() => this.days().some(d => d.iso === this.date()));
  readonly isPast = computed(() => !!this.value() && this.date() === this.today && this.time() <= nowHm());
  constructor() {
    effect(() => { const v = this.value(); if (v === this.last) return; this.last = v; if (!v) { this.date.set(''); this.time.set(''); } else if (v !== `${this.date()}T${this.time()}`) { this.date.set(v.slice(0, 10)); this.time.set(v.slice(11, 16)); } });
  }
  past(t: string) { return this.date() === this.today && t <= nowHm(); }
  setDate(d: string) { if (!d) return; this.date.set(d < this.today ? this.today : d); if (this.time() && this.past(this.time())) this.time.set(''); this.emit(); }
  setTime(t: string) { if (!t) return; this.time.set(t.slice(0, 5)); this.emit(); }
  private last = '';
  private emit() { this.last = this.date() && this.time() ? `${this.date()}T${this.time()}` : ''; this.value.set(this.last); }
  short(d: string) { return new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
  sentence() { return new Date(this.date() + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + ' at ' + this.time(); }
}
