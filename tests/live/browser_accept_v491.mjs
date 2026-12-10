import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const DIST_DIR = fileURLToPath(new URL('../../app-v45/dist', import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 4179;
const CDP_PORT = 9229;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

let server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  let filePath = path.join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurture-cdp-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${userDataDir}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  'about:blank',
], { stdio: 'ignore' });

async function getWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Chrome CDP did not start');
}

function createCdp(ws) {
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || JSON.stringify(r.exceptionDetails));
    return r.result?.value;
  };
  return { send, evalJs };
}

try {
  const wsUrl = await getWsUrl();
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  const cdp = createCdp(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  const waitLoad = async (url) => {
    await cdp.send('Page.navigate', { url });
    for (let i = 0; i < 40; i++) {
      const ready = await cdp.evalJs(`document.readyState === 'complete' && (document.getElementById('root')?.innerText?.length || 0) > 40`);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    await new Promise((r) => setTimeout(r, 400));
  };

  // 1. PT-PT, EN, ES-ES language switching in synthetic demo
  await waitLoad(`http://127.0.0.1:${PORT}/?demo=1`);
  const setAndCheckLocale = async (loc, expectedWord) => {
    await cdp.evalJs(`localStorage.setItem('nurture-locale', ${JSON.stringify(loc)});`);
    await waitLoad(`http://127.0.0.1:${PORT}/?demo=1`);
    const info = await cdp.evalJs(`({ lang: document.documentElement.lang, text: document.body.innerText })`);
    assert.equal(info.lang, loc, `html lang should be ${loc}`);
    assert.ok(info.text.includes(expectedWord), `UI for ${loc} should include "${expectedWord}"`);
  };
  await setAndCheckLocale('pt-PT', 'Hoje');
  await setAndCheckLocale('en', 'Today');
  await setAndCheckLocale('es-ES', 'Hoy');
  console.log('BROWSER 1 PASS: PT-PT ("Hoje"), EN ("Today"), ES-ES ("Hoy") language switching verified.');

  // 2. PDF export in real browser (intercept Blob creation to verify %PDF- bytes)
  await cdp.evalJs(`
    window.__capturedPdf = null;
    const origCreate = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      if (blob && (blob.type === 'application/pdf' || blob.size > 2000)) {
        blob.arrayBuffer().then((ab) => {
          const u8 = new Uint8Array(ab);
          const hdr = String.fromCharCode(...u8.slice(0, 5));
          window.__capturedPdf = { size: u8.length, header: hdr, type: blob.type };
        });
      }
      return origCreate(blob);
    };
  `);
  // Click "Más" (More) nav button, then click PDF export button
  const pdfResult = await cdp.evalJs(`(async () => {
    const btns = [...document.querySelectorAll('button')];
    const moreBtn = btns.find((b) => /Más|More|Mais/i.test(b.innerText));
    if (moreBtn) moreBtn.click();
    await new Promise((r) => setTimeout(r, 400));
    const pdfBtn = [...document.querySelectorAll('button')].find((b) => /PDF/i.test(b.innerText));
    if (!pdfBtn) throw new Error('PDF button not found');
    pdfBtn.click();
    for (let i = 0; i < 40; i++) {
      if (window.__capturedPdf) return window.__capturedPdf;
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  })()`);
  assert.ok(pdfResult && pdfResult.header === '%PDF-' && pdfResult.size > 5000, `PDF export failed: ${JSON.stringify(pdfResult)}`);
  console.log(`BROWSER 2 PASS: PDF export generated real PDF (${pdfResult.size} bytes, header="${pdfResult.header}").`);

  // 3. Offline PWA restart (register SW v4.9.1 -> stop HTTP server -> reload -> verify app renders)
  await waitLoad(`http://127.0.0.1:${PORT}/`);
  const swInfo = await cdp.evalJs(`(async () => {
    if (!('serviceWorker' in navigator)) return { ok: false, reason: 'no sw' };
    const reg = await navigator.serviceWorker.ready;
    // Wait briefly for precache to complete
    for (let i = 0; i < 25; i++) {
      const keys = await caches.keys();
      if (keys.includes('nurture-universal-shell-v4.9.1')) {
        return { ok: true, state: reg.active?.state, caches: keys };
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    return { ok: false, caches: await caches.keys() };
  })()`);
  assert.equal(swInfo.ok, true, `SW v4.9.1 precache failed: ${JSON.stringify(swInfo)}`);

  // Reload once so SW controls the client, then kill HTTP server (TRUE offline!)
  await waitLoad(`http://127.0.0.1:${PORT}/`);
  await new Promise((r) => server.close(r));
  server = null;

  await cdp.send('Page.reload', { ignoreCache: false });
  await new Promise((r) => setTimeout(r, 1500));
  const offlineDom = await cdp.evalJs(`({ len: document.getElementById('root')?.innerText?.length || 0, title: document.title })`);
  assert.ok(offlineDom.len > 40, `Offline PWA restart failed: ${JSON.stringify(offlineDom)}`);
  console.log(`BROWSER 3 PASS: Offline PWA restart succeeded with SW cache nurture-universal-shell-v4.9.1 (domLen=${offlineDom.len}).`);

  ws.close();
} finally {
  if (server) server.close();
  chrome.kill();
  setTimeout(() => { try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {} }, 500);
}
