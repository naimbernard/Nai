import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonItem, IonLabel, IonList, IonNote, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Asset, ASSET_CATS, Building, CONDITIONS, NewTask, SITE_FIELDS } from '../../core/models';
import { Session } from '../../core/session';
import { addDays, addMonths } from '../../shared/dates';
import { fmtDate, today } from '../../shared/format';
import { fileSafe, tablePdf } from '../../shared/pdf';
import { Ui } from '../../shared/ui';

export const nextService = (a: Asset) => a.last_service && a.interval_months ? addMonths(a.last_service, a.interval_months) : null;
export function assetStatus(a: Asset): [string, '' | 'danger' | 'warning' | 'success'] {
  const n = nextService(a);
  return !n ? ['Not scheduled', ''] : n < today() ? ['Service overdue', 'danger'] : n <= addDays(today(), 30) ? ['Service due soon', 'warning'] : ['In date', 'success'];
}

/** Site tab: site information and the asset register. */
@Component({
  selector: 'app-site',
  imports: [FormsModule, IonList, IonItem, IonLabel, IonNote, IonButton, IonInput, IonTextarea, IonSelect, IonSelectOption],
  template: `
  <div class="card-pad">
    <div class="row-head"><h2>Site information</h2>@if (staff()) { <ion-button fill="outline" size="small" (click)="editSite()">{{ siteEdit() ? 'Cancel' : 'Edit' }}</ion-button> }</div>
    @if (siteEdit()) {
      @for (f of fields; track f[0]) {
        <ion-textarea [label]="f[1]" labelPlacement="stacked" [helperText]="f[2] || ''" [autoGrow]="true" rows="1" [(ngModel)]="siteDraft[f[0]]" [name]="f[0]" maxlength="600" />
      }
      <div class="actions"><ion-button (click)="saveSite()">Save site information</ion-button></div>
    } @else {
      <ion-list lines="full">
        @for (f of fields; track f[0]) { <ion-item><ion-label class="ion-text-wrap"><p>{{ f[1] }}</p><h3 class="wrap">{{ b().site[f[0]] || 'Not recorded' }}</h3></ion-label></ion-item> }
      </ion-list>
    }
  </div>

  <div class="card-pad">
    <div class="row-head"><h2>Asset register</h2>
      <div class="actions" style="margin:0">
        <span class="pill">{{ assets().length }} assets</span>
        @if (overdue()) { <span class="pill danger">{{ overdue() }} overdue</span> } @if (soon()) { <span class="pill warning">{{ soon() }} due soon</span> }
        <ion-button fill="outline" size="small" (click)="pdf()">Download PDF</ion-button>
        @if (staff()) { <ion-button size="small" (click)="newAsset()">Add asset</ion-button> }
      </div>
    </div>
    <p class="muted small">Every piece of equipment the building relies on, when it was last serviced and when it is next due. Service dates also show on the Calendar tab.</p>
    @if (form(); as f) {
      <div class="card-pad">
        <h3>{{ f.id ? 'Edit ' + f.name : 'New asset' }}</h3>
        <div class="grid2">
          <ion-input label="Name" labelPlacement="stacked" [(ngModel)]="f.name" maxlength="80" placeholder="e.g. Passenger lift" />
          <ion-select label="Type" labelPlacement="stacked" [(ngModel)]="f.category" interface="popover">@for (c of cats; track c) { <ion-select-option [value]="c">{{ c }}</ion-select-option> }</ion-select>
          <ion-input label="Location" labelPlacement="stacked" [(ngModel)]="f.location" />
          <ion-input label="Make and model" labelPlacement="stacked" [(ngModel)]="f.make" />
          <ion-input label="Installed" labelPlacement="stacked" type="date" [max]="today()" [(ngModel)]="f.installed" />
          <ion-input label="Last serviced" labelPlacement="stacked" type="date" [max]="today()" [(ngModel)]="f.last_service" />
          <ion-input label="Service every (months)" labelPlacement="stacked" type="number" min="1" max="120" [(ngModel)]="f.interval_months" />
          <ion-input label="Service contractor" labelPlacement="stacked" [(ngModel)]="f.contractor" />
          <ion-input label="Warranty ends" labelPlacement="stacked" type="date" [(ngModel)]="f.warranty_end" />
          <ion-select label="Condition" labelPlacement="stacked" [(ngModel)]="f.condition" interface="popover">@for (c of conds; track c) { <ion-select-option [value]="c">{{ c }}</ion-select-option> }</ion-select>
        </div>
        <ion-textarea label="Notes" labelPlacement="stacked" [(ngModel)]="f.notes" [autoGrow]="true" />
        <div class="actions"><ion-button (click)="saveAsset()">Save asset</ion-button><ion-button fill="clear" (click)="form.set(null)">Cancel</ion-button></div>
      </div>
    }
    <ion-list lines="full">
      @for (a of sorted(); track a.id) {
        <ion-item [attr.data-spot]="a.id">
          <ion-label class="ion-text-wrap">
            <h3>{{ a.name }}</h3>
            <p>{{ a.category }}@if (a.location) { · {{ a.location }} }@if (a.contractor) { · {{ a.contractor }} }</p>
            <p>Last service {{ a.last_service ? fmtDate(a.last_service) : 'not recorded' }} · next {{ next(a) ? fmtDate(next(a)) : 'not scheduled' }}</p>
            <div class="actions"><span [class]="'pill ' + status(a)[1]">{{ status(a)[0] }}</span><span [class]="'pill ' + condTone(a)">{{ a.condition }}</span>
              @if (staff()) {
                <ion-button size="small" fill="outline" (click)="serviced(a)">Serviced</ion-button>
                @if (status(a)[1] === 'danger' || status(a)[1] === 'warning') { <ion-button size="small" fill="outline" (click)="task(a)">Create task</ion-button> }
                <ion-button size="small" fill="clear" (click)="edit(a)">Edit</ion-button>
              }
            </div>
          </ion-label>
        </ion-item>
      } @empty { <ion-item><ion-label>No assets recorded yet.</ion-label></ion-item> }
    </ion-list>
  </div>`,
})
export class SiteComponent implements OnDestroy {
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly staff = this.session.staff;
  readonly fields = SITE_FIELDS.filter(f => f[0] !== 'access' || this.session.staff());
  readonly cats = ASSET_CATS; readonly conds = CONDITIONS; readonly fmtDate = fmtDate; readonly today = today; readonly next = nextService; readonly status = assetStatus;
  readonly assets = signal<Asset[]>([]);
  readonly siteEdit = signal(false);
  readonly form = signal<Partial<Asset> | null>(null);
  siteDraft: Record<string, string> = {};
  readonly sorted = computed(() => this.assets().slice().sort((a, z) => (nextService(a) ?? '9').localeCompare(nextService(z) ?? '9')));
  readonly overdue = computed(() => this.assets().filter(a => assetStatus(a)[1] === 'danger').length);
  readonly soon = computed(() => this.assets().filter(a => assetStatus(a)[1] === 'warning').length);
  private off = this.api.onChange(t => { if (t === 'assets' || t === 'all') this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { this.assets.set(await this.api.list<Asset>('assets', this.b().id)); }
  condTone(a: Asset) { return a.condition === 'Poor' || a.condition === 'Out of use' ? 'danger' : a.condition === 'Fair' ? 'warning' : ''; }

  editSite() { if (this.siteEdit()) return this.siteEdit.set(false); this.siteDraft = { ...this.b().site }; this.siteEdit.set(true); }
  async saveSite() {
    const before = this.b().site, nv: Record<string, string> = {};
    SITE_FIELDS.forEach(([k]) => { const v = (this.siteDraft[k] ?? '').trim(); if (v) nv[k] = v.slice(0, 600); });
    const changed = SITE_FIELDS.filter(([k]) => (before[k] ?? '') !== (nv[k] ?? '')).map(f => f[1]);
    if (!changed.length) { this.siteEdit.set(false); return this.ui.say('No changes'); }
    if (await this.ui.run(() => this.api.setBuildingInfo(this.b().id, nv, null), 'Site information saved')) this.siteEdit.set(false);
  }
  newAsset() { this.form.set(this.form() && !this.form()!.id ? null : { category: 'Other', interval_months: 12, condition: 'Good' }); }
  edit(a: Asset) { this.form.set({ ...a }); }
  async saveAsset() {
    const f = this.form()!; const name = (f.name ?? '').trim();
    if (!name) return this.ui.say('Give the asset a name.', true);
    if (f.last_service && f.last_service > today()) return this.ui.say('Last serviced cannot be in the future.', true);
    const row: Partial<Asset> = { name, category: f.category, location: f.location || null, make: f.make || null, installed: f.installed || null, last_service: f.last_service || null,
      interval_months: Math.max(1, Math.min(120, Number(f.interval_months) || 12)), contractor: f.contractor || null, warranty_end: f.warranty_end || null, condition: f.condition, notes: f.notes || null };
    const ok = await this.ui.run(() => f.id ? this.api.update<Asset>('assets', f.id, row) : this.api.insert<Asset>('assets', { ...row, building_id: this.b().id }), 'Asset saved');
    if (ok) { this.form.set(null); this.load(); }
  }
  async serviced(a: Asset) {
    const nextDue = addMonths(today(), a.interval_months);
    if (!await this.ui.sure('Record a service?', [['Asset', a.name], ['Serviced on', 'Today, ' + fmtDate(today())], ['Next service', fmtDate(nextDue)]], 'Yes, record service')) return;
    if (await this.ui.run(() => this.api.update<Asset>('assets', a.id, { last_service: today() }), 'Next service ' + fmtDate(nextDue))) this.load();
  }
  async task(a: Asset) {
    const due = nextService(a)!, t: NewTask = { building_id: this.b().id, title: a.name + ' service', category: a.category === 'Fire safety' ? 'Safety' : 'Maintenance', priority: due < today() ? 'High' : 'Medium',
      due: due < today() ? today() : due, visibility: 'Internal', description: null, internal_note: `Service due ${fmtDate(due)}${a.contractor ? '. Usual contractor: ' + a.contractor : ''}`, owner_id: null, source: 'Created from the asset register' };
    await this.ui.run(() => this.api.createTask(t), 'Task created in Works');
  }
  pdf() {
    tablePdf('Asset_register_' + fileSafe(this.b().name) + '_' + today(), 'Asset register, ' + this.b().name, `${this.assets().length} assets`, this.session.label(), [
      { head: ['Asset', 'Type', 'Location', 'Last service', 'Every', 'Next service', 'Status', 'Condition', 'Contractor'], body: this.sorted().map(a => [a.name, a.category, a.location ?? '', a.last_service ? fmtDate(a.last_service) : '', a.interval_months + ' months', nextService(a) ? fmtDate(nextService(a)) : '', assetStatus(a)[0], a.condition, a.contractor ?? '']) }]);
  }
}
