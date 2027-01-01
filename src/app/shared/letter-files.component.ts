import { Component, inject, input } from '@angular/core';
import { DataApi } from '../core/api';
import { NoticeFile } from '../core/models';
import { Ui } from './ui';

/** V23.7: the attachments that went with a letter or email. Tap one to open it. */
@Component({
  selector: 'app-letter-files',
  template: `@for (f of files() ?? []; track f.path) { <button type="button" (click)="$event.stopPropagation(); open(f)">📎 {{ f.name }}</button> }`,
  styles: [`:host { display: flex; flex-wrap: wrap; gap: 6px; } :host:empty { display: none; } button { border: 1px solid var(--line); background: var(--accent-soft); color: var(--ink); border-radius: 8px; padding: 7px 11px; margin-top: 6px; font: 600 13px var(--body); cursor: pointer; max-width: 100%; overflow-wrap: anywhere; text-align: left; }`],
})
export class LetterFilesComponent {
  private api = inject(DataApi); private ui = inject(Ui);
  readonly files = input<NoticeFile[] | null | undefined>([]);
  async open(f: NoticeFile) {
    const url = await this.api.letterFile(f.path).catch(() => null); if (!url) return this.ui.say('That file could not be opened.', true);
    const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; if (url.startsWith('data:')) a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  }
}
