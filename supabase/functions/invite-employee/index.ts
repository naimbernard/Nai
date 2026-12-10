// Supabase Edge Function: invite-employee
// Called by the app when the CEO or a senior manager adds an employee. Creates the sign in, emails the invitation,
// and writes their profile in the same company. The service role key stays on the server, never in the app.
// Deploy: supabase functions deploy invite-employee
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info' };

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const asCaller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: who } = await asCaller.auth.getUser();
  const { data: me } = who.user ? await asCaller.from('profiles').select('id, org_id, role, sees_all').eq('id', who.user.id).single() : { data: null };
  if (!me || !(['admin', 'ceo', 'senior'].includes(me.role) || me.sees_all)) return json({ message: 'Only the CEO or a senior manager can add employees.' }, 403);
  const b = await req.json();
  if (!b.email || !b.full_name || !b.short_name) return json({ message: 'Name and email are needed.' }, 400);
  if (b.role === 'admin' && me.role !== 'admin') return json({ message: 'Only a master admin can add a master admin.' }, 403);
  if (['leaseholder', 'tenant'].includes(b.role)) return json({ message: 'Residents are added from their flat, not here.' }, 400);
  // V14.3: a contractor's sign in is tied to their company and only opens their own contractor account
  if (b.role === 'contractor' && !b.contractor_id) return json({ message: 'Choose the contractor company.' }, 400);
  const admin = createClient(url, service);
  const inv = await admin.auth.admin.inviteUserByEmail(b.email, { data: { full_name: b.full_name } });
  if (inv.error) return json({ message: inv.error.message }, 400);
  const row = { id: inv.data.user.id, org_id: me.org_id, full_name: b.full_name, short_name: b.short_name, role: b.role ?? 'staff', title: b.title, sees_all: b.role === 'contractor' ? false : !!b.sees_all, email: b.email, active: true, contractor_id: b.role === 'contractor' ? b.contractor_id : null };
  const { data, error } = await admin.from('profiles').upsert(row).select().single();
  if (error) return json({ message: error.message }, 400);
  await admin.from('activity').insert({ org_id: me.org_id, table_name: 'profiles', row_id: row.id, action: 'insert', actor_id: me.id, after: row });
  return json(data, 200);
});
const json = (x: unknown, status: number) => new Response(JSON.stringify(x), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
