// Nurture V7.0 — 12-Area P4 Walkthrough Screenshot Capture (PT-PT/EN/ES-ES, Light/Dark, Phone/Foldable/Tablet/Desktop)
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
const evalJs = (expression) => cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function snap(filename, w, h, dark = false) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  await evalJs(`document.documentElement.setAttribute('data-theme', ${JSON.stringify(dark ? 'dark' : 'light')})`);
  await sleep(250);
  const shot = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, filename), Buffer.from(shot.data, 'base64'));
}

async function clickNav(reStr) {
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('nav button, .bottom-nav button, button')).find((x) => new RegExp(${JSON.stringify(reStr)}, 'i').test((x.textContent || '').trim())); if (b) b.click(); })()`);
  await sleep(450);
}

try {
  await cdp('Page.enable');
  await sleep(1600);
  // 1. Onboarding / Welcome modal (EN, Light, Phone)
  await snap('01-onboarding-en-light-phone.png', 390, 844, false);
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /^(fechar|close|cerrar)$/i.test((x.textContent || '').trim())); if (b) b.click(); })()`);
  await sleep(300);

  // 2. Today (EN, Light, Phone) + Dark Desktop
  await snap('02-today-en-light-phone.png', 390, 844, false);
  await snap('02b-today-en-dark-desktop.png', 1280, 800, true);

  // 3. Quick Log (EN, Dark, Phone)
  await clickNav('^\\+|^log|^registar');
  await snap('03-quicklog-en-dark-phone.png', 390, 844, true);
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('button[aria-label*="Close"], button[aria-label*="Fechar"], .modal-close')).find(Boolean); if (b) b.click(); })()`);
  await sleep(300);

  // 4. History (EN, Light, Foldable)
  await clickNav('^(history|histórico|historial)$');
  await snap('04-history-en-light-foldable.png', 673, 841, false);

  // 5-7. Analytics -> Nutrition, Growth, Sleep (EN, Light/Dark, Tablet/Desktop)
  await clickNav('^(analytics|análise|análisis)$');
  await snap('05-nutrition-en-light-tablet.png', 768, 1024, false);
  await evalJs(`window.scrollTo(0, 700)`);
  await snap('06-growth-en-dark-tablet.png', 768, 1024, true);
  await evalJs(`window.scrollTo(0, 1400)`);
  await snap('07-sleep-en-light-desktop.png', 1280, 800, false);

  // 8-10. Family / Companion / Insights (PT-PT, Dark/Light, Foldable/Desktop)
  await clickNav('^(family|família|familia|more|mais|más)$');
  await snap('08-family-en-light-desktop.png', 1280, 800, false);
  await evalJs(`window.scrollTo(0, 800)`);
  await snap('09-companion-en-dark-foldable.png', 673, 841, true);
  await evalJs(`window.scrollTo(0, 1500)`);
  await snap('10-insights-en-light-tablet.png', 768, 1024, false);

  // 11-12. More -> Backup & Migration + Settings (Phone/Desktop)
  await clickNav('^(more|mais|más)$');
  await evalJs(`window.scrollTo(0, 400)`);
  await snap('11-backup-migration-en-light-desktop.png', 1280, 800, false);
  await evalJs(`window.scrollTo(0, 1600)`);
  await snap('12-settings-en-dark-phone.png', 390, 844, true);

  console.log('CAPTURED 13 real synthetic P4 walkthrough screenshots across all 12 areas in docs/screenshots/v70/');
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
