import { CO } from './company';
import { Component, computed, inject, Input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonButtons, IonContent, IonHeader, IonInput, IonNote, IonSelect, IonSelectOption, IonTextarea, IonTitle, IonToolbar, ModalController } from '@ionic/angular';
import { DataApi } from '../core/api';
import { Block, CATEGORIES, isStaff, NewTask, PRIORITIES, Profile, Task } from '../core/models';
import { Assigner } from './assign';
import { Session } from '../core/session';
import { today } from './format';

/** New building work or personal task. Returns the created task to the caller. */
@Component({
  selector: 'app-task-form',
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonInput, IonSelect, IonSelectOption, IonTextarea, IonNote],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-button (click)="close()">Cancel</ion-button></ion-buttons>
    <ion-title>{{ buildingId ? 'New work' : 'New personal task' }}</ion-title>
    <ion-buttons slot="end"><ion-button strong (click)="save()" [disabled]="busy()">Save</ion-button></ion-buttons></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="form">
      <ion-input label="What needs doing" labelPlacement="stacked" fill="outline" [(ngModel)]="f.title" (ionInput)="check()" maxlength="200" [counter]="true" />
      @if (buildingId) { <ion-input label="Reference (optional), e.g. a contractor or insurer reference" labelPlacement="stacked" fill="outline" [(ngModel)]="f.ref" (ionInput)="check()" maxlength="40" /> }
      @if (dup(); as d) { <div class="dup" role="alert"><b>Possible duplicate:</b> "{{ d.title }}"{{ d.ref ? ' (' + d.ref + ')' : '' }} is already open here. Save anyway only if this is different.</div> }
      @if (buildingId) {
        <div class="two">
          <ion-select label="Category" labelPlacement="stacked" fill="outline" [(ngModel)]="f.category" interface="popover">
            @for (c of cats; track c) { <ion-select-option [value]="c">{{ c }}</ion-select-option> }
          </ion-select>
          <ion-select label="Priority" labelPlacement="stacked" fill="outline" [(ngModel)]="f.priority" interface="popover">
            @for (p of pris; track p) { <ion-select-option [value]="p">{{ p }}</ion-select-option> }
          </ion-select>
        </div>
      }
      <div class="two">
        <ion-input label="Due date" labelPlacement="stacked" fill="outline" type="date" [(ngModel)]="f.due" [min]="min" />
        <ion-select label="Repeats" labelPlacement="stacked" fill="outline" [(ngModel)]="f.repeat" interface="popover">
          <ion-select-option [value]="null">Does not repeat</ion-select-option><ion-select-option value="week">Every week</ion-select-option><ion-select-option value="month">Every month</ion-select-option><ion-select-option value="quarter">Every 3 months</ion-select-option><ion-select-option value="year">Every year</ion-select-option>
        </ion-select>
      </div>
      @if (buildingId) {
        <ion-select label="Who is responsible" labelPlacement="stacked" fill="outline" [(ngModel)]="who" interface="popover" [interfaceOptions]="{ cssClass: 'wide-pop' }">
          <ion-select-option value="me">Me</ion-select-option>
          @for (g of groups(); track g[0]) { @for (p of g[1]; track p.id) { <ion-select-option [value]="p.id" [disabled]="p.away">{{ g[0] }}: {{ p.short_name }}{{ p.away ? ' (away)' : '' }}</ion-select-option> } }
        </ion-select>
        @if (who !== 'me') { <ion-note>They get a pop up to accept or decline. Until they accept, it stays with you.</ion-note> }
      }
      @if (buildingId) {
        <ion-select label="Who can see it" labelPlacement="stacked" fill="outline" [(ngModel)]="f.visibility" interface="popover">
          <ion-select-option value="Internal">{{ co.short }} staff only</ion-select-option>
          <ion-select-option value="Residents">Staff and residents</ion-select-option>
        </ion-select>
        @if (f.visibility === 'Residents' && blocks().length) {
          <ion-select label="Which blocks" labelPlacement="stacked" fill="outline" interface="popover" [multiple]="true" [(ngModel)]="f.blocks" placeholder="The whole building">@for (k of blocks(); track k.id) { <ion-select-option [value]="k.id">{{ k.name }}</ion-select-option> }</ion-select>
          <ion-note>Only residents of the chosen blocks see this work. Leave empty for the whole building.</ion-note>
        }
        <ion-textarea label="Update for residents" labelPlacement="stacked" fill="outline" [(ngModel)]="f.description" [autoGrow]="true" />
      }
      <ion-textarea label="Internal note" labelPlacement="stacked" fill="outline" [(ngModel)]="f.internal_note" [autoGrow]="true" />
      @if (error()) { <ion-note color="danger" role="alert">{{ error() }}</ion-note> }
    </div>
  </ion-content>`,
  styles: [`.form { display: grid; gap: 14px; max-width: 640px; margin: 0 auto; } .two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } .dup { background: var(--warn-bg); border-radius: 10px; padding: 10px 12px; }`],
})
export class TaskFormComponent implements OnInit {
  readonly co = CO;
  private api = inject(DataApi);
  private modalCtrl = inject(ModalController);
  private session = inject(Session);
  /** Set by the modal: the building, or null for a personal task. */
  @Input() buildingId: string | null = null;
  readonly cats = CATEGORIES; readonly pris = PRIORITIES; readonly min = today();
  f: Omit<NewTask, 'building_id' | 'owner_id'> & { ref: string; repeat: string | null; blocks: string[] } = { title: '', category: 'Maintenance', priority: 'Medium', due: today(), visibility: 'Internal', description: '', internal_note: '', ref: '', repeat: null, blocks: [] };
  who = 'me';
  private asg = inject(Assigner);
  readonly existing = signal<Task[]>([]); readonly people = signal<Profile[]>([]); readonly dup = signal<Task | null>(null);
  readonly groups = computed(() => { const L = this.people().filter(p => isStaff(p) && p.role !== 'admin' && p.active !== false && p.id !== this.session.me()?.id), g = new Map<string, Profile[]>(); L.forEach(p => { const k = p.title ?? 'Staff'; g.set(k, [...(g.get(k) ?? []), p]); }); return [...g.entries()]; });
  readonly blocks = signal<Block[]>([]);
  async ngOnInit() { if (this.buildingId) { const [t, p, k] = await Promise.all([this.api.tasks({ buildingId: this.buildingId }), this.api.people(), this.api.list<Block>('blocks', this.buildingId).catch(() => [])]); this.existing.set(t.filter(x => x.stage < 4)); this.people.set(p); this.blocks.set(k); } }
  check() {
    const n = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), t = n(this.f.title), r = n(this.f.ref ?? '');
    this.dup.set(this.existing().find(x => (t.length > 3 && n(x.title) === t) || (r && x.ref && n(x.ref) === r)) ?? null);
  }
  busy = signal(false); error = signal('');
  close(t?: Task) { this.modalCtrl.dismiss(t, t ? 'saved' : 'cancel'); }
  async save() {
    if (!this.f.title.trim()) { this.error.set('Say what needs doing.'); return; }
    this.busy.set(true); this.error.set('');
    try {
      const { ref, repeat, blocks, ...rest } = this.f;
      let t = await this.api.createTask({ ...rest, title: this.f.title.trim(), building_id: this.buildingId, owner_id: this.session.me()!.id, description: this.f.description || null, internal_note: this.f.internal_note || null, ...(rest.visibility === 'Residents' && blocks.length ? { blocks } : {}) } as NewTask);
      if (ref?.trim() || repeat) t = await this.api.updateTask(t.id, { ref: ref?.trim() || null, repeat: repeat as Task['repeat'] });
      if (this.buildingId && this.who !== 'me') await this.asg.send(t, this.who, '', this.people());
      this.close(t);
    } catch (e: any) { this.error.set(e.message); } finally { this.busy.set(false); }
  }
}
