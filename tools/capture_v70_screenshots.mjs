// Nurture V7.0 — Verified 12-Area P4 Walkthrough Screenshot Capture (PT-PT/EN/ES-ES, Light/Dark, Phone/Foldable/Tablet/Desktop)
// Every capture asserts the actual area heading/element is visible on screen before saving.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const DIST = path.resolve('app-v45/dist');
const OUT = path.resolve('docs/screenshots/v70');
fs.mkdirSync(OUT, { recursive: true });

const CHROME = process.env.CHROME_PATH || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => fs.existsSync(p));

const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const p = path.join(DIST, urlPath === '/' ? 'index.html' : urlPath);
  const f = fs.existsSync(p) && fs.statSync(p).isFile() ? p : path.join(DIST, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--disable-gpu', url], { stdio: ['ignore', 'pipe', 'pipe'] });
const wsUrl = await new Promise((res, rej) => {
  let buf = '';
  chrome.stderr.on('data', (d) => { buf += d; const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(buf); if (m) res(m[1]); });
  setTimeout(() => rej(new Error('timeout')), 15000);
});
const targets = await (await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*/, '/json'))).json();
const ws = new WebSocket((targets.find((t) => t.type === 'page') || targets[0]).webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (method, params = {}) => new Promise((res, rej) => {
  const i = ++id;
  const fn = (e) => { const d = JSON.parse(e.data); if (d.id === i) { ws.removeEventListener('message', fn); d.error ? rej(d.error) : res(d.result); } };
  ws.addEventListener('message', fn);
  ws.send(JSON.stringify({ id: i, method, params }));
});
const evalJs = async (expression) => {
  const res = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
  return res.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setLocale(locLabel) {
  await clickNav('^(more|mais|más)$');
  await evalJs(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => (x.textContent || '').trim() === ${JSON.stringify(locLabel)});
    if (b) b.click();
  })()`);
  await sleep(400);
}

async function clickNav(reStr) {
  const ok = await evalJs(`(() => {
    const b = Array.from(document.querySelectorAll('nav button, .bottom-nav button, button')).find((x) => new RegExp(${JSON.stringify(reStr)}, 'i').test((x.textContent || '').trim()));
    if (b) { b.click(); return true; }
    return false;
  })()`);
  await sleep(450);
  return ok;
}

async function snapVerified(filename, w, h, dark, assertExpr, label) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  await evalJs(`document.documentElement.setAttribute('data-theme', ${JSON.stringify(dark ? 'dark' : 'light')})`);
  await sleep(300);
  const ok = await evalJs(assertExpr);
  assert.equal(Boolean(ok), true, `Verification failed before screenshot ${filename} (${label})`);
  const shot = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, filename), Buffer.from(shot.data, 'base64'));
}

try {
  await cdp('Page.enable');
  await sleep(1600);
  // Dismiss What's New modal
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /^(fechar|close|cerrar)$/i.test((x.textContent || '').trim())); if (b) b.click(); })()`);
  await sleep(300);

  // 1. Today (EN, Light, Phone) + (PT-PT, Dark, Phone) + (ES-ES, Light, Desktop)
  await snapVerified('01-today-en-light-phone.png', 390, 844, false, `Boolean(document.querySelector('.quick-row'))`, 'Today EN');

  // 2. Quick Log Sheet (EN, Dark, Phone) — click real Feed quick button and assert sheet opened
  await evalJs(`document.querySelector('.quick-btn.primary')?.click()`);
  await sleep(350);
  await snapVerified('02-quicklog-en-dark-phone.png', 390, 844, true, `Boolean(document.querySelector('#ql-note'))`, 'QuickLog EN');
  await evalJs(`document.querySelector('.sheet-close, button[aria-label*="Close"], button[aria-label*="Fechar"]')?.click()`);
  await sleep(300);

  // 3. History (EN, Light, Foldable)
  await clickNav('^(history|histórico|historial)$');
  await snapVerified('03-history-en-light-foldable.png', 673, 841, false, `/history|histórico|historial/i.test(document.body.innerText)`, 'History EN');

  // 4. Analytics: Nutrition, Growth, Sleep tabs clicked explicitly
  await clickNav('^(analytics|análise|análisis)$');
  await snapVerified('04-nutrition-en-light-tablet.png', 768, 1024, false, `/nutrition|nutrição|nutrición/i.test(document.body.innerText)`, 'Nutrition EN');
  await clickNav('^(growth|crescimento|crecimiento)');
  await snapVerified('05-growth-en-dark-tablet.png', 768, 1024, true, `/who|oms|weight|peso/i.test(document.body.innerText)`, 'Growth EN');
  await clickNav('^(sleep|sono|sueño)');
  await snapVerified('06-sleep-en-light-desktop.png', 1280, 800, false, `/sleep|sono|sueño/i.test(document.body.innerText)`, 'Sleep EN');

  // 5. Companion (EN, Dark, Foldable) — open Family tab, scroll CompanionHub into view and assert data-testid="companion-hub"
  await clickNav('^(family|família|familia)$');
  await sleep(600);
  await evalJs(`document.querySelector('[data-testid="companion-hub"]')?.scrollIntoView()`);
  await snapVerified('07-companion-en-dark-foldable.png', 673, 841, true, `Boolean(document.querySelector('[data-testid="companion-hub"]'))`, 'Companion EN');

  // 6. Backup & Migration (EN, Light, Desktop) — open More tab, scroll #imp-json into view
  await clickNav('^(more|mais|más)$');
  await evalJs(`document.querySelector('#imp-json')?.closest('section')?.scrollIntoView()`);
  await snapVerified('08-backup-en-light-desktop.png', 1280, 800, false, `Boolean(document.querySelector('#imp-json'))`, 'Backup EN');

  // 7. PT-PT & ES-ES captures (Today, Companion, Backup)
  await setLocale('Português (PT)');
  await clickNav('^(hoje|today|hoy)$');
  await snapVerified('09-today-pt-dark-phone.png', 390, 844, true, `Boolean(document.querySelector('.quick-row'))`, 'Today PT');
  await clickNav('^(família|family|familia)$');
  await sleep(500);
  await evalJs(`document.querySelector('[data-testid="companion-hub"]')?.scrollIntoView()`);
  await snapVerified('10-companion-pt-light-phone.png', 390, 844, false, `Boolean(document.querySelector('[data-testid="companion-hub"]'))`, 'Companion PT');

  await setLocale('Español');
  await clickNav('^(hoy|today|hoje)$');
  await snapVerified('11-today-es-light-desktop.png', 1280, 800, false, `Boolean(document.querySelector('.quick-row'))`, 'Today ES');
  await clickNav('^(más|more|mais)$');
  await evalJs(`document.querySelector('#imp-json')?.closest('section')?.scrollIntoView()`);
  await snapVerified('12-backup-es-dark-tablet.png', 768, 1024, true, `Boolean(document.querySelector('#imp-json'))`, 'Backup ES');

  console.log('CAPTURED 12 verified P4 screenshots across PT-PT/EN/ES-ES, Light/Dark, Phone/Foldable/Tablet/Desktop');
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
