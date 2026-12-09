// Supabase Edge Function: draft-tasks
// Splits an email into separate draft works with Claude. Nothing is created here: the person checks every draft in the app first.
// Needs the secret ANTHROPIC_API_KEY (supabase secrets set ANTHROPIC_API_KEY=...). Optional DRAFT_MODEL.
// If it is not set up or fails, the app falls back to its built in rules, so email to tasks always works.
// Deploy: supabase functions deploy draft-tasks
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info' };
const CATS = ['Maintenance', 'Compliance', 'Finance', 'Cleaning', 'Safety', 'Legal', 'Other'], PRI = ['Low', 'Medium', 'High', 'Critical'];

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const key = Deno.env.get('ANTHROPIC_API_KEY'); if (!key) return json({ message: 'Not set up' }, 501);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: who } = await sb.auth.getUser(); if (!who.user) return json({ message: 'Sign in first.' }, 401);
  const { data: me } = await sb.from('profiles').select('role').eq('id', who.user.id).single();
  if (!me || ['leaseholder', 'tenant'].includes(me.role)) return json({ message: 'Staff only.' }, 403);
  const { subject, body } = await req.json();
  const prompt = `You help a UK residential block management company turn an email into separate works.
Return only JSON: {"tasks":[{"title":"short title, max 60 characters","category":one of ${JSON.stringify(CATS)},"priority":one of ${JSON.stringify(PRI)},"note":"the sentence or detail from the email this comes from"}],"notTasks":["parts that need no work, such as thanks or information"]}.
One task per separate request or problem. Critical only for danger to people (fire, gas, electrics with water, flooding). Do not use dashes or hyphens in titles.

Subject: ${String(subject ?? '').slice(0, 300)}
Email:
${String(body ?? '').slice(0, 8000)}`;
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: Deno.env.get('DRAFT_MODEL') ?? 'claude-haiku-5-5', max_tokens: 1500, messages: [{ role: 'user', content: prompt }] }) });
  if (!r.ok) return json({ message: 'Drafting service error' }, 502);
  const text = (await r.json()).content?.[0]?.text ?? '';
  try {
    const x = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    const tasks = (x.tasks ?? []).filter((t: any) => t?.title).slice(0, 12).map((t: any) => ({ title: String(t.title).slice(0, 80), category: CATS.includes(t.category) ? t.category : 'Other', priority: PRI.includes(t.priority) ? t.priority : 'Medium', note: String(t.note ?? '').slice(0, 500) }));
    return json({ tasks, notTasks: (x.notTasks ?? []).map(String).slice(0, 10) }, 200);
  } catch { return json({ message: 'Could not read the draft' }, 502); }
});
const json = (x: unknown, status: number) => new Response(JSON.stringify(x), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
