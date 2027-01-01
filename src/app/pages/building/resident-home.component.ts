import { CO } from '../../shared/company';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { DataApi } from '../../core/api';
import { BoardNotice, Building, Notice, NoticeRead, Poll, reportLabel, ResidentReport, STAGES, Task, Unit } from '../../core/models';
import { Session } from '../../core/session';
import { fmtDate, money, today, when } from '../../shared/format';
import { Ico } from '../../shared/ico.component';

/** V20: the residents' home. What needs their attention first, then big buttons for everything they can do. */
@Component({
  selector: 'app-res-home',
  imports: [Ico],
  template: `
  <section class="hero">
    <div><h1>{{ greet() }}, {{ first() }}</h1><p>{{ unit()?.unit ? 'Flat ' + unit()!.unit + ', ' : '' }}{{ b().name }}</p></div>
    <div class="team"><span class="small">Your building team</span><b>{{ lead() || co.trading }}</b>@if (b().inbox_email) { <a [href]="'mailto:' + b().inbox_email">{{ b().inbox_email }}</a> }</div>
  </section>

  <section class="card">
    <h2>{{ todo().length ? 'Needs your attention' : 'All up to date' }}</h2>
    @for (t of todo(); track t.k) {
      <button class="todo" [class.hot]="t.hot" (click)="go.emit(t.tab)"><i><app-ico [name]="t.i" [size]="18" /></i><span><b>{{ t.t }}</b><small>{{ t.s }}</small></span><em>{{ t.b }} ›</em></button>
    } @empty { <p class="muted small">Nothing needs you right now. Report a repair or look at the notice board any time.</p> }
  </section>

  <div class="acts">
    @for (a of acts(); track a.tab) {
      <button (click)="go.emit(a.tab)"><i><app-ico [name]="a.i" [size]="22" /></i><b>{{ a.t }}</b><small>{{ a.s }}</small>@if (a.n) { <span class="n">{{ a.n }}</span> }</button>
    }
  </div>

  @if (updates().length) {
    <section class="card">
      <div class="row-head"><h2>Latest updates for you</h2><button class="link" (click)="readAll.emit()">Mark all read</button></div>
      @for (n of updates().slice(0, 5); track n.id) { @if (n.link) { <button class="upd tap" (click)="openNote.emit(n)">{{ n.body }} <span class="small muted">· {{ when(n.created_at) }}</span></button> } @else { <p class="upd">{{ n.body }} <span class="small muted">· {{ when(n.created_at) }}</span></p> } }
    </section>
  }

  <section class="card">
    <div class="row-head"><h2>Works at your building</h2><button class="link" (click)="go.emit('works')">See all</button></div>
    @for (t of works().slice(0, 4); track t.id) {
      <div class="wk"><div><b>{{ t.title }}</b>@if (t.description) { <small class="muted">{{ t.description }}</small> }</div><span class="pill">{{ stages[t.stage] }}</span></div>
    } @empty { <p class="muted small">No works in progress.</p> }
  </section>`,
  styles: [`
    :host { display: block; max-width: 920px; }
    .hero { display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; flex-wrap: wrap; padding: 18px; border-radius: 16px; background: var(--charcoal, #3A3E42); color: #fff; margin-bottom: 14px; border-bottom: 4px solid var(--brand, #9DC33C); }
    .hero h1 { font: 700 22px var(--head); margin: 0 0 2px; color: #fff; } .hero p { margin: 0; opacity: .85; }
    .team { display: flex; flex-direction: column; gap: 2px; text-align: right; } .team span { opacity: .75; } .team a { color: #d8ecad; font-size: 13.5px; }
    .card { background: var(--surface, #fff); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; margin-bottom: 14px; } h2 { font-size: 16.5px; margin: 0 0 10px; }
    .todo { width: 100%; display: flex; align-items: center; gap: 12px; text-align: left; padding: 12px; border-radius: 12px; border: 1px solid var(--line); background: transparent; color: inherit; font: inherit; cursor: pointer; margin-bottom: 8px; }
    .todo:hover { border-color: var(--brand); } .todo i { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; background: var(--accent-soft, #eef6dc); font-style: normal; flex: 0 0 auto; }
    .todo span { flex: 1; display: flex; flex-direction: column; gap: 2px; } .todo small { color: var(--muted); font-size: 12.5px; } .todo em { font-style: normal; font-weight: 700; color: var(--accent, #4f6b12); font-size: 13px; white-space: nowrap; }
    .todo.hot { border-color: #e7a4a4; background: #fff6f6; } .todo.hot i { background: #fbe1e1; color: #a11c1c; }
    .acts { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; margin-bottom: 14px; }
    .acts button { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-align: left; padding: 14px; min-height: 108px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface, #fff); color: inherit; font: inherit; cursor: pointer; transition: border-color .15s, transform .15s; }
    .acts button:hover { border-color: var(--brand); transform: translateY(-1px); } .acts i { width: 40px; height: 40px; border-radius: 11px; display: grid; place-items: center; background: var(--accent-soft, #eef6dc); color: var(--accent, #4f6b12); font-style: normal; margin-bottom: 6px; }
    .acts b { font-size: 14.5px; } .acts small { font-size: 12px; color: var(--muted); line-height: 1.3; } .acts .n { position: absolute; top: 10px; right: 10px; background: #d33; color: #fff; border-radius: 99px; font: 700 11.5px sans-serif; padding: 2px 7px; }
    .acts button:first-child { background: var(--charcoal, #3A3E42); color: #fff; border-color: transparent; } .acts button:first-child small { color: #d8ecad; } .acts button:first-child i { background: var(--brand, #9DC33C); color: #fff; }
    .upd { margin: 6px 0; font-size: 14px; } .upd.tap { display: block; width: 100%; text-align: left; border: 0; background: var(--accent-soft); color: inherit; font: inherit; font-size: 14px; padding: 10px 12px; border-radius: 10px; cursor: pointer; } .link { border: 0; background: transparent; color: var(--accent, #4f6b12); font: 600 13px var(--body); cursor: pointer; text-decoration: underline; }
    .wk { display: flex; justify-content: space-between; gap: 10px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--line); } .wk:last-child { border: 0; } .wk div { display: flex; flex-direction: column; gap: 2px; }
    @media (max-width: 600px) { .hero { padding: 14px; } .hero h1 { font-size: 19px; } .team { text-align: left; } .acts { grid-template-columns: 1fr 1fr; } .acts button { min-height: 96px; padding: 12px; } }
  `],
})
export class ResidentHomeComponent {
  readonly co = CO;
  private api = inject(DataApi); readonly session = inject(Session);
  readonly b = input.required<Building>();
  readonly unit = input<Unit | null>(null);
  readonly lead = input('');
  readonly works = input<Task[]>([]);
  readonly updates = input<Notice[]>([]); readonly openNote = output<Notice>();
  readonly go = output<string>();
  readonly readAll = output<void>();
  readonly stages = STAGES; readonly when = when;
  readonly notices = signal<BoardNotice[]>([]); readonly reads = signal<NoticeRead[]>([]);
  readonly polls = signal<Poll[]>([]); readonly reports = signal<ResidentReport[]>([]); readonly cal = signal<any[]>([]); readonly det = signal<any>(null);
  constructor() { effect(() => { this.b(); this.load(); }); }
  async load() {
    const id = this.b().id;
    const [n, r, p, rp, c, d] = await Promise.all([this.api.list<BoardNotice>('notices', id).catch(() => []), this.api.noticeReads(id).catch(() => []), this.api.polls(id).catch(() => []),
      this.api.reports(id).catch(() => []), this.api.residentCalendar(id).catch(() => []), this.api.myDetails().catch(() => null)]);
    this.notices.set(n); this.reads.set(r); this.polls.set(p); this.reports.set(rp); this.cal.set(c); this.det.set(d);
  }
  greet() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
  first() { return String(this.session.me()?.full_name ?? '').split(' ')[0] || 'there'; }
  readonly unread = computed(() => this.notices().filter(n => (!n.ends || n.ends >= today()) && !this.reads().some(r => r.notice_id === n.id && r.profile_id === this.session.me()?.id)));
  readonly votes = computed(() => this.polls().filter(p => p.open && p.mine == null));
  readonly myOpen = computed(() => this.reports().filter(r => !['Resolved', 'Closed'].includes(r.status)));
  readonly lh = computed(() => this.session.me()?.role === 'leaseholder');
  readonly todo = computed(() => {
    const L: { k: string; t: string; s: string; b: string; tab: string; i: string; hot?: boolean }[] = [];
    const u = this.unread(); if (u.length) L.push({ k: 'n', t: `${u.length} notice${u.length === 1 ? '' : 's'} to read`, s: u[0].title, b: 'Read', tab: 'board', i: 'msg' });
    const v = this.votes(); if (v.length) L.push({ k: 'v', t: `Have your say: ${v[0].question}`, s: `Vote by ${fmtDate(v[0].closes_on)}`, b: 'Vote', tab: 'board', i: 'check' });
    const bal = this.unit()?.balance ?? 0; if (this.lh() && bal > 0) L.push({ k: 'm', t: `${money(bal)} to pay`, s: 'Your balance, how to pay and your reference', b: 'Pay', tab: 'accounts', i: 'pound', hot: true });
    for (const e of this.cal().filter((x: any) => x.ends && x.date <= today() && x.ends >= today()).slice(0, 2)) L.push({ k: 'c' + e.id, t: e.title, s: `Until ${fmtDate(e.ends)}`, b: 'See', tab: 'calendar', i: 'cal' });
    for (const r of this.reports().filter(x => x.response && x.status !== 'Closed').slice(0, 2)) L.push({ k: 'r' + r.id, t: `Your report ${r.ref}: ${reportLabel(r.status)}`, s: r.response ?? r.subject, b: 'Track', tab: 'reports', i: 'progress' });
    const d = this.det(); if (d && !d.pending && (!d.confirmed || d.confirmed < new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10))) L.push({ k: 'd', t: 'Check your details are right', s: 'Phone, email, who lives with you, PEEP and an emergency contact', b: 'Check', tab: 'mydetails', i: 'co' });
    return L;
  });
  readonly acts = computed(() => [
    { tab: 'reports', i: 'jobs', t: 'Report a repair', s: 'Leaks, lights, lifts, doors and more, with photos', n: 0 },
    { tab: 'board', i: 'msg', t: 'Notice board', s: this.lh() ? 'Notices, polls and maintenance issues' : 'Notices and maintenance issues', n: this.unread().length + this.votes().length },
    ...(this.lh() ? [{ tab: 'accounts', i: 'pound', t: 'My account', s: 'Balance, statements, demands and how to pay', n: 0 }] : []),
    { tab: 'calendar', i: 'cal', t: 'Calendar', s: 'Works, visits and consultations', n: 0 },
    { tab: 'info', i: 'pin', t: 'Building information', s: 'Bins, parking, emergencies and useful numbers', n: 0 },
    { tab: 'mydetails', i: 'co', t: 'My details', s: 'Keep your contact details up to date', n: 0 },
    { tab: 'documents', i: 'quote', t: 'Documents', s: 'Letters, demands and building documents', n: 0 },
    { tab: 'works', i: 'progress', t: 'Works', s: `${this.works().length} at your building`, n: 0 }]);
}
