// v6.20: tick suggested budgets, year on older dates, History shows the last list first. Run: PW_DIR=<folder with playwright-core> node tests/v620-checks.mjs chromium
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


const y = new Date().getFullYear() - 1;
const sug = { months: 3, items: [{ name: 'Food', planned: 300, suggested: 270 }, { name: 'Bills', planned: 300, suggested: 180 }] };
const row = { when: y + '-03-02 10:00', action: 'Add', desc: 'Kopi', cat: 'Food', amount: 5, month: '', details: '' };
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })).newPage();
page.on('pageerror', e => ok(false, 'script error: ' + e.message));
const calls = []; let hang = false;
await page.route('https://script.google.com/**', r => { const b = JSON.parse(r.request().postData() || '{}'); calls.push(b);
  if (hang && b.fn === 'apiHistory') return;
  const res = b.fn === 'apiBudgetSuggest' ? sug : b.fn === 'apiHistory' ? { rows: [row] } : b.fn === 'apiCategory' ? { message: 'Done', was: [], state } : { state, sent: [], ms: 1 };
  r.fulfill({ status: 200, contentType: 'text/plain', body: JSON.stringify({ r: res }) }); });
await page.addInitScript(l => localStorage.setItem('expense-logger-link-v1', JSON.stringify(l)), LINK);
await page.goto('http://localhost:' + port + '/'); await page.waitForSelector('#cats .cat'); await page.waitForTimeout(400);

await page.click('#tabbar [data-tab="more"]'); await page.click('#moreCats'); await page.click('#sugGo'); await page.waitForSelector('.sug-row');
await page.locator('.sug-row').nth(1).click(); await page.click('#sugApply'); await page.waitForTimeout(400);
const sent = calls.find(c => c.fn === 'apiCategory' && c.args[1].action === 'budgets');
ok(sent && sent.args[1].items.map(x => x.name).join() === 'Food', 'only ticked suggestions are sent');
await page.evaluate(() => closeSheets());
await page.click('#moreHist'); await page.waitForSelector('.hist-row');
ok((await page.innerText('#histBody h4')).includes(String(y)), 'last year shows its year in History');
await page.evaluate(() => closeSheets()); hang = true; await page.waitForTimeout(300);
await page.click('#moreHist'); await page.waitForTimeout(200);
ok(await page.locator('.hist-row').count() === 1, 'History shows the last list while the reply is still out');
ok(await page.evaluate(y => yearDate(y + '-11-09') === '9 Nov ' + y && !/\d{4}/.test(yearDate(todayIso())), y), 'year only on older dates');
await browser.close(); srv.close();
console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
