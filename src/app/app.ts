import { Component } from '@angular/core';
import { applyPrefs } from './shared/prefs';
import { IonApp, IonRouterOutlet } from '@ionic/angular';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet],
  template: `<ion-app><ion-router-outlet /></ion-app>`,
})
export class App { constructor() { applyPrefs(); } }
