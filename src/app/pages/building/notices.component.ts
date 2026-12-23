import { concerns, serial } from '../../shared/fresh';
import { Component, computed, effect, inject, input, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonCheckbox, IonInput, IonSelect, IonSelectOption, IonTextarea } from '@ionic/angular';
import { DataApi } from '../../core/api';
import { NoticeFile, Block, BoardNotice, Building, MONEY, NoticeRead, Rcpt, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, today, when } from '../../shared/format';
import { Ui } from '../../shared/ui';

/** Notice board: staff post to all residents or leaseholders only; residents see them at the top with Mark as read; staff see who has read. */
@Component({
  selector: 'app-notices',
  imports: [FormsModule, IonButton, IonInput, IonTextarea, IonSelect, IonSelectOption, IonCheckbox],
  template: `
  @if (staff()) {
    <div class="card-pad">
      <div class="row-head"><h2>Notice board</h2><ion-button size="small" fill="outline" (click)="adding.set(!adding())">{{ adding() ? 'Cancel' : 'Post a notice' }}</ion-button></div>
      @if (adding()) {
        <ion-input label="Title" labelPlacement="stacked" [(ngModel)]="f.title" maxlength="120" />
        <ion-textarea label="Notice" labelPlacement="stacked" fill="outline" rows="4" [(ngModel)]="f.body" />
        <div class="grid2">
          <ion-select label="Who sees it" labelPlacement="stacked" interface="popover" [(ngModel)]="f.audience"><ion-select-option value="All residents">All residents</ion-select-option><ion-select-option value="Leaseholders">Leaseholders only</ion-select-option></ion-select>
          @if (blocks().length) { <ion-select label="Which blocks" labelPlacement="stacked" interface="popover" [multiple]="true" [(ngModel)]="f.blocks" placeholder="The whole building">@for (k of blocks(); track k.id) { <ion-select-option [value]="k.id">{{ k.name }}</ion-select-option> }</ion-select> }
          <ion-input label="Show until (optional)" labelPlacement="stacked" type="date" [min]="today()" [(ngModel)]="f.ends" />
        </div>
        <label class="att"><span>📎 {{ files.length ? 'Add another file' : 'Attach files (optional)' }}</span><small>PDF, photo, Word or Excel, up to 5 files, 10 MB each</small><input type="file" multiple accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" (change)="pick($event)" /></label>
        @if (files.length) { <div class="fl">@for (x of files; track $index) { <span class="pill">{{ x.name }} <button (click)="files.splice($index, 1)" [attr.aria-label]="'Remove ' + x.name">✕</button></span> }</div> }
        <ion-checkbox labelPlacement="end" [(ngModel)]="f.pinned">Pin to the top</ion-checkbox><br />
        <ion-checkbox labelPlacement="end" [(ngModel)]="f.email">Also email it from the building inbox ({{ mailList().length }} with an email address)</ion-checkbox>
        @if (f.audience === 'All residents' && money()) { <p class="warn">Tenants see notices for all residents, so it cannot mention money. Choose Leaseholders only.</p> }
        <div class="actions"><ion-button (click)="post()">Post notice</ion-button></div>
      }
      @for (n of list(); track n.id) {
        <div class="nt" [class.pin]="n.pinned"><b>{{ n.pinned ? '📌 ' : '' }}{{ n.title }}</b> <span class="pill">{{ n.audience }}</span>@if (n.blocks?.length) { <span class="pill">{{ blockNames(n.blocks!) }}</span> }@if (n.ends && n.ends < today()) { <span class="pill">Ended</span> }
          <p class="wrap">{{ n.body }}</p>@if (n.files?.length) { <div class="fl">@for (x of n.files!; track x.path) { <button class="fbtn" (click)="open(x)">📎 {{ x.name }}</button> }</div> }<p class="small muted">{{ when(n.created_at) }}@if (n.emailed) { · emailed }@if (n.ends) { · until {{ fmtDate(n.ends) }} } · acknowledged by {{ readCount(n.id) }} of {{ reach(n) }}</p>
          <div class="actions"><ion-button size="small" fill="clear" (click)="pin(n)">{{ n.pinned ? 'Unpin' : 'Pin' }}</ion-button><ion-button size="small" fill="clear" color="danger" (click)="remove(n)">Take down</ion-button></div></div>
      } @empty { <p class="muted small">No notices yet.</p> }
    </div>
  } @else {
    @for (n of list(); track n.id) {
      <div class="card-pad nt" [class.pin]="n.pinned" [class.unread]="!isRead(n.id)">
        <b>{{ n.pinned ? '📌 ' : '' }}{{ n.title }}</b><p class="wrap">{{ n.body }}</p>@if (n.files?.length) { <div class="fl">@for (x of n.files!; track x.path) { <button class="fbtn" (click)="open(x)">📎 {{ x.name }}</button> }</div> }<p class="small muted">{{ when(n.created_at) }}</p>
        @if (!isRead(n.id)) { <ion-button size="small" (click)="read(n)">Acknowledge</ion-button> } @else { <span class="pill success">✓ Acknowledged {{ readAt(n.id) }}</span> }
      </div>
    }
  }`,
  styles: [`.nt { border-top: 1px solid var(--ion-color-light); padding: 10px 0; } .card-pad.nt { border-top: 1px solid var(--ion-color-light-shade); padding: 14px 16px; } .nt.pin { background: var(--accent-soft); } .nt.unread { border-left: 5px solid var(--ion-color-primary); }
    .att { position: relative; display: flex; flex-direction: column; gap: 2px; margin: 10px 0 6px; padding: 12px 14px; border: 1.5px dashed var(--line); border-radius: 10px; cursor: pointer; font-weight: 600; } .att:hover { border-color: var(--brand); } .att small { font-weight: 400; color: var(--muted, #6b7075); } .att input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
    .fl { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; } .fl .pill button { border: 0; background: transparent; cursor: pointer; margin-left: 4px; color: inherit; }
    .fbtn { border: 1px solid var(--line); background: var(--surface, #fff); color: inherit; border-radius: 8px; padding: 6px 10px; font: 600 13px var(--body); cursor: pointer; } .fbtn:hover { border-color: var(--brand); }
    .warn { background: var(--crit-bg); color: var(--crit); border-radius: 10px; padding: 8px 12px; }`],
})
export class NoticesComponent implements OnDestroy {
  /** V20.4: loads never overlap, so the newest answer always wins. */
  private readonly _serial_load = serial(this, 'load' as any);
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  readonly b = input.required<Building>();
  readonly units = input<Unit[]>([]);
  readonly staff = this.session.staff; readonly today = today; readonly when = when; readonly fmtDate = fmtDate;
  readonly notices = signal<BoardNotice[]>([]); readonly reads = signal<NoticeRead[]>([]); readonly adding = signal(false);
  f: { title: string; body: string; audience: BoardNotice['audience']; ends: string; pinned: boolean; email: boolean; blocks: string[] } = { title: '', body: '', audience: 'All residents', ends: '', pinned: false, email: false, blocks: [] };
  readonly blocks = signal<Block[]>([]);
  /** V19.7: files to attach (staff only; residents cannot attach to the notice board). */
  files: File[] = [];
  pick(e: Event) { const i = e.target as HTMLInputElement; for (const f of [...(i.files ?? [])]) { if (this.files.length >= 5) { this.ui.say('Up to 5 files on a notice.', true); break; } if (f.size > 10e6) { this.ui.say(`${f.name} is over 10 MB.`, true); continue; } this.files.push(f); } i.value = ''; }
  async open(x: NoticeFile) {
    const url = x.data ?? await this.api.noticeFile(x.path).catch(() => null); if (!url) return this.ui.say('That file could not be opened.', true);
    const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; if (url.startsWith('data:')) a.download = x.name; document.body.appendChild(a); a.click(); a.remove();
  }
  blockNames(ids: string[]) { return this.blocks().filter(k => ids.includes(k.id)).map(k => k.name).join(', ') || 'Chosen blocks'; }
  private inBlocks(u: Unit) { return !this.f.blocks.length || this.f.blocks.includes(u.block_id ?? ''); }
  /** Leaseholders, and tenants too for notices to all residents, who have an email address. */
  mailList(): Rcpt[] {
    const R: Rcpt[] = [];
    for (const u of this.units()) {
      if (!this.inBlocks(u)) continue;
      if (u.leaseholder && u.details?.lh_email) R.push({ name: u.leaseholder, email: u.details.lh_email, kind: 'leaseholder', unit: u.unit });
      if (this.f.audience === 'All residents' && u.tenant && u.details?.t_email) R.push({ name: u.tenant, email: u.details.t_email, kind: 'tenant', unit: u.unit });
    }
    return R;
  }
  readonly list = computed(() => this.notices().slice().sort((a, z) => (+z.pinned - +a.pinned) || z.created_at.localeCompare(a.created_at)));
  money() { return MONEY.test(this.f.title + ' ' + this.f.body); }
  private off = this.api.onChange(t => { if (['notices', 'notice_reads', 'all'].includes(t)) this.load(); });
  constructor() { effect(() => { this.b(); this.load(); }); }
  ngOnDestroy() { this.off(); }
  async load() { const id = this.b().id; const [n, r, k] = await Promise.all([this.api.list<BoardNotice>('notices', id), this.api.noticeReads(id), this.session.staff() ? this.api.list<Block>('blocks', id).catch(() => []) : Promise.resolve([] as Block[])]); this.notices.set(n); this.reads.set(r); this.blocks.set(k); }
  readCount(id: string) { return this.reads().filter(r => r.notice_id === id).length; }
  reach(n: BoardNotice) { const U = this.units().filter(u => !n.blocks?.length || n.blocks.includes(u.block_id ?? '')); return U.filter(u => u.leaseholder).length + (n.audience === 'All residents' ? U.filter(u => u.tenant).length : 0); }
  readAt(id: string) { const r = this.reads().find(x => x.notice_id === id && x.profile_id === this.session.me()?.id); return r ? when(r.read_at) : ''; }
  isRead(id: string) { return this.reads().some(r => r.notice_id === id && r.profile_id === this.session.me()?.id); }
  async post() {
    const f = this.f; if (!f.title.trim() || !f.body.trim()) return this.ui.say('Add a title and the notice.', true);
    if (!await this.ui.sure('Post this notice?', [['Title', f.title.trim()], ['Who sees it', f.audience + (f.blocks.length ? ', ' + this.blockNames(f.blocks) + ' only' : ', whole building')], ['Until', f.ends ? fmtDate(f.ends) : 'Taken down'], ['Attachments', this.files.length ? this.files.map(x => x.name).join(', ') : 'None'], ['Email', f.email ? `To ${this.mailList().length} people from the building inbox` : 'Not emailed']], 'Yes, post')) return;
    const R = f.email ? this.mailList() : [];
    const ok = await this.ui.run(async () => {
      const up = []; for (const x of this.files) up.push(await this.api.noticeUpload(this.b().id, x));
      if (R.length) await this.api.sendEmail({ building_id: this.b().id, to_text: R.map(r => r.email).join(', '), rcpts: R, subject: f.title.trim(), body: f.body.trim() + `\n\nThis notice is also on the ${this.b().name} notice board${up.length ? ', with ' + up.length + ' attachment' + (up.length === 1 ? '' : 's') : ''}.` });
      return this.api.insert<BoardNotice>('notices', { building_id: this.b().id, title: f.title.trim(), body: f.body.trim(), audience: f.audience, blocks: f.blocks.length ? f.blocks : null, ends: f.ends || null, pinned: f.pinned, emailed: R.length > 0, files: up } as any);
    }, R.length ? `Notice posted and emailed to ${R.length} people` : 'Notice posted');
    if (ok) { this.adding.set(false); this.files = []; this.f = { title: '', body: '', audience: 'All residents', ends: '', pinned: false, email: false, blocks: [] }; this.load(); }
  }
  async pin(n: BoardNotice) { if (await this.ui.run(() => this.api.update<BoardNotice>('notices', n.id, { pinned: !n.pinned }))) this.load(); }
  async remove(n: BoardNotice) { if (await this.ui.sure('Take this notice down?', [['Notice', n.title]], 'Yes, take down') && await this.ui.run(() => this.api.update<BoardNotice>('notices', n.id, { ends: today() < n.created_at.slice(0, 10) ? today() : new Date(Date.now() - 864e5).toISOString().slice(0, 10) }), 'Taken down')) this.load(); }
  async read(n: BoardNotice) { await this.ui.run(() => this.api.readNotice(n.id), 'Acknowledged'); this.load(); }
}
