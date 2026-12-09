import { Component, inject, Input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonButtons, IonCheckbox, IonContent, IonHeader, IonInput, IonSelect, IonSelectOption, IonTextarea, IonTitle, IonToolbar, ModalController } from '@ionic/angular';
import { CATEGORIES, PRIORITIES } from '../core/models';
import { DraftTask } from './survey';

/** Check drafted tasks before anything is created. Used for surveys and reports (and later for emails). */
@Component({
  selector: 'app-draft-tasks',
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea],
  template: `
  <ion-header><ion-toolbar><ion-title>{{ heading }}</ion-title><ion-buttons slot="end"><ion-button (click)="m.dismiss()">Cancel</ion-button></ion-buttons></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="wrap">
      <p class="muted">{{ subtitle }}</p>
      <div class="msg">{{ message }}</div>
      @if (notTasks.length) { <p class="small"><b>No work needed for:</b> @for (n of notTasks; track $index) { <span class="nt">"{{ n }}"</span> }</p> }
      <p class="small"><b>Check your work.</b> Edit anything you like and untick any you don't want. Nothing is created until you confirm.</p>
      @for (t of tasks(); track $index) {
        <div class="card-pad" [class.off]="!t.on">
          <ion-checkbox labelPlacement="end" [(ngModel)]="t.on" (ionChange)="tasks.set(tasks().slice())"><b>Task {{ $index + 1 }}</b></ion-checkbox>
          <ion-input label="Title" labelPlacement="stacked" [(ngModel)]="t.title" maxlength="200" />
          <div class="grid2">
            <ion-select label="Category" labelPlacement="stacked" interface="popover" [(ngModel)]="t.category">@for (c of cats; track c) { <ion-select-option [value]="c">{{ c }}</ion-select-option> }</ion-select>
            <ion-select label="Priority" labelPlacement="stacked" interface="popover" [(ngModel)]="t.priority">@for (p of pris; track p) { <ion-select-option [value]="p">{{ p }}</ion-select-option> }</ion-select>
          </div>
          @if (destinations.length) { <ion-select label="Goes to" labelPlacement="stacked" interface="popover" [(ngModel)]="t.dest">@for (d of destinations; track d.id) { <ion-select-option [value]="d.id">{{ d.label }}</ion-select-option> }</ion-select> }
          <ion-textarea label="Internal note" labelPlacement="stacked" [(ngModel)]="t.note" [autoGrow]="true" />
        </div>
      }
      <ion-button fill="clear" (click)="addOne()">+ Add another task</ion-button>
      <div class="actions"><ion-button (click)="confirm()" [disabled]="!count()">{{ count() > 1 ? 'Confirm and create ' + count() + ' tasks' : 'Confirm and create task' }}</ion-button></div>
    </div>
  </ion-content>`,
  styles: [`.wrap { max-width: 720px; margin: 0 auto; } .msg { background: var(--warn-bg); border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; } .off { opacity: .55; } .nt { display: inline-block; background: var(--ion-color-light); border-radius: 8px; padding: 2px 8px; margin: 2px; }`],
})
export class DraftTasksComponent implements OnInit {
  readonly m = inject(ModalController);
  @Input() heading = 'Create tasks';
  @Input() subtitle = '';
  @Input() message = '';
  @Input() drafts: DraftTask[] = [];
  @Input() notTasks: string[] = [];
  /** Where each work can go, e.g. My tasks or a building. The first is the default. */
  @Input() destinations: { id: string; label: string }[] = [];
  readonly tasks = signal<DraftTask[]>([]);
  readonly cats = CATEGORIES; readonly pris = PRIORITIES;
  ngOnInit() { this.tasks.set(this.drafts.map(d => ({ ...d, dest: d.dest ?? this.destinations[0]?.id }))); }
  count() { return this.tasks().filter(t => t.on && t.title.trim()).length; }
  addOne() { this.tasks.set([...this.tasks(), { on: true, title: '', category: 'Maintenance', priority: 'Medium', note: '', dest: this.destinations[0]?.id }]); }
  confirm() { this.m.dismiss(this.tasks().filter(t => t.on && t.title.trim()), 'confirm'); }
}
