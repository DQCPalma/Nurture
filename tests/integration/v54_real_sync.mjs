// Nurture V5.4 — end-to-end sync against the real Nurture schema, with synthetic accounts only.
//
// The real cloud adapter, sync engine and record mapping talk to PostgreSQL through a minimal PostgREST-style shim
// (RPC + the two REST reads the app uses), with each request run as role `authenticated` and the caller's JWT claims,
// exactly as Supabase does. Row-level security and the sync RPCs are therefore the production code.
//
//   DATABASE_URL set  -> real PostgreSQL via psql (CI, PostgreSQL 16)
//   otherwise         -> PGlite, PostgreSQL compiled to WebAssembly (local runs, no Docker)
//
// This is NOT a test of the hosted Supabase project: no hosted auth, PostgREST, network or Supabase config is used.
// MIGRATIONS=all also applies 0010 (not deployed); the default 0001–0009 matches the current beta.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), 'utf8');
const Persistence = require('../../src/v44/persistence/localAdapter.js');
const Sync = require('../../src/v44/sync/incrementalSync.js');
const Cloud = require('../../src/v44/cloud/supabaseAdapter.js');
const Mapping = require('../../src/v44/sync/recordMapping.js');
const F = require('../../src/v44/family/familyEngine.js');

// ---------- Database backends ----------
class SqlError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
async function openDatabase() {
  if (process.env.DATABASE_URL) {
    const run = (sql) => {
      const r = spawnSync('psql', [process.env.DATABASE_URL, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-f', '-'],
        { input: `\\set VERBOSITY verbose\n${sql}`, encoding: 'utf8', maxBuffer: 64 << 20 });
      if (r.status !== 0) {
        const m = /ERROR:\s+([0-9A-Z]{5}):\s+(.*)/.exec(r.stderr || '');
        throw new SqlError(m ? m[1] : 'XX000', m ? m[2] : r.stderr);
      }
      const lines = r.stdout.trim().split('\n');
      return lines[lines.length - 1];
    };
    return { kind: 'PostgreSQL (psql)', exec: async (sql) => run(sql), version: run('SHOW server_version;') };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const db = new PGlite({ extensions: { pgcrypto } });
  const exec = async (sql) => {
    try {
      const res = await db.exec(sql);
      const last = [...res].reverse().find((x) => x.rows && x.rows.length);
      return last ? String(Object.values(last.rows[0])[0]) : '';
    } catch (e) {
      await db.exec('ROLLBACK').catch(() => {});
      throw new SqlError(e.code || 'XX000', e.message);
    }
  };
  return { kind: 'PGlite (PostgreSQL WASM)', exec, version: await exec('SHOW server_version;') };
}

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const dollar = (json) => { assert.ok(!json.includes('$j$')); return `$j$${json}$j$`; };

async function setupSchema(db) {
  const files = ['supabase/tests/ci_bootstrap_auth.sql', ...fs.readdirSync(new URL('supabase/migrations/', ROOT)).sort().map((f) => `supabase/migrations/${f}`)];
  for (const f of files) {
    if (process.env.MIGRATIONS !== 'all' && f.includes('202612100010')) continue;
    await db.exec(read(f));
  }
  const procs = JSON.parse(await db.exec(`SELECT coalesce(jsonb_agg(jsonb_build_object('name', p.proname, 'args', p.proargnames,
    'types', (SELECT jsonb_agg(format_type(t, NULL) ORDER BY o) FROM unnest(p.proargtypes) WITH ORDINALITY u(t, o)),
    'n', p.pronargs, 'set', p.proretset)), '[]')::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'nurture_%';`));
  return procs;
}

// ---------- PostgREST-style shim ----------
function createServer(db, procs) {
  const users = new Map();
  let online = true;
  let dropNextResponse = false;
  const asUser = (uid, query) => `BEGIN;\nSET LOCAL ROLE authenticated;\nSELECT set_config('request.jwt.claims', ${q(JSON.stringify({ sub: uid, role: 'authenticated' }))}, true);\n${query}\nCOMMIT;`;
  const respond = (status, body) => ({ ok: status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });

  async function rpc(uid, name, params) {
    const keys = Object.keys(params);
    const cands = procs.filter((p) => p.name === name && keys.every((k) => (p.args || []).slice(0, p.n).includes(k)));
    assert.ok(cands.length, `no function ${name}(${keys})`);
    const fn = cands.sort((a, b) => a.n - b.n)[0];
    const J = `${dollar(JSON.stringify(params))}::jsonb`;
    const args = keys.map((k) => {
      const type = fn.types[fn.args.indexOf(k)];
      return type === 'jsonb' ? `${k} => (${J}->${q(k)})` : `${k} => (${J}->>${q(k)})::${type}`;
    }).join(', ');
    const call = `public.${name}(${args})`;
    const sql = fn.set ? `SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]')::text FROM ${call} x;` : `SELECT coalesce(to_jsonb(x), 'null')::text FROM ${call} x;`;
    return JSON.parse(await db.exec(asUser(uid, sql)));
  }

  async function rest(uid, path) {
    const u = new URL(path, 'http://x');
    const table = u.pathname.split('/').pop();
    assert.equal(table, 'family_memberships', `unsupported REST read ${path}`);
    const where = [];
    for (const [k, v] of u.searchParams) {
      if (k === 'select') continue;
      assert.ok(['user_id', 'family_id', 'status'].includes(k) && v.startsWith('eq.'), `unsupported filter ${k}`);
      where.push(`m.${k} = ${q(v.slice(3))}`);
    }
    return JSON.parse(await db.exec(asUser(uid, `SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'family_id', m.family_id,
      'user_id', m.user_id, 'role', m.role, 'status', m.status, 'joined_at', m.joined_at,
      'families', (SELECT jsonb_build_object('id', f.id, 'name', f.name) FROM public.families f WHERE f.id = m.family_id))), '[]')::text
      FROM public.family_memberships m WHERE ${where.join(' AND ') || 'true'};`)));
  }

  async function fetchImpl(url, init) {
    if (!online) throw new TypeError('Failed to fetch');
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const body = init.body ? JSON.parse(init.body) : {};
    const token = (init.headers.Authorization || '').replace('Bearer ', '');
    if (path.startsWith('/auth/v1/token')) {
      const user = users.get(body.email);
      return user ? respond(200, { access_token: `tok-${user.id}`, refresh_token: `ref-${user.id}`, user }) : respond(400, { msg: 'Invalid login' });
    }
    if (path.startsWith('/auth/v1/logout')) return respond(204);
    const uid = token.startsWith('tok-') ? token.slice(4) : null;
    if (!uid) return respond(401, { message: 'JWT required' });
    try {
      const out = path.startsWith('/rest/v1/rpc/') ? await rpc(uid, path.split('/').pop(), body) : await rest(uid, path);
      if (dropNextResponse) { dropNextResponse = false; throw new TypeError('Network connection lost'); }
      return respond(200, out);
    } catch (e) {
      if (!(e instanceof SqlError)) throw e;
      return respond(e.code === '42501' ? 403 : 400, { code: e.code, message: e.message });
    }
  }

  return {
    fetch: fetchImpl,
    setOnline(v) { online = v; },
    dropNextResponse() { dropNextResponse = true; },
    async addUser(email, id) {
      await db.exec(`INSERT INTO auth.users (id, email, email_confirmed_at) VALUES (${q(id)}, ${q(email)}, now());
        INSERT INTO public.beta_allowlist (email, notes) VALUES (${q(email)}, 'synthetic') ON CONFLICT (email) DO UPDATE SET enabled = TRUE;`);
      users.set(email, { id, email, email_confirmed_at: new Date().toISOString() });
    },
  };
}

// ---------- Devices ----------
function makeDevice(server, name) {
  const store = Persistence.createMemoryAdapter();
  const cloud = Cloud.createSupabaseCloudAdapter({ url: 'https://synthetic.invalid', anonKey: 'synthetic-anon-key', fetch: server.fetch, persistence: store });
  const engines = new Map();
  const dev = {
    name, cloud, store, familyId: null, uid: null,
    async signIn(email) { const s = await cloud.signInWithPassword(email, 'x'); dev.uid = s.user.id; return s; },
    engine(familyId = dev.familyId) {
      const ns = `acct:${dev.uid}:fam:${familyId}`;
      if (!engines.has(ns)) engines.set(ns, Sync.createIncrementalSyncEngine({ persistence: store, namespace: ns }));
      return engines.get(ns);
    },
    async sync(familyId = dev.familyId) {
      const t = cloud.createSyncTransports(familyId);
      const e = dev.engine(familyId);
      const push = await e.flushOutbox(t.pushTransport);
      const pull = await e.pullAll(t.pullTransport);
      return { push, pull };
    },
    view(familyId = dev.familyId) { return Mapping.mapEngineRecords(dev.engine(familyId)); },
    scope(role = 'caregiver', familyId = dev.familyId) {
      return { mode: 'account', userId: dev.uid, familyId, namespace: `acct:${dev.uid}:fam:${familyId}`, role, status: 'active' };
    },
    async save(rec, id = crypto.randomUUID(), familyId = dev.familyId) {
      await dev.engine(familyId).mutateAndEnqueue({
        collection: rec.collection, recordId: id, action: 'upsert', payload: Mapping.buildRecordPayload(rec, dev.name),
        idempotencyKey: `rec-${id}-${crypto.randomUUID()}`,
      });
      return id;
    },
    /** How a V4.9.2–V5.3 client saves an edit: its mapping never restores the structured extras after a sync. */
    async saveAsOldClient(rec, familyId = dev.familyId) {
      const { extraPayload, length_posture, ...rest } = rec;
      await dev.engine(familyId).mutateAndEnqueue({
        collection: rec.collection, recordId: rec.id, action: 'upsert', payload: Mapping.buildRecordPayload(rest, dev.name),
        idempotencyKey: `old-${rec.id}-${crypto.randomUUID()}`,
      });
    },
    async saveBaby(name, familyId = dev.familyId) {
      const id = crypto.randomUUID();
      await dev.engine(familyId).mutateAndEnqueue({ collection: 'babies', recordId: id, action: 'upsert',
        payload: { name, birth_raw: '2026-10-01T08:00', sex: 'F', feeding_mode: 'mixed' }, idempotencyKey: `baby-${id}` });
      return id;
    },
  };
  return dev;
}

const at = (hoursAgo) => new Date(Date.now() - hoursAgo * 3600000).toISOString();
const feed = (babyId, h, ml) => ({ collection: 'care_records', babyId, type: 'feed', at: at(h), method: 'formula', ml, note: '' });

// ---------- Tests ----------
const db = await openDatabase();
console.log(`Backend: ${db.kind} ${db.version}; migrations: ${process.env.MIGRATIONS === 'all' ? '0001-0010' : '0001-0009 (current beta)'}`);
const procs = await setupSchema(db);
const server = createServer(db, procs);
const U = { ana: 'aaaaaaaa-0000-4000-8000-000000000001', rui: 'aaaaaaaa-0000-4000-8000-000000000002', vera: 'aaaaaaaa-0000-4000-8000-000000000003', olga: 'aaaaaaaa-0000-4000-8000-000000000004' };
for (const [k, id] of Object.entries(U)) await server.addUser(`${k}@synthetic.test`, id);

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('PASS:', name); }

const ana = makeDevice(server, 'Ana');
const rui = makeDevice(server, 'Rui');
const vera = makeDevice(server, 'Vera');
const olga = makeDevice(server, 'Olga');
let famA; let famB; let baby1; let baby2; let babyB;

await test('Invitations: owner invites a caregiver and a viewer; roles come from the server', async () => {
  for (const d of [ana, rui, vera, olga]) await d.signIn(`${d.name.toLowerCase()}@synthetic.test`);
  famA = (await ana.cloud.createFamily('Synthetic family A')).family.id;
  famB = (await olga.cloud.createFamily('Synthetic family B')).family.id;
  const inv1 = await ana.cloud.createInvitation(famA, 'rui@synthetic.test', 'caregiver');
  const inv2 = await ana.cloud.createInvitation(famA, 'vera@synthetic.test', 'viewer');
  await rui.cloud.acceptInvitation(inv1.inviteToken);
  await vera.cloud.acceptInvitation(inv2.inviteToken);
  ana.familyId = rui.familyId = vera.familyId = famA;
  olga.familyId = famB;
  const roles = Object.fromEntries((await ana.cloud.listMembers(famA)).map((m) => [m.user_id, m.role]));
  assert.deepEqual(roles, { [U.ana]: 'owner', [U.rui]: 'caregiver', [U.vera]: 'viewer' });
  assert.deepEqual((await rui.cloud.listMyFamilies()).map((f) => [f.family_id, f.role]), [[famA, 'caregiver']]);
  assert.equal((await olga.cloud.listMembers(famA)).length, 0, 'RLS hides another family');
});

await test('Two caregivers, two babies: records, identity and length posture survive the round trip', async () => {
  baby1 = await ana.saveBaby('Synthetic baby 1');
  baby2 = await ana.saveBaby('Synthetic baby 2');
  await ana.save(feed(baby1, 3, 90));
  await ana.save(feed(baby2, 2, 120));
  await ana.save({ collection: 'growth_measurements', babyId: baby1, type: 'growth', at: at(30), weight_g: 4800, length_cm: 55.2, extraPayload: { length_posture: 'recumbent' }, note: '' });
  await ana.save({ collection: 'observations', babyId: baby1, type: 'observation', at: at(4), note: 'Calm afternoon' });
  await ana.save({ collection: 'appointments', babyId: baby1, type: 'appointment', at: new Date(Date.now() + 86400000).toISOString(), title: 'Synthetic checkup', note: '' });
  const r = await ana.sync();
  assert.equal(r.push.remaining, 0);
  await rui.sync();
  const { babies, records } = rui.view();
  assert.equal(babies.length, 2);
  assert.equal(records.length, 5);
  const g = records.find((x) => x.type === 'growth');
  assert.deepEqual([g.length_cm, g.length_posture, g.createdBy, g.familyId], [55.2, 'recumbent', U.ana, famA]);
  const obs = records.find((x) => x.type === 'observation');
  const appt = records.find((x) => x.type === 'appointment');
  assert.ok(Math.abs(Date.parse(obs.at) - Date.parse(at(4))) < 60000, 'observed_at kept');
  assert.equal(appt.title, 'Synthetic checkup');
  const by = F.analyzeFamily({ scope: rui.scope(), babies, records, sync: { status: 'synced', lastSyncedAt: new Date().toISOString(), online: true } }).timeline;
  assert.ok(by.every((x) => x.by.kind === 'verified_account' && x.by.userId === U.ana));
});

await test('Length posture survives edit, sync and reload on another device', async () => {
  const g = rui.view().records.find((x) => x.type === 'growth');
  await rui.save({ ...g, length_cm: 55.4, extraPayload: { ...g.extraPayload, length_posture: 'standing' } }, g.id);
  await rui.sync();
  await ana.sync();
  const reloaded = Sync.createIncrementalSyncEngine({ persistence: ana.store, namespace: `acct:${U.ana}:fam:${famA}` });
  await reloaded.hydrate();
  const back = Mapping.mapEngineRecords(reloaded).records.find((x) => x.id === g.id);
  assert.deepEqual([back.length_cm, back.length_posture, back.updatedBy], [55.4, 'standing', U.rui]);
});

let handoverId;
await test('Cross-device handover note and acknowledgement', async () => {
  const rec = F.build.handover(ana.scope('owner'), { babyId: baby1, text: 'Bottles washed' });
  handoverId = await ana.save(rec);
  await ana.sync();
  await rui.sync();
  const h1 = F.analyzeFamily({ scope: rui.scope(), ...rui.view() }).handovers[0];
  assert.deepEqual([h1.id, h1.text, h1.by.userId, h1.acknowledgements.length], [handoverId, 'Bottles washed', U.ana, 0]);
  await rui.save(F.build.acknowledge(rui.scope(), { babyId: baby1, ref: handoverId, label: 'Read' }));
  await rui.sync();
  await ana.sync();
  const h2 = F.analyzeFamily({ scope: ana.scope('owner'), ...ana.view() }).handovers[0];
  assert.deepEqual(h2.acknowledgements.map((a) => a.by.userId), [U.rui]);
});

let taskId;
await test('Concurrent offline completion, then reopening, without conflicts or lost facts', async () => {
  taskId = await rui.save(F.build.task(rui.scope(), { babyId: baby1, text: 'Buy diapers', category: 'care' }));
  await rui.sync();
  await ana.sync();
  server.setOnline(false);
  await ana.save(F.build.taskState(ana.scope('owner'), { babyId: baby1, ref: taskId, done: true }));
  await rui.save(F.build.taskState(rui.scope(), { babyId: baby1, ref: taskId, done: true }));
  await assert.rejects(ana.sync());
  assert.equal(ana.engine().getPendingRecordKeys().length, 1, 'offline write kept');
  server.setOnline(true);
  await ana.sync();
  await rui.sync();
  await ana.sync();
  for (const d of [ana, rui]) {
    assert.equal(d.engine().getConflicts().length, 0);
    const t = F.analyzeFamily({ scope: d.scope('owner'), ...d.view() }).tasks.find((x) => x.id === taskId);
    assert.deepEqual([t.done, t.stateEvents], [true, 2]);
  }
  await new Promise((r) => setTimeout(r, 5));
  await ana.save(F.build.taskState(ana.scope('owner'), { babyId: baby1, ref: taskId, done: false }));
  await ana.sync();
  await rui.sync();
  assert.equal(F.analyzeFamily({ scope: rui.scope(), ...rui.view() }).tasks.find((x) => x.id === taskId).done, false);
});

await test('Old/new client coexistence: an edit by a V4.9.2–V5.3 client keeps the task and note', async () => {
  const task = rui.view().records.find((x) => x.id === taskId);
  await rui.saveAsOldClient({ ...task, at: task.at });
  await rui.sync();
  await ana.sync();
  const row = ana.view().records.find((x) => x.id === taskId);
  assert.equal(row.extraPayload?.coord, undefined, 'the old client really dropped the JSON copy');
  const t = F.analyzeFamily({ scope: ana.scope('owner'), ...ana.view() }).tasks.find((x) => x.id === taskId);
  assert.deepEqual([t.text, t.category, t.stateEvents], ['Buy diapers', 'care', 3]);
  // Length posture has no second copy: after an old-client edit it becomes "not recorded", never a wrong value.
  const g = ana.view().records.find((x) => x.type === 'growth');
  await rui.saveAsOldClient(g);
  await rui.sync();
  await ana.sync();
  assert.equal(ana.view().records.find((x) => x.id === g.id).length_posture, null);
});

await test('Simultaneous edits of the same record become a visible conflict; nothing is overwritten silently', async () => {
  const obs = ana.view().records.find((x) => x.note === 'Calm afternoon');
  await ana.save({ ...obs, note: 'Ana edit' }, obs.id);
  await rui.save({ ...obs, note: 'Rui edit' }, obs.id);
  await ana.sync();
  const r = await rui.sync();
  assert.equal(r.push.conflicts, 1);
  assert.equal(rui.engine().getConflicts()[0].serverRecord.note, 'Ana edit');
  await rui.engine().resolveConflict(0, 'accept-server');
  await rui.sync();
  assert.equal(rui.view().records.find((x) => x.id === obs.id).note, 'Ana edit');
});

await test('Interrupted sync: a lost response is retried idempotently, with no duplicate', async () => {
  const id = await ana.save(feed(baby1, 1, 60));
  server.dropNextResponse();
  await assert.rejects(ana.sync());
  assert.equal(ana.engine().getPendingRecordKeys().length, 1, 'kept in the outbox');
  const r = await ana.sync();
  assert.equal(r.push.remaining, 0);
  assert.equal(await db.exec(`SELECT count(*) FROM public.care_records WHERE id = ${q(id)};`), '1');
});

await test('Server boundary: viewer and outsider writes are refused; pending work is never dropped', async () => {
  await vera.sync();
  assert.equal(F.resolveAccess(vera.scope('viewer')).canWrite, false);
  await vera.save(feed(baby1, 0.5, 10));
  await assert.rejects(vera.sync(), (e) => e.status === 403);
  assert.equal(vera.engine().getPendingRecordKeys().length, 1);
  await assert.rejects(olga.sync(famA), (e) => e.status === 403);
  babyB = await olga.saveBaby('Synthetic baby B');
  await olga.sync();
  // Writing into family B using family A's record id is refused.
  await olga.engine().mutateAndEnqueue({ collection: 'care_records', recordId: ana.view().records.find((x) => x.collection === 'care_records').id, action: 'upsert',
    payload: Mapping.buildRecordPayload(feed(babyB, 1, 1), 'Olga'), idempotencyKey: 'cross-family' });
  await assert.rejects(olga.sync(), (e) => e.status === 403);
  await olga.engine().purgeNamespaceCache(); // discard the refused test write
  await olga.sync();
  // Family A's baby cannot be referenced from family B.
  await assert.rejects(server.fetch('https://synthetic.invalid/rest/v1/rpc/nurture_push_sync_op', { method: 'POST',
    headers: { Authorization: `Bearer tok-${U.olga}` }, body: JSON.stringify({ p_family_id: famB, p_collection: 'care_records',
      p_record_id: crypto.randomUUID(), p_expected_revision: 0, p_idempotency_key: 'x-baby', p_payload: { baby_id: baby1 } }) })
    .then(async (res) => { if (!res.ok) throw new Error(await res.text()); }));
});

await test('Account switching and several families on one device stay isolated', async () => {
  const inv = await olga.cloud.createInvitation(famB, 'rui@synthetic.test', 'caregiver');
  await rui.cloud.acceptInvitation(inv.inviteToken);
  await rui.sync(famB);
  const a = rui.view(famA);
  const b = rui.view(famB);
  assert.deepEqual(b.babies.map((x) => x.id), [babyB]);
  assert.ok(!a.babies.some((x) => x.id === babyB) && !b.records.some((x) => a.records.some((y) => y.id === x.id)));
  // Same device, other account: the namespace differs, so nothing is visible until that account syncs.
  await rui.signIn('ana@synthetic.test');
  assert.equal(rui.view(famA).records.length, 0);
  await rui.signIn('rui@synthetic.test');
  assert.ok(rui.view(famA).records.length > 0);
  // The engine refuses a scope whose namespace does not belong to the account.
  assert.equal(F.analyzeFamily({ scope: { ...rui.scope('caregiver', famB), namespace: `acct:${U.rui}:fam:${famA}` }, ...a }).babies.length, 0);
});

await test('Revocation: the server refuses the next sync and the device cache can be purged', async () => {
  await ana.cloud.revokeMembership(famA, U.rui);
  await rui.save(feed(baby1, 0.2, 30));
  await assert.rejects(rui.sync(famA), (e) => e.status === 403);
  await rui.engine(famA).purgeNamespaceCache();
  assert.equal(rui.view(famA).records.length, 0);
  assert.ok(rui.view(famB).babies.length === 1, 'the other family is untouched');
  assert.deepEqual((await rui.cloud.listMyFamilies()).map((f) => f.family_id), [famB]);
});

await test('Upgrade from V4.9.2: state written by the V4.9.2 sync engine hydrates, keeps its outbox and syncs', async () => {
  const dir = fs.mkdtempSync(`${process.env.RUNNER_TEMP || require('node:os').tmpdir()}/nurture-v492-`);
  fs.mkdirSync(`${dir}/sync`); fs.mkdirSync(`${dir}/domain`);
  for (const f of ['sync/incrementalSync.js', 'domain/schema.js']) {
    const r = spawnSync('git', ['show', `bd46fc5:src/v44/${f}`], { cwd: new URL('.', ROOT), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    fs.writeFileSync(`${dir}/${f}`, r.stdout);
  }
  const OldSync = require(`${dir}/sync/incrementalSync.js`);
  const ns = `acct:${U.ana}:fam:${famA}`;
  const store = Persistence.createMemoryAdapter();
  const t = ana.cloud.createSyncTransports(famA);
  const old = OldSync.createIncrementalSyncEngine({ persistence: store, namespace: ns });
  await old.pullAll(t.pullTransport);
  const pendingId = crypto.randomUUID();
  await old.mutateAndEnqueue({ collection: 'care_records', recordId: pendingId, action: 'upsert',
    payload: Mapping.buildRecordPayload(feed(baby1, 0.1, 75), 'Ana'), idempotencyKey: `v492-${pendingId}` });
  const before = old.getActiveRecords('care_records').length;
  const fresh = Sync.createIncrementalSyncEngine({ persistence: store, namespace: ns });
  await fresh.hydrate();
  assert.equal(fresh.getActiveRecords('care_records').length, before);
  assert.deepEqual(fresh.getPendingRecordKeys(), [`care_records:${pendingId}`]);
  const mapped = Mapping.mapEngineRecords(fresh).records;
  assert.ok(mapped.every((r) => r.babyId && r.at), 'every historical record readable');
  const r = await fresh.flushOutbox(t.pushTransport);
  assert.equal(r.remaining, 0);
  // An existing record edited by the new client keeps its fields.
  const g = mapped.find((x) => x.type === 'growth');
  await fresh.mutateAndEnqueue({ collection: g.collection, recordId: g.id, action: 'upsert', expectedRevision: g.revision,
    payload: Mapping.buildRecordPayload({ ...g, note: 'edited after upgrade' }, 'Ana'), idempotencyKey: `edit-${g.id}` });
  await fresh.flushOutbox(t.pushTransport);
  await fresh.pullAll(t.pullTransport);
  const g2 = Mapping.mapEngineRecords(fresh).records.find((x) => x.id === g.id);
  assert.deepEqual([g2.weight_g, g2.length_cm, g2.note, Date.parse(g2.at)], [g.weight_g, g.length_cm, 'edited after upgrade', Date.parse(g.at)]);
  fs.rmSync(dir, { recursive: true, force: true });
});

await test('Data preservation: every record the clients saved is still on the server, none hard-deleted', async () => {
  const n = JSON.parse(await db.exec(`SELECT jsonb_build_object('care', (SELECT count(*) FROM public.care_records WHERE family_id = ${q(famA)}),
    'obs', (SELECT count(*) FROM public.observations WHERE family_id = ${q(famA)}),
    'growth', (SELECT count(*) FROM public.growth_measurements WHERE family_id = ${q(famA)}))::text;`));
  assert.ok(n.care >= 4 && n.obs >= 7 && n.growth === 1, JSON.stringify(n));
  // Even the family owner cannot hard-delete synced records (only soft-delete tombstones).
  await assert.rejects(db.exec(`BEGIN; SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claims', ${q(JSON.stringify({ sub: U.ana, role: 'authenticated' }))}, true);
    DELETE FROM public.care_records WHERE family_id = ${q(famA)}; COMMIT;`));
  assert.equal(await db.exec(`SELECT count(*) FROM public.care_records WHERE family_id = ${q(famA)};`), String(n.care));
});

console.log(`\nV5.4 real-schema sync (${db.kind}): ${passed} tests passed`);
process.exit(0);
