// Nurture V7.0 — Real Browser-to-Persistence Multi-File Migration Smoke Test
// Fails if only the first file in a multi-file batch is processed, or if daily summaries become care events.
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
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    const onMsg = (ev) => {
      const data = JSON.parse(ev.data);
      if (data.id === id) {
        ws.removeEventListener('message', onMsg);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data.result);
      }
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression) {
  const res = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
  return res.result?.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DETAILED_CSV = '\uFEFF' + [
  'Bebé;Data;Hora;Dia;Idade (dias);Tipo;Descrição;Método;Quantidade (ml);Duração (min);Xixi;Cocó;Cor;Consistência;Temperatura (°C);Nota;Origem',
  'Bebé Sintético;2026-10-01;08:30;Qui;45;Alimentação;Biberão;Fórmula;120;;Não;Não;;;;Primeira toma;manual',
  'Bebé Sintético;2026-10-01;11:00;Qui;45;Fralda;Fralda;;;;Sim;Sim;Amarelo;Pastoso;;Fralda manhã;manual',
].join('\n');

const GROWTH_CSV = '\uFEFF' + [
  'Bebé;Data;Idade (dias);Peso (g);Comprimento (cm);Perímetro cefálico (cm);Peso · percentil OMS;Comprimento · percentil OMS;PC · percentil OMS;Nota',
  'Bebé Sintético;2026-10-01;45;4850;56,5;38,2;50;52;48;Pesagem síntese',
].join('\n');

const APPOINTMENTS_CSV = '\uFEFF' + [
  'Bebé;Data;Hora;Tipo;Título;Nota',
  'Bebé Sintético;2026-10-05;10:15;Pediatria;Consulta 2 meses;Levar boletim',
].join('\n');

const DAILY_SUMMARY_CSV = '\uFEFF' + [
  'Bebé;Data;Total Leite (ml);Nº Tomas;Fraldas Xixi;Fraldas Cocó',
  'Bebé Sintético;2026-10-01;720;6;6;2',
].join('\n');

try {
  await cdp('Page.enable');
  await sleep(1800);

  // Dismiss any welcome / what's new modal if present
  await evalJs(`(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    const closeBtn = btns.find((b) => /^(fechar|close|cerrar)$/i.test((b.textContent || '').trim()));
    if (closeBtn) closeBtn.click();
  })()`);
  await sleep(400);

  // Navigate to More tab (where ParityTools lives)
  const openedMore = await evalJs(`(() => {
    const btns = Array.from(document.querySelectorAll('nav button, .bottom-nav button, button'));
    const more = btns.find((b) => /^(mais|more|más)$/i.test((b.textContent || '').trim()));
    if (more) { more.click(); return true; }
    return false;
  })()`);
  assert.equal(openedMore, true, 'Should open More tab');
  await sleep(800);

  // Upload all 4 synthetic files in a single batch into #imp-json
  const uploadedCount = await evalJs(`(async () => {
    const input = document.querySelector('#imp-json');
    if (!input) throw new Error('#imp-json not found');
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(DETAILED_CSV)}], 'detailed.csv', { type: 'text/csv' }));
    dt.items.add(new File([${JSON.stringify(GROWTH_CSV)}], 'growth.csv', { type: 'text/csv' }));
    dt.items.add(new File([${JSON.stringify(APPOINTMENTS_CSV)}], 'appointments.csv', { type: 'text/csv' }));
    dt.items.add(new File([${JSON.stringify(DAILY_SUMMARY_CSV)}], 'daily-summary.csv', { type: 'text/csv' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return input.files.length;
  })()`);
  assert.equal(uploadedCount, 4, 'All 4 files must be attached to #imp-json');
  await sleep(500);

  // Click Preview button
  const clickedPreview = await evalJs(`(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    const prev = btns.find((b) => /pré-visualizar|preview|previsualizar/i.test(b.textContent || '') && !b.disabled);
    if (prev) { prev.click(); return true; }
    return false;
  })()`);
  assert.equal(clickedPreview, true, 'Preview button should be enabled and clicked');
  await sleep(700);

  // Verify ALL 4 files appear in per-file summary (fails if only first file was processed)
  const summaryText = await evalJs(`(() => {
    const ul = document.querySelector('[data-testid="per-file-summary"]');
    const card = document.querySelector('#imp-json')?.closest('section');
    return ul ? ul.textContent : 'NO_UL:' + (card ? card.innerText : 'NO_CARD');
  })()`);
  assert.ok(summaryText.includes('detailed.csv'), 'detailed.csv must be in per-file summary; got: ' + summaryText);
  assert.ok(summaryText.includes('growth.csv'), 'growth.csv must be in per-file summary');
  assert.ok(summaryText.includes('appointments.csv'), 'appointments.csv must be in per-file summary');
  assert.ok(summaryText.includes('daily-summary.csv'), 'daily-summary.csv must be in per-file summary');
  assert.ok(summaryText.includes('reference only'), 'daily-summary.csv must be marked reference only');

  // Verify Import button is blocked before explicit baby mapping
  const blockedBeforeMapping = await evalJs(`(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    const imp = btns.find((b) => /importar agora|import now|importar ahora/i.test(b.textContent || ''));
    return Boolean(imp && imp.disabled);
  })()`);
  assert.equal(blockedBeforeMapping, true, 'Import must be blocked before explicit baby mapping and authorization');

  // Select explicit target baby mapping
  const mapped = await evalJs(`(() => {
    const sel = document.querySelector('select');
    if (!sel) return false;
    const opt = Array.from(sel.options).find((o) => o.value);
    if (!opt) return false;
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return opt.value;
  })()`);
  assert.ok(mapped, 'Should map source baby to an existing target baby');
  await sleep(600);

  // After explicit baby mapping, verify per-file counts include records from ALL 3 data files
  const mappedSummary = await evalJs(`(() => {
    const ul = document.querySelector('[data-testid="per-file-summary"]');
    return ul ? ul.textContent : '';
  })()`);
  assert.ok(mappedSummary.includes('+2 records'), 'detailed.csv must contribute 2 records after mapping; got: ' + mappedSummary);
  assert.ok(mappedSummary.includes('+1 records'), 'growth.csv and appointments.csv must contribute 1 record each after mapping; got: ' + mappedSummary);

  // Resolve any explicit AMBIGUOUS_OR_MISSING_TZ inputs with Europe/Lisbon
  await evalJs(`(async () => {
    const card = document.querySelector('#imp-json')?.closest('section');
    const inputs = card ? Array.from(card.querySelectorAll('ul input[type="text"]')) : [];
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const inp of inputs) {
      setter.call(inp, 'Europe/Lisbon');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 150));
    }
  })()`);
  await sleep(600);

  // Check authorization checkbox inside the backup card and click Import
  const imported = await evalJs(`(() => {
    const card = document.querySelector('#imp-json')?.closest('section');
    const auth = card ? card.querySelector('input[type="checkbox"]') : null;
    if (!auth) return false;
    auth.click();
    return auth.checked;
  })()`);
  assert.equal(imported, true, 'Authorization checkbox should be checked');
  await sleep(300);

  const clickedImport = await evalJs(`(() => {
    const card = document.querySelector('#imp-json')?.closest('section');
    const btns = card ? Array.from(card.querySelectorAll('button')) : [];
    const imp = btns.find((b) => /importar agora|import now|importar ahora/i.test(b.textContent || '') && !b.disabled);
    if (imp) { imp.click(); return 'CLICKED'; }
    return 'DISABLED:' + (card ? card.innerText.slice(-500) : '');
  })()`);
  assert.equal(clickedImport, 'CLICKED', 'Import button should be enabled after mapping + authorization; got: ' + clickedImport);
  await sleep(1200);

  // Verify reconciliation report confirms all 5 items (1 baby + 2 detailed + 1 growth + 1 appointment; 0 from daily summary) imported & verified
  const reconciliationText = await evalJs(`(() => {
    const card = document.querySelector('#imp-json')?.closest('section');
    return card ? card.innerText : '';
  })()`);
  assert.ok(
    /Expected 5\s*·\s*Imported 5\s*·\s*Resumed 0\s*·\s*Errors 0\s*·\s*OK/i.test(reconciliationText) ||
    /Esperados 5\s*·\s*Importados 5\s*·\s*Retomados 0\s*·\s*Erros 0\s*·\s*OK/i.test(reconciliationText),
    'Reconciliation report must confirm Expected 5 / Imported 5 / Errors 0 / OK; got: ' + reconciliationText.slice(-300)
  );

  // Re-upload the EXACT same 4-file batch and verify idempotency (4 duplicates excluded, +0 records across all 3 data files)
  await evalJs(`(async () => {
    const input = document.querySelector('#imp-json');
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(DETAILED_CSV)}], 'detailed.csv', { type: 'text/csv' }));
    dt.items.add(new File([${JSON.stringify(GROWTH_CSV)}], 'growth.csv', { type: 'text/csv' }));
    dt.items.add(new File([${JSON.stringify(APPOINTMENTS_CSV)}], 'appointments.csv', { type: 'text/csv' }));
    dt.items.add(new File([${JSON.stringify(DAILY_SUMMARY_CSV)}], 'daily-summary.csv', { type: 'text/csv' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(400);
  await evalJs(`(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    const prev = btns.find((b) => /pré-visualizar|preview|previsualizar/i.test(b.textContent || '') && !b.disabled);
    if (prev) prev.click();
  })()`);
  await sleep(600);
  await evalJs(`(() => {
    const sel = document.querySelector('select');
    const opt = sel ? Array.from(sel.options).find((o) => o.value) : null;
    if (sel && opt) {
      sel.value = opt.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
  await sleep(600);
  const idempotentText = await evalJs(`(() => {
    const card = document.querySelector('#imp-json')?.closest('section');
    return card ? card.innerText : '';
  })()`);
  assert.ok(idempotentText.includes('Duplicates excluded: 4'), 'Re-importing same 4-file batch must exclude 4 duplicates; got: ' + idempotentText.slice(0, 800));

  // Negative batch test: corrupt file + valid CSV in the same batch -> BOTH listed in per-file summary, import stays blocked
  await evalJs(`(async () => {
    const input = document.querySelector('#imp-json');
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(DETAILED_CSV)}], 'detailed.csv', { type: 'text/csv' }));
    dt.items.add(new File(['CORRUPT_BINARY_GARBAGE_%%%'], 'corrupt.csv', { type: 'text/csv' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(400);
  await evalJs(`(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    const prev = btns.find((b) => /pré-visualizar|preview|previsualizar/i.test(b.textContent || '') && !b.disabled);
    if (prev) prev.click();
  })()`);
  await sleep(600);
  const corruptBatch = await evalJs(`(() => {
    const ul = document.querySelector('[data-testid="per-file-summary"]');
    const card = document.querySelector('#imp-json')?.closest('section');
    const imp = card ? Array.from(card.querySelectorAll('button')).find((b) => /importar agora|import now|importar ahora/i.test(b.textContent || '')) : null;
    return { summary: ul ? ul.textContent : '', disabled: Boolean(imp && imp.disabled) };
  })()`);
  assert.ok(corruptBatch.summary.includes('detailed.csv') && corruptBatch.summary.includes('corrupt.csv'), 'Both valid and corrupt files must be listed (none omitted silently)');
  assert.equal(corruptBatch.disabled, true, 'Import must remain blocked when a batch contains a corrupt file');

  console.log('PASS: v70_multifile_migration_smoke (4-file batch persisted + 4/4 idempotent re-import + corrupt-file batch blocked with all files listed)');
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
