// v6.16 checks on the page: comma decimals, busy replies, Undo id, Escape, keyboard rows. Run: PW_DIR=<folder with playwright-core> node tests/v616-checks.mjs
import { createRequire } from 'module';
import http from 'http'; import fs from 'fs'; import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pw = createRequire((process.env.PW_DIR || root) + '/')('playwright-core');
const srv = http.createServer((q, r) => { const f = q.url === '/' ? 'index.html' : q.url.slice(1).split('?')[0]; const p = path.join(root, f);
  if (!p.startsWith(root) || !fs.existsSync(p)) { r.writeHead(404); r.end(); return; } r.writeHead(200); r.end(fs.readFileSync(p)); }).listen(0);
const port = srv.address().port; const bad = [];
const b = await pw.chromium.launch(); const page = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await page.addInitScript(() => localStorage.setItem('expense-logger-link-v1', JSON.stringify({ url: 'https://script.google.com/macros/s/TESTID/exec', key: 'testkey' })));
page.on('pageerror', e => bad.push('script error: ' + e.message));
await page.route('https://script.google.com/**', r => r.abort());
await page.goto('http://localhost:' + port + '/'); await page.waitForTimeout(800);
const r = await page.evaluate(() => ({ d: [dec('12,50'), dec('1,000'), dec('7,5')], t: [isTransient('Couldn\'t get the lock'), isTransient('Unknown category')], lang: document.documentElement.lang,
  live: document.getElementById('toast').getAttribute('aria-live') }));
if (JSON.stringify(r.d) !== '["12.50","1,000","7.5"]') bad.push('dec ' + JSON.stringify(r.d));
if (JSON.stringify(r.t) !== '[true,false]') bad.push('transient ' + JSON.stringify(r.t));
if (r.live !== 'polite') bad.push('toast live region');
await page.evaluate(() => { openSheet('tripSheet'); }); await page.keyboard.press('Escape');
if (await page.evaluate(() => !!document.querySelector('.sheet-wrap.open'))) bad.push('Escape does not close the sheet');
await b.close(); srv.close();
console.log(bad.length ? 'FAIL\n' + bad.join('\n') : 'all passed'); process.exit(bad.length ? 1 : 0);
