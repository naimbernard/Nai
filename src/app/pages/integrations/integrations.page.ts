import { TopComponent } from '../../shared/top.component';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButtons, IonContent, IonHeader, IonMenuButton, IonTitle, IonToolbar } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { outlookConnected, outlookReady } from '../../shared/outlook';

/** What the platform is connected to, honestly: what works today and what is still to come. */
@Component({
  selector: 'app-integrations',
  imports: [TopComponent, RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton, IonContent],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="Integrations" sub="What the platform is connected to." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      <p class="muted">Works, accounts, residents and leases all run here. These are the outside services the platform connects to.</p>
      @for (x of list; track x.name) {
        <div class="card-pad">
          <div class="row-head"><h2>{{ x.name }}</h2><span [class]="'pill ' + x.tone">{{ x.state }}</span></div>
          <p>{{ x.what }}</p>
          @if (x.link) { <a class="go" [routerLink]="x.link">{{ x.linkText }} →</a> }
        </div>
      }
    </div>
  </ion-content>`,
  styles: [`.page { max-width: 820px; margin: 0 auto; } a.go { display: inline-flex; align-items: center; min-height: 44px; padding: 0 16px; margin-top: 6px; border-radius: 10px; background: var(--accent-soft); color: var(--accent); font-weight: 600; text-decoration: none; } .card-pad p { margin: 4px 0; }`],
})
export class IntegrationsPage {
  private api = inject(DataApi);
  readonly list: { name: string; state: string; tone: string; what: string; link?: string; linkText?: string }[] = [
    { name: 'Outlook (Microsoft 365)', state: outlookConnected() ? 'Connected, read only' : outlookReady() ? 'Ready to connect' : 'Needs set up', tone: outlookConnected() ? 'success' : 'warning',
      what: 'Reads your own mailbox on My inbox, and turns any email into tasks. It cannot send, change or delete anything.', link: outlookConnected() ? '/inbox' : '/settings', linkText: outlookConnected() ? 'Open Inbox' : 'Connect Outlook in User settings' },
    { name: 'Building inboxes and email sending', state: this.api.demo ? 'Demo' : 'Queued until the email service is set up', tone: 'warning',
      what: 'Each building has its own inbox. Emails, notices, orders and letters go out through the email service (Resend) once its key is added; until then they wait as Queued.' },
    { name: 'Drafting service (Claude)', state: this.api.demo ? 'Built in rules in demo' : 'Uses Claude when its key is added, otherwise built in rules', tone: 'warning',
      what: 'Splits an email into separate works with a title, category and priority. Nothing is created until you check every draft.' },
  ];
}
