// Builds one file to paste into the Supabase SQL editor: every migration in order, the demo data and the demo sign ins.
// Usage: node scripts/build-install-sql.mjs   ->   supabase/install_v14.sql
import fs from 'node:fs';
const dir = 'supabase/migrations/';
const parts = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
let out = `-- JFM V14: install into the existing Supabase project (the one V13 uses).
-- Paste all of this into Supabase: SQL Editor, New query, Run. It runs as one step: if anything fails, nothing is changed.
-- V14 uses its own tables. It does not touch V13's records table or V13's storage (inspection-media, accounts-files).
-- Demo sign ins afterwards: kadri, dana, alex, naim, marc (password jfm2026). Change the password before any real data.
begin;
do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available: reminders run when the app is open'; end $$;
`;
for (const f of parts) out += `\n-- ===== ${f} =====\n` + fs.readFileSync(dir + f, 'utf8') + '\n';
out += `\n-- ===== seed.sql =====\n` + fs.readFileSync('supabase/seed.sql', 'utf8') + '\n';
out += fs.readFileSync('supabase/demo_users.sql', 'utf8') + '\ncommit;\n';
fs.writeFileSync('supabase/install_v14.sql', out);
console.log('supabase/install_v14.sql', (out.length / 1024).toFixed(0) + ' KB,', parts.length, 'migrations');
