// V20.5: writes public/version.json from src/app/version.ts before every build. The app checks it (never cached) to
// know at once when a newer version is live, whatever the browser or service worker has kept.
import fs from 'fs';
const v = (fs.readFileSync('src/app/version.ts', 'utf8').match(/VERSION = '([^']+)'/) || [])[1] || 'unknown';
fs.writeFileSync('public/version.json', JSON.stringify({ version: v, built: new Date().toISOString() }) + '\n');
console.log('version.json', v);
