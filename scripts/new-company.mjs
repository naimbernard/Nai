// V23: makes the one file that sets up a new company's empty database: every table, rule and function, the company, and its
// first people. No demo data. Usage:
//   node scripts/new-company.mjs --update supabase/JFM_V24_update.sql --name "Acme Block Management" --short ACME   (a later update, in that company's words)
//   node scripts/new-company.mjs --name "Acme Block Management" --short ACME --person "ceo|Ann Lee|ann@acme.co.uk|CEO" --person "admin|Naim Bernard|naim@example.com|Master Admin"
// First add each person in Supabase (Authentication, Users, Add user), then run the file in the SQL Editor.
import fs from 'node:fs';
const A = process.argv.slice(2), get = k => A.flatMap((x, i) => x === '--' + k ? [A[i + 1]] : []), name = get('name')[0], short = get('short')[0], out = get('out')[0] ?? `new_${(short ?? '').toLowerCase()}_setup.sql`;
const people = get('person').map(p => { const [role, full, email, title] = p.split('|').map(x => x.trim()); if (!['ceo', 'admin', 'senior', 'kcm', 'staff'].includes(role) || !full || !/^\S+@\S+\.\S+$/.test(email ?? '')) { console.error('Not a person: ' + p); process.exit(1); } return { role, name: full, email, title: title || (role === 'ceo' ? 'CEO' : 'Master Admin') }; });
const upd = get('update')[0];
if (!name || !short || (!upd && !people.some(p => p.role === 'ceo'))) { console.error('Needs --name, --short and at least one --person "ceo|Name|email|Title".'); process.exit(1); }
if (!/^[\w &.-]{2,20}$/.test(short)) { console.error('--short: 2 to 20 letters, no apostrophes.'); process.exit(1); }
/** The migrations were written with the first company's name in their messages. Each company gets them in its own. */
const own = t => t.replace(/update public\.organisations set settings = jsonb_build_object\('short', 'JFM'[\s\S]*?settings = '\{\}'::jsonb;/g, '').replace(/JFM Block Management Ltd|JFM Block Management|JFM Management/g, name.replace(/'/g, '\u2019')).replace(/\bJFM\b/g, short);
const s = x => `'${x.replace(/'/g, "''")}'`, dir = 'supabase/migrations/';
if (upd) { const f = get('out')[0] ?? upd.replace(/JFM_/, short.replace(/\W/g, '') + '_'); fs.writeFileSync(f, own(fs.readFileSync(upd, 'utf8'))); console.log(f); process.exit(0); }
let sql = `-- ${name}: set up of a new, empty database. Run once in Supabase: SQL Editor, New query, paste, Run.\n-- One step: if anything fails, nothing is changed. Add the people below in Authentication, Users first.\n${people.map(p => `--   ${p.name}, ${p.email}`).join('\n')}\nbegin;\ndo $$ begin if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'organisations') then raise exception 'This database is already set up. Use an update file instead.'; end if; end $$;\ndo $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available: reminders run when the app is open'; end $$;\n`;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) sql += `\n-- ===== ${f} =====\n` + own(fs.readFileSync(dir + f, 'utf8')) + '\n';
sql += `\nselect public.company_first(${s(name)}, ${s(short)}, ${s(JSON.stringify(people))}::jsonb);\ncommit;\n`;
fs.writeFileSync(out, sql); console.log(out, (sql.length / 1024).toFixed(0) + ' KB,', people.length, 'people');
