// Nurture V5.3 — headless Chrome smoke: synthetic multi-caregiver Family hub. SHOTS=dir saves screenshots.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../app-v45/dist', import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.PORT || 4184);
const CDP_PORT = Number(process.env.CDP_PORT || 9234);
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
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nurture-v53-cdp-'));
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
  const clickTestId = (tid) =>
    js(`(() => { const b=document.querySelector('[data-testid=${JSON.stringify(tid)}]'); if(!b) return false; b.click(); return true; })()`);

  const exists = (tid) => js(`!!document.querySelector('[data-testid="${tid}"]')`);
  const text = (tid) => js(`document.querySelector('[data-testid="${tid}"]')?.innerText || ''`);
  const type = (tid, value) => js(`(() => { const e=document.querySelector('[data-testid="${tid}"]'); const p=e.tagName==='TEXTAREA'?HTMLTextAreaElement:e.tagName==='SELECT'?HTMLSelectElement:HTMLInputElement;
    Object.getOwnPropertyDescriptor(p.prototype,'value').set.call(e,${JSON.stringify(value)}); e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true})); return true; })()`);
  const until = async (expr, msg) => {
    for (let i = 0; i < 40; i++) { if (await js(expr)) return; await sleep(100); }
    assert.fail(msg);
  };
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const VERSION = fs.readFileSync(new URL('../../src/v44/version.js', import.meta.url), 'utf8').match(/APP_VERSION: '([^']+)'/)[1];
  const TABS = ['overview', 'handover', 'briefing', 'timeline', 'tasks', 'ask'];
  const open = async (loc, theme, w, h, mobile) => {
    await js(`localStorage.setItem('nurture-locale', ${JSON.stringify(loc)}); localStorage.setItem('nurture-theme', ${JSON.stringify(theme)}); localStorage.setItem('nurture-whats-new-seen', ${JSON.stringify(VERSION)})`);
    await viewport(w, h, mobile);
    await load();
    assert.ok(await clickTestId('open-family'), `${loc}: family entry card`);
    await until(`!!document.querySelector('[data-testid="family-hub"]')`, `${loc}: hub rendered`);
  };

  await viewport(412, 915, true);
  await load();

  // 1. Every section in three languages, three sizes, both themes
  for (const [loc, theme, w, h, mobile] of [['pt-PT', 'light', 360, 800, true], ['en', 'dark', 768, 1024, false], ['es-ES', 'light', 1440, 900, false], ['pt-PT', 'dark', 412, 915, true]]) {
    await open(loc, theme, w, h, mobile);
    assert.equal(await js(`document.querySelector('[data-testid="freshness"]').dataset.state`), 'simulated', 'demo never claims a real sync');
    for (const tab of TABS) {
      assert.ok(await clickTestId(`family-tab-${tab}`));
      await sleep(150);
      assert.ok(await exists(`family-${tab}`), `${loc}: ${tab}`);
      const body = await js(`document.querySelector('[data-testid="family-hub"]').innerText`);
      assert.ok(!/fh_[a-z]|undefined|NaN|\[object/.test(body), `${loc} ${tab}: raw key or broken value`);
      assert.ok(await js(`document.documentElement.scrollWidth <= window.innerWidth + 1`), `${loc} ${tab}: horizontal overflow`);
      await shot(`${loc}-${theme}-${w}-${tab}`);
    }
  }
  console.log('PASS 1: six sections in PT-PT/EN/ES, mobile/tablet/desktop, light/dark, no overflow');

  // 2. One caregiver leaves a note; another reads and confirms it
  await open('en', 'light', 1280, 900, false);
  await clickTestId('family-tab-handover');
  await type('demo-caregiver', 'Mother (Demo)');
  await type('handover-note', 'Smoke handover note');
  await sleep(100);
  await clickTestId('save-handover');
  await until(`document.querySelector('[data-testid="handover-list"]')?.innerText.includes('Smoke handover note')`, 'handover note saved');
  const row = `[...document.querySelectorAll('[data-testid="handover-list"] > li')].find((x) => x.innerText.includes('Smoke handover note'))`;
  assert.equal(await js(`!!${row}.querySelector('[data-testid="ack-handover"]')`), false, 'author cannot confirm their own note');
  await type('demo-caregiver', 'Grandmother (Demo)');
  await sleep(150);
  await js(`${row}.querySelector('[data-testid="ack-handover"]').click()`);
  await until(`/Read by: Grandmother \\(Demo\\)/.test(${row}.innerText)`, 'acknowledgement recorded');
  console.log('PASS 2: handover note and acknowledgement between two synthetic caregivers');

  // 3. Shared task
  await clickTestId('family-tab-tasks');
  await sleep(150);
  await type('task-text', 'Smoke task');
  await sleep(100);
  await clickTestId('add-task');
  await until(`document.querySelector('[data-testid="task-list"]')?.innerText.includes('Smoke task')`, 'task added');
  await js(`document.querySelector('button[aria-label="Complete: Smoke task"]').click()`);
  await until(`!!document.querySelector('button[aria-label="Reopen: Smoke task"]')`, 'task completed');
  console.log('PASS 3: task created and completed');

  // 4. Sharing is private by default; printing and answers work; duplicates are flagged; babies stay separate
  await clickTestId('family-tab-briefing');
  await sleep(150);
  const babyName = await js(`document.querySelector('[data-testid="family-hub"] .page-sub').innerText.split(' · ')[0]`);
  assert.ok(!(await text('share-preview')).includes(babyName), 'name excluded by default');
  await js(`document.querySelector('.fh-check input').click()`);
  await sleep(100);
  assert.ok((await text('share-preview')).includes(babyName), 'name included on request');
  await js(`window.print = () => { window.__printed = document.body.classList.contains('fh-printing'); window.dispatchEvent(new Event('afterprint')); }`);
  await clickTestId('print-summary');
  assert.equal(await js(`window.__printed && !document.body.classList.contains('fh-printing')`), true);
  if (process.env.SHOTS) {
    await js(`document.body.classList.add('fh-printing')`);
    const pdf = await send('Page.printToPDF', {});
    fs.writeFileSync(path.join(process.env.SHOTS, 'print.pdf'), Buffer.from(pdf.data, 'base64'));
    await js(`document.body.classList.remove('fh-printing')`);
  }
  await clickTestId('family-tab-ask');
  await sleep(100);
  await type('ask-input', 'When was the last feed?');
  await sleep(100);
  await clickTestId('ask-submit');
  await until(`/Last recorded feed/.test(document.querySelector('[data-testid="ask-answer"]')?.innerText || '')`, 'factual answer');
  await type('ask-input', 'When should the next feed be?');
  await sleep(100);
  await clickTestId('ask-submit');
  await until(`/care guidance/.test(document.querySelector('[data-testid="ask-answer"]')?.innerText || '')`, 'care advice declined');
  await clickTestId('family-tab-overview');
  await sleep(100);
  assert.ok(await exists('possible-duplicates'), 'repeated record flagged');
  await js(`document.querySelector('[data-testid="family-overview"] .chip[aria-pressed="false"]').click()`);
  await sleep(200);
  await clickTestId('family-tab-tasks');
  await sleep(150);
  assert.ok(!(await text('family-tasks')).includes('Smoke task'), 'tasks do not leak to another baby');
  console.log('PASS 4: private sharing, print, local answers, duplicate flag, baby separation');

  // 5. Nothing leaves the browser
  const outside = await js(`performance.getEntriesByType('resource').map((r) => r.name).filter((n) => !n.startsWith(location.origin) && !n.startsWith('data:') && !n.startsWith('blob:'))`);
  assert.deepEqual(outside, [], 'no external requests');
  assert.deepEqual(consoleErrors.filter(Boolean), [], `console errors: ${consoleErrors.join(' | ')}`);
  console.log('PASS 5: no external requests and no console errors');
  console.log('\nV5.3 Family hub browser smoke: 5 checks passed');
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
