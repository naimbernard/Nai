// Supabase Edge Function: send-email
// Sends a Queued email from the emails table, then marks it Sent (or Failed). Uses Resend (https://resend.com):
// set RESEND_API_KEY and MAIL_FROM_DOMAIN (a domain verified in Resend, e.g. jfm-management.co.uk) as function secrets.
// Building inboxes send from that building's inbox address; personal emails from the person's own address.
// Deploy: supabase functions deploy send-email
import { createClient } from 'npm:@supabase/supabase-js@2';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info' };
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, key = Deno.env.get('RESEND_API_KEY');
  const { id } = await req.json();
  // read it as the caller, so the database rules decide whether they may send it
  const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: e } = await caller.from('emails').select('*, buildings(name, inbox_email), profiles:sent_by(full_name, email)').eq('id', id).single();
  if (!e || e.status !== 'Queued') return json({ message: 'Nothing to send' }, 200);
  if (!key) return json({ message: 'Email is not connected yet. It stays Queued.' }, 200);
  const to = (e.rcpts ?? []).map((r: any) => r.email).filter(Boolean);
  const from = e.building_id ? `${e.buildings?.name} <${e.buildings?.inbox_email}>` : `${e.profiles?.full_name} <${e.profiles?.email}>`;
  // V23.7: attachments, read as the caller. If one cannot be read nothing is sent, so nobody gets a letter without what it says is enclosed.
  const attachments: { filename: string; content: string }[] = [];
  for (const f of e.files ?? []) {
    const { data: blob } = await caller.storage.from('v23-letter-files').download(f.path);
    if (!blob) { await caller.from('emails').update({ status: 'Failed' }).eq('id', id); return json({ message: `The attachment ${f.name} could not be read.` }, 200); }
    attachments.push({ filename: f.name, content: encodeBase64(new Uint8Array(await blob.arrayBuffer())) });
  }
  // one message per person so nobody sees anyone else's address
  const results = await Promise.all(to.map((addr: string) => fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [addr], subject: e.subject, text: e.body, ...(attachments.length ? { attachments } : {}) }) })));
  const ok = results.every(r => r.ok);
  await caller.from('emails').update({ status: ok ? 'Sent' : 'Failed' }).eq('id', id);
  return json({ sent: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length }, 200);
});
const json = (x: unknown, status: number) => new Response(JSON.stringify(x), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
