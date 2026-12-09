import { inject, Injectable } from '@angular/core';
import { DataApi } from '../core/api';
import { Assign, isTop, Profile, Task } from '../core/models';
import { Session } from '../core/session';
import { fmtDate } from './format';
import { Ui } from './ui';

/** Sending work to colleagues: send, accept, decline, escalate to a manager, take back, hand back. Notifies everyone involved. */
@Injectable({ providedIn: 'root' })
export class Assigner {
  private api = inject(DataApi);
  private ui = inject(Ui);
  private session = inject(Session);
  private me() { return this.session.me()!; }
  private nm(people: Profile[], id?: string | null) { const p = people.find(x => x.id === id); return p ? `${p.short_name} (${p.title})` : 'someone'; }
  private async set(t: Task, a: Assign, done: string) { return this.ui.run(() => this.api.updateTask(t.id, { assign: a }), done); }

  async send(t: Task, to: string, note: string, people: Profile[]) {
    const p = people.find(x => x.id === to); if (!p) return;
    if (p.away) { const c = people.find(x => x.id === p.cover_id); return this.ui.say(`${p.short_name} is away.${c ? ' Their cover is ' + c.short_name + '.' : ''}`, true); }
    const wasEsc = t.assign?.status === 'Escalated';
    if (wasEsc && !note.trim()) return this.ui.say('Write a note so they know why it is coming to them.', true);
    if (!await this.ui.sure('Send this work?', [['Work', t.title], ['To', this.nm(people, to)], ['Note', note.trim() || 'None'], ['What happens', `${p.short_name} gets a pop up to accept or decline.`]], 'Yes, send')) return;
    const r = await this.set(t, { status: 'Sent', to, note: note.trim().slice(0, 140) }, `Sent to ${p.short_name}`); if (!r) return;
    await this.api.notify(to, `${this.session.label()} sent you ${t.title}${note.trim() ? ': ' + note.trim() : ''}`, t.id, wasEsc).catch(() => undefined);
    if (wasEsc && t.assign?.from && t.assign.from !== this.me().id) await this.api.notify(t.assign.from, `${this.session.label()} gave ${t.title} to ${p.short_name}`, t.id).catch(() => undefined);
    return r;
  }
  async accept(t: Task, newDue: string | null) {
    const a = t.assign!; if (newDue && t.due && newDue <= t.due) newDue = null;
    const r = await this.set(t, { ...a, status: 'Accepted', new_due: newDue, new_due_ok: null }, 'Accepted. It is now in your tasks.'); if (!r) return;
    if (a.from) await this.api.notify(a.from, `${this.session.label()} accepted ${t.title}${newDue ? ' and asks for a new date: ' + fmtDate(newDue) : ''}`, t.id).catch(() => undefined);
    return r;
  }
  async decline(t: Task, reason: string) {
    if (!reason.trim()) return this.ui.say('Say why you are declining.', true);
    const a = t.assign!, r = await this.set(t, { ...a, status: 'Declined', reason: reason.trim().slice(0, 140) }, 'Declined. The sender has been told.'); if (!r) return;
    if (a.from) await this.api.notify(a.from, `${this.session.label()} declined ${t.title}: ${reason.trim()}`, t.id, true).catch(() => undefined);
    return r;
  }
  async seen(t: Task) { const a = t.assign; if (a && !a.seen_at && a.to === this.me().id) await this.api.updateTask(t.id, { assign: { ...a, seen_at: new Date().toISOString() } }).catch(() => undefined); }
  async escalate(t: Task, people: Profile[]) {
    const tops = people.filter(p => (p.role === 'ceo' || p.role === 'senior') && p.id !== this.me().id && !p.away);
    if (!await this.ui.sure('Send to a manager?', [['Work', t.title], ['Declined because', t.assign?.reason ?? ''], ['What happens', `It is flagged Urgent for ${tops.map(p => p.short_name).join(' and ') || 'the managers'}, who choose who takes it.`]], 'Yes, send to manager')) return;
    const r = await this.set(t, { ...t.assign!, status: 'Escalated', to: null }, 'Sent to the managers as urgent'); if (!r) return;
    for (const p of tops) await this.api.notify(p.id, `Urgent: ${t.title} needs someone to take it. ${this.session.label()} says it is not their job${t.assign?.reason ? ' (' + t.assign.reason + ')' : ''}.`, t.id, true).catch(() => undefined);
    return r;
  }
  async takeBack(t: Task) { return this.set(t, { ...t.assign!, status: 'Taken back' }, 'Taken back. You are responsible again.'); }
  async handBack(t: Task, reason: string) {
    if (!reason.trim()) return this.ui.say('Say why you are handing it back.', true);
    const a = t.assign!, r = await this.set(t, { ...a, status: 'Handed back', reason: reason.trim().slice(0, 140) }, 'Handed back'); if (!r) return;
    if (a.from) await this.api.notify(a.from, `${this.session.label()} handed back ${t.title}: ${reason.trim()}`, t.id, true).catch(() => undefined);
    return r;
  }
  async agreeDate(t: Task, ok: boolean) {
    const a = t.assign!, r = await this.set(t, { ...a, new_due_ok: ok }, ok ? 'New date agreed' : 'Original date kept'); if (!r) return;
    if (a.to) await this.api.notify(a.to, `${this.session.label()} ${ok ? 'agreed the new date ' + fmtDate(a.new_due) : 'kept the original date ' + fmtDate(t.due)} for ${t.title}`, t.id).catch(() => undefined);
    return r;
  }
  /** Who can do what right now, from the signed in person's side. */
  role(t: Task) {
    const a = t.assign, me = this.me().id;
    return { toMe: a?.status === 'Sent' && a.to === me, mineAccepted: a?.status === 'Accepted' && a.to === me, iSent: a?.from === me, top: isTop(this.me()),
      declinedToMe: a?.status === 'Declined' && a.from === me, escalated: a?.status === 'Escalated', dateAsk: a?.status === 'Accepted' && !!a.new_due && a.new_due_ok == null && a.from === me };
  }
}
