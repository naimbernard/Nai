import { CO } from '../../shared/company';
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButtons, IonContent, IonHeader, IonMenuButton, IonToolbar } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { Building } from '../../core/models';
import { TopComponent } from '../../shared/top.component';

/** V21.1: an auditor's first page: the buildings they have been put on, straight to the accounts. */
@Component({
  selector: 'app-auditor',
  imports: [RouterLink, IonHeader, IonToolbar, IonButtons, IonMenuButton, IonContent, TopComponent],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="Accounts to audit" sub="View only" /></ion-toolbar></ion-header>
  <ion-content class="ion-padding"><div class="page">
    @for (b of buildings(); track b.id) {
      <a class="card-pad bcard" [routerLink]="['/buildings', b.id]" [queryParams]="{ tab: 'accounts' }"><b>{{ b.name }}</b><span class="small muted">{{ b.units_count }} units · service charge year ends {{ b.year_end }}</span></a>
    } @empty { @if (loaded()) { <div class="card-pad"><h2>No buildings yet</h2><p class="muted">Ask {{ co.short }} to add you to the buildings you are auditing.</p></div> } }
    <p class="small muted">You can read and download the accounts, bank lines, invoices, ledger and history of these buildings. You cannot change anything.</p>
  </div></ion-content>`,
  styles: [`.bcard { display: flex; flex-direction: column; gap: 4px; text-decoration: none; color: inherit; } .bcard b { font-size: 17px; }`],
})
export class AuditorPage implements OnInit, OnDestroy {
  readonly co = CO;
  private api = inject(DataApi);
  readonly buildings = signal<Building[]>([]); readonly loaded = signal(false);
  private off = this.api.onChange(t => { if (['buildings', 'building_staff', 'all'].includes(t)) this.ngOnInit(); });
  async ngOnInit() { this.buildings.set(await this.api.buildings().catch(() => [])); this.loaded.set(true); }
  ngOnDestroy() { this.off(); }
}
