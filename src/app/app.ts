import { CO } from './shared/company';
import { Component, inject } from '@angular/core';
import { Updates } from './shared/updates';
import { applyPrefs } from './shared/prefs';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { AlertsComponent } from './shared/alerts-panel.component';
import { PrivacyGateComponent } from './shared/privacy-gate.component';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, PrivacyGateComponent, AlertsComponent],
  template: `<ion-app>@if (up.stuck()) { <div class="updbar">A new version of {{ co.short }} is live but this browser is holding an old copy. Close this browser window and open {{ co.short }} again.</div> } @else if (up.updating()) { <div class="updbar">A new version of {{ co.short }} is live. It loads as soon as you finish what you are typing; anything saved stays.</div> }<ion-router-outlet /><app-privacy-gate /><app-alerts [prompt]="true" /></ion-app>`,
  styles: [`.updbar { position: fixed; top: 0; left: 0; right: 0; z-index: 99999; background: #2f7d1e; color: #fff; padding: 8px 14px; font-size: 14px; text-align: center; }`],
})
export class App {
  readonly co = CO; readonly up = inject(Updates); constructor() { applyPrefs(); this.up.start(); } }
