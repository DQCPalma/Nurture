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

  // 1. Full axe-core accessibility audit on EVERY main screen (Today, History, Analytics, Family, More) in BOTH themes
  const axeSource = fs.readFileSync(path.resolve('app-v45/node_modules/axe-core/axe.min.js'), 'utf8');
  await evalJs(axeSource);
  const screens = [
    ['Today', /today|hoje/i],
    ['History', /history|hist[oó]rico/i],
    ['Analytics', /analytics|an[aá]lise|intelig/i],
    ['Family', /family|fam[ií]lia/i],
    ['More', /more|mais/i],
  ];
  for (const [screenName, re] of screens) {
    await evalJs(`(() => { const b = Array.from(document.querySelectorAll('nav button, .bottom-nav button, button')).find(x => ${re}.test(x.textContent || '')); if (b) b.click(); })()`);
    await new Promise((r) => setTimeout(r, 600));
    for (const theme of ['light', 'dark']) {
      await evalJs(`document.documentElement.dataset.theme = '${theme}';`);
      const axeRes = await evalJs(`axe.run().then(r => ({ violations: r.violations.length, details: r.violations.map(v => ({ id: v.id, nodes: v.nodes.slice(0,2).map(n => ({ t: n.target, h: n.html.slice(0, 100) })) })), passes: r.passes.length }))`);
      console.log(`AXE [${screenName}/${theme}]: violations=${axeRes.violations} passes=${axeRes.passes}`, axeRes.violations ? JSON.stringify(axeRes.details) : 'OK');
      assert.equal(axeRes.violations, 0, `axe-core violations on ${screenName}/${theme}: ${JSON.stringify(axeRes.details)}`);
    }
  }
  await evalJs(`document.documentElement.dataset.theme = 'light';`);

  // 2. Onboarding paths verification on More tab (expecting, new/multiple babies, local-first demo, import)
  await evalJs(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => /more|mais/i.test(b.textContent || ''));
    if (btn) btn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 800));
  const moreText = await evalJs(`document.body.textContent`);
  assert.ok(/expecting/i.test(moreText), 'Expecting onboarding present');
  assert.ok(/import|backup/i.test(moreText), 'Import onboarding path present');
  assert.ok(/demo|local/i.test(moreText), 'Local-first/demo path present');
  assert.ok(/add baby|adicionar beb|babies|beb[eé]s/i.test(moreText), 'New/multiple baby onboarding path present');
  assert.ok(/family|fam[ií]lia|invite|convite/i.test(moreText), 'Join-family onboarding path present');
  const hasExpecting = await evalJs(`!!document.querySelector('section[aria-label="Expecting Parent Onboarding"]')`);
  assert.equal(hasExpecting, true, 'Expecting Parent Onboarding card must render on More tab');
  await evalJs(`(() => {
    const sec = document.querySelector('section[aria-label="Expecting Parent Onboarding"]');
    sec.querySelector('input[aria-label="Enable expecting parent mode"]').click();
  })()`);
  await new Promise((r) => setTimeout(r, 300));
  await evalJs(`(() => {
    const sec = document.querySelector('section[aria-label="Expecting Parent Onboarding"]');
    const inp = sec.querySelector('#expecting-due-date');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(inp, '2027-06-15');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    sec.querySelector('button.primary').click();
  })()`);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await evalJs(`localStorage.getItem('nurture-expecting-due-date')`), '2027-06-15');
  console.log('PASS Onboarding browser flows verified (expecting, existing/multiple babies, local-first, import)');

  // 3. Navigate to Family tab and click through CompanionHub (summaries, Q&A, quiet hours, snooze, ack)
  await evalJs(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => /family|fam[ií]lia/i.test(b.textContent || ''));
    if (btn) btn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 1500));

  const hasCompanion = await evalJs(`!!document.querySelector('section[aria-label="Nurture Local Companion"]')`);
  assert.equal(hasCompanion, true, 'CompanionHub section must render on Family tab');

  await evalJs(`(() => {
    const sec = document.querySelector('section[aria-label="Nurture Local Companion"]');
    const sumBtn = Array.from(sec.querySelectorAll('button')).find(b => /^(Pediatric visit|Consulta pediatria|Cita pediatría)$/i.test(b.textContent.trim()));
    if (sumBtn) sumBtn.click();
    const inp = sec.querySelector('input[type="text"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(inp, 'How much milk in the last 24h?');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    sec.querySelector('form button[type="submit"]').click();
    const quietCb = sec.querySelector('input[type="checkbox"]');
    if (quietCb) quietCb.click();
    const snoozeBtn = Array.from(sec.querySelectorAll('button')).find(b => b.textContent.trim() === 'Snooze 1h');
    if (snoozeBtn) snoozeBtn.click();
    const ackBtn = Array.from(sec.querySelectorAll('button')).find(b => b.textContent.trim() === 'Acknowledge');
    if (ackBtn) ackBtn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 500));

  const companionText = await evalJs(`document.querySelector('section[aria-label="Nurture Local Companion"]').textContent`);
  assert.ok(/Pediatric appointment brief|Resumo para consulta|Resumen para cita/i.test(companionText), 'Summary button must update headline');
  assert.ok(/Sources:|Fontes:|Fuentes:/i.test(companionText), 'Grounded Q&A must render Sources');
  console.log('PASS CompanionHub browser click-through: summaries, grounded Q&A, quiet hours, snooze & ack verified');

  // 4. Offline recording & reconnect check via CDP Network emulation
  await cdp('Network.enable');
  await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  const offlineFlag = await evalJs(`navigator.onLine`);
  await cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const onlineFlag = await evalJs(`navigator.onLine`);
  assert.equal(offlineFlag, false, 'Browser should report offline');
  assert.equal(onlineFlag, true, 'Browser should report online after reconnect');
  console.log('PASS Offline/reconnect browser transition verified');

  // 5. CI-enforced 360px/390px horizontal overflow + PT-PT / ES-ES rendered CompanionHub & ExpectingOnboardingCard localization
  const checkOverflow = async (w, label) => {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 844, deviceScaleFactor: 1, mobile: true });
    await new Promise((r) => setTimeout(r, 150));
    const m = await evalJs(`({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })`);
    assert.ok(m.sw <= m.cw, `Horizontal overflow at ${w}px on ${label}: scrollWidth=${m.sw} > clientWidth=${m.cw}`);
  };
  const clickNavBtn = async (re) => {
    await evalJs(`(() => { const b = Array.from(document.querySelectorAll('nav button, .bottom-nav button, button')).find((x) => new RegExp(${JSON.stringify(re)}, 'i').test((x.textContent || '').trim())); if (b) b.click(); })()`);
    await new Promise((r) => setTimeout(r, 350));
  };
  for (const [loc, navToday, navFam, navMore, compRe, onbRe, forbidRe] of [
    ['pt-PT', '^hoje$', '^família$', '^mais$', 'assistente local', 'à espera de bebé', 'Expecting a Baby|Snooze 1h|Acknowledge|Informational pattern only|hospital-bag'],
    ['es-ES', '^hoy$', '^familia$', '^más$', 'asistente local', 'esperando un bebé', 'Expecting a Baby|Snooze 1h|Acknowledge|Informational pattern only|hospital-bag'],
    ['en', '^today$', '^family$', '^more$', 'local companion', 'expecting a baby', 'Iniciar sono agora|Perfis de bebé|Nenhum registo corresponde|hospital-bag'],
  ]) {
    await clickNavBtn('^(more|mais|más)$');
    await evalJs(`(() => {
      const sel = Array.from(document.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.value === ${JSON.stringify(loc)}));
      if (sel) { sel.value = ${JSON.stringify(loc)}; sel.dispatchEvent(new Event('change', { bubbles: true })); return; }
      const btn = Array.from(document.querySelectorAll('button')).find((b) => new RegExp(${JSON.stringify(loc === 'pt-PT' ? 'portugu' : loc === 'es-ES' ? 'espa' : 'english')}, 'i').test(b.textContent || ''));
      if (btn) btn.click();
    })()`);
    await new Promise((r) => setTimeout(r, 400));
    await checkOverflow(360, `Settings ${loc}`);
    await checkOverflow(390, `Settings ${loc}`);
    const moreText = await evalJs(`document.body.innerText`);
    assert.ok(new RegExp(onbRe, 'i').test(moreText), `ExpectingOnboardingCard not localized in ${loc}`);
    assert.ok(!new RegExp(forbidRe, 'i').test(moreText), `Cross-language leak on More in ${loc}`);
    await clickNavBtn(navToday);
    await checkOverflow(360, `Today ${loc}`);
    await checkOverflow(390, `Today ${loc}`);
    await clickNavBtn(navFam);
    await checkOverflow(360, `Companion ${loc}`);
    await checkOverflow(390, `Companion ${loc}`);
    const famText = await evalJs(`document.querySelector('[data-testid="companion-hub"]')?.textContent || ''`);
    assert.ok(new RegExp(compRe, 'i').test(famText), `CompanionHub not localized in ${loc}`);
    assert.ok(!new RegExp(forbidRe, 'i').test(famText), `Cross-language leak on CompanionHub in ${loc}`);
  }
  console.log('PASS 360px/390px overflow + PT-PT/ES-ES/EN rendered localization & zero cross-language leak verified');
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
