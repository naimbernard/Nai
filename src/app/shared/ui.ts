import { coWords } from './company';
import { inject, Injectable } from '@angular/core';
import { AlertController, ToastController } from '@ionic/angular';
import { buzz, confirmFx } from './feel';

/** "Check your work" confirmations and short messages, the same everywhere. */
@Injectable({ providedIn: 'root' })
export class Ui {
  private alert = inject(AlertController);
  private toastCtrl = inject(ToastController);
  async sure(header: string, lines: [string, string][], ok = 'Yes, go ahead'): Promise<boolean> {
    const message = lines.map(([k, v]) => `${k}: ${v}`).join('\n');
    const a = await this.alert.create({ header, subHeader: 'Check your work', message, cssClass: 'sure', buttons: [{ text: 'Go back', role: 'cancel' }, { text: ok, role: 'confirm' }] });
    await a.present(); return (await a.onDidDismiss()).role === 'confirm';
  }
  /** Asks for one value, such as a reason or a date. Returns null if they go back. */
  async ask(header: string, message: string, input: { type?: 'text' | 'date'; placeholder?: string; value?: string; max?: string }, ok = 'Confirm'): Promise<string | null> {
    const a = await this.alert.create({ header, message, inputs: [{ name: 'v', type: input.type ?? 'text', placeholder: input.placeholder, value: input.value, max: input.max }], buttons: [{ text: 'Go back', role: 'cancel' }, { text: ok, role: 'confirm' }] });
    await a.present(); const r = await a.onDidDismiss(); return r.role === 'confirm' ? String(r.data?.values?.v ?? '').trim() : null;
  }
  /** Asks the person to pick one of a few options. Returns the chosen value, or null if they go back. */
  async choose(header: string, message: string, options: { text: string; value: string }[]): Promise<string | null> {
    const a = await this.alert.create({ header, message, buttons: [...options.map(o => ({ text: o.text, role: 'pick', handler: () => { (a as any)._v = o.value; } })), { text: 'Go back', role: 'cancel' }] });
    await a.present(); const r = await a.onDidDismiss(); return r.role === 'pick' ? (a as any)._v ?? null : null;
  }
  async say(message: string, bad = false) { message = coWords(message); (await this.toastCtrl.create({ message, duration: bad ? 3500 : 2200, color: bad ? 'danger' : undefined, position: 'bottom' })).present(); }
  /** A saved change with an Undo button for 6 seconds. */
  async undo(message: string, back: () => Promise<unknown>, undone = 'Undone') {
    const t = await this.toastCtrl.create({ message, duration: 6000, position: 'bottom', cssClass: 'undo', buttons: [{ text: 'Undo', role: 'undo' }] });
    await t.present(); if ((await t.onDidDismiss()).role === 'undo') await this.run(back, undone);
  }
  /** Which V13 pop a confirmed action gets, from its message. */
  static fxKind(m: string): 'email' | 'created' | 'done' | null {
    if (/\b(emailed|sent|sending|issued|posted)\b/i.test(m)) return 'email';
    if (/\b(created|added|raised|opened)\b/i.test(m)) return 'created';
    if (/\b(done|approved|accepted|restored|updated|reassigned|recorded|completed|closed|matched|checked)\b/i.test(m)) return 'done';
    return null;
  }
  /** A short label for the pop: the first few words of the message. */
  static fxLabel(m: string) { const s = m.split(/[.,:]/)[0].trim(); return s.length > 34 ? s.slice(0, 32).replace(/\s+\S*$/, '') + '…' : s; }
  /** V13 confirmation pop with sound and vibration. */
  fx(type: 'email' | 'created' | 'done', label?: string) { confirmFx(type, label); }
  /** Runs an action and shows any error from the database in plain words. */
  async run<T>(fn: () => Promise<T>, done?: string): Promise<T | undefined> {
    try {
      const r = await fn();
      if (done) { this.say(done); const k = Ui.fxKind(done); if (k) confirmFx(k, Ui.fxLabel(done)); else buzz(); }
      return r;
    } catch (e: any) { this.say(e?.message || 'Something went wrong.', true); return undefined; }
  }
}
