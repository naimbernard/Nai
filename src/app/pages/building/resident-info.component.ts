import { CO } from '../../shared/company';
import { Component, computed, input } from '@angular/core';
import { Building, RES_INFO } from '../../core/models';
import { Ico } from '../../shared/ico.component';

/** V20: building information for residents, written by the building team on the Site tab. */
@Component({
  selector: 'app-res-info',
  imports: [Ico],
  template: `
  <section class="card top">
    <div><h2>{{ b().name }}</h2>@if (b().site?.['address']) { <p>{{ b().site['address'] }}</p> }</div>
    <div class="act">
      @if (b().site?.['address']) { <a class="btn" [href]="'https://www.google.com/maps/search/?api=1&query=' + enc(b().site['address'])" target="_blank" rel="noopener"><app-ico name="pin" [size]="16" /> Map</a> }
      @if (b().inbox_email) { <a class="btn" [href]="'mailto:' + b().inbox_email"><app-ico name="msg" [size]="16" /> Email the team</a> }
    </div>
  </section>
  <section class="card emer"><b>In an emergency, call 999 first.</b> Then tell your building team.</section>
  @if (shown().length) {
    <div class="grid">
      @for (s of shown(); track s.k) { <section class="card sec" [class.key]="s.k === 'emergency' || s.k === 'out_of_hours'"><h3>{{ s.t }}</h3><p>{{ s.v }}</p></section> }
    </div>
  } @else { <section class="card muted">Your building team is adding this information. Until then, email {{ b().inbox_email || 'your building team' }} with any question.</section> }
  <section class="card"><h3>Your building team</h3><p><b>{{ lead() || co.trading }}</b>@if (b().inbox_email) { · <a [href]="'mailto:' + b().inbox_email">{{ b().inbox_email }}</a> }</p><p class="small muted">For repairs, use Report a repair so you can follow it.</p></section>`,
  styles: [`
    :host { display: block; max-width: 920px; }
    .card { background: var(--surface, #fff); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; margin-bottom: 12px; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; } .top h2 { margin: 0; font-size: 18px; } .top p { margin: 2px 0 0; color: var(--muted); }
    .act { display: flex; gap: 8px; flex-wrap: wrap; } .btn { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 99px; padding: 8px 14px; color: inherit; text-decoration: none; font-weight: 600; font-size: 13.5px; } .btn:hover { border-color: var(--brand); }
    .emer { background: #fff6f6; border-color: #e7a4a4; color: #7a1414; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; } .grid .card { margin: 0; }
    h3 { font-size: 14px; margin: 0 0 6px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); } .sec p { margin: 0; white-space: pre-wrap; line-height: 1.45; }
    .sec.key { border-color: var(--brand); box-shadow: inset 4px 0 0 var(--brand); }
  `],
})
export class ResidentInfoComponent {
  readonly co = CO;
  readonly b = input.required<Building>();
  readonly lead = input('');
  readonly shown = computed(() => RES_INFO.map(([k, t]) => ({ k, t, v: String(this.b().resident_info?.[k] ?? '').trim() })).filter(x => x.v));
  enc(s: string) { return encodeURIComponent(s); }
}
