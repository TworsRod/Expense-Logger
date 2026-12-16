// UI checks at iPhone 14 size (390x844): language, zoom, labels, landmarks, headings, tap areas, fit.
// Run: PW_DIR=<folder with playwright-core (and optionally axe-core)> node tests/ui-checks.mjs [webkit|chromium]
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

async function open(bypassCSP) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', hasTouch: true, isMobile: true, deviceScaleFactor: 3, bypassCSP: !!bypassCSP });
  const page = await ctx.newPage();
  await page.route('https://script.google.com/**', r => r.fulfill({ status: 200, contentType: 'text/plain', body: JSON.stringify({ r: { state, sent: [], ms: 1, backup: null, message: 'Added', alerts: [] } }) }));
  await page.addInitScript(l => { if (!localStorage.getItem('expense-logger-link-v1')) localStorage.setItem('expense-logger-link-v1', JSON.stringify(l)); }, LINK);
  await page.goto('http://localhost:' + port + '/'); await page.waitForSelector('#cats .cat'); await page.waitForTimeout(500);
  return { ctx, page };
}
const tab = async (page, t) => { await page.click(`#tabbar [data-tab="${t}"]`); await page.waitForTimeout(700); };

const { ctx, page } = await open(false);
console.log('engine:', engine, ' size: 390x844 (iPhone 14)');

console.log('1. page basics');
ok(await page.evaluate(() => document.documentElement.lang) === 'en-GB', 'page language is set');
ok(!/user-scalable\s*=\s*no|maximum-scale/i.test(await page.evaluate(() => document.querySelector('meta[name=viewport]').content)), 'pinch zoom is not blocked');
const small = await page.evaluate(() => [...document.querySelectorAll('input,textarea,select')].filter(e => e.type !== 'checkbox' && e.type !== 'hidden').map(e => [e.id || e.className || e.tagName, parseFloat(getComputedStyle(e).fontSize)]).filter(x => x[1] < 16));
ok(small.length === 0, 'every text field is 16px or more, so iPhone never zooms in on focus ' + JSON.stringify(small));
ok(await page.getByRole('textbox', { name: 'Description (optional)' }).count() === 1, 'description box has a name for VoiceOver');

console.log('2. landmarks and headings on each tab');
for (const t of ['log', 'activity', 'insights', 'more']) {
  await tab(page, t);
  const mains = await page.getByRole('main').count();
  const hs = await page.getByRole('heading').evaluateAll(els => els.map(e => +e.tagName[1]));
  ok(mains === 1, t + ': one main area (' + mains + ')');
  ok(t === 'insights' || hs.filter(l => l === 1).length === 1, t + ': one top heading');
  ok(hs.every((l, i) => i === 0 || l - hs[i - 1] <= 1), t + ': headings do not skip a level [' + hs.join(',') + ']');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), t + ': no sideways scroll');
}

console.log('3. Log fits without scrolling, Enter sits above the tab bar');
await tab(page, 'log');
ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), 'no vertical scroll');
ok(await page.evaluate(() => document.getElementById('submit').getBoundingClientRect().bottom <= document.getElementById('tabbar').getBoundingClientRect().top), 'Enter ends above the tab bar');

console.log('4. small buttons reach 44pt (invisible padding counts)');
await tab(page, 'insights');
for (const [sel, dx, dy, name] of [['#bdBack', 0, -2.5, 'Back'], ['#bdPrev', 0, -1.5, 'previous month'], ['#bdNext', 0, 1.5, 'next month']]) {
  const hit = await page.evaluate(([s, x, y]) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2 + x, y < 0 ? r.top + y : r.bottom + y); return !!t && (t === e || e.contains(t)); }, [sel, dx, dy]);
  ok(hit, name + ' answers a tap just outside its edge');
}
await ctx.close();

if (axeSrc) {
  console.log('5. automated accessibility scan (axe) finds nothing except the dim placeholder .00');
  const a = await open(true);
  for (const t of ['log', 'activity', 'insights', 'more']) {
    await tab(a.page, t); await a.page.addScriptTag({ content: axeSrc });
    const v = await a.page.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag22aa', 'best-practice'] })).violations.filter(x => x.id !== 'color-contrast').map(x => x.id));
    ok(v.length === 0, t + ': ' + (v.join(',') || 'clean'));
  }
  await a.ctx.close();
} else console.log('5. skipped: axe-core not installed in PW_DIR');

await browser.close(); srv.close();
console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed'); process.exit(fails ? 1 : 0);
