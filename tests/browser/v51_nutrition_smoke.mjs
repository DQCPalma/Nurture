// Nurture V5.1 — headless Chrome browser test for Nutrition & Feeding Intelligence (synthetic data only).
// Usage: (cd app-v45 && VITE_SYNTHETIC_PREVIEW=1 npm run build) && node tests/browser/v51_nutrition_smoke.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../app-v45/dist', import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.PORT || 4182);
const CDP_PORT = Number(process.env.CDP_PORT || 9232);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
};

const server = http.createServer((req, res) => {
  const p = (req.url || '/').split('?')[0];
  let f = path.join(DIST, p === '/' ? 'index.html' : p);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nurture-v51-cdp-'));
const chrome = spawn(
  CHROME,
  ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', ...(process.env.CHROME_FLAGS || '').split(' ').filter(Boolean), 'about:blank'],
  { stdio: 'ignore' }
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
let exitCode = 0;
try {
  let wsUrl;
  for (let i = 0; i < 160 && !wsUrl; i++) {
    try {
      wsUrl = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl;
    } catch {}
    if (!wsUrl) await sleep(250);
  }
  assert.ok(wsUrl, 'Chrome DevTools did not start');
  ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  const consoleErrors = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    }
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      consoleErrors.push(m.params.args?.map((a) => a.value || a.description).join(' '));
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  const js = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  const viewport = async (w, h, mobile) =>
    send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  const load = async () => {
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?demo=1` });
    for (let i = 0; i < 50; i++) {
      if (await js(`document.readyState==='complete' && (document.getElementById('root')?.innerText||'').length>40`)) break;
      await sleep(200);
    }
    await sleep(500);
  };
  const clickText = (sel, text) =>
    js(
      `(() => { const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.offsetParent!==null && x.textContent.includes(${JSON.stringify(text)})); if(!b) return false; b.click(); return true; })()`
    );

  // 1. Mobile + Tablet + Desktop in PT-PT / EN / ES-ES
  const checks = [
    ['pt-PT', 'Análise', 'Inteligência Nutricional', 'Referências clínicas educativas', 412, 915, true],
    ['en', 'Analytics', 'Nutrition Intelligence', 'Clinical & educational references', 768, 1024, false],
    ['es-ES', 'Análisis', 'Inteligencia Nutricional', 'Referencias clínicas educativas', 1440, 900, false],
  ];

  await viewport(412, 915, true);
  await load();

  for (const [loc, navLabel, title, refsTitle, w, h, mobile] of checks) {
    await js(`localStorage.setItem('nurture-locale', ${JSON.stringify(loc)}); localStorage.setItem('nurture-whats-new-seen', '5.1.0-rc.1')`);
    await viewport(w, h, mobile);
    await load();
    const clicked = (await clickText('.tab-btn', navLabel)) || (await clickText('.nav-item', navLabel));
    assert.ok(clicked, `${loc}: failed to open Analytics tab (${navLabel})`);
    await sleep(400);
    const body = await js('document.body.innerText');
    assert.ok(body.includes(title), `${loc}: expected Nutrition Intelligence title`);
    assert.ok(body.includes(refsTitle), `${loc}: expected clinical references section`);
    assert.equal(await js(`!!document.querySelector('[data-testid="rolling-24h-card"]')`), true, `${loc}: rolling 24h card present`);
    assert.equal(await js(`!!document.querySelector('[data-testid="calendar-today-card"]')`), true, `${loc}: calendar today card present`);
    assert.equal(await js(`!!document.querySelector('[data-testid="nutrition-insights"]')`), true, `${loc}: insights section present`);
    assert.equal(await js(`!!document.querySelector('[data-testid="feeding-timeline"]')`), true, `${loc}: timeline present`);
    assert.equal(await js(`!!document.querySelector('[data-testid="clinical-references"]')`), true, `${loc}: references section present`);
  }
  console.log('PASS 1: Nutrition Intelligence renders cleanly in PT-PT (mobile), EN (tablet), and ES-ES (desktop)');

  // 2. Interactive period selector (3d / 7d / 14d / 30d), ml/kg toggle, day inspector & expandable insight
  assert.ok(await clickText('.ni-seg-btn', '14d'), '14d period button');
  await sleep(250);
  assert.ok(await clickText('.ni-seg-btn', 'ml/kg'), 'ml/kg metric toggle');
  await sleep(250);
  assert.equal(await js(`document.querySelectorAll('.ni-bar-col').length`), 14, '14 bars rendered in 14d view');
  await js(`document.querySelectorAll('.ni-bar-col')[2].click()`);
  await sleep(150);
  assert.equal(await js(`!!document.querySelector('[data-testid="day-inspector"]')`), true, 'day inspector updates on click');
  await js(`document.querySelector('.ni-details summary')?.click()`);
  await sleep(150);
  assert.equal(await js(`document.querySelector('.ni-details')?.hasAttribute('open')`), true, 'insight explanation expands');
  console.log('PASS 2: Period switcher, ml/kg toggle, interactive chart bar click & expandable insight work');

  // 3. Switch to preterm synthetic baby (Tomás Demo) -> corrected age badge & ESPGHAN reference appear
  assert.ok(await clickText('.nav-item', 'Hoy') || await clickText('.tab-btn', 'Hoy'), 'navigate to Today to switch baby');
  await sleep(250);
  assert.ok(await clickText('.baby-pill', 'Tomás Demo'), 'switch to Tomás Demo (preterm 35+2)');
  await sleep(300);
  assert.ok(await clickText('.nav-item', 'Análisis') || await clickText('.tab-btn', 'Análisis'), 'return to Analytics');
  await sleep(350);
  assert.equal(await js(`!!document.querySelector('[data-testid="corrected-age-badge"]')`), true, 'corrected age badge shown for preterm baby');
  assert.ok((await js(`document.querySelector('[data-testid="clinical-references"]').innerText`)).includes('ESPGHAN'), 'ESPGHAN reference shown for preterm baby');
  console.log('PASS 3: Preterm baby displays corrected age badge and ESPGHAN reference');

  // 4. Zero console or runtime errors
  assert.deepEqual(consoleErrors.filter(Boolean), [], `console errors: ${consoleErrors.join(' | ')}`);
  console.log('PASS 4: zero uncaught exceptions or console errors');
  console.log('\nV5.1 Nutrition Intelligence browser smoke: 4 checks passed');
} catch (err) {
  console.error('FAIL:', err.message);
  exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {}
  chrome.kill();
  server.close();
  await sleep(300);
  try {
    fs.rmSync(profile, { recursive: true, force: true });
  } catch {}
  process.exit(exitCode);
}
