import { concerns, serial } from '../../shared/fresh';
import { isMine } from '../../shared/mine';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonButtons, IonCheckbox, IonContent, IonHeader, IonInput, IonMenuButton, IonSelect, IonSelectOption, IonTextarea, IonToolbar } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { BoardNotice, Building, Complaint, MONEY, StaffLink, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, today } from '../../shared/format';
import { TopComponent } from '../../shared/top.component';
import { Ui } from '../../shared/ui';
import { StaffBoardComponent } from '../building/staff-board.component';

/** Every notice board you look after: post to one building, several or all at once, and each building's board kept clearly separate. */
@Component({
  selector: 'app-boards',
  imports: [TopComponent, FormsModule, StaffBoardComponent, IonHeader, IonToolbar, IonButtons, IonMenuButton, IonContent, IonButton, IonInput, IonTextarea, IonSelect, IonSelectOption, IonCheckbox],
  template: `
  <ion-header><ion-toolbar><ion-buttons slot="start"><ion-menu-button /></ion-buttons><app-top title="Notice boards" sub="Post to one building, several or all of them. Each building's board, with its maintenance issues, is shown separately below." /></ion-toolbar></ion-header>
  <ion-content class="ion-padding">
    <div class="page">
      <div class="card-pad post">
        <h2>Post a notice</h2>
        <p class="small"><b>Post to</b></p>
        @if (mine().length && mine().length < buildings().length) { <p class="small">Showing {{ showAll() ? 'every building (' + buildings().length + ')' : 'your ' + mine().length + ' buildings' }}. <a class="sw" (click)="flip()">{{ showAll() ? 'Show only mine' : 'Show all ' + buildings().length + ' buildings' }}</a></p> }
        <div class="chips">
          <button class="chip all" [class.on]="allOn()" (click)="toggleAll()">{{ allOn() ? '✓ ' : '' }}All {{ showAll() || !mine().length ? '' : 'my ' }}buildings ({{ shown().length }})</button>
          @for (b of shown(); track b.id) { <button class="chip" [class.on]="to().includes(b.id)" (click)="toggle(b.id)">{{ to().includes(b.id) ? '✓ ' : '' }}{{ b.name }}</button> }
        </div>
        <div class="grid2">
          <ion-input fill="outline" label="Title" labelPlacement="stacked" [(ngModel)]="f.title" maxlength="120" />
          <ion-select fill="outline" label="Who sees it" labelPlacement="stacked" interface="popover" [(ngModel)]="f.audience"><ion-select-option value="All residents">All residents (leaseholders and tenants)</ion-select-option><ion-select-option value="Leaseholders">Leaseholders only</ion-select-option></ion-select>
          <ion-input fill="outline" label="Show until (optional)" labelPlacement="stacked" type="date" [min]="today" [(ngModel)]="f.ends" />
        </div>
        <ion-textarea fill="outline" label="Notice" labelPlacement="stacked" rows="4" [autoGrow]="true" [(ngModel)]="f.body" />
        <label class="att"><span>📎 {{ files.length ? 'Add another file' : 'Attach files (optional)' }}</span><small>PDF, photo, Word or Excel, up to 5 files, 10 MB each. Each building's notice gets its own copy.</small><input type="file" multiple accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" (change)="pick($event)" /></label>
        @if (files.length) { <div class="fl">@for (x of files; track $index) { <span class="pill">{{ x.name }} <button (click)="files.splice($index, 1)" [attr.aria-label]="'Remove ' + x.name">✕</button></span> }</div> }
        <ion-checkbox labelPlacement="end" [(ngModel)]="f.pinned">Pin to the top</ion-checkbox>
        @if (f.audience === 'All residents' && money()) { <p class="warn">Tenants see notices for all residents, so it cannot mention money. Choose Leaseholders only.</p> }
        <div class="actions"><ion-button (click)="post()" [disabled]="!to().length">{{ to().length ? 'Check and post to ' + (to().length === 1 ? nameOf(to()[0]) : to().length + ' buildings') : 'Choose where to post' }}</ion-button></div>
      </div>

      <div class="jump">@for (b of shown(); track b.id) { <a (click)="go(b.id)">{{ b.name }}@if (newFor(b.id)) { <span class="cb">{{ newFor(b.id) }}</span> }</a> }</div>

      @for (b of shown(); track b.id) {
        <section class="board" [id]="'board-' + b.id">
          <div class="boardhead"><span>NOTICE BOARD</span><b>{{ b.name }}</b><small>{{ b.units_count }} flats{{ newFor(b.id) ? ' · ' + newFor(b.id) + ' new maintenance issue' + (newFor(b.id) === 1 ? '' : 's') : '' }}</small></div>
          <app-staff-board [b]="b" [units]="units()[b.id] ?? []" />
        </section>
      }
    </div>
  </ion-content>`,
  styles: [`
    .att { position: relative; display: flex; flex-direction: column; gap: 2px; margin: 10px 0 6px; padding: 12px 14px; border: 1.5px dashed var(--line); border-radius: 10px; cursor: pointer; font-weight: 600; } .att:hover { border-color: var(--brand); } .att small { font-weight: 400; color: var(--muted, #6b7075); } .att input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
    .fl { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; } .fl .pill button { border: 0; background: transparent; cursor: pointer; margin-left: 4px; color: inherit; } a.sw { color: var(--accent); font-weight: 600; cursor: pointer; text-decoration: underline; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 12px; }
    .chip { border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: 999px; padding: 8px 14px; font: 600 13px var(--body); cursor: pointer; min-height: 40px; }
    .chip.on { background: var(--brand); border-color: var(--brand); color: var(--on-brand, #fff); } .chip.all { border-style: dashed; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin-bottom: 10px; }
    .warn { background: var(--crit-bg); color: var(--crit); border-radius: 10px; padding: 8px 12px; }
    .jump { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 6px; } .jump a { color: var(--accent); font-weight: 600; cursor: pointer; text-decoration: underline; display: inline-flex; align-items: center; gap: 4px; min-height: 32px; }
    .cb { display: inline-block; min-width: 18px; padding: 0 5px; border-radius: 9px; background: var(--crit); color: #fff; font-size: 11px; line-height: 18px; text-align: center; text-decoration: none; }
    .board { margin-top: 26px; padding-top: 4px; border-top: 3px solid var(--line); scroll-margin-top: 80px; }
    .boardhead { display: flex; flex-direction: column; gap: 2px; padding: 14px 18px; margin: 10px 0 14px; border-radius: 14px; background: var(--brand); color: var(--on-brand, #fff); }
    .boardhead span { font-size: 11px; letter-spacing: .12em; opacity: .8; } .boardhead b { font: 700 22px var(--display); } .boardhead small { opacity: .85; }
  `],
})
export class BoardsPage implements OnInit, OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private readonly _serial_loadComplaints = serial(this, 'loadComplaints' as any);
  private api = inject(DataApi); private ui = inject(Ui); readonly session = inject(Session);
  readonly today = today();
  readonly buildings = signal<Building[]>([]); readonly units = signal<Record<string, Unit[]>>({}); readonly complaints = signal<Complaint[]>([]);
  readonly to = signal<string[]>([]);
  readonly links = signal<StaffLink[]>([]); readonly showAll = signal(false);
  readonly mine = computed(() => this.buildings().filter(b => isMine(b, this.session.me(), this.links())));
  readonly shown = computed(() => this.showAll() || !this.mine().length ? this.buildings() : this.mine());
  flip() { this.showAll.set(!this.showAll()); this.to.set(this.to().filter(id => this.shown().some(b => b.id === id))); this.loadComplaints(); }
  files: File[] = [];
  pick(e: Event) { const i = e.target as HTMLInputElement; for (const f of [...(i.files ?? [])]) { if (this.files.length >= 5) { this.ui.say('Up to 5 files on a notice.', true); break; } if (f.size > 10e6) { this.ui.say(`${f.name} is over 10 MB.`, true); continue; } this.files.push(f); } i.value = ''; }
  readonly allOn = computed(() => this.shown().length > 0 && this.to().length === this.shown().length);
  f = { title: '', body: '', audience: 'All residents' as BoardNotice['audience'], ends: '', pinned: false };
  private off?: () => void;
  async ngOnInit() { await this.load(); this.off = this.api.onChange(t => { if (['complaints', 'all'].includes(t)) this.loadComplaints(); }); }
  ngOnDestroy() { this.off?.(); }
  async load() {
    const B = await this.api.buildings(); this.buildings.set(B); this.links.set(await this.api.staffLinks().catch(() => []));
    const U = await Promise.all(B.map(b => this.api.units(b.id).catch(() => [] as Unit[])));
    this.units.set(Object.fromEntries(B.map((b, i) => [b.id, U[i]])));
    await this.loadComplaints();
  }
  async loadComplaints() { const C = await Promise.all(this.shown().map(b => this.api.list<Complaint>('complaints', b.id).catch(() => []))); this.complaints.set(C.flat()); }
  newFor(id: string) { return this.complaints().filter(c => c.building_id === id && c.status === 'Received').length; }
  nameOf(id: string) { return this.buildings().find(b => b.id === id)?.name ?? ''; }
  toggle(id: string) { this.to.update(L => L.includes(id) ? L.filter(x => x !== id) : [...L, id]); }
  toggleAll() { this.to.set(this.allOn() ? [] : this.shown().map(b => b.id)); }
  go(id: string) { document.getElementById('board-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  money() { return MONEY.test(this.f.title + ' ' + this.f.body); }
  reach(id: string) { const U = this.units()[id] ?? []; return U.filter(u => u.leaseholder).length + (this.f.audience === 'All residents' ? U.filter(u => u.tenant).length : 0); }
  async post() {
    const f = this.f, ids = this.to(), names = ids.map(id => this.nameOf(id));
    if (!ids.length) return this.ui.say('Choose at least one building.', true);
    if (!f.title.trim() || !f.body.trim()) return this.ui.say('Add a title and the notice.', true);
    if (f.audience === 'All residents' && this.money()) return this.ui.say('Tenants see notices for all residents, so it cannot mention money. Choose Leaseholders only.', true);
    const total = ids.reduce((n, id) => n + this.reach(id), 0);
    if (!await this.ui.sure(`Post to ${ids.length === 1 ? names[0] : ids.length + ' buildings'}?`, [
      ['Buildings', names.join(', ')], ['Who sees it', f.audience === 'Leaseholders' ? 'Leaseholders only' : 'All residents, leaseholders and tenants'], ['About', `${total} households`],
      ['Title', f.title.trim()], ['Notice', f.body.trim().length > 160 ? f.body.trim().slice(0, 157) + '…' : f.body.trim()], ['Until', f.ends ? fmtDate(f.ends) : 'Until taken down'], ['Pinned', f.pinned ? 'Yes' : 'No'], ['Attachments', this.files.length ? this.files.map(x => x.name).join(', ') : 'None'],
      ['Check', 'Read it once more. It appears on each building\'s notice board straight away.']], 'Yes, post it')) return;
    const ok = await this.ui.run(async () => { for (const id of ids) { const up = []; for (const x of this.files) up.push(await this.api.noticeUpload(id, x)); await this.api.insert<BoardNotice>('notices', { building_id: id, title: f.title.trim(), body: f.body.trim(), audience: f.audience, ends: f.ends || null, pinned: f.pinned, emailed: false, files: up } as any); } return true; },
      ids.length === 1 ? 'Notice posted' : `Notice posted to ${ids.length} buildings`);
    if (ok) { this.f = { title: '', body: '', audience: 'All residents', ends: '', pinned: false }; this.to.set([]); this.files = []; }
  }
}
