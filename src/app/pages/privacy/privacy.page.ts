import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { DataApi } from '../../core/api';

/** V20: the privacy notice, open to anyone from the sign in page. */
@Component({
  selector: 'app-privacy-page',
  imports: [IonContent, RouterLink],
  template: `<ion-content><main class="wrap"><a routerLink="/login" class="back">‹ Back to sign in</a><h1>Privacy notice</h1>
    <pre>{{ body() || 'Loading…' }}</pre></main></ion-content>`,
  styles: [`.wrap { max-width: 760px; margin: 0 auto; padding: 24px 18px 60px; } h1 { font: 700 26px var(--head); margin: 10px 0 14px; } .back { color: var(--accent); font-weight: 600; text-decoration: none; }
    pre { white-space: pre-wrap; font: 15px/1.6 var(--body); }`],
})
export class PrivacyPage {
  private api = inject(DataApi); readonly body = signal('');
  constructor() { this.api.privacyPublic().then(b => this.body.set(b ?? 'The privacy notice is not available right now. Ask your building team for a copy.')).catch(() => this.body.set('The privacy notice is not available right now. Ask your building team for a copy.')); }
}
