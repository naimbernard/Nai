import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Block, Building, Unit } from '../../core/models';
import { Ui } from '../../shared/ui';

/** V19.1: the building's blocks and which flats are in each. Separate from service charge schedules: one schedule can
 * cover five blocks. Notices, calendar events and works can then go to chosen blocks only. */
@Component({
  selector: 'app-blocks',
  imports: [FormsModule, IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Blocks</h2><ion-button size="small" fill="outline" (click)="open.set(!open())">{{ open() ? 'Close' : list().length ? 'Manage blocks' : 'Set up blocks' }}</ion-button></div>
    <p class="muted small">The building's blocks, separate from service charge schedules. Notices, calendar events and works can then be shared with one block only, so only those residents see them and are told.</p>
    <div class="sum">
      @for (k of list(); track k.id) { <span class="chip">{{ k.name }} <b>{{ count(k.id) }}</b></span> }
      @if (unplaced().length && list().length) { <span class="chip warn">Not in a block <b>{{ unplaced().length }}</b></span> }
      @if (!list().length) { <span class="muted small">No blocks set up. Everything is shared with the whole building.</span> }
    </div>
    @if (open()) {
      <div class="mg">
        <h3>Blocks</h3>
        @for (k of list(); track k.id) {
          <div class="bk"><ion-input fill="outline" [value]="k.name" (ionChange)="rename(k, $any($event.target).value)" maxlength="60" aria-label="Block name" /><span class="muted small">{{ count(k.id) }} flat{{ count(k.id) === 1 ? '' : 's' }}</span><ion-button size="small" fill="clear" color="danger" (click)="remove(k)">Remove</ion-button></div>
        }
        <div class="bk"><ion-input fill="outline" [(ngModel)]="newName" maxlength="60" placeholder="e.g. Block A, Tower 1, Mews houses" aria-label="New block name" (keyup.enter)="add()" /><ion-button size="small" (click)="add()" [disabled]="!newName.trim()">Add block</ion-button></div>

        @if (list().length) {
          <h3>Put flats in a block</h3>
          <div class="pick">
            <ion-input fill="outline" label="Find flats" labelPlacement="stacked" [(ngModel)]="q" placeholder="Flat number, or a range like 1-20" />
            <ion-select fill="outline" label="Show" labelPlacement="stacked" interface="popover" [(ngModel)]="show"><ion-select-option value="all">All flats</ion-select-option><ion-select-option value="none">Not in a block</ion-select-option>@for (k of list(); track k.id) { <ion-select-option [value]="k.id">{{ k.name }}</ion-select-option> }</ion-select>
          </div>
          <div class="acts"><ion-button size="small" fill="clear" (click)="all(true)">Tick all shown ({{ shown().length }})</ion-button><ion-button size="small" fill="clear" (click)="all(false)">Clear</ion-button><span class="small"><b>{{ ticked().length }}</b> ticked</span></div>
          <div class="flats">
            @for (u of shown(); track u.id) { <label class="fl" [class.on]="sel()[u.id]"><ion-checkbox [checked]="!!sel()[u.id]" (ionChange)="tick(u.id, $event.detail.checked)" /><span>{{ u.unit }}</span><span class="muted tiny">{{ blockName(u.block_id) }}</span></label> }
          </div>
          <div class="to">
            <ion-select fill="outline" label="Put the ticked flats in" labelPlacement="stacked" interface="popover" [(ngModel)]="target"><ion-select-option [value]="null">No block</ion-select-option>@for (k of list(); track k.id) { <ion-select-option [value]="k.id">{{ k.name }}</ion-select-option> }</ion-select>
            <ion-button (click)="assign()" [disabled]="!ticked().length || target === undefined">Save</ion-button>
          </div>
        }
      </div>
    }
  </div>`,
  styles: [`h3 { font-size: 15px; margin: 16px 0 6px; } .sum { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
    .chip { border: 1px solid var(--line); border-radius: 999px; padding: 4px 10px; font-size: 13px; } .chip b { margin-left: 4px; } .chip.warn { border-color: var(--warn); background: color-mix(in srgb, var(--warn) 12%, transparent); }
    .mg { border-top: 1px solid var(--line); margin-top: 12px; } .bk { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; margin: 6px 0; }
    .pick, .to { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: end; } @media (max-width: 600px) { .pick, .to { grid-template-columns: 1fr; } }
    .acts { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 6px 0; }
    .flats { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 6px; max-height: 340px; overflow: auto; padding: 2px; margin-bottom: 10px; }
    .fl { display: flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 8px; padding: 4px 8px; cursor: pointer; min-height: 40px; } .fl.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
    .tiny { font-size: 11px; margin-left: auto; }`],
})
export class BlocksComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi); private ui = inject(Ui);
  readonly b = input.required<Building>();
  readonly changed = output<void>();
  readonly list = signal<Block[]>([]); readonly units = signal<Unit[]>([]); readonly open = signal(false); readonly sel = signal<Record<string, boolean>>({});
  newName = ''; q = ''; show = 'all'; target: string | null | undefined = undefined;
  readonly unplaced = computed(() => this.units().filter(u => !u.block_id));
  readonly ticked = computed(() => Object.keys(this.sel()).filter(k => this.sel()[k]));
  private off = this.api.onChange(t => { if (['blocks', 'units', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() {
    const [k, u] = await Promise.all([this.api.list<Block>('blocks', this.b().id).catch(() => []), this.api.units(this.b().id).catch(() => [])]);
    this.list.set(k.slice().sort((a, z) => a.sort - z.sort || a.name.localeCompare(z.name, undefined, { numeric: true })));
    this.units.set(u.slice().sort((a, z) => String(a.unit).localeCompare(String(z.unit), undefined, { numeric: true })));
  }
  count(id: string) { return this.units().filter(u => u.block_id === id).length; }
  blockName(id?: string | null) { return id ? this.list().find(k => k.id === id)?.name ?? '' : ''; }
  shown() {
    const q = this.q.trim().toLowerCase(), m = q.match(/^(\d+)\s*-\s*(\d+)$/);
    return this.units().filter(u => (this.show === 'all' || (this.show === 'none' ? !u.block_id : u.block_id === this.show))
      && (!q || (m ? (+String(u.unit).replace(/\D/g, '') >= +m[1] && +String(u.unit).replace(/\D/g, '') <= +m[2]) : String(u.unit).toLowerCase().includes(q) || (u.unit_code ?? '').toLowerCase().includes(q))));
  }
  tick(id: string, on: boolean) { this.sel.set({ ...this.sel(), [id]: on }); }
  all(on: boolean) { const s = { ...this.sel() }; for (const u of this.shown()) s[u.id] = on; if (!on) for (const k of Object.keys(s)) s[k] = false; this.sel.set(s); }
  async add() {
    const name = this.newName.trim(); if (!name) return;
    if (await this.ui.run(() => this.api.insert<Block>('blocks', { building_id: this.b().id, name, sort: this.list().length + 1 }), `${name} added`)) { this.newName = ''; await this.load(); this.changed.emit(); }
  }
  async rename(k: Block, v: string) {
    const name = String(v ?? '').trim(); if (!name || name === k.name) return;
    if (await this.ui.run(() => this.api.update<Block>('blocks', k.id, { name }), 'Block renamed')) await this.load(); else await this.load();
  }
  async remove(k: Block) {
    if (!await this.ui.sure(`Remove ${k.name}?`, [['Flats in it', `${this.count(k.id)}, they will be in no block`], ['Shared items', 'Anything shared with this block only stops reaching those flats. Check notices and calendar events afterwards.']], 'Yes, remove')) return;
    if (await this.ui.run(() => this.api.remove('blocks', k.id).then(() => true), `${k.name} removed`)) { await this.load(); this.changed.emit(); }
  }
  async assign() {
    const ids = this.ticked(); const to = this.target ?? null; const name = to ? this.blockName(to) : 'no block';
    if (!await this.ui.sure(`Put ${ids.length} flat${ids.length === 1 ? '' : 's'} in ${name}?`, [['Flats', this.units().filter(u => ids.includes(u.id)).map(u => u.unit).slice(0, 30).join(', ') + (ids.length > 30 ? '…' : '')], ['Then', 'From now on they see what is shared with ' + name + '.']], 'Yes, save')) return;
    const n = await this.ui.run(() => this.api.assignBlock(this.b().id, ids, to), `Saved`);
    if (n != null) { this.sel.set({}); this.target = undefined; await this.load(); this.changed.emit(); }
  }
}
