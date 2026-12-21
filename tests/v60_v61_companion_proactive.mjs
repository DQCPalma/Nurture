// Nurture V6.0 / V6.1 — AI Baby Companion & Proactive Intelligence Synthetic Tests
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AI = require('../src/v44/companion/aiCompanionEngine.js');
const Proactive = require('../src/v44/companion/proactiveEngine.js');

const now = new Date('2026-12-21T10:00:00Z');
const baby = { id: 'b1', name: 'Synthetic Baby', birth: '2026-06-21T08:00:00Z' };
const records = [
  { id: 'f1', babyId: 'b1', type: 'feed', at: '2026-12-21T04:00:00Z', ml: 120 },
  { id: 'f2', babyId: 'b1', type: 'feed', at: '2026-12-21T07:00:00Z', ml: 140 },
  { id: 's1', babyId: 'b1', type: 'sleep', at: '2026-12-21T05:00:00Z', durationMin: 90 },
  { id: 'g1', babyId: 'b1', type: 'growth', at: '2026-12-15', weight_g: 7500, length_cm: 67.2 },
  { id: 'a1', babyId: 'b1', type: 'appointment', at: '2026-12-22T10:00:00Z', title: '6-month well-child checkup' },
  { id: 'o1', babyId: 'b1', type: 'observation', at: '2026-12-21T08:00:00Z', note: 'Smiled after morning feed' },
];

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('PASS:', name); }

test('V6.0 context engine separates facts, trends, observations, explanations and labels local rules honestly', () => {
  const ctx = AI.buildBabyContext({ baby, records, now });
  assert.equal(ctx.meta.externalAiUsed, false);
  assert.equal(ctx.meta.provider, 'local-deterministic-rules');
  assert.equal(ctx.facts.feeds24Count, 2);
  assert.equal(ctx.facts.totalMl24, 260);
  assert.equal(ctx.facts.totalSleepMin24, 90);
  assert.equal(ctx.facts.latestGrowth.weight_g, 7500);
  assert.equal(ctx.observations.length, 1);
  assert.ok(ctx.explanations.length >= 2);
});

test('V6.0 Q&A grounds answers in records, handles insufficient data, and enforces clinical safety boundary', () => {
  const ctx = AI.buildBabyContext({ baby, records, now });
  const feedAns = AI.answerQuestion({ question: 'How much milk in the last 24h?', context: ctx });
  assert.equal(feedAns.status, 'grounded');
  assert.ok(feedAns.answer.includes('260 ml'));
  assert.ok(feedAns.sources.length >= 2);

  const blocked = AI.answerQuestion({ question: 'What paracetamol dose should I give for fever?', context: ctx });
  assert.equal(blocked.status, 'safety_boundary');
  assert.equal(blocked.safetyBoundary, true);
  assert.ok(blocked.answer.includes('cannot diagnose'));

  const emptyCtx = AI.buildBabyContext({ baby, records: [], now });
  const insuf = AI.answerQuestion({ question: 'How much milk today?', context: emptyCtx });
  assert.equal(insuf.status, 'insufficient_data');
});

test('V6.0 generates all 7 structured summaries and rejects paid external AI', () => {
  const ctx = AI.buildBabyContext({ baby, records, now });
  for (const kind of ['morning', 'evening', '24h', '7day', 'weeklyDevelopment', 'caregiverHandover', 'pediatricAppointment']) {
    const s = AI.generateSummary(kind, ctx);
    assert.equal(s.kind, kind);
    assert.ok(s.escalationNote.length > 10);
  }
  assert.throws(() => AI.createCompanionProvider({ mode: 'external-paid' }), /disabled by policy/);
});

test('V6.1 proactive engine detects adaptive feeding window, diaper gap, appointment, quiet hours, snooze & ack', () => {
  const res = Proactive.analyzeProactiveSignals({ baby, records, prefs: { quietStart: 22, quietEnd: 7 }, now });
  assert.equal(res.signals.length, 3);
  assert.ok(res.signals.every((s) => s.isMedicalFact === false));
  const feedSig = res.signals.find((s) => s.kind === 'adaptive_feeding_window');
  assert.ok(feedSig && feedSig.title.includes('180 min'));

  // Quiet hours at 23:00 suppress medium/low but keep high priority appointment
  const night = new Date('2026-12-21T23:00:00');
  const nightRes = Proactive.analyzeProactiveSignals({ baby, records, prefs: { quietStart: 22, quietEnd: 7 }, now: night });
  assert.equal(nightRes.quietHoursActive, true);
  assert.equal(nightRes.signals.find((s) => s.kind === 'appointment_reminder').suppressedByQuietHours, false);

  // Acknowledgement & snooze deduplicate signals
  const ackRes = Proactive.analyzeProactiveSignals({
    baby, records, now,
    acknowledgedKeys: [feedSig.dedupKey],
    snoozedUntil: { [`appt:b1:a1`]: '2026-12-22T00:00:00Z' },
  });
  assert.equal(ackRes.signals.length, 1);
});

console.log(`\nALL V6.0/V6.1 COMPANION & PROACTIVE TESTS PASSED (${passed}/${passed})`);
