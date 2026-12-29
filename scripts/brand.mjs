// V23: one code base, one site and one database for each company. Runs before every build. With nothing set it builds JFM's
// site exactly as it is. For another company, set these in its own Vercel project (Settings, Environment Variables):
//   COMPANY_SHORT, COMPANY_NAME, SUPABASE_URL, SUPABASE_ANON_KEY, and OUTLOOK_CLIENT_ID if it connects Outlook.
// Its contact details, logo and limits are not here: its CEO enters them in Company set up.
import fs from 'node:fs';
const E = process.env, short = (E.COMPANY_SHORT ?? '').trim();
if (!short) { const set = ['COMPANY_NAME', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'].filter(k => E[k]); if (E.COMPANY_NAME) { console.error('COMPANY_NAME is set but COMPANY_SHORT is not.'); process.exit(1); } if (set.length) console.log('brand: COMPANY_SHORT not set, building JFM.'); else console.log('brand: JFM'); process.exit(0); }
const name = (E.COMPANY_NAME ?? short).trim(), url = (E.SUPABASE_URL ?? '').trim(), key = (E.SUPABASE_ANON_KEY ?? '').trim(), stop = m => { console.error('brand: ' + m); process.exit(1); };
if (!/^[\w &.'-]{2,20}$/.test(short)) stop('COMPANY_SHORT must be 2 to 20 letters.');
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !key) stop(`${short} needs its own SUPABASE_URL and SUPABASE_ANON_KEY.`);
const envFile = 'src/environments/environment.ts', was = fs.readFileSync(envFile, 'utf8'), jfm = was.match(/supabaseUrl: '([^']+)'/)?.[1];
if (url === jfm) stop(`that SUPABASE_URL is JFM's database. ${short} must have its own.`);
let role = ''; try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role; } catch { role = key.startsWith('sb_publishable_') ? 'anon' : ''; }
if (role !== 'anon') stop('SUPABASE_ANON_KEY is not the public (anon) key. Never use the service role key here.');
const q = s => JSON.stringify(s), h = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
fs.writeFileSync(envFile, `// Written by scripts/brand.mjs for ${short}.\nexport const environment = {\n  companyShort: ${q(short)},\n  supabaseUrl: ${q(url)},\n  supabaseAnonKey: ${q(key)},\n  outlookClientId: ${q((E.OUTLOOK_CLIENT_ID ?? '').trim())},\n};\n`);
let html = fs.readFileSync('src/index.html', 'utf8'); html = html.replace(/JFM Platform/g, `${h(short)} Platform`).replace('content="JFM"', `content="${h(short)}"`); fs.writeFileSync('src/index.html', html);
const mf = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8')); mf.name = `${name} Platform`; mf.short_name = short.slice(0, 12); mf.description = `Block management for ${name}.`; fs.writeFileSync('public/manifest.webmanifest', JSON.stringify(mf, null, 2));
fs.writeFileSync('public/sw.js', fs.readFileSync('public/sw.js', 'utf8').replace("d.title || 'JFM'", `d.title || ${q(short)}`));
for (const f of ['icon-192.png', 'icon-512.png', 'icon-180.png', 'badge-96.png', 'favicon.ico']) fs.copyFileSync('brand/' + f, 'public/' + f);
fs.rmSync('public/v13', { recursive: true, force: true }); fs.rmSync('public/jfm-logo.jpg', { force: true }); // JFM's old version and logo never ship to anyone else
console.log(`brand: ${short} (${name}), ${url}`);
