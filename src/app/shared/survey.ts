/** Picks the issues out of a survey or report (fire risk assessment, building survey, contractor report) without AI. */
const DEFECT = /\b(crack\w*|damp\w*|leak\w*|defect\w*|damage\w*|broken|missing|corro\w*|rot\w*|loose|worn|deteriorat\w*|fail\w*|blocked|stain\w*|mou?ld\w*|hazard\w*|trip|not working|inoperative|non.?complian\w*|remedial|recommend\w*|requires?|should be|must be|replace\w*|repair\w*|install\w*|upgrade\w*|urgent\w*|immediate\w*)\b/i;
const SAFETY = /\b(fire|alarm|smoke|gas|sparking|sparks|exposed wir\w*|electric shock|carbon monoxide|escape|emergency light\w*)\b/i;
export interface DraftTask { on: boolean; title: string; category: string; priority: 'Low' | 'Medium' | 'High' | 'Critical'; note: string; dest?: string; }

export function surveyItems(text: string): string[] {
  const segs: string[] = [];
  text.replace(/\r/g, '').split(/\n+/).map(l => l.replace(/^\s*([-*•·]|\d+(\.\d+)*[.)]?)\s+/, '').trim()).filter(Boolean)
    .forEach(l => l.split(/(?<=[.!?])\s+(?=[A-Z])/).forEach((s, k) => { s = s.trim(); if (k && segs.length && s.split(/\s+/).length <= 5) segs[segs.length - 1] += ' ' + s; else segs.push(s); }));
  const seen = new Set<string>();
  return segs.filter(s => s.length > 18 && s.length < 400 && DEFECT.test(s) && !/^(page|date|client|prepared|report|contents|introduction)\b/i.test(s))
    .filter(s => { const k = s.toLowerCase().slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 20);
}
export function titleOf(t: string) {
  let s = t.split(/(?<=[.!?])\s+/)[0].replace(/[.!?]+$/, '').trim().replace(/^(the|a|an|our)\s+/i, '');
  s = s.charAt(0).toUpperCase() + s.slice(1); return s.length > 80 ? s.slice(0, 80).replace(/\s+\S*$/, '') + '…' : s;
}
export function draftFromReport(text: string, kind: string, name: string): DraftTask[] {
  const items = surveyItems(text);
  if (!items.length) return [{ on: true, title: kind + ' actions', category: 'Compliance', priority: 'Medium', note: 'Review ' + name + '.' }];
  return items.map(it => ({
    on: true, title: titleOf(it),
    category: SAFETY.test(it) || kind === 'Fire risk assessment' ? 'Safety' : /asbestos|assessment|certificate/i.test(it) ? 'Compliance' : /clean|bin|litter|graffiti/i.test(it) ? 'Cleaning' : 'Maintenance',
    priority: /\b(immediate\w*|urgent\w*|high)\b/i.test(it) ? 'High' : /\b(low|advisory|consider)\b/i.test(it) ? 'Low' : SAFETY.test(it) ? 'High' : 'Medium',
    note: `${it}\n\nFrom ${kind}: ${name}.`,
  }));
}
/** Reads the text out of a PDF in the browser. Scanned PDFs have no text, so the person pastes the findings instead. */
export async function pdfText(file: File): Promise<string> {
  const pdfjs: any = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.mjs';
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise; let out = '';
  for (let p = 1; p <= Math.min(pdf.numPages, 60); p++) {
    const c = await (await pdf.getPage(p)).getTextContent(); let last: number | null = null;
    c.items.forEach((it: any) => { const y = it.transform[5]; out += (last !== null && Math.abs(y - last) > 2 ? '\n' : ' ') + it.str; last = y; }); out += '\n';
  }
  return out;
}
