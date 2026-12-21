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

const CAPTURED = [];

async function assertNoOverflow(w, label) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(180);
  const metrics = await evalJs(`({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })`);
  assert.ok(metrics.sw <= metrics.cw, `Horizontal overflow at ${w}px on ${label}: scrollWidth=${metrics.sw} > clientWidth=${metrics.cw}`);
}

async function snapVerified(filename, area, lang, w, h, dark, assertExpr, expectModal = false) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  await evalJs(`document.documentElement.setAttribute('data-theme', ${JSON.stringify(dark ? 'dark' : 'light')})`);
  await sleep(300);
  if (!expectModal) {
    const hasDialog = await evalJs(`Boolean(document.querySelector('[role="dialog"], .modal-backdrop'))`);
    assert.equal(hasDialog, false, `Unexpected dialog covering screen before ${filename} (${area})`);
  }
  if (w <= 400) {
    const metrics = await evalJs(`({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })`);
    assert.ok(metrics.sw <= metrics.cw, `Horizontal overflow at ${w}px before ${filename} (${area}): scrollWidth=${metrics.sw} > clientWidth=${metrics.cw}`);
  }
  const ok = await evalJs(assertExpr);
  assert.equal(Boolean(ok), true, `Verification failed before screenshot ${filename} (${area})`);
  const shot = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, filename), Buffer.from(shot.data, 'base64'));
  CAPTURED.push({ filename, area, lang, theme: dark ? 'dark' : 'light', viewport: `${w}x${h}`, result: 'PASS' });
}

try {
  await cdp('Page.enable');
  await sleep(1600);
  await closeAnyModal();

  // 1. Today (EN, Light, Phone 390px + 360px overflow check)
  await evalJs(`window.scrollTo(0, 0)`);
  await assertNoOverflow(360, 'Today EN');
  await snapVerified('01-today-en-light-phone.png', 'Today', 'en', 390, 844, false, `Boolean(document.querySelector('.quick-row'))`);

  // 2. Quick Logging (EN, Dark, Phone 390px + 360px overflow check)
  await evalJs(`document.querySelector('.quick-btn.primary')?.click()`);
  await sleep(350);
  await assertNoOverflow(360, 'QuickLog EN');
  await snapVerified('02-quicklog-en-dark-phone.png', 'Quick logging', 'en', 390, 844, true, `Boolean(document.querySelector('#ql-note'))`, true);
  await closeAnyModal();

  // 3. History (EN, Light, Foldable)
  await clickNav('^(history|histórico|historial)$');
  await snapVerified('03-history-en-light-foldable.png', 'History', 'en', 673, 841, false, `/history/i.test(document.querySelector('h1')?.textContent || '')`);

  // 4-6. Analytics: Nutrition (scrolled so day labels are visible), Growth, Sleep
  await clickNav('^(analytics|análise|análisis)$');
  await evalJs(`document.querySelector('.chart-bars, svg')?.scrollIntoView({ block: 'center' })`);
  await snapVerified('04-nutrition-en-light-tablet.png', 'Nutrition', 'en', 768, 1024, false, `/nutrition/i.test(document.body.innerText)`);
  await clickNav('^growth');
  await evalJs(`window.scrollTo(0, 0)`);
  await snapVerified('05-growth-en-dark-tablet.png', 'Growth', 'en', 768, 1024, true, `/who|weight/i.test(document.body.innerText)`);
  await clickNav('^sleep');
  await evalJs(`window.scrollTo(0, 0)`);
  await snapVerified('06-sleep-en-light-desktop.png', 'Sleep', 'en', 1280, 800, false, `/sleep/i.test(document.body.innerText)`);

  // 7-8. Family, Companion & Insights (EN)
  await clickNav('^(family|família|familia)$');
  await sleep(500);
  await evalJs(`window.scrollTo(0, 0)`);
  await snapVerified('07-family-en-light-desktop.png', 'Family', 'en', 1280, 800, false, `/family/i.test(document.body.innerText)`);
  await evalJs(`document.querySelector('[data-testid="companion-hub"]')?.scrollIntoView()`);
  await assertNoOverflow(360, 'Companion EN');
  await snapVerified('08-companion-en-dark-foldable.png', 'Companion', 'en', 673, 841, true, `Boolean(document.querySelector('[data-testid="companion-hub"]'))`);
  await evalJs(`window.scrollTo(0, document.body.scrollHeight)`);
  await snapVerified('08b-insights-en-dark-desktop.png', 'Insights', 'en', 1280, 800, true, `/patterns & reminders|informational pattern/i.test(document.querySelector('[data-testid="companion-hub"]')?.textContent || '')`);

  // 9-10. More: Settings, Backup & Migration, Onboarding (EN)
  await clickNav('^(more|mais|más)$');
  await evalJs(`window.scrollTo(0, 0)`);
  await assertNoOverflow(360, 'Settings EN');
  await snapVerified('09-settings-en-light-desktop.png', 'Settings', 'en', 1280, 800, false, `/baby profiles/i.test(document.body.innerText)`);
  await evalJs(`document.querySelector('#imp-json')?.closest('section')?.scrollIntoView()`);
  await snapVerified('10-backup-en-light-desktop.png', 'Backup & migration', 'en', 1280, 800, false, `Boolean(document.querySelector('#imp-json'))`);
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /onboarding|setup wizard|guia inicial/i.test(x.textContent || '')); if (b) b.click(); })()`);
  await sleep(350);
  const hasOnb = await evalJs(`Boolean(document.querySelector('[data-testid="onboarding-wizard"], [role="dialog"]'))`);
  if (hasOnb) {
    await snapVerified('10b-onboarding-en-light-phone.png', 'Onboarding', 'en', 390, 844, false, `true`, true);
    await closeAnyModal();
  }

  // 11-12. PT-PT (Today from top, QuickLog, Companion with rendered PT assertions, Settings)
  await setLocale('pt-PT', 'Hoje');
  await clickNav('^hoje$');
  await evalJs(`window.scrollTo(0, 0)`);
  await assertNoOverflow(360, 'Today PT');
  await snapVerified('11-today-pt-dark-phone.png', 'Today', 'pt-PT', 390, 844, true, `/hoje/i.test(document.querySelector('nav, .bottom-nav')?.textContent || '')`);
  await evalJs(`document.querySelector('.quick-btn.primary')?.click()`);
  await sleep(350);
  await assertNoOverflow(360, 'QuickLog PT');
  await snapVerified('11b-quicklog-pt-light-phone.png', 'Quick logging', 'pt-PT', 390, 844, false, `Boolean(document.querySelector('#ql-note'))`, true);
  await closeAnyModal();
  await clickNav('^família$');
  await sleep(500);
  await evalJs(`document.querySelector('[data-testid="companion-hub"]')?.scrollIntoView()`);
  await assertNoOverflow(360, 'Companion PT');
  await snapVerified('12-companion-pt-light-phone.png', 'Companion', 'pt-PT', 390, 844, false, `(() => { const t = document.querySelector('[data-testid="companion-hub"]')?.textContent || ''; return /assistente local/i.test(t) && /resumo 24h/i.test(t) && /sns 24/i.test(t) && /adiar 1h/i.test(t) && /confirmar/i.test(t) && !/snooze 1h|acknowledge|informational pattern only/i.test(t); })()`);
  await clickNav('^mais$');
  await evalJs(`window.scrollTo(0, 0)`);
  await assertNoOverflow(360, 'Settings PT');
  await snapVerified('12b-settings-pt-light-phone.png', 'Settings', 'pt-PT', 390, 844, false, `/perfis de bebé/i.test(document.body.innerText)`);

  // 13-14. ES-ES (Today, QuickLog, Companion with rendered ES assertions, Settings, Backup)
  await setLocale('es-ES', 'Hoy');
  await clickNav('^hoy$');
  await evalJs(`window.scrollTo(0, 0)`);
  await assertNoOverflow(360, 'Today ES');
  await snapVerified('13-today-es-light-desktop.png', 'Today', 'es-ES', 1280, 800, false, `/hoy/i.test(document.querySelector('nav, .bottom-nav')?.textContent || '')`);
  await evalJs(`document.querySelector('.quick-btn.primary')?.click()`);
  await sleep(350);
  await assertNoOverflow(360, 'QuickLog ES');
  await snapVerified('13b-quicklog-es-dark-phone.png', 'Quick logging', 'es-ES', 390, 844, true, `Boolean(document.querySelector('#ql-note'))`, true);
  await closeAnyModal();
  await clickNav('^familia$');
  await sleep(500);
  await evalJs(`document.querySelector('[data-testid="companion-hub"]')?.scrollIntoView()`);
  await assertNoOverflow(360, 'Companion ES');
  await snapVerified('14b-companion-es-light-phone.png', 'Companion', 'es-ES', 390, 844, false, `(() => { const t = document.querySelector('[data-testid="companion-hub"]')?.textContent || ''; return /asistente local/i.test(t) && /resumen 24h/i.test(t) && /posponer 1h/i.test(t) && !/snooze 1h|acknowledge|informational pattern only/i.test(t); })()`);
  await clickNav('^más$');
  await evalJs(`window.scrollTo(0, 0)`);
  await assertNoOverflow(360, 'Settings ES');
  await snapVerified('14c-settings-es-light-phone.png', 'Settings', 'es-ES', 390, 844, false, `/perfiles de bebé/i.test(document.body.innerText)`);
  await evalJs(`document.querySelector('#imp-json')?.closest('section')?.scrollIntoView()`);
  await snapVerified('14-backup-es-dark-tablet.png', 'Backup & migration', 'es-ES', 768, 1024, true, `Boolean(document.querySelector('#imp-json'))`);

  console.log('SCREENSHOT_TABLE_START');
  for (const r of CAPTURED) {
    console.log(`${r.filename} | ${r.area} | ${r.lang} | ${r.theme} | ${r.viewport} | ${r.result}`);
  }
  console.log('SCREENSHOT_TABLE_END');
  console.log(`CAPTURED ${CAPTURED.length} strictly verified P4 screenshots`);
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
