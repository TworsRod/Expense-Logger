// v6.23: Rest of the month card in Insights (safe to spend after subscriptions, likely end). Run: PW_DIR=<folder with playwright-core> node tests/v623-checks.mjs chromium
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire((process.env.PW_DIR || root) + '/');
const pw = req('playwright-core');
const engine = process.argv[2] || 'webkit';
const LINK = { url: 'https://script.google.com/macros/s/TESTID/exec', key: 'testkey' };
const srv = http.createServer((q, r) => {
  const f = q.url === '/' ? 'index.html' : q.url.slice(1).split('?')[0]; const p = path.join(root, f);
  if (!p.startsWith(root) || !fs.existsSync(p)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : 'text/plain' });
  r.end(f.endsWith('.html') ? fs.readFileSync(p, 'utf8').replaceAll('env(safe-area-inset-bottom)', '34px') : fs.readFileSync(p));
});
await new Promise(r => srv.listen(0, r)); const port = srv.address().port;
const browser = await pw[engine].launch();
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };

const month = 'January 2027', key = 2027 * 12;
const cats = ['Food', 'Transport', 'Shopping', 'Bills'].map(n => ({ name: n, planned: 300, actual: 150 }));
const subs = [
  { name: 'Moomoo', cat: 'Investments', amount: 80, day: 6, months: 2, status: 'logged' },
  { name: 'PDD', cat: 'Personal', amount: 93, day: 26, months: 2, status: 'upcoming' },
  { name: 'JB', cat: 'Personal', amount: 42.8, day: 6, months: 2, status: 'due' },
  { name: 'Luckin', cat: 'Food', amount: 3.5, day: 10, months: 2, status: 'due' }];
const mk = (today, actual, planned) => {
  const iso = '2027-01-' + String(today).padStart(2, '0');
  const state = { id: 'm1', month, today: iso,
    expense: { planned, actual, cats, recent: [], daily: {}, stats: { words: {}, cats: {} } },
    income: { planned: 0, actual: 0, cats: [{ name: 'Pay', planned: 0, actual: 0 }], recent: [], daily: {}, stats: { words: {}, cats: {} } },
    presets: { expense: {}, income: {} }, currency: { code: 'SGD', custom: null, t: 0 }, trip: null, tripNow: null, ious: { people: [], owed: 0, owe: 0 }, subs, streak: 0, descs: [] };
  const bd = { id: 'm1', name: month, key, url: '', days: 31, start: 0, end: 0,
    expense: { planned, actual, cats, entries: [], daily: Array(31).fill(0) },
    income: { planned: 0, actual: 0, cats: [], entries: [], daily: [] }, months: [{ key, name: month, id: 'm1' }], today: iso, isCurrent: true, prev: null, trend: { keys: [], cats: {} }, top: { places: [], items: [] }, tripSplit: null };
  return { state, bd, iso };
};

async function open(w, h, today, actual, planned, skip) {
  const { state, bd, iso } = mk(today, actual, planned);
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => ok(false, 'script error: ' + e.message)); page.on('console', m => { if (process.env.DBG) console.log('C', m.text()); });
  await page.clock.setFixedTime(new Date(iso + 'T10:00:00'));
  await page.route('https://script.google.com/**', r => { const b = JSON.parse(r.request().postData() || '{}');
    r.fulfill({ status: 200, contentType: 'text/plain', body: JSON.stringify({ r: b.fn === 'apiMonth' ? bd : { state, sent: [], ms: 1 } }) }); });
  await page.addInitScript(([l, s]) => { localStorage.setItem('expense-logger-link-v1', JSON.stringify(l)); if (s) localStorage.setItem(s[0], s[1]); }, [LINK, skip || null]);
  await page.goto('http://localhost:' + port + '/'); await page.waitForSelector('#cats .cat'); await page.waitForTimeout(300);
  await page.tap('#tabbar [data-tab="insights"]'); await page.waitForSelector('#restCard, .bd-card', { timeout: 4000 }); await page.waitForTimeout(300);
  return page;
}
const txt = p => p.locator('#restCard').innerText().then(s => s.replace(/\s+/g, ' '));

// day 20, 600 of 1200 spent, Moomoo logged: 93 + 42.8 + 3.5 still to come
let page = await open(390, 759, 20, 600, 1200);
let t = await txt(page);
ok(/Safe to spend \$460\.70 \$38\.39 a day/.test(t), 'safe to spend is what is left minus subscriptions to come: ' + t);
ok(/Still to come \$139\.30 3 subscriptions/.test(t), 'lists what is still to come');
ok(/Likely end \$1,025 \$175 under/.test(t), 'likely end = everyday rate over the month + subscriptions: ' + t);
const box = await page.locator('#restCard').boundingBox();
ok(box && box.width <= 390, 'card fits the width');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
await page.locator('#restCard').scrollIntoViewIfNeeded();
ok(await page.locator('#restCard .bd-stats > div').evaluateAll(els => els.every(e => e.scrollWidth <= e.clientWidth + 1)), 'no cell text is clipped');
await page.context().close();

// skipping a subscription takes it out
page = await open(390, 759, 20, 600, 1200, ['expense-logger-subskip-v1', JSON.stringify({ [month]: ['JB|Personal'] })]);
t = await txt(page);
ok(/Still to come \$96\.50 2 subscriptions/.test(t), 'a skipped subscription is left out: ' + t);
await page.context().close();

// early in the month: no forecast yet
page = await open(375, 647, 2, 40, 1200);
t = await txt(page);
ok(/Likely end – after day 3/.test(t), 'no forecast before day 4: ' + t);
await page.context().close();

// over budget after subscriptions; heading for an overspend; tiny phone
page = await open(402, 778, 25, 1150, 1200);
t = await txt(page);
ok(/Safe to spend \$0\.00 \$89\.30 over/.test(t), 'over once subscriptions land: ' + t);
ok(/Likely end \$1,\d{3} \$\d+ over/.test(t), 'forecast over budget says over: ' + t);
await page.context().close();

// already over budget
page = await open(430, 835, 15, 1300, 1200);
t = await txt(page);
ok(/Safe to spend \$0\.00/.test(t) && /over/.test(t), 'over budget already: ' + t);
await page.context().close();

await browser.close(); srv.close();
console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
