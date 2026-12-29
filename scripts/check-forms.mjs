// Checks the wording in src/app/shared/official-forms.ts against the text read from SI 2026/1190 (scripts/si-2026-1190-forms.txt).
import { build } from 'esbuild'; import fs from 'node:fs';
await build({ entryPoints: ['src/app/shared/official-forms.ts'], outfile: '/tmp/of.mjs', format: 'esm', bundle: true, logLevel: 'error' });
const M = await import('/tmp/of.mjs?' + Date.now()), n = t => t.toLowerCase().replace(/[^a-z0-9]/g, ''), O = n(fs.readFileSync('scripts/si-2026-1190-forms.txt', 'utf8'));
let checked = 0, bad = 0; const seen = new Set();
const see = (s, where) => { if (typeof s !== 'string' || seen.has(s)) return; seen.add(s); checked++; if (!O.includes(n(s))) { bad++; const w = s.split(/\s+/), miss = []; for (let i = 0; i <= Math.max(0, w.length - 5); i++) if (!O.includes(n(w.slice(i, i + 5).join(' ')))) miss.push(w.slice(i, i + 5).join(' ')); console.log(`${where}: ${s.slice(0, 80)}\n    ${miss.slice(0, 3).join(' | ')}`); } };
for (const f of ['FUTURE', 'REVISED', 'DEMAND', 'DEMAND_BUDGET', 'DEMAND_DOCS', 'ANNUAL', 'ACCOUNTANT', 'ADMIN']) for (const b of M[f]) { see(b.lead, f); if (b.x) see(b.x, f); for (const r of b.rows ?? []) { see(r.l, f); see(r.also, f); (r.opts ?? []).forEach(o => see(o, f)); } for (const c of b.cols ?? []) see(c.h, f); for (const p of b.preset ?? []) Object.values(p).forEach(x => see(x, f)); }
for (const [k, v] of Object.entries(M.ACC)) see(v, 'ACC.' + k); for (const c of M.CATS) { see(c.budget, 'CATS'); see(c.account, 'CATS'); }
console.log(`${checked} pieces of wording checked, ${bad} to look at by eye`);
