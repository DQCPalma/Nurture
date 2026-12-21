// Nurture V5.5.1 — Exact V4.3.11 CSV & Universal Migration/Reconciliation Synthetic Tests
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const U = require('../src/v44/migration/universalReconciliation.js');
const FCVault = require('../www/vault42.js');

const PASS = 'Synthetic-V551-Migration-2026!';
const baseBaby = { id: 'b1', name: 'Synthetic Baby', birth: '2026-06-01T08:30', sex: 'M', feeding: 'mixed', interval: 180 };
const fullState = {
  version: 1,
  active: 'b1',
  theme: 'light',
  babies: [baseBaby],
  entries: [
    { id: 'e1', baby: 'b1', type: 'feed', at: '2026-12-17T08:00', method: 'formula', ml: 150, pee: 'yes', poo: 'no', color: '', consistency: '', temperature: null, note: 'Morning' },
  ],
  measures: [{ id: 'm1', baby: 'b1', at: '2026-12-10', timeKnown: false, weight: 7450, length: 66.5, head: 43.2, note: 'Checkup' }],
  appointments: [{ id: 'a1', baby: 'b1', at: '2026-12-28T11:00', title: 'Pediatrician', note: '' }],
  observations: [{ id: 'o1', baby: 'b1', at: '2026-12-17T15:00', note: 'Calm' }],
  sleepTimers: { b1: { startedAt: '2026-12-17T20:00' } },
};

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('PASS:', name); }

await test('Exact V4.3.11 Detailed CSV header, BOM, PT types/methods, commas, DST ambiguity, malformed rows', async () => {
  const csv = [
    '\uFEFFBebé;Data;Hora;Dia;Idade (dias);Tipo;Descrição;Método;Quantidade (ml);Duração (min);Xixi;Cocó;Cor;Consistência;Temperatura (°C);Nota;Origem',
    '"Synthetic Baby";2026-12-17;08:00;Qui;199;Alimentação;"Leite adaptado";Fórmula;150;;Sim;Não;;;;"Morning";local',
    '"Synthetic Baby";2026-12-17;11:30;Qui;199;Alimentação;"Recusou biberão";Fórmula;0;;Pouco;Duvidoso;Amarelo;Mole;"36,8";"Zero ml; com ponto-e-vírgula";local',
    '"Synthetic Baby";2026-10-25;01:30;Dom;146;Sono;Sesta;;—;95;Não registado;Não registado;;;;"DST ambiguous";local',
    '"Synthetic Baby";INVALID_DATE;99:99;X;0;TipoDesconhecido;;;;;;;;;;;bad',
  ].join('\r\n');

  const parsed = await U.parseUniversalSource(csv, { babyMapping: { 'Synthetic Baby': 'b1' } });
  assert.equal(parsed.sourceFormat, 'detailed_records_csv');
  assert.equal(parsed.state.entries.length, 3);
  assert.equal(parsed.invalidRows.length, 1);
  assert.equal(parsed.warnings.some((w) => w.includes('DST ambiguous')), true);

  const zeroRec = parsed.state.entries[1];
  assert.equal(zeroRec.ml, 0, 'Zero ml must remain 0, not null');
  assert.equal(zeroRec.pee, 'little');
  assert.equal(zeroRec.poo, 'uncertain');
  assert.equal(zeroRec.color, 'Amarelo');
  assert.equal(zeroRec.consistency, 'Mole');
  assert.equal(zeroRec.temperature, 36.8);
  assert.equal(zeroRec.note, 'Zero ml; com ponto-e-vírgula');

  const rec = U.reconcileStates(fullState, parsed);
  assert.equal(rec.report.skippedDuplicates.entries, 1, 'Exact duplicate skipped');
  assert.equal(rec.report.added.entries, 2, 'Two new records added');
});

await test('Exact V4.3.11 Growth CSV: date-only without inventing time, decimal commas, conflict detection', async () => {
  const csv = [
    '\uFEFFBebé;Data;Idade (dias);Peso (g);Comprimento (cm);Perímetro cefálico (cm);Peso · percentil OMS;Comprimento · percentil OMS;PC · percentil OMS;Nota',
    'Synthetic Baby;2026-12-10;192;7500;"66,5";"43,2";55;60;50;Different scale',
    'Synthetic Baby;2026-12-18;200;7620;"67,1";—;56;61;—;New checkup',
  ].join('\n');

  const parsed = await U.parseUniversalSource(csv, { babyMapping: { 'Synthetic Baby': 'b1' } });
  assert.equal(parsed.sourceFormat, 'growth_csv');
  assert.equal(parsed.state.measures[1].at, '2026-12-18', 'Date-only must not invent time');
  assert.equal(parsed.state.measures[1].timeKnown, false);
  assert.equal(parsed.state.measures[1].length, 67.1);
  assert.equal(parsed.state.measures[1].head, null);

  const rec = U.reconcileStates(fullState, parsed);
  assert.equal(rec.report.conflicts.length, 1, 'Conflicting measurement flagged');
  assert.equal(rec.report.added.measures, 1);
  assert.equal(rec.merged.measures.find((m) => m.id === 'm1').weight, 7450, 'Original measurement preserved');
});

await test('Exact V4.3.11 Appointments CSV', async () => {
  const csv = [
    '\uFEFFBebé;Data;Hora;Tipo;Título;Nota',
    'Synthetic Baby;2026-12-28;11:00;Consulta;Pediatrician;',
    'Synthetic Baby;2027-01-15;10:30;Vacina;Vaccination;Bring booklet',
  ].join('\n');

  const parsed = await U.parseUniversalSource(csv, { babyMapping: { 'Synthetic Baby': 'b1' } });
  assert.equal(parsed.sourceFormat, 'appointments_csv');
  const rec = U.reconcileStates(fullState, parsed);
  assert.equal(rec.report.skippedDuplicates.appointments, 1);
  assert.equal(rec.report.added.appointments, 1);
});

await test('Never matches babies by name alone; blocks unmapped cross-baby imports', async () => {
  const csv = 'Bebé;Data;Hora;Tipo;Título;Nota\nOther Baby;2027-02-01;09:00;Consulta;Checkup;';
  const parsed = await U.parseUniversalSource(csv, {}); // no babyMapping, no targetBabyId
  const rec = U.reconcileStates(fullState, parsed);
  assert.equal(rec.report.added.appointments, 0);
  assert.equal(rec.report.unmappedBabies.length, 1);
});

await test('Empty CSV, Daily Summary rejection, Encrypted .vault.csv + sleepTimers, and PDF-assisted review', async () => {
  const emptyParsed = await U.parseUniversalSource('\uFEFFBebé;Data;Hora;Tipo;Título;Nota\n');
  assert.equal(emptyParsed.state.appointments.length, 0);
  assert.equal(emptyParsed.warnings.length, 1);

  const dailySummary = 'Data;Tomas;Leite (ml);Xixi;Cocó;Incompletos\n2026-12-17;6;780;5;2;0';
  await assert.rejects(U.parseUniversalSource(dailySummary), /Daily summary CSV cannot be imported/);

  const sealed = await FCVault.seal(fullState, PASS);
  const vaultParsed = await U.parseUniversalSource(JSON.stringify(sealed), { password: PASS, vault: FCVault, fileName: 'nurture-backup-2026-12-20.vault.csv' });
  assert.equal(vaultParsed.authoritative, true);
  const rec = U.reconcileStates(null, vaultParsed);
  assert.deepEqual(rec.merged.sleepTimers, fullState.sleepTimers);

  const pdfReview = U.buildPdfAssistedReview([{ at: '2026-12-19', type: 'feed', ml: 120 }], { targetBabyId: 'b1' });
  assert.equal(pdfReview.requiresExplicitReview, true);
  assert.equal(pdfReview.candidates[0].provenance, 'pdf_assisted_review');
});

await test('Multi-file reconciliation + actual persistence (incrementalSync) excludes duplicates and preserves fields', async () => {
  const Persistence = require('../src/v44/persistence/localAdapter.js');
  const Sync = require('../src/v44/sync/incrementalSync.js');
  const Mapping = require('../src/v44/sync/recordMapping.js');

  const csvDetailed = [
    '\uFEFFBebé;Data;Hora;Dia;Idade (dias);Tipo;Descrição;Método;Quantidade (ml);Duração (min);Xixi;Cocó;Cor;Consistência;Temperatura (°C);Nota;Origem',
    'Synthetic Baby;2026-12-19;09:15;Sáb;201;Alimentação;Leite;Fórmula;140;;Sim;Pouco;Amarelo;Pastoso;"36,6";Multi-file feed;local',
  ].join('\n');
  const csvGrowth = [
    '\uFEFFBebé;Data;Idade (dias);Peso (g);Comprimento (cm);Perímetro cefálico (cm);Peso · percentil OMS;Comprimento · percentil OMS;PC · percentil OMS;Nota',
    'Synthetic Baby;2026-12-19;201;7700;"67,4";"43,5";57;62;51;Multi-file growth',
  ].join('\n');

  const mapping = { 'Synthetic Baby': 'b1' };
  const p1 = await U.parseUniversalSource(csvDetailed, { babyMapping: mapping });
  const r1 = U.reconcileStates(fullState, p1, { babyMapping: mapping, allowCreateBabies: false });
  const p2 = await U.parseUniversalSource(csvGrowth, { babyMapping: mapping });
  const r2 = U.reconcileStates(r1.merged, p2, { babyMapping: mapping, allowCreateBabies: false });

  assert.equal(r1.addedItems.entries.length, 1);
  assert.equal(r2.addedItems.measures.length, 1);

  // Persist into actual incrementalSync engine
  const store = Persistence.createMemoryAdapter();
  const engine = Sync.createIncrementalSyncEngine({ persistence: store, namespace: 'acct:synth:fam:f1' });
  for (const e of r1.addedItems.entries) {
    await engine.mutateAndEnqueue({
      collection: 'care_records',
      recordId: e.id,
      action: 'upsert',
      payload: Mapping.buildRecordPayload({ collection: 'care_records', babyId: e.baby, type: e.type, at: e.at, method: e.method, ml: e.ml, note: e.note }, 'Synthetic'),
      idempotencyKey: `mig-${e.id}`,
    });
  }
  const mapped = Mapping.mapEngineRecords(engine);
  assert.equal(mapped.records.length, 1);
  assert.equal(mapped.records[0].ml, 140);
  assert.equal(mapped.records[0].at, '2026-12-19T09:15');

  // Re-importing same file produces 0 addedItems (duplicates excluded from import plan)
  const r1Again = U.reconcileStates(r2.merged, p1, { babyMapping: mapping, allowCreateBabies: false });
  assert.equal(r1Again.addedItems.entries.length, 0);
  assert.equal(r1Again.report.skippedDuplicates.entries, 1);
});

await test('P0 Multi-format batch (.fcbackup, .vault.csv, legacy JSON, CSV), wrong password, corrupt file, conflicts, and rejected rows', async () => {
  const FCVault = require('../www/vault42.js');
  const pass = 'SyntheticPass123!';
  const sealed = await FCVault.seal(fullState, pass);
  const fcbackupText = JSON.stringify(sealed);
  const vaultCsvText = FCVault.wrapRecoveryCsv ? FCVault.wrapRecoveryCsv(sealed) : `NURTURE_ENCRYPTED_BACKUP_CSV_V1\n${fcbackupText}`;
  const legacyJsonText = JSON.stringify(fullState);

  // 1. Valid .fcbackup, real wrapped .vault.csv, legacy JSON, and CSV all parse and reconcile in ONE batch
  const pFc = await U.parseUniversalSource(fcbackupText, { password: pass, vault: FCVault });
  assert.equal(pFc.state.entries.length, 1);
  const pVc = await U.parseUniversalSource(vaultCsvText, { password: pass, vault: FCVault, fileName: 'synthetic.vault.csv' });
  assert.equal(pVc.state.entries.length, 1);
  const pJson = await U.parseUniversalSource(legacyJsonText, {});
  assert.equal(pJson.state.entries.length, 1);
  const csvBatch = '\uFEFFBebé;Data;Hora;Dia;Idade (dias);Tipo;Descrição;Método;Quantidade (ml);Duração (min);Xixi;Cocó;Cor;Consistência;Temperatura (°C);Nota;Origem\nSynthetic Baby;2026-12-21;08:00;Seg;203;Alimentação;Leite;Fórmula;130;;Não;Não;;;;Batch CSV feed;local';
  const pCsv = await U.parseUniversalSource(csvBatch, { babyMapping: { 'Synthetic Baby': 'b1' } });
  let batchState = { babies: [], entries: [], measures: [], appointments: [], observations: [], sleepTimers: {} };
  for (const part of [pFc, pVc, pJson, pCsv]) {
    batchState = U.reconcileStates(batchState, part, { babyMapping: { 'Synthetic Baby': 'b1' }, allowCreateBabies: true }).merged;
  }
  assert.equal(batchState.entries.length, 2, 'Single 4-format batch (.fcbackup + .vault.csv + legacy JSON + CSV) must deduplicate the 3 backups and add the CSV feed');

  // 2. Wrong password must fail closed
  await assert.rejects(() => U.parseUniversalSource(fcbackupText, { password: 'WrongPassword999!', vault: FCVault }));

  // 3. Corrupt file must fail closed (never silently omitted)
  await assert.rejects(() => U.parseUniversalSource('NOT_A_VALID_CSV_OR_JSON_CORRUPT_PAYLOAD', {}));

  // 4. Two files in conflict (same timestamp/type, different ml) must surface conflict
  const csvA = '\uFEFFBebé;Data;Hora;Dia;Idade (dias);Tipo;Descrição;Método;Quantidade (ml);Duração (min);Xixi;Cocó;Cor;Consistência;Temperatura (°C);Nota;Origem\nSynthetic Baby;2026-12-20;10:00;Dom;202;Alimentação;Leite;Fórmula;120;;Não;Não;;;;File A;local';
  const csvB = '\uFEFFBebé;Data;Hora;Dia;Idade (dias);Tipo;Descrição;Método;Quantidade (ml);Duração (min);Xixi;Cocó;Cor;Consistência;Temperatura (°C);Nota;Origem\nSynthetic Baby;2026-12-20;10:00;Dom;202;Alimentação;Leite;Fórmula;150;;Não;Não;;;;File B;local';
  const map = { 'Synthetic Baby': 'b1' };
  const pA = await U.parseUniversalSource(csvA, { babyMapping: map });
  const rA = U.reconcileStates(fullState, pA, { babyMapping: map, allowCreateBabies: false });
  const pB = await U.parseUniversalSource(csvB, { babyMapping: map });
  const rB = U.reconcileStates(rA.merged, pB, { babyMapping: map, allowCreateBabies: false });
  assert.equal(rB.report.conflicts.length, 1, 'Conflicting ml at same timestamp must be surfaced as a conflict');

  // 5. File with rejected/malformed rows must surface invalidRows
  const csvBad = '\uFEFFBebé;Data;Hora;Dia;Idade (dias);Tipo;Descrição;Método;Quantidade (ml);Duração (min);Xixi;Cocó;Cor;Consistência;Temperatura (°C);Nota;Origem\nSynthetic Baby;NOT-A-DATE;99:99;Dom;202;Alimentação;Leite;Fórmula;120;;Não;Não;;;;Bad row;local';
  const pBad = await U.parseUniversalSource(csvBad, { babyMapping: map });
  assert.ok(pBad.invalidRows.length >= 1, 'Malformed date/time row must be surfaced in invalidRows');
});

await test('P0 Authorization binding (real shipped ImportAuth) refuses Account B, another family, another baby, changed mapping, or mutated file bytes', async () => {
  const ImportAuth = require('../src/v44/migration/importAuthorization.js');
  const fileBytes = new TextEncoder().encode('Bebé;Data;Hora;Tipo\nSynthetic;2026-12-20;10:00;Alimentação');
  const sources = [{ name: 'detailed.csv', bytes: fileBytes }];
  const mapping = { 'Synthetic Baby': 'baby-1' };
  const sourceHash = await ImportAuth.computeBatchHash(sources);
  const babyMappingHash = await ImportAuth.hashBabyMapping(mapping);
  const authByA = {
    sourceHash,
    accountId: 'user-A',
    familyId: 'fam-1',
    babyId: 'baby-1',
    babyMappingHash,
  };
  assert.equal((await ImportAuth.verifyImportAuthorization(authByA, { sources, accountId: 'user-A', familyId: 'fam-1', babyId: 'baby-1', babyMapping: mapping })).ok, true);
  assert.equal((await ImportAuth.verifyImportAuthorization(authByA, { sources, accountId: 'user-B', familyId: 'fam-1', babyId: 'baby-1', babyMapping: mapping })).ok, false, 'Account B must be refused');
  assert.equal((await ImportAuth.verifyImportAuthorization(authByA, { sources, accountId: 'user-A', familyId: 'fam-2', babyId: 'baby-1', babyMapping: mapping })).ok, false, 'Another family must be refused');
  assert.equal((await ImportAuth.verifyImportAuthorization(authByA, { sources, accountId: 'user-A', familyId: 'fam-1', babyId: 'baby-2', babyMapping: mapping })).ok, false, 'Another baby must be refused');
  assert.equal((await ImportAuth.verifyImportAuthorization(authByA, { sources, accountId: 'user-A', familyId: 'fam-1', babyId: 'baby-1', babyMapping: { 'Synthetic Baby': 'baby-2' } })).ok, false, 'Changed baby mapping must be refused');
  const mutatedSources = [{ name: 'detailed.csv', bytes: new TextEncoder().encode('MUTATED_BYTES') }];
  assert.equal((await ImportAuth.verifyImportAuthorization(authByA, { sources: mutatedSources, accountId: 'user-A', familyId: 'fam-1', babyId: 'baby-1', babyMapping: mapping })).ok, false, 'Mutated file bytes must be refused at persistence');
});

console.log(`\nALL V5.5.1 UNIVERSAL MIGRATION TESTS PASSED (${passed}/${passed})`);
