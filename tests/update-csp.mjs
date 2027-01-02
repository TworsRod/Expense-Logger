// Rewrites the script hashes in the page's Content-Security-Policy to match its inline scripts. Run after editing any <script>: node tests/update-csp.mjs
import fs from 'fs'; import crypto from 'crypto';
const f = new URL('../index.html', import.meta.url); let s = fs.readFileSync(f, 'utf8');
const hashes = [...s.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => "'sha256-" + crypto.createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
s = s.replace(/script-src [^;]*;/, 'script-src ' + hashes.join(' ') + ';');
fs.writeFileSync(f, s); console.log(hashes.length + ' script hashes written');
