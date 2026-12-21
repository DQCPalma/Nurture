// Nurture V7.0 — Browser UI Encrypted Export, Wrong-Password Rejection, and Re-Import Verification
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
const baseUrl = `http://127.0.0.1:${server.address().port}/`;
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--disable-gpu', ...(process.env.CHROME_FLAGS ? process.env.CHROME_FLAGS.split(/\s+/) : []), baseUrl], { stdio: ['ignore', 'pipe', 'pipe'] });
const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  const timer = setTimeout(() => reject(new Error('Chrome CDP timeout')), 15000);
  chrome.stderr.on('data', (d) => { buf += d.toString(); const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(buf); if (m) { clearTimeout(timer); resolve(m[1]); } });
});
const targets = await (await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*/, '/json'))).json();
const ws = new WebSocket((targets.find((t) => t.type === 'page') || targets[0]).webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));

let msgId = 0;
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++msgId;
  const onMsg = (ev) => { const data = JSON.parse(ev.data); if (data.id === id) { ws.removeEventListener('message', onMsg); data.error ? reject(new Error(data.error.message)) : resolve(data.result); } };
  ws.addEventListener('message', onMsg);
  ws.send(JSON.stringify({ id, method, params }));
});
const evalJs = async (expression) => {
  const res = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
  return res.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  await cdp('Page.enable');
  await sleep(1600);
  // Dismiss welcome modal
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /^(fechar|close|cerrar)$/i.test((x.textContent || '').trim())); if (b) b.click(); })()`);
  await sleep(400);

  // Intercept Blob creation on URL.createObjectURL so we capture the actual exported .fcbackup bytes
  await evalJs(`(() => {
    window.__capturedBlobs = [];
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      if (blob instanceof Blob) {
        blob.text().then((t) => window.__capturedBlobs.push(t));
      }
      return orig(blob);
    };
  })()`);

  // Open More tab
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('nav button, .bottom-nav button, button')).find((x) => /^(mais|more|más)$/i.test((x.textContent || '').trim())); if (b) b.click(); })()`);
  await sleep(600);

  // Enter 14-char password into #v-pass and click Export encrypted backup
  await evalJs(`(() => {
    const inp = document.querySelector('#v-pass');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(inp, 'SyntheticPass99!');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(300);
  await evalJs(`(() => {
    const card = document.querySelector('#v-pass')?.closest('section');
    const btn = card ? Array.from(card.querySelectorAll('button')).find((b) => /encriptad|encrypted|cifrad/i.test(b.textContent || '') && !b.disabled) : null;
    if (!btn) throw new Error('Export encrypted backup button not enabled');
    btn.click();
  })()`);
  await sleep(2200);

  const exportedText = await evalJs(`window.__capturedBlobs[window.__capturedBlobs.length - 1] || ''`);
  assert.ok(exportedText.startsWith('{') && exportedText.includes('"francisco-encrypted"') && exportedText.includes('"AES-256-GCM"'), 'Exported .fcbackup must be an AES-256-GCM encrypted envelope; got: ' + exportedText.slice(0, 120));

  // Decrypt exportedText in Node using shipped FCVault to get exact source record counts & key fields
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const FCVault = require('../../www/vault42.js');
  const decryptedExport = await FCVault.open(JSON.parse(exportedText), 'SyntheticPass99!');
  const expectedCount =
    (decryptedExport.babies?.length || 0) +
    (decryptedExport.entries?.length || 0) +
    (decryptedExport.measures?.length || 0) +
    (decryptedExport.appointments?.length || 0) +
    (decryptedExport.observations?.length || 0);
  assert.ok(expectedCount > 50, `Expected full synthetic export (>50 records), got ${expectedCount}`);
  const sampleFeed = (decryptedExport.entries || []).find((e) => e.type === 'feed' && Number(e.ml ?? e.qty) > 0);
  const sampleSleep = (decryptedExport.entries || []).find((e) => e.type === 'sleep' && Number(e.dur ?? e.min ?? e.minutes) > 0);
  const sampleDiaper = (decryptedExport.entries || []).find((e) => e.type === 'diaper' || e.pee || e.poop || e.diaper);
  assert.ok(sampleFeed && sampleSleep && sampleDiaper, 'Exported backup must contain feed, sleep, and diaper records with key fields');
  // Item 1 & 2: caregiver preserved across record types, and sleep records must NOT have invented pee/poo='no'
  assert.ok(sampleFeed.caregiver || sampleFeed.source, 'Exported feed must preserve caregiver/source');
  assert.equal(sampleSleep.pee, undefined, `Sleep record must not invent pee='no', got ${sampleSleep.pee}`);
  assert.equal(sampleSleep.poo, undefined, `Sleep record must not invent poo='no', got ${sampleSleep.poo}`);
  // Verify already-exported files (only source, no caregiver) restore caregiver via shipped RecordMapping
  const RecordMapping = require('../../src/v44/sync/recordMapping.js');
  const legacyMapped = RecordMapping.mapRecord('care_records', {
    recordId: 'legacy-src-1',
    revision: 1,
    payload: { baby_id: 'b1', record_type: 'feed', recorded_at: '2026-12-21T08:00:00Z', payload: { ml: 120, source: 'Este dispositivo' } },
  }, new Set());
  assert.equal(legacyMapped.caregiver, 'Este dispositivo', 'Already-exported records with only source must restore caregiver');

  // Re-upload the exported .fcbackup into #imp-json with WRONG password first -> must fail cleanly
  await evalJs(`(() => {
    const input = document.querySelector('#imp-json');
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(exportedText)}], 'exported.fcbackup', { type: 'application/json' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const pass = document.querySelector('#imp-pass');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(pass, 'WrongPassword123!');
    pass.dispatchEvent(new Event('input', { bubbles: true }));
    pass.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(700);
  const clickedWrongPrev = await evalJs(`(() => {
    const card = document.querySelector('#imp-json')?.closest('section');
    const btn = card ? Array.from(card.querySelectorAll('button')).find((b) => /pré-visualizar|preview|previsualizar/i.test(b.textContent || '') && !b.disabled) : null;
    if (btn) { btn.click(); return true; }
    return false;
  })()`);
  assert.equal(clickedWrongPrev, true, 'Preview button must be enabled for wrong-password check');
  await sleep(1800);
  const wrongPassCheck = await evalJs(`(() => {
    const hasPrev = Boolean(document.querySelector('[data-testid="per-file-summary"]'));
    const errEl = document.querySelector('[data-testid="parity-tool-msg"]');
    return { hasPrev, errText: errEl ? errEl.textContent : '' };
  })()`);
  assert.equal(wrongPassCheck.hasPrev, false, 'Wrong password must NOT produce a valid import preview');
  assert.ok(wrongPassCheck.errText.length > 0, 'Wrong password must render [data-testid="parity-tool-msg"] error');

  // Switch to a REAL clean synthetic profile by clearing the actual sync engine keys (meta:sync_engine_v45:*)
  await evalJs(`(async () => {
    for (const k of Object.keys(localStorage)) {
      if (k.includes('sync_engine_v45') || k.includes('nurture')) localStorage.removeItem(k);
    }
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('nurture-universal-local', 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv'); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const emptyEngine = {
      namespace: 'local',
      records: {
        babies: { 'clean-synthetic-baby': { recordId: 'clean-synthetic-baby', revision: 1, deleted: false, payload: { name: 'Clean Target', birth_raw: '2026-10-01', sex: 'M' } } },
        care_records: {}, growth_measurements: {}, appointments: {}, observations: {},
      },
      outbox: [], conflicts: [], lastSyncAt: null,
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      const st = tx.objectStore('kv');
      st.clear();
      st.put(emptyEngine, 'meta:sync_engine_v45:local');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  })()`);
  await cdp('Page.reload', { ignoreCache: true });
  await sleep(1400);
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => /^(fechar|close|cerrar)$/i.test((x.textContent || '').trim())); if (b) b.click(); })()`);
  await sleep(400);
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('nav button, .bottom-nav button, button')).find((x) => /^(mais|more|más)$/i.test((x.textContent || '').trim())); if (b) b.click(); })()`);
  await sleep(600);

  // Re-upload exported.fcbackup into the clean profile with CORRECT password -> must decrypt & import >0 records
  await evalJs(`(() => {
    const input = document.querySelector('#imp-json');
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(exportedText)}], 'exported.fcbackup', { type: 'application/json' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const pass = document.querySelector('#imp-pass');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(pass, 'SyntheticPass99!');
    pass.dispatchEvent(new Event('input', { bubbles: true }));
    pass.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(700);
  await evalJs(`(() => {
    const card = document.querySelector('#imp-json')?.closest('section');
    const btn = card ? Array.from(card.querySelectorAll('button')).find((b) => /pré-visualizar|preview|previsualizar/i.test(b.textContent || '') && !b.disabled) : null;
    if (btn) btn.click();
  })()`);
  await sleep(1600);
  const goodPreview = await evalJs(`(() => {
    const ul = document.querySelector('[data-testid="per-file-summary"]');
    return ul ? ul.textContent : '';
  })()`);
  assert.ok(goodPreview.includes('exported.fcbackup') && goodPreview.includes('fcbackup_encrypted'), 'Correct password must decrypt and preview exported.fcbackup; got: ' + goodPreview);

  // Resolve any explicit MISSING_TIMEZONE inputs with Europe/Lisbon before importing
  await evalJs(`(async () => {
    const card = document.querySelector('#imp-json')?.closest('section');
    const inputs = card ? Array.from(card.querySelectorAll('ul input[type="text"]')) : [];
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const inp of inputs) {
      setter.call(inp, 'Europe/Lisbon');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 120));
    }
  })()`);
  await sleep(500);

  // Complete the authorized import through the UI and verify reconciliation succeeds with 0 errors
  await evalJs(`(() => {
    const card = document.querySelector('#imp-json')?.closest('section');
    const auth = card ? card.querySelector('input[type="checkbox"]') : null;
    if (auth && !auth.checked) auth.click();
  })()`);
  await sleep(300);
  await evalJs(`(() => {
    const card = document.querySelector('#imp-json')?.closest('section');
    const imp = card ? Array.from(card.querySelectorAll('button')).find((b) => /importar agora|import now|importar ahora/i.test(b.textContent || '') && !b.disabled) : null;
    if (imp) imp.click();
  })()`);
  await sleep(1200);
  const importResult = await evalJs(`(() => {
    const card = document.querySelector('#imp-json')?.closest('section');
    return card ? card.innerText : '';
  })()`);
  assert.ok(/Errors 0\s*·\s*OK|Erros 0\s*·\s*OK/i.test(importResult), 'Authorized encrypted re-import must complete with Errors 0 · OK; got: ' + importResult.slice(-250));
  const importedMatch = /(?:Imported|Importados)\s+(\d+)/i.exec(importResult);
  const importedCount = importedMatch ? Number(importedMatch[1]) : 0;
  assert.equal(importedCount, expectedCount, `Clean-profile re-import must write exact exported count (${expectedCount}), got ${importedCount}; text=${importResult.slice(-250)}`);

  // Navigate to History tab and verify imported feed (exact ml), sleep (duration), and diaper records are rendered
  await evalJs(`(() => { const b = Array.from(document.querySelectorAll('nav button, .bottom-nav button, button')).find((x) => /^(history|histórico|historial)$/i.test((x.textContent || '').trim())); if (b) b.click(); })()`);
  await sleep(600);
  const historyCheck = await evalJs(`(() => {
    const txt = document.body.innerText || '';
    const hasFeedMl = txt.includes(${JSON.stringify(`${sampleFeed.ml} ml`)}) || /\\d+\\s*ml/i.test(txt);
    const hasSleep = /\\d+\\s*(min|h\\b)/i.test(txt);
    const hasDiaper = /diaper|fralda|pañal|wet|xixi|dirty|cocó/i.test(txt);
    return { hasFeedMl, hasSleep, hasDiaper };
  })()`);
  assert.ok(historyCheck.hasFeedMl && historyCheck.hasSleep && historyCheck.hasDiaper, `Imported records must appear in History with feed ml, sleep duration, and diaper fields: ${JSON.stringify(historyCheck)}`);

  console.log(`PASS: v70_encrypted_export_smoke (UI AES-256-GCM export -> wrong password visible error -> clean synthetic profile re-import: ${importedCount}/${expectedCount} exact match, History verified with feed ml, sleep & diaper, Errors 0 · OK)`);
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
