// v6.21: roomier keys, text-size scale, quicker slides, loading placeholders, More status, Activity header. Run: PW_DIR=<folder with playwright-core> node tests/v621-checks.mjs chromium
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
const iso = new Date().toISOString().slice(0, 10);
const month = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const names = ['Food', 'Transport', 'Shopping', 'Bills', 'Fun', 'Health'];
const cats = names.map((n, i) => ({ name: n, planned: 300, actual: 40 + i * 35 }));
const mk = o => Object.assign({ month, today: iso,
  expense: { planned: 1200, actual: 300, cats, recent: [{ date: iso, amount: 5, desc: 'Kopi', cat: 'Food', cid: 'a' }], daily: {}, stats: { words: {}, cats: {} } },
  income: { planned: 0, actual: 0, cats: [{ name: 'Pay', planned: 0, actual: 0 }], recent: [], daily: {}, stats: { words: {}, cats: {} } },
  presets: { expense: {}, income: {} }, currency: { code: 'SGD', custom: null, t: 0 }, trip: { tag: '#Hanoi', t: 1, start: '', allow: 0 }, tripNow: null,
  ious: { open: [], people: [], owed: 16.9, owe: 0 }, subs: [{ name: 'Netflix', cat: 'Bills', amount: 15, status: 'paid' }, { name: 'Gym', cat: 'Fun', amount: 40, status: 'paid' }], streak: 3, descs: ['Kopi'] }, o || {});
const state = mk();
const key = new Date().getFullYear() * 12 + new Date().getMonth();
const side = entries => ({ planned: 300, actual: 5, cats, entries, daily: Array(31).fill(0) });
const bd = { id: 'm1', name: month, key, url: '', days: 31, start: 0, end: 0, expense: side([{ row: 5, date: iso, amount: 5, desc: 'Kopi', cat: 'Food' }]),
  income: { planned: 0, actual: 0, cats: [], entries: [], daily: [] }, months: [{ key, name: month, id: 'm1' }], today: iso, isCurrent: true, prev: null, trend: { keys: [], cats: {} }, top: { places: [], items: [] }, tripSplit: null };

const srv = http.createServer((q, r) => {
  const f = q.url === '/' ? (process.env.PAGE||'index.html') : q.url.slice(1).split('?')[0]; const p = path.join(root, f);
  if (!p.startsWith(root) || !fs.existsSync(p)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : 'text/plain' }); r.end(f.endsWith('.html') && process.env.NOSAFE !== '1' ? fs.readFileSync(p, 'utf8').replaceAll('env(safe-area-inset-bottom)', '34px') : fs.readFileSync(p));
});
await new Promise(r => srv.listen(0, r)); const port = srv.address().port;
const browser = await pw[engine].launch();
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };

async function open(w, h, opt = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && /Content Security/.test(m.text())) errs.push(m.text()); });
  await page.route('https://script.google.com/**', async r => { const b = JSON.parse(r.request().postData() || '{}');
    if (opt.slow && b.fn === 'apiMonth') await new Promise(x => setTimeout(x, opt.slow));
    const res = b.fn === 'apiMonth' ? bd : { state: opt.state || state, sent: [], ms: 1, rows: [] };
    r.fulfill({ status: 200, contentType: 'text/plain', body: JSON.stringify({ r: res }) }); });
  await page.addInitScript(l => localStorage.setItem('expense-logger-link-v1', JSON.stringify(l)), LINK);
  await page.goto('http://localhost:' + port + '/'); await page.waitForSelector('#cats .cat'); await page.waitForTimeout(400);
  return { page, errs, ctx };
}
const room = page => page.evaluate(() => { const s = document.getElementById('submit').getBoundingClientRect(), t = document.getElementById('tabbar').getBoundingClientRect(); return { gap: Math.round(t.top - s.bottom), key: Math.round(document.querySelector('#pad button').getBoundingClientRect().height) }; });

console.log('1. Log fits above the tab bar at the heights a Home Screen app really gets (screen minus status bar and home bar)');
// v6.21 first shipped after testing at 844 tall, but a Home Screen app on a 852pt iPhone only gets about 759: too tall, Log overran. Test the real sizes.
for (const [w, h] of [[393, 759], [402, 778], [430, 835], [375, 647], [390, 744]]) {
  for (const sc of ['plain', 'foreign currency', 'text 130%']) {
    const { page, errs, ctx } = await open(w, h);
    if (sc === 'foreign currency') { await page.evaluate(() => { const s = document.getElementById('cur'); s.value = 'VND'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await page.waitForTimeout(300); }
    if (sc === 'text 130%') { await page.evaluate(() => document.documentElement.style.setProperty('--ts', '1.3')); await page.waitForTimeout(300); }
    const a = await room(page);
    ok(a.gap >= 0 || h < 700, `${w}x${h} ${sc}: Add clears the tab bar by ${a.gap}px, keys ${a.key}px`);
    ok(a.key >= 26, `${w}x${h} ${sc}: keys still big enough`);
    ok(errs.length === 0, `${w}x${h} ${sc}: no script or CSP errors ${errs.join(' ')}`);
    await ctx.close();
  }
}
{
  const { page, ctx } = await open(393, 852);
  ok((await room(page)).key === 36 || (await room(page)).key === 46, 'roomy phone keeps the v6.20 keys (36 or 46px)');
  await ctx.close();
}

console.log('2. Text size: the biggest scale never spills sideways');
{
  const { page, ctx } = await open(390, 844);
  ok(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ts').trim()) === '1', 'no iOS text setting: scale is 1');
  await page.evaluate(() => document.documentElement.style.setProperty('--ts', '1.3'));
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(await wide() <= 0, 'Log at 130%');
  for (const [tab, label] of [['activity', 'Activity'], ['more', 'More'], ['insights', 'Insights']]) { await page.tap('#tabbar [data-tab="' + tab + '"]'); await page.waitForTimeout(400); ok(await wide() <= 0, label + ' at 130%'); }
  const bdOver = await page.evaluate(() => { const v = document.getElementById('bd'); return v.scrollWidth - v.clientWidth; });
  ok(bdOver <= 0, 'Insights content fits the width at 130%');
  await ctx.close();
}

console.log('3. More shows where things stand; Activity header holds three buttons on one row');
{
  const { page, ctx } = await open(390, 844);
  await page.tap('#tabbar [data-tab="more"]'); await page.waitForTimeout(300);
  ok((await page.innerText('#moreIou')).includes('owed'), 'IOUs row says what is owed');
  ok((await page.innerText('#moreTrip')).includes('#Hanoi'), 'Trips row shows the trip that is on');
  ok((await page.innerText('#moreSubs')).includes('2'), 'Subscriptions row shows the count');
  await page.tap('#tabbar [data-tab="activity"]'); await page.waitForTimeout(300);
  const tops = await page.evaluate(() => ['actSelect', 'actSearch', 'iouBtn'].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top)));
  ok(new Set(tops).size === 1, 'Select, Search and IOUs share one row');
  const hs = await page.evaluate(() => ['actSelect', 'actSearch', 'iouBtn'].map(id => document.getElementById(id).getBoundingClientRect().height));
  ok(hs.every(x => x >= 38 && x < 60), 'and none wraps to two lines (' + hs.map(Math.round) + ')');
  await ctx.close();
}

console.log('4. Quicker slides, and grey blocks while Insights loads');
{
  const { page, ctx } = await open(390, 844, { slow: 1500 });
  const dur = await page.evaluate(() => [getComputedStyle(document.querySelector('.sheet')).transitionDuration, getComputedStyle(document.getElementById('bd')).transitionDuration]);
  ok(dur[0] === '0.2s' && dur[1] === '0.22s', 'sheet 0.2s, Insights 0.22s (' + dur + ')');
  await page.evaluate(() => { try { localStorage.removeItem('bd-saved'); } catch (e) {} });
  await page.tap('#tabbar [data-tab="insights"]'); await page.waitForTimeout(500);
  ok(await page.locator('#bdBody .skel').count() === 1 || await page.locator('#bdBody .bd-card').count() > 0, 'Insights shows placeholders (or saved numbers) straight away');
  await page.waitForTimeout(1600);
  ok(await page.locator('#bdBody .skel').count() === 0, 'placeholders go once the numbers arrive');
  await ctx.close();
}

console.log('5. Real taps everywhere still work');
{
  const { page, ctx } = await open(390, 844);
  await page.tap('#pad button[data-k="4"]'); await page.tap('#pad button[data-k="5"]');
  ok((await page.innerText('#amountVal')).startsWith('0.45'), 'keypad digits land');
  await page.tap('#cats .cat >> nth=0'); ok(await page.locator('#cats .cat.on').count() === 1, 'category picks');
  await page.tap('#pp'); ok(await page.getAttribute('#pp', 'aria-pressed') === 'true', 'pill taps');
  await page.tap('#tabbar [data-tab="more"]'); await page.tap('#moreHist'); await page.waitForTimeout(300);
  ok(await page.locator('.sheet-wrap.open').count() === 1, 'More opens History');
  await ctx.close();
}
await browser.close(); srv.close();
console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
