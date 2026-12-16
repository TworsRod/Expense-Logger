// Data-safety tests: drives the real page in headless browsers against a fake Google script.
// Run: PW_DIR=<folder with playwright-core installed> node tests/data-safety.mjs [chromium|webkit]
// Holds no data and no secrets: the link and key below are made up.
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pw = createRequire((process.env.PW_DIR || root) + '/')('playwright-core');
const engine = process.argv[2] || 'chromium';
const LINK = { url: 'https://script.google.com/macros/s/TESTID/exec', key: 'testkey' };

// ---- fake script: keeps a list of rows, writes each cid once, can lose replies on demand ----
function makeServer() {
  const s = { rows: [], seen: new Set(), mode: 'ok', calls: [], today: null, delay: {}, reject: new Set() };
  const month = () => new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const iso = () => new Date().toISOString().slice(0, 10);
  const state = () => {
    const daily = {}; let actual = 0;
    s.rows.forEach(r => { daily[r.date] = Math.round(((daily[r.date] || 0) + r.sgd) * 100) / 100; actual += r.sgd; });
    return { month: month(), today: iso(), expense: { planned: 1000, actual, cats: [{ name: 'Food', planned: 500, actual }, { name: 'Fun', planned: 500, actual: 0 }],
      recent: s.rows.slice().reverse().slice(0, 30).map(r => ({ date: r.date, amount: r.sgd, desc: r.shownDesc, cat: r.category, cid: r.cid })), daily, stats: { words: {}, cats: {} } },
      income: { planned: 0, actual: 0, cats: [{ name: 'Pay', planned: 0, actual: 0 }], recent: [], daily: {}, stats: { words: {}, cats: {} } },
      presets: { expense: {}, income: {} }, currency: { code: 'SGD', custom: null, t: 0 }, trip: null, tripNow: null, ious: { people: [], owed: 0, owe: 0 }, subs: [], streak: 0, descs: [] };
  };
  const write = e => { if (!s.seen.has(e.cid)) { s.seen.add(e.cid); s.rows.push(e); } };   // same cid is never written twice
  s.handle = (fn, args) => {
    s.calls.push(fn);
    if (s.mode === 'down') throw new Error('net');
    if (fn === 'apiAdd') {
      write(args[1]);
      if (s.mode === 'lose-reply') throw new Error('net');   // written, but the phone never hears
      return { r: { state: state(), message: 'Added', alerts: [] } };
    }
    if (fn === 'apiSync') {
      const sent = (args[2] || []).map(e => s.reject.has(e.category) ? { cid: e.cid, ok: false, error: 'Category gone' } : (write(e), { cid: e.cid, ok: true, message: 'ok' }));
      if (s.mode === 'lose-reply') throw new Error('net');
      return { r: { state: state(), sent, ms: 1, backup: null } };
    }
    return { r: { state: state() } };
  };
  return s;
}

function serve() {
  const srv = http.createServer((req, res) => {
    const f = req.url === '/' ? 'index.html' : req.url.slice(1).split('?')[0];
    const p = path.join(root, f);
    if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : 'text/plain' }); res.end(fs.readFileSync(p));
  });
  return new Promise(r => srv.listen(0, () => r(srv)));
}

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

async function open(browser, port, server, ctxState) {
  const ctx = ctxState ? await browser.newContext({ viewport: { width: 393, height: 839 }, serviceWorkers: 'block', storageState: ctxState })
    : await browser.newContext({ viewport: { width: 393, height: 839 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.route('https://script.google.com/**', async route => {
    let body; try { body = JSON.parse(route.request().postData()); } catch (e) { return route.fulfill({ status: 400, body: '{}' }); }
    const out = (() => { try { return JSON.stringify(server.handle(body.fn, body.args)); } catch (e) { return null; } })();
    if (server.delay[body.fn]) { const d = server.delay[body.fn]; delete server.delay[body.fn]; await wait(d); }
    if (out === null) return route.abort('failed');
    try { await route.fulfill({ status: 200, contentType: 'text/plain', body: out }); }
    catch (e) { await route.abort('failed'); }
  });
  await page.addInitScript(l => { if (!localStorage.getItem('expense-logger-link-v1')) localStorage.setItem('expense-logger-link-v1', JSON.stringify(l)); }, LINK);
  await page.goto('http://localhost:' + port + '/');
  await page.waitForSelector('#cats .cat');
  return { ctx, page, errors };
}
async function addExpense(page, digits) {
  for (const d of digits) await page.click('#pad [data-k="' + d + '"]');
  await page.click('#cats .cat >> nth=0');
  await page.click('#submit');
  await page.waitForTimeout(150);
}
const queueOf = page => page.evaluate(() => JSON.parse(localStorage.getItem('expense-logger-queue-v1') || '[]'));

const srv = await serve(); const port = srv.address().port;
const browser = await pw[engine].launch();
console.log('engine:', engine);

console.log('1. normal add reaches the sheet, queue empties');
{ const s = makeServer(); const { ctx, page, errors } = await open(browser, port, s);
  await addExpense(page, '12'); await wait(400);
  ok(s.rows.length === 1, 'one row written'); ok((await queueOf(page)).length === 0, 'queue empty'); ok(!errors.length, 'no page errors ' + errors.join(';')); await ctx.close(); }

console.log('2. reply lost after the sheet wrote it: entry stays queued, then clears without a duplicate');
{ const s = makeServer(); const { ctx, page } = await open(browser, port, s);
  s.mode = 'lose-reply'; await addExpense(page, '7'); await wait(400);
  ok(s.rows.length === 1, 'written once'); ok((await queueOf(page)).length === 1, 'still kept on the phone');
  s.mode = 'ok'; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.reload(); await page.waitForSelector('#cats .cat'); await wait(800);
  ok(s.rows.length === 1, 'not written twice after resend'); ok((await queueOf(page)).length === 0, 'queue cleared once confirmed'); await ctx.close(); }

console.log('3. server down: several entries survive closing and reopening, then all arrive');
{ const s = makeServer(); const { ctx, page } = await open(browser, port, s);
  s.mode = 'down'; await addExpense(page, '1'); await addExpense(page, '2'); await addExpense(page, '3'); await wait(300);
  ok((await queueOf(page)).length === 3, 'three entries kept');
  const saved = await ctx.storageState(); await ctx.close();
  s.mode = 'ok'; const b = await open(browser, port, s, saved); await wait(1200);
  ok(s.rows.length === 3, 'all three arrived'); ok((await queueOf(b.page)).length === 0, 'queue empty'); await b.ctx.close(); }

console.log('4. a reload straight after Add (before any reply) does not lose the entry');
{ const s = makeServer(); const { ctx, page } = await open(browser, port, s);
  s.mode = 'down'; await addExpense(page, '5'); await page.reload(); await page.waitForSelector('#cats .cat');
  ok((await queueOf(page)).length === 1, 'entry still queued after reload'); s.mode = 'ok'; await page.reload(); await page.waitForSelector('#cats .cat'); await wait(800);
  ok(s.rows.length === 1 && (await queueOf(page)).length === 0, 'sent once and cleared'); await ctx.close(); }

console.log('5. corrupt queue text does not wipe or crash the app');
{ const s = makeServer(); const { ctx, page, errors } = await open(browser, port, s);
  await page.evaluate(() => localStorage.setItem('expense-logger-queue-v1', '{oops')); await page.reload(); await page.waitForSelector('#cats .cat');
  ok(!errors.length, 'no page errors ' + errors.join(';')); await ctx.close(); }

console.log('6. a sync that overlaps a new Add keeps both entries, each written once');
{ const s = makeServer(); const { ctx, page } = await open(browser, port, s);
  s.mode = 'down'; await addExpense(page, '4'); s.mode = 'ok'; s.delay.apiSync = 900;
  await page.reload(); await page.waitForSelector('#cats .cat'); await wait(200);
  await addExpense(page, '9'); await wait(2500);
  ok(s.rows.length === 2, 'two rows, none doubled (got ' + s.rows.length + ')'); ok((await queueOf(page)).length === 0, 'queue empty'); await ctx.close(); }

console.log('7. an entry the sheet refuses stays on the phone with its reason, not deleted');
{ const s = makeServer(); const { ctx, page } = await open(browser, port, s);
  s.mode = 'down'; await addExpense(page, '6'); s.mode = 'ok'; s.reject.add('Food');
  await page.reload(); await page.waitForSelector('#cats .cat'); await wait(800);
  const q = await queueOf(page); ok(q.length === 1 && !!q[0].error, 'kept with an error note'); ok(s.rows.length === 0, 'nothing written'); await ctx.close(); }

console.log('8. phone storage refuses writes: the entry still reaches the sheet');
{ const s = makeServer(); const { ctx, page, errors } = await open(browser, port, s);
  await page.evaluate(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/queue|state|adds/.test(k)) throw new Error('QuotaExceeded'); return o.call(this, k, v); }; });
  await addExpense(page, '8'); await wait(500);
  ok(s.rows.length === 1, 'written to the sheet'); ok(!errors.length, 'no page errors ' + errors.join(';')); await ctx.close(); }

await browser.close(); srv.close();
console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed'); process.exit(fails ? 1 : 0);
