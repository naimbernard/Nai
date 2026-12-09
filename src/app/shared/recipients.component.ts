import { Component, computed, input, model, signal } from '@angular/core';
import { Building, Rcpt, Unit } from '../core/models';

export interface Pick { key: string; label: string; people: Rcpt[]; group: boolean; }

/** The To box: type owners, tenants or residents to add a whole list, or a name, flat or email address for one person. */
@Component({
  selector: 'app-recipients',
  template: `
  <div class="to">
    <span class="lbl">To</span>
    @for (p of picked(); track p.key) {
      <span class="rchip" [class.grp]="p.group"><button class="open" (click)="toggle(p.key)">{{ p.label }}</button><button class="x" (click)="remove(p.key)" [attr.aria-label]="'Remove ' + p.label">×</button></span>
    }
    <input [value]="q()" (input)="q.set($any($event.target).value)" (keydown.enter)="enter($event)" placeholder="Type owners, tenants, a name, a flat or an email" aria-label="To" />
  </div>
  @if (open(); as o) {
    <div class="who">@for (r of o.people; track $index) { <span class="person">{{ r.name }}@if (r.unit) { , Flat {{ r.unit }} } <small>{{ r.email || 'no email' }}</small><button (click)="drop(o.key, $index)" [attr.aria-label]="'Remove ' + r.name">×</button></span> }</div>
  }
  @if (sugg().length) {
    <div class="sugg">@for (s of sugg(); track s.key) { <button (click)="add(s)">{{ s.label }}</button> }</div>
  }
  @if (total()) { <p class="small muted">{{ total() }} {{ total() === 1 ? 'person' : 'people' }}@if (tenants()) { , including {{ tenants() }} tenant{{ tenants() === 1 ? '' : 's' }}: no money in this email }</p> }`,
  styles: [`.to { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; border: 1px solid var(--ion-color-light-shade); border-radius: 10px; padding: 6px 8px; }
    .to input { flex: 1; min-width: 180px; border: 0; outline: 0; font: inherit; background: none; color: var(--ion-text-color); } .lbl { color: var(--ion-color-medium); font-size: 13px; }
    .rchip { display: inline-flex; align-items: center; background: var(--ion-color-light); border-radius: 999px; font-size: 13px; } .rchip.grp { background: var(--accent-soft); }
    .rchip button { border: 0; background: none; font: inherit; cursor: pointer; color: var(--ion-text-color); } .rchip .open { padding: 3px 4px 3px 10px; } .rchip .x { padding: 3px 8px 3px 2px; color: var(--ion-color-medium); }
    .sugg { display: flex; flex-direction: column; border: 1px solid var(--ion-color-light-shade); border-radius: 10px; margin-top: 4px; max-height: 220px; overflow: auto; }
    .sugg button { text-align: left; border: 0; background: none; padding: 8px 12px; font: inherit; cursor: pointer; color: var(--ion-text-color); } .sugg button:hover { background: var(--ion-color-light); }
    .who { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; } .person { background: var(--ion-color-light); border-radius: 8px; padding: 3px 8px; font-size: 12px; } .person small { color: var(--ion-color-medium); } .person button { border: 0; background: none; cursor: pointer; }`],
})
export class RecipientsComponent {
  readonly buildings = input<{ b: Building; units: Unit[] }[]>([]);
  readonly picked = model<Pick[]>([]);
  readonly q = signal(''); readonly openKey = signal<string | null>(null);
  readonly open = computed(() => this.picked().find(p => p.key === this.openKey() && p.group) ?? null);
  readonly all = computed(() => this.picked().flatMap(p => p.people));
  readonly total = computed(() => new Set(this.all().map(r => (r.email || r.name + r.unit).toLowerCase())).size);
  readonly tenants = computed(() => this.all().filter(r => r.kind === 'tenant').length);
  private lists(): Pick[] {
    return this.buildings().flatMap(({ b, units }) => {
      const owners: Rcpt[] = units.filter(u => u.leaseholder).map(u => ({ name: u.leaseholder!, email: u.details?.lh_email ?? null, kind: 'leaseholder', unit: u.unit }));
      const tenants: Rcpt[] = units.filter(u => u.tenant).map(u => ({ name: u.tenant!, email: u.details?.t_email ?? null, kind: 'tenant', unit: u.unit }));
      return [{ key: 'o:' + b.id, label: `All owners, ${b.name} · ${owners.length} people`, people: owners, group: true }, { key: 't:' + b.id, label: `All tenants, ${b.name} · ${tenants.length} people`, people: tenants, group: true },
        { key: 'r:' + b.id, label: `All residents, ${b.name} · ${owners.length + tenants.length} people`, people: [...owners, ...tenants], group: true }];
    });
  }
  readonly sugg = computed<Pick[]>(() => {
    const q = this.q().trim().toLowerCase(); if (q.length < 2) return [];
    const have = new Set(this.picked().map(p => p.key)), out: Pick[] = [];
    const L = this.lists();
    if (/^(own|lease)/.test(q)) out.push(...L.filter(p => p.key.startsWith('o:')));
    else if (/^ten/.test(q)) out.push(...L.filter(p => p.key.startsWith('t:')));
    else if (/^(res|all|every)/.test(q)) out.push(...L.filter(p => p.key.startsWith('r:')));
    this.buildings().forEach(({ b, units }) => units.forEach(u => {
      const flat = q.replace(/^flat\s*/, '');
      if (u.leaseholder && (u.leaseholder.toLowerCase().startsWith(q) || u.unit === flat)) out.push({ key: `l:${u.id}`, label: `${u.leaseholder}, Flat ${u.unit}, ${b.name} (owner)`, people: [{ name: u.leaseholder, email: u.details?.lh_email ?? null, kind: 'leaseholder', unit: u.unit }], group: false });
      if (u.tenant && (u.tenant.toLowerCase().startsWith(q) || u.unit === flat)) out.push({ key: `n:${u.id}`, label: `${u.tenant}, Flat ${u.unit}, ${b.name} (tenant)`, people: [{ name: u.tenant, email: u.details?.t_email ?? null, kind: 'tenant', unit: u.unit }], group: false });
    }));
    if (/^\S+@\S+\.\S+$/.test(q)) out.unshift({ key: 'e:' + q, label: q, people: [{ name: q, email: q, kind: 'other' }], group: false });
    return out.filter(p => !have.has(p.key)).slice(0, 12);
  });
  add(p: Pick) {
    const seen = new Set(this.all().map(r => (r.email || r.name + r.unit).toLowerCase()));
    const people = p.people.filter(r => !seen.has((r.email || r.name + r.unit).toLowerCase()));
    if (!people.length) { this.q.set(''); return; }
    this.picked.set([...this.picked(), { ...p, people }]); this.q.set('');
  }
  enter(e: Event) { e.preventDefault(); const s = this.sugg()[0]; if (s) this.add(s); }
  remove(key: string) { this.picked.set(this.picked().filter(p => p.key !== key)); }
  toggle(key: string) { this.openKey.set(this.openKey() === key ? null : key); }
  drop(key: string, i: number) { this.picked.set(this.picked().map(p => p.key === key ? { ...p, people: p.people.filter((_, k) => k !== i), label: p.label.replace(/· \d+ people/, `· ${p.people.length - 1} people`) } : p).filter(p => p.people.length)); }
}
