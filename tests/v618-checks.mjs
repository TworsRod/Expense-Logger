// v6.18: real taps in Insights and Select. Run: PW_DIR=<folder with playwright-core> node tests/v618-checks.mjs chromium
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire((process.env.PW_DIR || root) + '/');
const pw = req('playwright-core');
let axeSrc = null; try { axeSrc = fs.readFileSync(req.resolve('axe-core/axe.min.js'), 'utf8'); } catch (e) {}
const engine = process.argv[2] || 'webkit';
const LINK = { url: 'https://script.google.com/macros/s/TESTID/exec', key: 'testkey' };

const month = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const cats = ['Food', 'Transport', 'Shopping', 'Bills'].map((n, i) => ({ name: n, planned: 300, actual: 40 + i * 35 }));
const state = { month, today: new Date().toISOString().slice(0, 10),
  expense: { planned: 1200, actual: 300, cats, recent: [{ date: new Date().toISOString().slice(0, 10), amount: 5, desc: 'Kopi', cat: 'Food', cid: 'a' }], daily: {}, stats: { words: {}, cats: {} } },
  income: { planned: 0, actual: 0, cats: [{ name: 'Pay', planned: 0, actual: 0 }], recent: [], daily: {}, stats: { words: {}, cats: {} } },
  presets: { expense: {}, income: {} }, currency: { code: 'SGD', custom: null, t: 0 }, trip: null, tripNow: null, ious: { people: [], owed: 0, owe: 0 }, subs: [], streak: 0, descs: [] };

const srv = http.createServer((q, r) => {
  const f = q.url === '/' ? 'index.html' : q.url.slice(1).split('?')[0]; const p = path.join(root, f);
  if (!p.startsWith(root) || !fs.existsSync(p)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : 'text/plain' }); r.end(fs.readFileSync(p));
});
await new Promise(r => srv.listen(0, r)); const port = srv.address().port;
const browser = await pw[engine].launch();
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };


// A one-entry month, enough to tap through Insights
const d = new Date(), iso = d.toISOString().slice(0, 10), key = d.getFullYear() * 12 + d.getMonth();
const side = entries => ({ planned: 300, actual: 5, cats, entries, daily: Array(31).fill(0) });
const bd = { id: 'm1', name: month, key, url: '', days: 31, start: 0, end: 0, expense: side([{ row: 5, date: iso, amount: 5, desc: 'Kopi', cat: 'Food' }]),
  income: { planned: 0, actual: 0, cats: [], entries: [], daily: [] }, months: [{ key, name: month, id: 'm1' }], today: iso, isCurrent: true, prev: null, trend: { keys: [], cats: {} }, top: { places: [], items: [] }, tripSplit: null };
state.id = 'm1';
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })).newPage();
page.on('pageerror', e => ok(false, 'script error: ' + e.message + ' ' + String(e.stack).split('\n').slice(1,3).join()));
const calls = [];
await page.route('https://script.google.com/**', r => { const b = JSON.parse(r.request().postData() || '{}'); calls.push(b);
  const res = b.fn === 'apiMonth' ? bd : b.fn === 'apiBulk' ? { message: 'Done', undo: { cells: [] }, undoFn: 'apiUndoCells', state } : { state, sent: [], ms: 1 };
  r.fulfill({ status: 200, contentType: 'text/plain', body: JSON.stringify({ r: res }) }); });
await page.addInitScript(l => localStorage.setItem('expense-logger-link-v1', JSON.stringify(l)), LINK);
await page.goto('http://localhost:' + port + '/'); await page.waitForSelector('#cats .cat'); await page.waitForTimeout(400);
const sheet = () => page.evaluate(() => [...document.querySelectorAll('.sheet-wrap.open')].map(x => x.id).join());

await page.click('#tabbar [data-tab="insights"]'); await page.waitForTimeout(600);
await page.locator('.inv-h').first().click();
ok(await page.locator('.inv-line').count() === 1, 'a category in Insights opens on a tap');
await page.locator('.inv-line').first().click(); await page.waitForTimeout(300);
ok(await sheet() === 'editSheet', 'an entry in Insights opens to edit');
await page.evaluate(() => { closeSheets(); closeBd(); S.bd.mode = 'week'; });
await page.click('#tabbar [data-tab="activity"]'); await page.click('#actSelect'); await page.waitForTimeout(600);
ok(await page.isVisible('#selBar'), 'Select in Recent shows the bar even if Insights was on Week');
await page.locator('.inv-line.sel-mode').first().click();
await page.click('#selEdit', { timeout: 3000 }); await page.fill('#massTag', 'Bali'); await page.click('#massTagGo'); await page.waitForTimeout(400);
ok(calls.some(c => c.fn === 'apiBulk' && c.args[1].action === 'tag' && c.args[1].items[0].row === 5), 'picking an entry and tagging it reaches the sheet');
await browser.close(); srv.close();
console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
