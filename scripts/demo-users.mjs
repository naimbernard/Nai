// Creates the demo sign ins and their profiles in a Supabase project.
// Run once after the migrations and seed:  SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/demo-users.mjs
// The service role key is secret: run this on your own computer, never put it in the app.
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.'); process.exit(1); }
const sb = createClient(url, key, { auth: { persistSession: false } });
const ORG = '00000000-0000-0000-0000-00000000a001', SAFFRON = '00000000-0000-0000-0000-0000000b0000';
const PASSWORD = process.env.DEMO_PASSWORD || 'jfm2026';

const people = [
  { email: 'dana@jfm.example', full_name: 'Dana Whitfield', short_name: 'Dana', role: 'ceo', title: 'CEO' },
  { email: 'alex@jfm.example', full_name: 'Alex Morgan', short_name: 'Alex', role: 'senior', title: 'Senior Manager' },
  { email: 'kadri@jfm.example', full_name: 'Kadri Tamm', short_name: 'Kadri', role: 'kcm', title: 'Key Client Manager', lead: true },
  { email: 'naim@jfm.example', full_name: 'Naim', short_name: 'Naim', role: 'admin', title: 'Master Admin' },
  { email: 'marc@jfm.example', full_name: 'Marc', short_name: 'Marc', role: 'admin', title: 'Master Admin' },
  { email: 'flat42.patel@jfm.example', full_name: 'Priya Patel', short_name: 'Priya', role: 'leaseholder', title: 'Leaseholder', flat: '42' },
  { email: 'flat18.reed@jfm.example', full_name: 'Sam Reed', short_name: 'Sam', role: 'tenant', title: 'Tenant', flat: '18' },
];

for (const p of people) {
  let { data: list } = await sb.auth.admin.listUsers({ perPage: 1000 });
  let user = list.users.find(u => u.email === p.email);
  if (!user) {
    const { data, error } = await sb.auth.admin.createUser({ email: p.email, password: PASSWORD, email_confirm: true });
    if (error) { console.error(p.email, error.message); continue; }
    user = data.user;
  }
  let unit_id = null, building_id = null;
  if (p.flat) {
    const { data: u } = await sb.from('units').select('id').eq('building_id', SAFFRON).eq('unit', p.flat).single();
    unit_id = u?.id ?? null; building_id = SAFFRON;
  }
  const { error } = await sb.from('profiles').upsert({ id: user.id, org_id: ORG, full_name: p.full_name, short_name: p.short_name, role: p.role, title: p.title, unit_id, building_id });
  if (error) console.error(p.email, error.message);
  if (p.lead) await sb.from('buildings').update({ lead_id: user.id }).eq('org_id', ORG).in('name', ['Saffron Square', 'Spline Place', 'Beta Road']);
  console.log('ready:', p.email);
}
console.log(`Done. Password for every demo sign in: ${PASSWORD}`);
