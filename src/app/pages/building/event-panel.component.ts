import { Component, inject, Input } from '@angular/core';
import { IonButton, IonButtons, IonContent, IonHeader, IonToolbar, ModalController } from '@ionic/angular';

export interface EventInfo { kind: string; title: string; when: string; late?: boolean; facts: [string, string][]; note?: string | null; openLabel?: string; canEdit?: boolean; }
/** V23.6: an event on the calendar, in full, beside the calendar. Closing it leaves you where you were. */
@Component({
  selector: 'app-event-panel',
  imports: [IonHeader, IonToolbar, IonButtons, IonButton, IonContent],
  template: `
  <ion-header><ion-toolbar><div class="hd"><span>{{ i.kind }}</span><b>{{ i.title }}</b></div><ion-buttons slot="end"><ion-button (click)="close()">Close</ion-button></ion-buttons></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <p class="when" [class.late]="i.late">{{ i.when }}</p>
    <table>@for (f of i.facts; track f[0]) { <tr><td>{{ f[0] }}</td><td>{{ f[1] }}</td></tr> }</table>
    @if (i.note) { <h3>Notes</h3><p class="note">{{ i.note }}</p> }
    <div class="actions">@if (i.canEdit) { <ion-button (click)="close('edit')">Edit event</ion-button> }@if (i.openLabel) { <ion-button fill="outline" (click)="close('open')">{{ i.openLabel }}</ion-button> }<ion-button fill="clear" (click)="close()">Back to calendar</ion-button></div>
  </ion-content>`,
  styles: [`.hd { padding: 8px 16px; display: flex; flex-direction: column; gap: 2px; } .hd span { font-size: 12px; opacity: .75; } .hd b { font: 700 17px var(--display); white-space: normal; } .when { font-size: 18px; font-weight: 600; margin: 4px 0 14px; } .when.late { color: var(--crit); }
    table { width: 100%; border-collapse: collapse; font-size: 14.5px; } td { padding: 10px 0; border-bottom: 1px solid var(--line); vertical-align: top; } td:first-child { color: var(--muted); width: 40%; padding-right: 10px; } td:last-child { font-weight: 600; overflow-wrap: anywhere; } h3 { font-size: 15px; margin: 18px 0 4px; } .note { white-space: pre-wrap; margin: 0; } .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 18px; }`],
})
export class EventPanelComponent {
  @Input() i!: EventInfo; private ctl = inject(ModalController);
  close(r?: string) { this.ctl.dismiss(null, r); }
}
