// Splits the whole setup into small parts (about 12,000 characters) that copy and paste reliably on a phone.
// It splits only between complete SQL statements (it understands quotes, comments and $$ function bodies).
// Each part runs as one step and ends by showing "Part N of M done", so you can see it ran to the end.
import fs from 'node:fs';
const LIMIT = 12000;
const dir = 'supabase/migrations/';
const sources = [['setup', `do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available'; end $$;`]];
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) sources.push([f, fs.readFileSync(dir + f, 'utf8')]);
sources.push(['seed.sql', fs.readFileSync('supabase/seed.sql', 'utf8')], ['demo sign ins', fs.readFileSync('supabase/demo_users.sql', 'utf8')]);

function statements(sql) {
  const out = []; let cur = '', i = 0;
  while (i < sql.length) {
    const c = sql[i], two = sql.slice(i, i + 2);
    if (two === '--') { const e = sql.indexOf('\n', i); const end = e < 0 ? sql.length : e + 1; cur += sql.slice(i, end); i = end; continue; }
    if (two === '/*') { const e = sql.indexOf('*/', i + 2); cur += sql.slice(i, e + 2); i = e + 2; continue; }
    if (c === "'") { let j = i + 1; while (j < sql.length) { if (sql[j] === "'" && sql[j + 1] === "'") { j += 2; continue; } if (sql[j] === "'") break; j++; } cur += sql.slice(i, j + 1); i = j + 1; continue; }
    if (c === '"') { const j = sql.indexOf('"', i + 1); cur += sql.slice(i, j + 1); i = j + 1; continue; }
    if (c === '$') { const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i)); if (m) { const tag = m[0], e = sql.indexOf(tag, i + tag.length); cur += sql.slice(i, e + tag.length); i = e + tag.length; continue; } }
    if (c === ';') { cur += ';'; if (cur.trim()) out.push(cur.trim()); cur = ''; i++; continue; }
    cur += c; i++;
  }
  if (cur.replace(/--[^\n]*\n?/g, '').trim()) out.push(cur.trim());
  return out;
}
const all = sources.flatMap(([name, sql]) => statements(sql).map((s, k) => (k === 0 ? `-- ===== ${name} =====\n` : '') + s));
const parts = []; let cur = [], n = 0;
for (const s of all) { if (cur.length && n + s.length > LIMIT) { parts.push(cur); cur = []; n = 0; } cur.push(s); n += s.length + 2; }
if (cur.length) parts.push(cur);
const out = 'supabase/install_parts';
fs.mkdirSync(out, { recursive: true }); for (const f of fs.readdirSync(out)) fs.unlinkSync(`${out}/${f}`);
const M = parts.length;
parts.forEach((p, i) => {
  const N = String(i + 1).padStart(2, '0');
  const body = `-- JFM V14 setup, part ${i + 1} of ${M}. Run the parts in order. This part runs as one step: if it fails, nothing in it is changed.\n-- When it works, the result shows: Part ${i + 1} of ${M} done\nbegin;\n\n${p.join('\n\n')}\n\ncommit;\nselect 'Part ${i + 1} of ${M} done' as result;\n-- END OF PART ${i + 1} OF ${M}\n`;
  fs.writeFileSync(`${out}/jfm_v14_part_${N}_of_${M}.sql`, body);
});
console.log(M, 'parts, largest', Math.max(...fs.readdirSync(out).map(f => fs.statSync(`${out}/${f}`).size)), 'characters');
