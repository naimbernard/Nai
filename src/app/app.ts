import { Component } from '@angular/core';
import { applyPrefs } from './shared/prefs';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { PrivacyGateComponent } from './shared/privacy-gate.component';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, PrivacyGateComponent],
  template: `<ion-app><ion-router-outlet /><app-privacy-gate /></ion-app>`,
})
export class App { constructor() { applyPrefs(); } }
