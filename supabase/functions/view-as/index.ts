// Supabase Edge Function: view-as
// Lets a master admin (Marc, Naim) see the platform exactly as another account sees it, with that account's own access rules.
// Returns a one time sign in token for the chosen account; the app keeps the admin's own session to switch back.
// Every switch is written to the activity log. The service role key stays on the server.
// Deploy: supabase functions deploy view-as
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info' };

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const asCaller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: who } = await asCaller.auth.getUser();
  if (!who.user) return json({ message: 'Sign in first.' }, 401);
  const admin = createClient(url, service);
  const { data: me } = await admin.from('profiles').select('id, org_id, role, short_name').eq('id', who.user.id).single();
  if (!me || me.role !== 'admin') return json({ message: 'Only a master admin can view as another account.' }, 403);
  const { target } = await req.json();
  const { data: t } = await admin.from('profiles').select('id, org_id, role, short_name, active').eq('id', target).single();
  if (!t || t.org_id !== me.org_id) return json({ message: 'That account is not in your company.' }, 404);
  if (t.role === 'admin') return json({ message: 'You cannot view as another master admin.' }, 403);
  if (t.active === false) return json({ message: 'That account is switched off.' }, 400);
  const u = await admin.auth.admin.getUserById(t.id);
  if (u.error || !u.data.user?.email) return json({ message: 'That account has no sign in yet.' }, 400);
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email: u.data.user.email });
  if (link.error) return json({ message: link.error.message }, 400);
  await admin.from('activity').insert({ org_id: me.org_id, table_name: 'profiles', row_id: t.id, action: 'update', actor_id: me.id, after: { view_as: t.short_name, by: me.short_name } });
  return json({ token_hash: link.data.properties.hashed_token }, 200);
});
const json = (x: unknown, status: number) => new Response(JSON.stringify(x), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
