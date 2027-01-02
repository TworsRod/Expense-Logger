// Tap timing: real taps on the main screens, with the CPU slowed 4x to feel like a phone. Run: PW_DIR=<folder with playwright-core> node tests/perf-taps.mjs [file.html]
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire((process.env.PW_DIR || root) + '/');
const pw = req('playwright-core');
const file = process.argv[2] || 'index.html';
const LINK = { url: 'https://script.google.com/macros/s/TESTID/exec', key: 'testkey' };
const iso = new Date().toISOString().slice(0, 10);
const month = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const names = ['Food', 'Transport', 'Shopping', 'Bills', 'Fun', 'Health', 'Gifts', 'Other'];
const cats = names.map((n, i) => ({ name: n, planned: 300, actual: 40 + i * 35 }));
const recent = Array.from({ length: 30 }, (_, i) => ({ date: iso, amount: 5 + i, desc: 'Item ' + i, cat: names[i % 8], cid: 'c' + i }));
const state = { month, today: iso, expense: { planned: 1200, actual: 300, cats, recent, daily: {}, stats: { words: {}, cats: {} } },
  income: { planned: 0, actual: 0, cats: [{ name: 'Pay', planned: 0, actual: 0 }], recent: [], daily: {}, stats: { words: {}, cats: {} } },
  presets: { expense: {}, income: {} }, currency: { code: 'SGD', custom: null, t: 0 }, trip: null, tripNow: null, ious: { people: [], owed: 0, owe: 0 }, subs: [], streak: 3, descs: [] };
const srv = http.createServer((q, r) => { const f = q.url === '/' ? file : q.url.slice(1).split('?')[0]; const p = path.join(root, f);
  if (!p.startsWith(root) || !fs.existsSync(p)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : 'text/plain' }); r.end(fs.readFileSync(p)); });
await new Promise(r => srv.listen(0, r)); const port = srv.address().port;
const browser = await pw.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const DELAY = +(process.env.NET || 400);   // Apps Script answers in about this many ms
await page.route('https://script.google.com/**', async r => { const b = JSON.parse(r.request().postData() || '{}'); await new Promise(x => setTimeout(x, DELAY));
  r.fulfill({ status: 200, contentType: 'text/plain', body: JSON.stringify({ r: { state, sent: [], ms: 1, rows: [] } }) }); });
await page.addInitScript(l => localStorage.setItem('expense-logger-link-v1', JSON.stringify(l)), LINK);
await page.goto('http://localhost:' + port + '/'); await page.waitForSelector('#cats .cat'); await page.waitForTimeout(600);
const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await page.evaluate(() => { window.__ev = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__ev.push([e.name, e.target && (e.target.id || e.target.className || e.target.tagName), Math.round(e.processingStart - e.startTime), Math.round(e.duration)]))).observe({ type: 'event', durationThreshold: 16, buffered: true }); });
const steps = [['digit 7', '#pad button[data-k="7"]'], ['category', '#cats .cat >> nth=1'], ['tab Activity', '#tabbar [data-tab="activity"]'], ['tab More', '#tabbar [data-tab="more"]'],
  ['More > Categories', '#moreCats'], ['close sheet', '.sheet-wrap.open .x'], ['tab Insights', '#tabbar [data-tab="insights"]'], ['tab Log', '#tabbar [data-tab="log"]'], ['submit', '#submit']];
for (const [name, sel] of steps) {
  await page.evaluate(() => { window.__ev.length = 0; });
  const t0 = Date.now(); await page.locator(sel).first().tap(); await page.waitForTimeout(900);
  const ev = await page.evaluate(() => window.__ev.filter(e => /pointerdown|pointerup|click/.test(e[0])));
  console.log(name.padEnd(20), ev.length ? ev.map(e => e[0] + ' wait ' + e[2] + ' total ' + e[3] + 'ms').join(' | ') : 'under 16ms');
}
await browser.close(); srv.close();
