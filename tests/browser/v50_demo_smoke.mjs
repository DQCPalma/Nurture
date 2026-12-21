// Nurture V5.0 — headless Chrome smoke test of the synthetic demo (no network, no accounts, no real data).
// Usage: (cd app-v45 && npm run build) && node tests/browser/v50_demo_smoke.mjs [--screenshots <dir>]
// Env: CHROME_PATH (default: Windows Chrome path), PORT (4181), CDP_PORT (9231).
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../app-v45/dist', import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.PORT || 4181);
const CDP_PORT = Number(process.env.CDP_PORT || 9231);
const shotIdx = process.argv.indexOf('--screenshots');
const SHOTS = shotIdx > 0 ? path.resolve(process.argv[shotIdx + 1]) : null;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  const p = (req.url || '/').split('?')[0];
  let f = path.join(DIST, p === '/' ? 'index.html' : p);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nurture-v50-cdp-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', ...(process.env.CHROME_FLAGS || '').split(' ').filter(Boolean), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
let exitCode = 0;
try {
  let wsUrl;
  for (let i = 0; i < 160 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl; } catch {}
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
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args?.map((a) => a.value || a.description).join(' '));
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
  const js = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  const viewport = async (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  const load = async () => {
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?demo=1` });
    for (let i = 0; i < 50; i++) { if (await js(`document.readyState==='complete' && (document.getElementById('root')?.innerText||'').length>40`)) break; await sleep(200); }
    await sleep(500);
  };
  const clickText = (sel, text) => js(`(() => { const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.offsetParent!==null && x.textContent.includes(${JSON.stringify(text)})); if(!b) return false; b.click(); return true; })()`);
  const shot = async (name) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  };

  // 1. What's New shows once per version, then stays dismissed after reload
  await viewport(412, 915, true);
  await load();
  await js(`localStorage.clear(); localStorage.setItem('nurture-locale','en')`);
  await load();
  assert.equal(await js(`!!document.getElementById('whats-new-title')`), true, "What's New should open on first run of a new version");
  assert.match(await js(`document.getElementById('whats-new-title').textContent`), /[567]\.\d+\.\d+/);
  await shot('en-mobile-00-whats-new');
  await clickText('.sheet button', 'Close');
  await load();
  assert.equal(await js(`!!document.getElementById('whats-new-title')`), false, "What's New should not reopen after dismissal");
  console.log("PASS 1: What's New shown once per version and dismissed persistently");

  // 2. Accessibility basics: skip link, main landmark, html lang
  assert.equal(await js(`document.querySelector('a.skip-link')?.getAttribute('href')`), '#main-content');
  assert.equal(await js(`document.querySelector('main#main-content') !== null`), true);
  assert.equal(await js(`document.documentElement.lang`), 'en');
  console.log('PASS 2: skip link, main landmark and document language present');

  // 3. Each language: Today / More with V5.0 cards; push card explains it is not configured; no account card in demo
  const langs = [['en', 'Today', 'More', 'Notifications on this device', 'Version and what'], ['pt-PT', 'Hoje', 'Mais', 'Notificações neste dispositivo', 'Versão e novidades'], ['es-ES', 'Hoy', 'Más', 'Notificaciones en este dispositivo', 'Versión y novedades']];
  for (const [loc, today, more, pushTitle, verTitle] of langs) {
    await js(`localStorage.setItem('nurture-locale', ${JSON.stringify(loc)}); localStorage.setItem('nurture-whats-new-seen', '5.0.0-rc.1')`);
    await viewport(412, 915, true);
    await load();
    assert.ok((await js('document.body.innerText')).includes(today), `${loc}: Today label`);
    await shot(`${loc}-mobile-01-today`);
    await clickText('.tab-btn', 'History') || await clickText('.tab-btn', 'Histórico') || await clickText('.tab-btn', 'Historial');
    await sleep(300);
    await shot(`${loc}-mobile-02-history`);
    assert.ok(await clickText('.tab-btn', more), `${loc}: More tab`);
    await sleep(400);
    const text = await js('document.body.innerText');
    assert.ok(text.includes(pushTitle), `${loc}: push card title`);
    assert.ok(text.includes(verTitle), `${loc}: version card title`);
    assert.equal(await js(`!!document.getElementById('acct-card-title')`), false, 'account deletion card hidden when not signed in / demo');
    assert.equal(await js(`!!document.querySelector('.alarm-warning')`), true, `${loc}: independent alarm warning visible`);
    await js(`document.getElementById('push-card-title').scrollIntoView({block:'start'})`);
    await sleep(200);
    await shot(`${loc}-mobile-03-notifications-version`);
    await viewport(1440, 900, false);
    await sleep(300);
    await clickText('.nav-item', today);
    await sleep(300);
    await shot(`${loc}-desktop-01-today`);
  }
  console.log('PASS 3: PT-PT / EN / ES-ES — Today, More, notifications + version cards, alarm warning; account card hidden in demo');

  // 4. No uncaught errors
  assert.deepEqual(consoleErrors.filter(Boolean), [], `console errors: ${consoleErrors.join(' | ')}`);
  console.log('PASS 4: no uncaught exceptions or console errors');
  console.log(`\nV5.0 demo smoke: 4 checks passed${SHOTS ? `; screenshots in ${SHOTS}` : ''}`);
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
