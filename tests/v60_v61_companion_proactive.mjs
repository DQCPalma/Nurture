// Nurture V6.0 / V6.1 — AI Baby Companion & Proactive Intelligence Synthetic Tests
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AI = require('../src/v44/companion/aiCompanionEngine.js');
const Proactive = require('../src/v44/companion/proactiveEngine.js');

// Enforce offline execution: any network call fails the test
const origFetch = globalThis.fetch;
globalThis.fetch = () => { throw new Error('Network call forbidden during offline Companion/Proactive execution'); };

const now = new Date('2026-12-21T10:00:00Z');
const baby = { id: 'b1', name: 'Synthetic Baby', birth: '2026-06-21T08:00:00Z' }; // 6 months old
const records = [
  { id: 'f1', babyId: 'b1', type: 'feed', at: '2026-12-21T04:00:00Z', ml: 120 },
  { id: 'f2', babyId: 'b1', type: 'feed', at: '2026-12-21T07:00:00Z', ml: 140 },
  { id: 's1', babyId: 'b1', type: 'sleep', at: '2026-12-21T05:00:00Z', durationMin: 90 },
  { id: 'g1', babyId: 'b1', type: 'growth', at: '2026-11-10', weight_g: 7500, length_cm: 67.2 }, // >30 days ago
  { id: 'a1', babyId: 'b1', type: 'appointment', at: '2026-12-22T10:00:00Z', title: '6-month well-child checkup' },
  { id: 'o1', babyId: 'b1', type: 'observation', at: '2026-12-21T08:00:00Z', note: 'Smiled after morning feed' },
];

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('PASS:', name); }

try {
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

  test('V6.0 generates 7 distinct purpose-built summaries and rejects paid external AI', () => {
    const ctx = AI.buildBabyContext({ baby, records, now });
    const kinds = ['morning', 'evening', '24h', '7day', 'weeklyDevelopment', 'caregiverHandover', 'pediatricAppointment'];
    const headlines = new Set();
    for (const kind of kinds) {
      const s = AI.generateSummary(kind, ctx);
      assert.equal(s.kind, kind);
      assert.ok(s.sections && typeof s.sections === 'object', `${kind} must have dedicated sections`);
      headlines.add(s.headline);
    }
    assert.equal(headlines.size, 7, 'All 7 summaries must have distinct purpose-built headlines');
    const handover = AI.generateSummary('caregiverHandover', ctx);
    assert.ok(handover.sections.whatChanged24h && handover.sections.recentObservations);
    assert.equal(handover.sections.whatChanged.fallbackTo24h, true, 'Single-caregiver handover falls back to 24h');

    // Multi-caregiver handover delta since last entry by another caregiver
    const multiRecs = [
      { id: 'f1', babyId: 'b1', type: 'feed', at: '2026-12-21T04:00:00Z', ml: 120, createdBy: 'caregiver-B' },
      { id: 'f2', babyId: 'b1', type: 'feed', at: '2026-12-21T07:00:00Z', ml: 140, createdBy: 'caregiver-A' },
      { id: 'o1', babyId: 'b1', type: 'observation', at: '2026-12-21T08:00:00Z', note: 'Happy after feed', createdBy: 'caregiver-A' },
    ];
    const multiCtx = AI.buildBabyContext({ baby, records: multiRecs, currentCaregiverId: 'caregiver-A', now });
    const multiHandover = AI.generateSummary('caregiverHandover', multiCtx);
    assert.equal(multiHandover.sections.whatChanged.fallbackTo24h, false);
    assert.equal(multiHandover.sections.whatChanged.otherCaregiverId, 'caregiver-B');
    assert.equal(multiHandover.sections.whatChanged.feeds, 1);
    assert.equal(multiHandover.sections.whatChanged.ml, 140);
    assert.equal(multiHandover.sections.whatChanged.observations.length, 1);
    const appt = AI.generateSummary('pediatricAppointment', ctx);
    assert.ok(Array.isArray(appt.sections.suggestedQuestions) && appt.sections.suggestedQuestions.length >= 3);
    assert.throws(() => AI.createCompanionProvider({ mode: 'external-paid' }), /disabled by policy/);
  });

  test('V6.1 proactive engine covers all 7 signal types with citations, priorities, snooze, ack & deduplication', () => {
    const res = Proactive.analyzeProactiveSignals({ baby, records, prefs: { quietStart: 22, quietEnd: 7, timeZone: 'Europe/Lisbon' }, now });
    const kinds = new Set(res.signals.map((s) => s.kind));
    for (const expected of ['adaptive_feeding_window', 'sleep_pattern', 'diaper_completeness', 'growth_checkup_cadence', 'appointment_reminder', 'vaccination_schedule', 'milestone_reminder']) {
      assert.ok(kinds.has(expected), `Missing proactive signal: ${expected}`);
    }
    assert.ok(res.signals.every((s) => s.isMedicalFact === false));

    const vac = res.signals.find((s) => s.kind === 'vaccination_schedule');
    assert.ok(vac.source && vac.jurisdiction && vac.reviewDate, 'Vaccination signal must cite source, jurisdiction & reviewDate');
    const mil = res.signals.find((s) => s.kind === 'milestone_reminder');
    assert.ok(mil.source && mil.jurisdiction && mil.reviewDate, 'Milestone signal must cite source, jurisdiction & reviewDate');

    // Acknowledgement & snooze deduplicate signals
    const feedSig = res.signals.find((s) => s.kind === 'adaptive_feeding_window');
    const ackRes = Proactive.analyzeProactiveSignals({
      baby, records, now,
      acknowledgedKeys: [feedSig.dedupKey],
      snoozedUntil: { ['appt:b1:a1']: '2026-12-22T00:00:00Z' },
    });
    assert.equal(ackRes.signals.length, res.signals.length - 2);
  });

  test('V6.1 quiet hours respect timezone across Europe/Lisbon summer (UTC+1) and winter (UTC+0) DST', () => {
    // 21:30 UTC in July is 22:30 WEST (Europe/Lisbon) -> IN quiet hours (22:00-07:00)
    const summerUtc = new Date('2026-07-15T21:30:00Z');
    assert.equal(Proactive.isWithinQuietHours(summerUtc, 22, 7, 'Europe/Lisbon'), true);
    // 21:30 UTC in December is 21:30 WET (Europe/Lisbon) -> NOT in quiet hours
    const winterUtc = new Date('2026-12-15T21:30:00Z');
    assert.equal(Proactive.isWithinQuietHours(winterUtc, 22, 7, 'Europe/Lisbon'), false);
  });

  console.log(`\nALL V6.0/V6.1 COMPANION & PROACTIVE TESTS PASSED (${passed}/${passed}) [OFFLINE VERIFIED]`);
} finally {
  globalThis.fetch = origFetch;
}
