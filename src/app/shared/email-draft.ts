import { DraftTask } from './survey';

/**
 * Splits an email into separate works without AI, using V13's rules: one per problem or request,
 * the quoted reply and signature cut off, the flat and building picked out, and anything that needs
 * no work (thanks, "now fixed") listed separately.
 */
const RX = {
  sign: /^((kind|best|warm|many)\s+)?(regards|wishes|thanks|thank you)[,!.]*$|^(cheers|thanks|regards|sincerely|yours (sincerely|faithfully|truly))[,!.]*$/i,
  greet: /^(hi|hello|hey|dear|good (morning|afternoon|evening))\b[^.!?]{0,40}[,!.]?$/i,
  quote: /^(from:|sent:|-{2,}\s*original message|on .+ wrote:)/i,
  thanks: /\b(thank you|thanks|thank|appreciate\w*|grateful|well done|great job)\b/i,
  fine: /\b(working fine|all good|now fixed|been fixed|sorted now|resolved|no longer a problem)\b/i,
  prob: /\b(broken|not working|n[o']t work(ing)?|does ?n[o']t work|stopped working|out|leak\w*|drip\w*|flood\w*|damp|mou?ld\w*|crack\w*|smashed|stuck|blocked|overflow\w*|no (hot )?water|no heating|fault\w*|damaged|missing|loose|(does ?n[o']t|won'?t|will not|not) lock\w*|noise|noisy|smell\w*|pests?|rats?|mice|foxes|graffiti|fly.?tipp\w*|rubbish|litter|dark|unsafe|dangerous|hazard\w*|dumped|abandoned|left (by|in|outside|next to) the)\b/i,
  ask: /\b(please|could you|can you|would you|need\w* (fixing|sorting|repair\w*|replac\w*|look\w* at)|send (me|us)|copy of)\b/i,
  safety: /\b(fire|alarm|smoke|gas|sparking|sparks|exposed wir\w*|electric shock|carbon monoxide)\b/i,
  water: /\b(water|leak\w*|drip\w*|flood\w*)\b/i,
  elec: /\b(electric\w*|light fitting|socket\w*|wiring|fuse\w*|lift)\b/i,
  urgent: /\b(urgent\w*|asap|as soon as possible|getting worse|worse|emergency|security|break.?in|intruders?|trip hazard|hazard\w*|unsafe|dangerous|(does ?n[o']t|won'?t|will not|not) lock\w*|no heating|no hot water|(before|by) (monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|the weekend))\b/i,
  info: /\b(send (me|us)|copy of|information|query|question|explain|let me know)\b/i,
};
const cat = (t: string) => RX.safety.test(t) ? 'Safety' : /\b(service charge|invoice|payment|budget|arrears|refund|statement|ground rent)\b/i.test(t) ? 'Finance' : /\b(bins?|rubbish|litter|clean\w*|graffiti|fly.?tip\w*)\b/i.test(t) ? 'Cleaning' : /\b(certificate|inspection|asbestos|risk assessment|eicr)\b/i.test(t) ? 'Compliance' : 'Maintenance';
const pri = (t: string): DraftTask['priority'] => RX.safety.test(t) || (RX.water.test(t) && RX.elec.test(t)) ? 'Critical' : RX.urgent.test(t) || RX.water.test(t) ? 'High' : RX.info.test(t) && !RX.prob.test(t) ? 'Low' : 'Medium';
function title(t: string, flat: string) {
  let s = t.split(/(?<=[.!?])\s+/)[0].replace(/[.!?]+$/, '').trim();
  s = s.replace(/^(also|and|plus|finally|lastly|firstly|secondly|thirdly|another thing( is)?)[,:]?\s+/i, '').replace(/^(could|can|would) you (also |please )*/i, '').replace(/^please (also )?/i, '').replace(/^(the|a|an|our|my)\s+/i, '');
  if (/^send (me|us) /i.test(s)) s = 'Send ' + s.replace(/^send (me|us) /i, '') + (flat ? ' to Flat ' + flat : '');
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return s.length > 80 ? s.slice(0, 80).replace(/\s+\S*$/, '') + '…' : s;
}
export function emailDraft(subject: string, body: string, ctx: { from?: string; buildings?: { id: string; name: string }[] } = {}): { tasks: DraftTask[]; notTasks: string[] } {
  const all = String(body || ''), tasks: DraftTask[] = [], notTasks: string[] = [];
  let lines = all.replace(/\r/g, '').split('\n');
  const qi = lines.findIndex(l => RX.quote.test(l.trim())); if (qi > 0) lines = lines.slice(0, qi);
  const si = lines.findIndex(l => RX.sign.test(l.trim())); if (si >= 0) lines = lines.slice(0, si);
  const segs: string[] = [];
  lines.map(l => l.replace(/^\s*([-*•·]|\d+[.)])\s+/, '').trim()).filter(Boolean).forEach(l => {
    if (RX.greet.test(l)) return;
    const sents = l.split(/(?<=[.!?])\s+(?=[A-Z])/);
    if (sents.length <= 2) { segs.push(l); return; }
    let cur = ''; sents.forEach(x => { if (cur && /^(it|this|that|they|these|those|which|and|but|so)\b/i.test(x)) cur += ' ' + x; else { if (cur) segs.push(cur); cur = x; } }); if (cur) segs.push(cur);
  });
  const fm = all.match(/\bflat\s+(\d+[a-z]?)\b/i), flat = fm ? fm[1] : '';
  const hay = (all + ' ' + subject).toLowerCase(), b = ctx.buildings?.find(x => hay.includes(x.name.toLowerCase()));
  const who = (ctx.from || 'the sender') + (flat ? ', Flat ' + flat : '');
  const short = (s: string) => s.length > 90 ? s.slice(0, 90).replace(/\s+\S*$/, '') + '…' : s;
  segs.forEach(s => {
    const p = RX.prob.test(s), a = RX.ask.test(s);
    if ((RX.thanks.test(s) && !p && !/\b(please|could you|can you)\b/i.test(s)) || (RX.fine.test(s) && !a)) { notTasks.push(short(s)); return; }
    if ((!p && !a) || /:\s*$/.test(s)) return;
    tasks.push({ on: true, title: title(s, flat), category: cat(s), priority: pri(s), note: s + '\n\nReported by ' + who + '.', ...(b ? { dest: b.id } : {}) });
  });
  if (!tasks.length) tasks.push({ on: true, title: (subject || 'New task from email').slice(0, 120), category: cat(hay), priority: 'Medium', note: 'From ' + who + ': ' + all.slice(0, 300), ...(b ? { dest: b.id } : {}) });
  return { tasks: tasks.slice(0, 10), notTasks: notTasks.slice(0, 5) };
}
