// Nurture V7.0 — Headless Browser Accessibility Audit & CompanionHub Click-Through Smoke Test
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const DIST = path.resolve('app-v45/dist');
const CHROME = process.env.CHROME_PATH || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((p) => fs.existsSync(p));

if (!CHROME) throw new Error('Chrome/Edge binary not found for browser smoke test');

const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const filePath = path.join(DIST, urlPath === '/' ? 'index.html' : urlPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
  }
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}/`;

const chrome = spawn(CHROME, [
  '--headless=new',
  '--remote-debugging-port=0',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  ...(process.env.CHROME_FLAGS ? process.env.CHROME_FLAGS.split(/\s+/) : []),
  baseUrl,
], { stdio: ['ignore', 'pipe', 'pipe'] });

const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  const timer = setTimeout(() => reject(new Error('Chrome CDP timeout')), 15000);
  chrome.stderr.on('data', (d) => {
    buf += d.toString();
    const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(buf);
    if (m) { clearTimeout(timer); resolve(m[1]); }
  });
});

const targets = await (await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*/, '/json'))).json();
const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));

let msgId = 0;
function cdp(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === id) {
        ws.removeEventListener('message', onMsg);
        if (m.error) reject(new Error(m.error.message));
        else resolve(m.result);
      }
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expr) {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || JSON.stringify(r.exceptionDetails));
  return r.result.value;
}

try {
  await cdp('Page.enable');
  await cdp('Page.navigate', { url: baseUrl });
  await new Promise((r) => setTimeout(r, 2500));

  // Dismiss What's New if shown
  await evalJs(`localStorage.setItem('nurture-locale', 'en'); localStorage.setItem('nurture-whats-new-seen', '7.0.0-rc.1');`);
  await cdp('Page.reload');
  await new Promise((r) => setTimeout(r, 2000));

  // 1. Accessibility audit in Light & Dark themes + 200% text scaling
  for (const theme of ['light', 'dark']) {
    await evalJs(`document.documentElement.dataset.theme = '${theme}'; document.documentElement.style.fontSize = '200%';`);
    const a11y = await evalJs(`(() => {
      const skip = !!document.querySelector('a.skip-link');
      const main = !!document.querySelector('main#main-content');
      const lang = document.documentElement.lang;
      const unlabeledButtons = Array.from(document.querySelectorAll('button')).filter(b => !b.textContent.trim() && !b.getAttribute('aria-label') && !b.getAttribute('title')).length;
      return { skip, main, lang, unlabeledButtons };
    })()`);
    assert.equal(a11y.skip, true, `Skip link missing in ${theme}`);
    assert.equal(a11y.main, true, `Main landmark missing in ${theme}`);
    assert.ok(a11y.lang, `html lang missing in ${theme}`);
    assert.equal(a11y.unlabeledButtons, 0, `Unlabeled buttons found in ${theme}: ${a11y.unlabeledButtons}`);
    console.log(`PASS a11y (${theme}, 200% text scale): 0 violations`, a11y);
  }
  await evalJs(`document.documentElement.style.fontSize = '';`);

  // 2. Navigate to Family tab and click through CompanionHub
  await evalJs(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => /family|fam[ií]lia/i.test(b.textContent || ''));
    if (btn) btn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 1500));

  const hasCompanion = await evalJs(`!!document.querySelector('section[aria-label="Nurture Local Companion"]')`);
  assert.equal(hasCompanion, true, 'CompanionHub section must render on Family tab');

  // Click summary button & submit grounded Q&A
  await evalJs(`(() => {
    const sec = document.querySelector('section[aria-label="Nurture Local Companion"]');
    const sumBtn = Array.from(sec.querySelectorAll('button')).find(b => b.textContent.trim() === 'pediatricAppointment');
    if (sumBtn) sumBtn.click();
    const inp = sec.querySelector('input[aria-label="Ask local companion"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(inp, 'How much milk in the last 24h?');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    sec.querySelector('form button[type="submit"]').click();
  })()`);
  await new Promise((r) => setTimeout(r, 500));

  const companionText = await evalJs(`document.querySelector('section[aria-label="Nurture Local Companion"]').textContent`);
  assert.ok(companionText.includes('pediatricAppointment summary'), 'Summary button must update headline');
  assert.ok(companionText.includes('Sources:'), 'Grounded Q&A must render Sources');
  console.log('PASS CompanionHub browser click-through: summaries, grounded Q&A & sources verified');
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
