// Nurture V5.5 — Synthetic Universal Migration & Reconciliation Tests
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const U = require('../src/v44/migration/universalReconciliation.js');
const FCVault = require('../www/vault42.js');

const PASS = 'Synthetic-V55-Migration-2026!';
const baseBaby = { id: 'b1', name: 'Synthetic Baby', birth: '2026-06-01T08:30', sex: 'M', feeding: 'mixed', interval: 180 };
const fullState = {
  version: 1,
  active: 'b1',
  theme: 'light',
  babies: [baseBaby],
  entries: [
    { id: 'e1', baby: 'b1', type: 'feed', at: '2026-12-17T08:00', method: 'formula', ml: 150, pee: 'yes', poo: 'no', note: 'Morning' },
    { id: 'e2', baby: 'b1', type: 'feed', at: '2026-12-17T11:00', method: 'formula', ml: 0, pee: 'unknown', poo: 'unknown', note: 'Refused bottle (zero ml)' },
  ],
  measures: [{ id: 'm1', baby: 'b1', at: '2026-12-10T09:00', weight: 7450, length: 66.5, head: 43.2, note: 'Checkup' }],
  appointments: [{ id: 'a1', baby: 'b1', at: '2026-12-28T11:00', title: 'Pediatrician', note: '' }],
  observations: [{ id: 'o1', baby: 'b1', at: '2026-12-17T15:00', note: 'Calm' }],
  sleepTimers: {},
};

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('PASS:', name); }

await test('Encrypted .vault.csv parses authoritatively and re-import is 100% idempotent', async () => {
  const sealed = await FCVault.seal(fullState, PASS);
  const parsed = await U.parseUniversalSource(JSON.stringify(sealed), { password: PASS, vault: FCVault, fileName: 'nurture-backup-2026-12-20.vault.csv' });
  assert.equal(parsed.sourceFormat, 'encrypted_vault_csv');
  assert.equal(parsed.authoritative, true);
  const first = U.reconcileStates(null, parsed);
  assert.equal(first.report.added.entries, 2);
  assert.equal(first.report.added.measures, 1);
  // Idempotent re-import: zero duplicates added, existing baby matched not recreated
  const second = U.reconcileStates(first.merged, parsed);
  assert.equal(second.report.babiesMatched, 1);
  assert.equal(second.report.babiesAdded, 0);
  assert.equal(second.report.added.entries, 0);
  assert.equal(second.report.skippedDuplicates.entries, 2);
});

await test('Daily summary CSV is rejected and never imported as individual care events', async () => {
  const dailySummary = 'Data;Tomas;Leite (ml);Xixi;Cocó;Incompletos\n2026-12-17;6;780;5;2;0';
  await assert.rejects(U.parseUniversalSource(dailySummary), /Daily summary CSV cannot be imported/);
});

await test('Detailed CSV preserves zero vs missing vs unknown and supplements missing records', async () => {
  const detailedCsv = [
    '\uFEFFData/hora;Tipo;Método;ml;Minutos;Xixi;Cocó;Cor;Consistência;Título;Temperatura;Nota;Origem',
    '2026-12-17T08:00;feed;formula;150;;Sim;Não;;;;;Morning;local',
    '2026-12-17T14:00;feed;formula;0;;Não registado;;;;;;Zero ml test;local',
    '2026-12-17T16:00;sleep;;—;85;Não registado;Não registado;;;;;Afternoon nap;local',
  ].join('\r\n');
  const parsed = await U.parseUniversalSource(detailedCsv, { targetBabyId: 'b1' });
  assert.equal(parsed.sourceFormat, 'detailed_records_csv');
  assert.equal(parsed.state.entries[1].ml, 0, 'Zero ml must remain 0, not null');
  assert.equal(parsed.state.entries[1].pee, 'unknown');
  assert.equal(parsed.state.entries[2].minutes, 85);
  const rec = U.reconcileStates(fullState, parsed);
  assert.equal(rec.report.skippedDuplicates.entries, 1, 'Existing 08:00 feed skipped');
  assert.equal(rec.report.added.entries, 2, 'Two new records supplemented');
});

await test('Growth CSV detects conflicting measurement without silently overwriting', async () => {
  const growthCsv = 'Data;Peso g;Compr. cm;PC cm;Nota\n2026-12-10T09:00;7500;66.5;43.2;Different scale\n2026-12-18T09:00;7620;67.1;—;New checkup';
  const parsed = await U.parseUniversalSource(growthCsv, { targetBabyId: 'b1' });
  assert.equal(parsed.state.measures[1].head, null, 'Missing head circumference must be null');
  const rec = U.reconcileStates(fullState, parsed);
  assert.equal(rec.report.conflicts.length, 1, 'Conflicting 2026-12-10 measurement flagged');
  assert.equal(rec.report.added.measures, 1, 'New 2026-12-18 measurement added');
  assert.equal(rec.merged.measures.find((m) => m.id === 'm1').weight, 7450, 'Original measurement preserved');
});

await test('Appointments CSV imports cleanly', async () => {
  const aptCsv = 'Data;Título;Nota\n2026-12-28T11:00;Pediatrician;\n2027-01-15T10:00;Vaccination;Bring booklet';
  const parsed = await U.parseUniversalSource(aptCsv, { targetBabyId: 'b1' });
  const rec = U.reconcileStates(fullState, parsed);
  assert.equal(rec.report.skippedDuplicates.appointments, 1);
  assert.equal(rec.report.added.appointments, 1);
});

console.log(`\nALL V5.5 UNIVERSAL MIGRATION TESTS PASSED (${passed}/${passed})`);
