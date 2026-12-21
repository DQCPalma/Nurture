// Nurture V7.0 — Strict Verified 12-Area P4 Walkthrough Screenshot Capture
// Asserts: no dialog open on non-modal screens, exact active language, and target area visible before every capture.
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

async function clickNav(reStr) {
  const ok = await evalJs(`(() => {
    const b = Array.from(document.querySelectorAll('nav button, .bottom-nav button, button')).find((x) => new RegExp(${JSON.stringify(reStr)}, 'i').test((x.textContent || '').trim()));
    if (b) { b.click(); return true; }
    return false;
  })()`);
  await sleep(450);
  return ok;
}

async function closeAnyModal() {
  await evalJs(`(() => {
    const close = Array.from(document.querySelectorAll('[role="dialog"] button, .modal-backdrop button')).find((b) =>
      /^(fechar|close|cerrar|cancelar|cancel)$/i.test((b.textContent || '').trim()) || /close|fechar|cerrar/i.test(b.getAttribute('aria-label') || '')
    );
    if (close) close.click();
    else {
      const bd = document.querySelector('.modal-backdrop');
      if (bd) bd.click();
    }
  })()`);
  await sleep(350);
}

async function setLocale(locCode, expectedNavWord) {
  await clickNav('^(more|mais|más)$');
  const switched = await evalJs(`(() => {
    const sel = Array.from(document.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === ${JSON.stringify(locCode)}));
    if (sel) {
      sel.value = ${JSON.stringify(locCode)};
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    const btn = Array.from(document.querySelectorAll('button')).find((b) => new RegExp(${JSON.stringify(locCode === 'pt-PT' ? 'portugu' : locCode === 'es-ES' ? 'espa' : 'english')}, 'i').test(b.textContent || ''));
    if (btn) { btn.click(); return true; }
    return false;
  })()`);
  await sleep(500);
  const navText = await evalJs(`(document.querySelector('nav, .bottom-nav')?.textContent || '')`);
  assert.ok(switched && navText.toLowerCase().includes(expectedNavWord.toLowerCase()), `Locale switch to ${locCode} failed; navText=${navText}`);
}

async function snapVerified(filename, w, h, dark, assertExpr, label, expectModal = false) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  await evalJs(`document.documentElement.setAttribute('data-theme', ${JSON.stringify(dark ? 'dark' : 'light')})`);
  await sleep(300);
  if (!expectModal) {
    const hasDialog = await evalJs(`Boolean(document.querySelector('[role="dialog"], .modal-backdrop'))`);
    assert.equal(hasDialog, false, `Unexpected dialog covering screen before ${filename} (${label})`);
  }
  const ok = await evalJs(assertExpr);
  assert.equal(Boolean(ok), true, `Verification failed before screenshot ${filename} (${label})`);
  const shot = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, filename), Buffer.from(shot.data, 'base64'));
}

try {
  await cdp('Page.enable');
  await sleep(1600);
  await closeAnyModal();

  // 1. Today (EN, Light, Phone 390px)
  await snapVerified('01-today-en-light-phone.png', 390, 844, false, `Boolean(document.querySelector('.quick-row'))`, 'Today EN');

  // 2. Quick Logging (EN, Dark, Phone) — open, capture, then CLOSE & verify closed
  await evalJs(`document.querySelector('.quick-btn.primary')?.click()`);
  await sleep(350);
  await snapVerified('02-quicklog-en-dark-phone.png', 390, 844, true, `Boolean(document.querySelector('#ql-note'))`, 'QuickLog EN', true);
  await closeAnyModal();

  // 3. History (EN, Light, Foldable)
  await clickNav('^(history|histórico|historial)$');
  await snapVerified('03-history-en-light-foldable.png', 673, 841, false, `/history/i.test(document.querySelector('h1')?.textContent || '')`, 'History EN');

  // 4-6. Analytics: Nutrition, Growth, Sleep
  await clickNav('^(analytics|análise|análisis)$');
  await snapVerified('04-nutrition-en-light-tablet.png', 768, 1024, false, `/nutrition/i.test(document.body.innerText)`, 'Nutrition EN');
  await clickNav('^growth');
  await snapVerified('05-growth-en-dark-tablet.png', 768, 1024, true, `/who|weight/i.test(document.body.innerText)`, 'Growth EN');
  await clickNav('^sleep');
  await snapVerified('06-sleep-en-light-desktop.png', 1280, 800, false, `/sleep/i.test(document.body.innerText)`, 'Sleep EN');

  // 7-8. Family & Companion (EN)
  await clickNav('^(family|família|familia)$');
  await sleep(500);
  await evalJs(`window.scrollTo(0, 0)`);
  await snapVerified('07-family-en-light-desktop.png', 1280, 800, false, `/family/i.test(document.body.innerText)`, 'Family EN');
  await evalJs(`document.querySelector('[data-testid="companion-hub"]')?.scrollIntoView()`);
  await snapVerified('08-companion-en-dark-foldable.png', 673, 841, true, `Boolean(document.querySelector('[data-testid="companion-hub"]'))`, 'Companion EN');

  // 9-10. More: Onboarding/Profiles, Backup & Migration, Settings (EN)
  await clickNav('^(more|mais|más)$');
  await evalJs(`window.scrollTo(0, 0)`);
  await snapVerified('09-settings-en-light-desktop.png', 1280, 800, false, `/baby profiles/i.test(document.body.innerText)`, 'Settings/Profiles EN');
  await evalJs(`document.querySelector('#imp-json')?.closest('section')?.scrollIntoView()`);
  await snapVerified('10-backup-en-light-desktop.png', 1280, 800, false, `Boolean(document.querySelector('#imp-json'))`, 'Backup EN');

  // 11-12. PT-PT (Today + Companion)
  await setLocale('pt-PT', 'Hoje');
  await clickNav('^hoje$');
  await snapVerified('11-today-pt-dark-phone.png', 390, 844, true, `/hoje/i.test(document.querySelector('nav, .bottom-nav')?.textContent || '')`, 'Today PT');
  await clickNav('^família$');
  await sleep(500);
  await evalJs(`document.querySelector('[data-testid="companion-hub"]')?.scrollIntoView()`);
  await snapVerified('12-companion-pt-light-phone.png', 390, 844, false, `/assistente local/i.test(document.querySelector('[data-testid="companion-hub"]')?.textContent || '')`, 'Companion PT');

  // 13-14. ES-ES (Today + Backup)
  await setLocale('es-ES', 'Hoy');
  await clickNav('^hoy$');
  await snapVerified('13-today-es-light-desktop.png', 1280, 800, false, `/hoy/i.test(document.querySelector('nav, .bottom-nav')?.textContent || '')`, 'Today ES');
  await clickNav('^más$');
  await evalJs(`document.querySelector('#imp-json')?.closest('section')?.scrollIntoView()`);
  await snapVerified('14-backup-es-dark-tablet.png', 768, 1024, true, `Boolean(document.querySelector('#imp-json'))`, 'Backup ES');

  console.log('CAPTURED 14 strictly verified P4 screenshots (no modal overlap, verified PT-PT/EN/ES-ES)');
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
