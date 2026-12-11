/* Nurture V5.3 — Deterministic, local-first Family Intelligence engine.
 *
 * - Every entry point takes an explicit `scope` (namespace + account + family + role) and fails closed.
 * - Describes what was RECORDED. It never measures caregiver effort, responsibility or parenting, never ranks
 *   caregivers, never proposes a next feeding time.
 * - Possible duplicates are flagged, never merged or dropped.
 * - Handover notes, acknowledgements and tasks are ordinary `observations` records carrying a `coord` object, so
 *   they use the existing authorization, outbox and conflict handling. No schema change.
 */
(function (root) {
  'use strict';

  const req = typeof require === 'function';
  const V44 = root.NurtureV44 || {};
  const SleepEngine = req ? require('../intelligence/sleepEngine.js') : V44.SleepEngine;
  const NutritionEngine = req ? require('../intelligence/nutritionEngine.js') : V44.NutritionEngine;
  const T = SleepEngine.time;

  const ENGINE_VERSION = '5.3.0';
  const H = 3600000;
  const D = 24 * H;
  const STALE_AFTER_MS = 15 * 60000;
  const DUPLICATE_WINDOW_MS = 5 * 60000;
  const COORD_KINDS = ['handover', 'handover_ack', 'task', 'task_state'];
  const TASK_CATEGORIES = ['care', 'appointment', 'other'];
  const MAX_NOTE = 1000;

  const ms = (v) => { const n = Date.parse(v || ''); return Number.isFinite(n) ? n : null; };
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const nowOf = (v) => { const n = v == null ? Date.now() : new Date(v).getTime(); return Number.isFinite(n) ? n : Date.now(); };
  const byTimeDesc = (a, b) => b.ms - a.ms || (a.id < b.id ? 1 : -1);

  // ---------- Access and isolation ----------
  function resolveAccess(scope) {
    const s = scope || {};
    const deny = (reason) => ({ canRead: false, canWrite: false, reason });
    if (s.status === 'revoked') return deny('revoked');
    if (s.mode === 'local' || s.mode === 'demo') return { canRead: true, canWrite: true, reason: null };
    if (s.mode !== 'account') return deny('no_scope');
    if (!s.userId || !s.familyId) return deny('signed_out');
    if (s.namespace !== `acct:${s.userId}:fam:${s.familyId}`) return deny('namespace_mismatch');
    if (s.role === 'viewer') return { canRead: true, canWrite: false, reason: 'viewer' };
    return { canRead: true, canWrite: true, reason: null };
  }

  /** Returns only babies/records that belong to this scope; counts what was excluded instead of hiding it. */
  function scopeData(scope, babies, records) {
    const access = resolveAccess(scope);
    const excluded = { otherFamily: 0, unknownBaby: 0, invalidTime: 0 };
    if (!access.canRead) return { access, babies: [], records: [], excluded };
    const foreign = (x) => Boolean(x.familyId) && x.familyId !== (scope.familyId || null);
    const okBabies = (babies || []).filter((b) => b && b.id && !foreign(b));
    const ids = new Set(okBabies.map((b) => b.id));
    const seen = new Set();
    const out = [];
    for (const r of records || []) {
      if (!r || !r.id) continue;
      if (foreign(r)) { excluded.otherFamily++; continue; }
      if (!ids.has(r.babyId)) { excluded.unknownBaby++; continue; }
      const t = ms(r.at);
      if (t === null) { excluded.invalidTime++; continue; }
      const key = `${r.collection || ''}:${r.id}`;
      if (seen.has(key)) continue; // the same row twice, not two similar rows
      seen.add(key);
      out.push({ ...r, ms: t });
    }
    return { access, babies: okBabies, records: out.sort(byTimeDesc), excluded };
  }

  // ---------- Attribution ----------
  /**
   * `createdBy`/`updatedBy` are stamped by the server from the signed-in account, so they identify the ACCOUNT that
   * saved a record. The display name is self-declared. Neither says who actually performed the care.
   */
  function createAttributor(scope, records, members) {
    const names = new Map();
    for (const r of [...records].sort((a, b) => a.ms - b.ms)) {
      if (r.updatedBy && r.caregiver && !r.pending) names.set(r.updatedBy, r.caregiver);
    }
    const membership = new Map((members || []).map((m) => [m.user_id, m.status]));
    const demo = scope.mode === 'demo';
    return (r) => {
      const synced = !r.pending && r.createdBy && r.familyId && r.familyId === scope.familyId && Number(r.revision) > 0;
      if (synced && (scope.mode === 'account' || demo)) {
        return {
          kind: demo ? 'simulated' : 'verified_account',
          userId: r.createdBy,
          name: names.get(r.createdBy) || null,
          isSelf: Boolean(scope.userId) && r.createdBy === scope.userId,
          membership: membership.get(r.createdBy) || 'unknown',
          editedByOther: Boolean(r.updatedBy && r.updatedBy !== r.createdBy),
        };
      }
      return {
        kind: demo ? 'simulated' : r.pending ? 'this_device_pending' : r.caregiver ? 'self_declared' : 'unknown',
        userId: null,
        name: r.caregiver || null,
        isSelf: !demo && (Boolean(r.pending) || scope.mode === 'local'),
        membership: 'unknown',
        editedByOther: false,
      };
    };
  }

  // ---------- Coordination records ----------
  function readCoord(r) {
    const c = r && r.extraPayload && r.extraPayload.coord;
    return c && typeof c === 'object' && COORD_KINDS.includes(c.kind) ? c : null;
  }
  const isMilestone = (r) => /^\[milestone:/i.test(String(r.note || '')) || Boolean(r.extraPayload && r.extraPayload.milestoneId);
  const isCaregiverNote = (r) => r.type === 'observation' && !readCoord(r) && !isMilestone(r);

  function cleanText(text, label) {
    const s = String(text || '').trim();
    if (!s) throw new Error(`${label}_required`);
    return s.slice(0, MAX_NOTE);
  }
  function coordRecord(scope, babyId, at, note, coord) {
    if (!resolveAccess(scope).canWrite) throw new Error('write_not_permitted');
    if (!babyId) throw new Error('baby_required');
    return {
      collection: 'observations', babyId, type: 'observation', at: new Date(nowOf(at)).toISOString(), note,
      extraPayload: { coord: { v: 1, ...coord } },
    };
  }
  const build = {
    handover: (scope, { babyId, text, at }) => coordRecord(scope, babyId, at, cleanText(text, 'note'), { kind: 'handover' }),
    acknowledge: (scope, { babyId, ref, at, label }) => coordRecord(scope, babyId, at, label || '✓', { kind: 'handover_ack', ref }),
    task: (scope, { babyId, text, due, category, at }) =>
      coordRecord(scope, babyId, at, cleanText(text, 'task'), {
        kind: 'task',
        due: ms(due) === null ? null : new Date(ms(due)).toISOString(),
        category: TASK_CATEGORIES.includes(category) ? category : 'care',
      }),
    /** Append-only: two caregivers completing the same task at once produce two facts, never a lost update. */
    taskState: (scope, { babyId, ref, done, at, label }) =>
      coordRecord(scope, babyId, at, label || (done ? '✓' : '↺'), { kind: 'task_state', ref, done: Boolean(done) }),
  };

  function readCoordination(records, attribute) {
    const linked = new Map();
    for (const r of records) {
      const c = readCoord(r);
      if (!c || !c.ref) continue;
      const key = `${c.kind}:${r.babyId}:${c.ref}`;
      if (!linked.has(key)) linked.set(key, []);
      linked.get(key).push(r);
    }
    const handovers = [];
    const tasks = [];
    for (const r of records) {
      const c = readCoord(r);
      if (!c) continue;
      const base = { id: r.id, babyId: r.babyId, at: r.at, ms: r.ms, text: r.note || '', by: attribute(r), pending: Boolean(r.pending), record: r };
      if (c.kind === 'handover') {
        const acks = (linked.get(`handover_ack:${r.babyId}:${r.id}`) || [])
          .map((a) => ({ id: a.id, at: a.at, ms: a.ms, by: attribute(a), pending: Boolean(a.pending) }))
          .sort((a, b) => a.ms - b.ms);
        handovers.push({ ...base, acknowledgements: acks });
      } else if (c.kind === 'task') {
        const events = (linked.get(`task_state:${r.babyId}:${r.id}`) || []).slice().sort(byTimeDesc);
        const last = events[0] || null;
        const done = Boolean(last && readCoord(last).done);
        tasks.push({
          ...base, due: c.due || null, dueMs: ms(c.due), category: TASK_CATEGORIES.includes(c.category) ? c.category : 'other',
          done, doneAt: done ? last.at : null, doneBy: done ? attribute(last) : null, stateEvents: events.length,
        });
      }
    }
    tasks.sort((a, b) => Number(a.done) - Number(b.done) || (a.dueMs ?? 8.64e15) - (b.dueMs ?? 8.64e15) || b.ms - a.ms);
    return { handovers: handovers.sort(byTimeDesc), tasks };
  }

  // ---------- Aggregation ----------
  const hasDiaper = (r) => r.type === 'diaper' || (r.type === 'feed' && Boolean(r.diaper) && r.diaper !== 'unknown');
  const isWet = (r) => r.diaper === 'wet' || r.diaper === 'both';
  const isDirty = (r) => r.diaper === 'dirty' || r.diaper === 'both';

  function sleepIntervals(records, nowMs, activeSleepStartIso) {
    const list = [];
    for (const r of records) {
      const m = num(r.minutes);
      if (r.type !== 'sleep' || m === null || m <= 0 || m > 1200 || r.ms > nowMs) continue;
      list.push({ startMs: r.ms, endMs: Math.min(nowMs, r.ms + m * 60000), id: r.id });
    }
    const a = ms(activeSleepStartIso);
    if (a !== null && a <= nowMs && nowMs - a <= 20 * H) list.push({ startMs: a, endMs: nowMs, id: null });
    return list;
  }

  /** Totals for one baby in [start, end). `null` means "nothing recorded", never zero. */
  function aggregate(records, startMs, endMs, opts) {
    const o = opts || {};
    const win = records.filter((r) => r.ms >= startMs && r.ms < endMs && !readCoord(r) && r.type !== 'appointment');
    const feeds = win.filter((r) => r.type === 'feed');
    const measured = feeds.filter((r) => num(r.ml) !== null);
    const diapers = win.filter(hasDiaper);
    const ivs = sleepIntervals(records, o.nowMs ?? endMs, o.activeSleepStartIso).filter((i) => i.endMs > startMs && i.startMs < endMs);
    const sleepMin = SleepEngine.mergeIntervals(ivs).merged
      .reduce((s, i) => s + (Math.min(i.endMs, endMs) - Math.max(i.startMs, startMs)) / 60000, 0);
    const ids = (list) => list.map((r) => r.id);
    return {
      startIso: new Date(startMs).toISOString(), endIso: new Date(endMs).toISOString(),
      recordCount: win.length,
      feeds: { count: feeds.length, measuredMl: measured.length ? measured.reduce((s, r) => s + num(r.ml), 0) : null, unmeasuredCount: feeds.length - measured.length, recordIds: ids(feeds) },
      diapers: { count: diapers.length, wet: diapers.filter(isWet).length, dirty: diapers.filter(isDirty).length, unknown: diapers.filter((r) => !isWet(r) && !isDirty(r)).length, recordIds: ids(diapers) },
      sleep: { episodes: ivs.length, totalMin: ivs.length ? Math.round(sleepMin) : null, recordIds: ivs.map((i) => i.id).filter(Boolean) },
      growth: { recordIds: ids(win.filter((r) => r.type === 'growth')) },
      notes: { recordIds: ids(win.filter(isCaregiverNote)) },
      milestones: { recordIds: ids(win.filter(isMilestone)) },
    };
  }

  function findPossibleDuplicates(records) {
    const groups = new Map();
    for (const r of records) {
      if (r.type === 'observation' || r.type === 'appointment' || r.type === 'memory') continue;
      const sig = [r.babyId, r.type, r.method || '', r.ml, r.minutes, r.weight_g, r.length_cm, r.head_cm, r.temperature]
        .map((v, i) => (i < 3 ? v : num(v) ?? '')).concat(r.diaper || '').join('|');
      if (!groups.has(sig)) groups.set(sig, []);
      groups.get(sig).push(r);
    }
    const pairs = [];
    for (const list of groups.values()) {
      list.sort((a, b) => a.ms - b.ms);
      for (let i = 1; i < list.length; i++) {
        if (list[i].ms - list[i - 1].ms <= DUPLICATE_WINDOW_MS) pairs.push({ babyId: list[i].babyId, type: list[i].type, recordIds: [list[i - 1].id, list[i].id] });
      }
    }
    return pairs;
  }

  /** Day boundaries in the family's time zone; correct across DST changes. */
  function dayBounds(nowMs, timezone) {
    const fmt = T.makeFormatter(NutritionEngine.resolveTimezone(timezone));
    const todayKey = T.zonedParts(nowMs, fmt).dayKey;
    return {
      todayKey,
      startOf: (offset) => T.localMidnightUtcMs(T.addDays(todayKey, offset), fmt),
      keyOf: (t) => T.zonedParts(t, fmt).dayKey,
    };
  }

  // ---------- Freshness ----------
  function computeFreshness(scope, sync, now) {
    const s = sync || {};
    const n = nowOf(now);
    const last = ms(s.lastSyncedAt);
    const out = (state) => ({
      state, pendingCount: Number(s.pendingCount || 0), conflictCount: Number(s.conflictCount || 0),
      lastSyncedAt: last === null ? null : new Date(last).toISOString(),
      ageMinutes: last === null ? null : Math.max(0, Math.floor((n - last) / 60000)),
      // Only a recent, complete, real sync may be described as shared and current.
      isConfirmedCurrent: state === 'synced',
    });
    if (scope.mode === 'demo') return out('simulated');
    if (!resolveAccess(scope).canRead) return out('no_access');
    if (scope.mode === 'local') return out('local_only');
    if (s.conflictCount > 0) return out('conflict');
    if (s.online === false || s.status === 'offline') return out('offline');
    if (s.pendingCount > 0) return out('pending');
    if (last === null) return out('never_synced');
    if (n - last > STALE_AFTER_MS) return out('stale');
    return out('synced');
  }

  // ---------- Baby and family views ----------
  function latestFor(records, nowMs) {
    const past = records.filter((r) => r.ms <= nowMs && !readCoord(r) && r.type !== 'appointment');
    const first = (fn) => past.find(fn) || null;
    return {
      feed: first((r) => r.type === 'feed'),
      measuredFeed: first((r) => r.type === 'feed' && num(r.ml) !== null),
      diaper: first(hasDiaper),
      sleep: first((r) => r.type === 'sleep'),
      weight: first((r) => r.type === 'growth' && num(r.weight_g) !== null),
      length: first((r) => r.type === 'growth' && num(r.length_cm) !== null),
      head: first((r) => r.type === 'growth' && num(r.head_cm) !== null),
      health: first((r) => r.type === 'health'),
      note: first(isCaregiverNote),
      milestone: first(isMilestone),
      any: past[0] || null,
    };
  }

  function buildCalendar(records, tasks, nowMs, days, span) {
    const from = days.startOf(0);
    const to = days.startOf(span);
    const items = [
      ...records.filter((r) => r.type === 'appointment' && r.ms >= from && r.ms < to)
        .map((r) => ({ kind: 'appointment', id: r.id, babyId: r.babyId, ms: r.ms, title: r.title || r.note || '', past: r.ms < nowMs })),
      ...tasks.filter((x) => !x.done && x.dueMs !== null && x.dueMs < to)
        .map((x) => ({ kind: 'task', id: x.id, babyId: x.babyId, ms: x.dueMs, title: x.text, past: x.dueMs < nowMs })),
    ].sort((a, b) => a.ms - b.ms);
    const byDay = new Map();
    for (const it of items) {
      const k = days.keyOf(it.ms);
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push({ ...it, at: new Date(it.ms).toISOString() });
    }
    return [...byDay.entries()].map(([dayKey, list]) => ({ dayKey, items: list }));
  }

  function analyzeFamily(input) {
    const cfg = input || {};
    const scope = cfg.scope || {};
    const nowMs = nowOf(cfg.now);
    const data = scopeData(scope, cfg.babies, cfg.records);
    const attribute = createAttributor(scope, data.records, data.access.canRead ? cfg.members : []);
    const days = dayBounds(nowMs, cfg.timezone);
    const timers = cfg.sleepTimers || {};
    const coordination = readCoordination(data.records, attribute);

    const babies = data.babies.map((baby) => {
      const own = data.records.filter((r) => r.babyId === baby.id);
      const opt = { nowMs, activeSleepStartIso: timers[baby.id] || null };
      return {
        baby,
        age: NutritionEngine.computeBabyAgeInfo(baby, nowMs),
        latest: latestFor(own, nowMs),
        rolling24h: aggregate(own, nowMs - D, nowMs + 1, opt),
        today: aggregate(own, days.startOf(0), nowMs + 1, opt),
        // The seven complete calendar days before today.
        week: aggregate(own, days.startOf(-7), days.startOf(0), opt),
        activeSleepStartIso: opt.activeSleepStartIso,
        openTasks: coordination.tasks.filter((x) => x.babyId === baby.id && !x.done).length,
        unacknowledgedHandovers: coordination.handovers.filter((x) => x.babyId === baby.id && !x.acknowledgements.length).length,
      };
    });

    return {
      engineVersion: ENGINE_VERSION,
      generatedAt: new Date(nowMs).toISOString(),
      access: data.access,
      freshness: computeFreshness(scope, cfg.sync, nowMs),
      excluded: data.excluded,
      babies,
      timeline: data.records
        .filter((r) => r.ms <= nowMs && r.type !== 'appointment')
        .map((r) => ({ id: r.id, babyId: r.babyId, type: r.type, at: r.at, coord: readCoord(r), by: attribute(r), pending: Boolean(r.pending), record: r })),
      duplicates: findPossibleDuplicates(data.records),
      handovers: coordination.handovers,
      tasks: coordination.tasks,
      calendar: buildCalendar(data.records, coordination.tasks, nowMs, days, 14),
    };
  }

  // ---------- Handover ----------
  function buildHandover(input) {
    const cfg = input || {};
    const scope = cfg.scope || {};
    const nowMs = nowOf(cfg.now);
    const hours = [4, 8, 12, 24].includes(cfg.hours) ? cfg.hours : 12;
    const data = scopeData(scope, cfg.babies, cfg.records);
    const baby = data.babies.find((b) => b.id === cfg.babyId) || null;
    if (!data.access.canRead || !baby) return { available: false, reason: data.access.reason || 'unknown_baby' };

    const own = data.records.filter((r) => r.babyId === baby.id);
    const attribute = createAttributor(scope, data.records, cfg.members);
    const withBy = (r) => (r ? { record: r, by: attribute(r) } : null);
    const startMs = nowMs - hours * H;
    const activeSleepStartIso = (cfg.sleepTimers || {})[baby.id] || null;
    const latest = latestFor(own, nowMs);
    const feeds = own.filter((r) => r.type === 'feed' && r.ms <= nowMs).slice(0, 5);
    const coordination = readCoordination(own, attribute);
    const totals = aggregate(own, startMs, nowMs + 1, { nowMs, activeSleepStartIso });
    const freshness = computeFreshness(scope, cfg.sync, nowMs);
    const duplicates = findPossibleDuplicates(own.filter((r) => r.ms >= startMs && r.ms <= nowMs));

    const limitations = ['records_only'];
    if (!latest.any || nowMs - latest.any.ms > 6 * H) limitations.push('no_recent_records');
    if (totals.feeds.unmeasuredCount > 0) limitations.push('unmeasured_feeds');
    if (duplicates.length) limitations.push('possible_duplicates');
    if (freshness.state === 'local_only') limitations.push('this_device_only');
    else if (freshness.state === 'simulated') limitations.push('simulated');
    else if (freshness.state !== 'synced') limitations.push('not_current');

    const sleepMin = latest.sleep ? num(latest.sleep.minutes) : null;
    return {
      available: true, engineVersion: ENGINE_VERSION, generatedAt: new Date(nowMs).toISOString(), hours, baby,
      lastFeed: withBy(latest.feed),
      lastMeasuredFeed: withBy(latest.measuredFeed),
      // Minutes between the last recorded feeds, newest first. Descriptive only: no next feed is ever derived.
      feedGapsMin: feeds.slice(1).map((r, i) => Math.round((feeds[i].ms - r.ms) / 60000)),
      lastDiaper: withBy(latest.diaper),
      lastSleep: latest.sleep
        ? { ...withBy(latest.sleep), endIso: sleepMin ? new Date(Math.min(nowMs, latest.sleep.ms + sleepMin * 60000)).toISOString() : null }
        : null,
      activeSleepStartIso,
      measurements: { weight: withBy(latest.weight), length: withBy(latest.length), head: withBy(latest.head) },
      notes: own.filter((r) => r.ms >= startMs && r.ms <= nowMs && (isCaregiverNote(r) || r.type === 'health')).slice(0, 5).map(withBy),
      totals,
      appointments: own.filter((r) => r.type === 'appointment' && r.ms >= nowMs && r.ms < nowMs + 7 * D).sort((a, b) => a.ms - b.ms),
      openTasks: coordination.tasks.filter((x) => !x.done),
      handovers: coordination.handovers.slice(0, 5),
      duplicates, freshness, limitations,
    };
  }

  const api = {
    ENGINE_VERSION, STALE_AFTER_MS, TASK_CATEGORIES,
    resolveAccess, scopeData, readCoord, isMilestone, isCaregiverNote, build, readCoordination,
    aggregate, findPossibleDuplicates, dayBounds, computeFreshness, analyzeFamily, buildHandover,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.NurtureV44 = root.NurtureV44 || {}; root.NurtureV44.FamilyEngine = api; }
})(typeof window === 'undefined' ? globalThis : window);
