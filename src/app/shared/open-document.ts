import { DataApi } from '../core/api';
import { Doc } from '../core/models';
import { Ui } from './ui';

/** V23.12: opens a document's file in a new tab. The tab is opened first, because phones block one opened after a wait. */
export async function openDocument(api: DataApi, ui: Ui, d: Doc) {
  const w = window.open('', '_blank'), url = await api.documentUrl(d).catch(() => null);
  if (!url) { w?.close(); return ui.say('That file could not be opened.', true); }
  if (w) w.location.href = url; else location.href = url;
}
/** What can be kept: PDFs, photos, Word, Excel and text. */
export const DOC_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,image/*,application/pdf';
export const fileSize = (n?: number | null) => !n ? '' : n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
