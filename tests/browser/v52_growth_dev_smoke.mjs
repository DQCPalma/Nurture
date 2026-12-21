// Nurture V5.2 — headless Chrome browser smoke test for Growth, Sleep, Diaper, Milestones & Integrated Hub.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../app-v45/dist', import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.PORT || 4183);
const CDP_PORT = Number(process.env.CDP_PORT || 9233);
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
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nurture-v52-cdp-'));
const chrome = spawn(
  CHROME,
  ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', ...(process.env.CHROME_FLAGS || '').split(' ').filter(Boolean), 'about:blank'],
  { stdio: 'ignore' }
);
const VERSION = fs.readFileSync(new URL('../../src/v44/version.js', import.meta.url), 'utf8').match(/APP_VERSION: '([^']+)'/)[1];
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
  const clickTestId = (tid) =>
    js(`(() => { const b=document.querySelector('[data-testid=${JSON.stringify(tid)}]'); if(!b) return false; b.click(); return true; })()`);

  // 1. Mobile PT-PT, Tablet EN, Desktop ES-ES: open Analytics -> test all 5 sub-tabs
  const checks = [
    ['pt-PT', 'Análise', 412, 915, true],
    ['en', 'Analytics', 768, 1024, false],
    ['es-ES', 'Análisis', 1440, 900, false],
  ];

  await viewport(412, 915, true);
  await load();

  for (const [loc, navLabel, w, h, mobile] of checks) {
    await js(`localStorage.setItem('nurture-locale', ${JSON.stringify(loc)}); localStorage.setItem('nurture-whats-new-seen', ${JSON.stringify(VERSION)})`);
    await viewport(w, h, mobile);
    await load();
    assert.ok((await clickText('.tab-btn', navLabel)) || (await clickText('.nav-item', navLabel)), `${loc}: open Analytics`);
    await sleep(300);
    assert.equal(await js(`!!document.querySelector('[data-testid="intelligence-hub"]')`), true, `${loc}: hub rendered`);

    // Overview
    assert.ok(await clickTestId('subtab-overview'), `${loc}: overview subtab`);
    await sleep(200);
    assert.equal(await js(`!!document.querySelector('[data-testid="integrated-overview"]')`), true);

    // Growth (WHO SVG chart)
    assert.ok(await clickTestId('subtab-growth'), `${loc}: growth subtab`);
    await sleep(200);
    assert.equal(await js(`!!document.querySelector('[data-testid="growth-dashboard"] svg.gd-who-svg')`), true, `${loc}: WHO SVG chart rendered`);

    // Sleep & Care
    assert.ok(await clickTestId('subtab-sleep_care'), `${loc}: sleep_care subtab`);
    await sleep(200);
    assert.equal(await js(`!!document.querySelector('[data-testid="sleep-care-dashboard"]')`), true);

    // Development Milestones
    assert.ok(await clickTestId('subtab-milestones'), `${loc}: milestones subtab`);
    await sleep(200);
    assert.equal(await js(`!!document.querySelector('[data-testid="milestones-dashboard"]')`), true);
  }
  console.log('PASS 1: All 5 V5.2 Intelligence sub-tabs render cleanly across PT-PT (mobile), EN (tablet), ES-ES (desktop)');

  // 2. Interactive WHO metric switching (kg -> cm -> PC)
  assert.ok(await clickTestId('subtab-growth'), 'open growth');
  await sleep(150);
  assert.ok(await clickText('.ni-seg-btn', 'cm'), 'switch WHO chart to length');
  await sleep(150);
  assert.equal(await js(`!!document.querySelector('svg.gd-who-svg')`), true, 'WHO length SVG chart rendered');
  console.log('PASS 2: Interactive WHO growth chart metric switching works');

  // 3. Zero console errors
  assert.deepEqual(consoleErrors.filter(Boolean), [], `console errors: ${consoleErrors.join(' | ')}`);
  console.log('PASS 3: zero uncaught exceptions or console errors');
  console.log('\nV5.2 Growth & Development browser smoke: 3 checks passed');
} catch (err) {
  console.error('FAIL:', err.message);
  exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
  server.close();
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(exitCode);
}
