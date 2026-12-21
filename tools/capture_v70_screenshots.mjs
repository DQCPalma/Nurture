// Nurture V7.0 — Real Synthetic Screenshot Capture (Phone, Foldable, Tablet, Desktop)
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
  const fn = (e) => {
    const d = JSON.parse(e.data);
    if (d.id === i) { ws.removeEventListener('message', fn); d.error ? rej(d.error) : res(d.result); }
  };
  ws.addEventListener('message', fn);
  ws.send(JSON.stringify({ id: i, method, params }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  await cdp('Page.enable');
  await sleep(1600);
  await cdp('Runtime.evaluate', { expression: `(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /^(fechar|close|cerrar)$/i.test((x.textContent || '').trim())); if (b) b.click(); })()` });
  await sleep(400);
  for (const [name, w, h] of [['phone-today', 390, 844], ['foldable-today', 673, 841], ['tablet-today', 768, 1024], ['desktop-today', 1280, 800]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
    await sleep(300);
    const shot = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(shot.data, 'base64'));
  }
  console.log('CAPTURED 4 real synthetic screenshots in docs/screenshots/v70/');
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
