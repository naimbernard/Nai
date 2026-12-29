// Supabase Edge Function: send-push
// Delivers phone and computer alerts when JFM is closed (Web Push).
//  * Set up (once): a master admin calls it with { setup: true }. It makes its own keys and a secret for the database,
//    saves them in push_config with its own address, and returns the public key. Nothing has to be copied by hand.
//  * Deliver: the database calls it with { notification_id } and the x-hook-secret header after a notification is written.
//    It sends the alert to each of that person's devices and forgets devices that no longer exist.
//  * V17: contractors also get the alert by email, when email is connected (the RESEND_API_KEY and MAIL_FROM_DOMAIN
//    secrets, the same ones send-email uses). Without them nothing changes.
// Settings for this function: turn "Verify JWT with legacy secret" off (it checks who is calling itself).
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info, x-hook-secret' };
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Shown on every alert. For any company but JFM, set the secret COMPANY_SHORT. */
const CO = Deno.env.get('COMPANY_SHORT') ?? 'JFM';
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const admin = createClient(url, service);
  const body = await req.json().catch(() => ({}));

  if (body.setup) {
    const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: who } = await caller.auth.getUser();
    if (!who.user) return json({ message: 'Sign in first.' }, 401);
    const { data: me } = await admin.from('profiles').select('role').eq('id', who.user.id).single();
    if (me?.role !== 'admin') return json({ message: 'Only a master admin can set up alerts.' }, 403);
    const { data: had } = await admin.from('push_config').select('public_key').eq('id', 1).maybeSingle();
    if (had?.public_key) return json({ public_key: had.public_key, already: true });
    const k = webpush.generateVAPIDKeys(), secret = crypto.randomUUID() + crypto.randomUUID();
    const { error } = await admin.from('push_config').insert({ id: 1, public_key: k.publicKey, private_key: k.privateKey, hook_secret: secret, fn_url: `${url}/functions/v1/send-push`, set_by: who.user.id });
    if (error) return json({ message: error.message }, 400);
    return json({ public_key: k.publicKey });
  }

  const { data: c } = await admin.from('push_config').select('*').eq('id', 1).maybeSingle();
  if (!c || req.headers.get('x-hook-secret') !== c.hook_secret) return json({ message: 'Not allowed.' }, 403);

  // V20.10: a test alert to one device, after a short wait so the person can lock the screen first.
  if (body.test_id) {
    later((async () => {
      await new Promise(r => setTimeout(r, Math.min(20, Math.max(0, Number(body.wait) || 0)) * 1000));
      const { data: s } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('id', body.test_id).single();
      if (s) await deliver(admin, c, [s], { title: `${CO} test alert`, body: `This is how ${CO} alerts reach you, even with the screen off.`, url: '/', tag: 'jfm-test', urgent: false });
    })());
    return json({ queued: true });
  }

  // Answers the database straight away and delivers in the background, so a slow phone service never cuts it short.
  later(notify(admin, c, body.notification_id));
  return json({ queued: true });
});

/** Keeps the function awake until the work is done. */
function later(work: Promise<unknown>) {
  const safe = work.catch(e => console.error('send-push', e?.message ?? e));
  (globalThis as any).EdgeRuntime?.waitUntil?.(safe);
}

async function notify(admin: any, c: any, id: string) {
  const { data: n } = await admin.from('notifications').select('id, to_id, body, urgent, task_id, link, emailed_at').eq('id', id).single();
  if (!n) return;
  const { data: p } = await admin.from('profiles').select('prefs, role, email, full_name').eq('id', n.to_id).single();
  if (p?.prefs?.phoneAlerts !== false) {
    const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('profile_id', n.to_id);
    await deliver(admin, c, subs ?? [], { title: n.urgent ? `${CO}: urgent` : CO, body: n.body, tag: n.id, urgent: !!n.urgent,
      url: n.link ?? (n.task_id ? `/my-tasks?task=${n.task_id}` : p?.role === 'contractor' ? '/contractor' : '/') });
  }
  // V17: contractors get every alert by email too, once.
  const rk = Deno.env.get('RESEND_API_KEY'), dom = Deno.env.get('MAIL_FROM_DOMAIN');
  if (p?.role === 'contractor' && rk && dom && /@/.test(p.email ?? '') && !n.emailed_at && p?.prefs?.emailAlerts !== false) {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${rk}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `${CO} Works <works@${dom}>`, to: [p.email], subject: (n.urgent ? 'Action needed: ' : `${CO}: `) + n.body.slice(0, 90),
        text: `Hello ${(p.full_name ?? '').split(' ')[0] || 'there'},\n\n${n.body}\n\nOpen your ${CO} contractor account: ${site()}/contractor\n\n${CO}` }) }).catch(() => null);
    if (r?.ok) await admin.from('notifications').update({ emailed_at: new Date().toISOString() }).eq('id', n.id);
  }
}

const site = () => Deno.env.get('SITE_URL') ?? 'https://nai-jet.vercel.app';

/** Sends to each device and records what happened. High urgency wakes a phone whose screen is off; normal can wait until it is next used. */
async function deliver(admin: any, c: any, subs: any[], msg: { title: string; body: string; url: string; tag: string; urgent: boolean }) {
  webpush.setVapidDetails(site(), c.public_key, c.private_key);
  const payload = JSON.stringify(msg);
  await Promise.all(subs.map(async s => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'high', timeout: 15000 });
      await admin.from('push_subscriptions').update({ last_ok_at: new Date().toISOString() }).eq('id', s.id);
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await admin.from('push_subscriptions').delete().eq('id', s.id);   // the device no longer exists
      else await admin.from('push_subscriptions').update({ last_error: String(e?.statusCode ? `${e.statusCode} ${e.body ?? ''}` : e?.message ?? e).slice(0, 200), last_error_at: new Date().toISOString() }).eq('id', s.id);
    }
  }));
}
