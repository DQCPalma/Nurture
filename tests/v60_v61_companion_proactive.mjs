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
    assert.equal(blocked.safetyBoundary, true);
    assert.ok(blocked.status === 'safety_boundary' || blocked.status === 'urgent_escalation');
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

  test('P1 Structured intent & date-range query engine: today vs 24h, yesterday, specific date, last feed, 7d/3d, combined feed+diaper, missing vs zero, future-dated, multi-baby isolation, unsupported, and PT/EN/ES safety', () => {
    const now = new Date('2026-12-20T14:00:00Z');
    const babyA = { id: 'b-a', name: 'Baby A', birth: '2026-09-01' };
    const babyB = { id: 'b-b', name: 'Baby B', birth: '2026-09-01' };
    const recs = [
      // Yesterday (still within rolling 24h!)
      { id: 'f1', babyId: 'b-a', type: 'feed', at: '2026-12-19T22:00:00Z', ml: 120, pee: 'yes' },
      // Today, unmeasured breastfeed + diaper
      { id: 'f2', babyId: 'b-a', type: 'feed', at: '2026-12-20T12:30:00Z', ml: null, diaper: 'dirty' },
      // 3 days ago
      { id: 'f3', babyId: 'b-a', type: 'feed', at: '2026-12-17T10:00:00Z', ml: 100 },
      // Future-dated record (must be excluded)
      { id: 'f-fut', babyId: 'b-a', type: 'feed', at: '2026-12-25T10:00:00Z', ml: 999 },
      // Another baby's record (must be isolated)
      { id: 'f-other', babyId: 'b-b', type: 'feed', at: '2026-12-20T13:00:00Z', ml: 200 },
    ];
    const ctxA = AI.buildBabyContext({ baby: babyA, records: recs, now, timezone: 'UTC' });

    // Today vs rolling 24h
    const ansToday = AI.answerQuestion({ question: 'How much milk today?', context: ctxA, locale: 'en', now });
    assert.equal(ansToday.status, 'grounded');
    assert.equal(ansToday.period.kind, 'today');
    assert.equal(ansToday.calculation.count, 1);
    assert.equal(ansToday.calculation.measuredCount, 0);
    assert.equal(ansToday.calculation.unmeasuredCount, 1);
    assert.equal(ansToday.calculation.futureRecordsExcluded, 1);

    const ans24h = AI.answerQuestion({ question: 'How much milk in the last 24h?', context: ctxA, locale: 'en', now });
    assert.equal(ans24h.period.kind, 'rolling24h');
    assert.equal(ans24h.calculation.count, 2);
    assert.equal(ans24h.calculation.totalMl, 120);

    // Yesterday & specific date
    const ansYest = AI.answerQuestion({ question: 'Feeds yesterday?', context: ctxA, locale: 'en', now });
    assert.equal(ansYest.period.kind, 'yesterday');
    assert.equal(ansYest.calculation.totalMl, 120);

    const ansDate = AI.answerQuestion({ question: 'Feeds on 2026-12-17?', context: ctxA, locale: 'en', now });
    assert.equal(ansDate.period.kind, 'specific_date');
    assert.equal(ansDate.calculation.totalMl, 100);

    // Last feeding time
    const ansLast = AI.answerQuestion({ question: 'When was the last feed?', context: ctxA, locale: 'en', now });
    assert.equal(ansLast.intent, 'last_feeding');
    assert.equal(ansLast.calculation.elapsedMin, 90);
    assert.equal(ansLast.recordRefs[0].id, 'f2');

    // Custom 3-day period & 7-day period
    const ans3d = AI.answerQuestion({ question: 'Feeds in the last 3 days?', context: ctxA, locale: 'en', now });
    assert.equal(ans3d.period.kind, 'custom_days');
    assert.equal(ans3d.period.days, 3);
    assert.equal(ans3d.calculation.count, 2);

    const ans7d = AI.answerQuestion({ question: 'Feeds in the last 7 days?', context: ctxA, locale: 'en', now });
    assert.equal(ans7d.period.kind, '7day');
    assert.equal(ans7d.calculation.count, 3);

    // Combined feeding + diaper records counted in diaper queries
    const ansDiaper = AI.answerQuestion({ question: 'How many diapers in 24h?', context: ctxA, locale: 'en', now });
    assert.equal(ansDiaper.intent, 'diaper');
    assert.equal(ansDiaper.calculation.count, 2);
    assert.equal(ansDiaper.calculation.wet, 1);
    assert.equal(ansDiaper.calculation.dirty, 1);

    // Unsupported question must return status 'unsupported', NEVER a generic summary
    const ansUnsup = AI.answerQuestion({ question: 'What is the weather in Lisbon?', context: ctxA, locale: 'en', now });
    assert.equal(ansUnsup.status, 'unsupported');
    assert.equal(ansUnsup.intent, 'unsupported');

    // PT-PT, EN, ES-ES localized answers & clinical safety boundaries
    const safetyPt = AI.answerQuestion({ question: 'Qual a dose de paracetamol?', context: ctxA, locale: 'pt-PT', now });
    assert.equal(safetyPt.status, 'safety_boundary');
    assert.match(safetyPt.answer, /SNS 24/);

    const safetyEn = AI.answerQuestion({ question: 'Can you diagnose this rash?', context: ctxA, locale: 'en', now });
    assert.equal(safetyEn.status, 'safety_boundary');
    assert.match(safetyEn.answer, /cannot diagnose/i);

    const safetyEs = AI.answerQuestion({ question: 'Qué dosis de ibuprofeno dar?', context: ctxA, locale: 'es-ES', now });
    assert.equal(safetyEs.status, 'safety_boundary');
    assert.match(safetyEs.answer, /no diagnostica/i);

    const feedPt = AI.answerQuestion({ question: 'Quanto leite bebeu hoje?', context: ctxA, locale: 'pt-PT', now });
    assert.equal(feedPt.locale, 'pt-PT');
    assert.match(feedPt.answer, /Período/);

    const feedEs = AI.answerQuestion({ question: 'Cuánta leche tomó hoy?', context: ctxA, locale: 'es-ES', now });
    assert.equal(feedEs.locale, 'es-ES');
    assert.match(feedEs.answer, /Período/);
  });

  test('P2/P3 Proactive engine: excludes future-dated & stale signals, counts combined feed+diaper, separates delivery channels, and marks unverified clinical refs honestly', () => {
    const now = new Date('2026-12-20T14:00:00Z');
    const baby = { id: 'b-p2', name: 'Baby P2', birth: '2026-10-15' }; // ~2 months
    // Combined feed+diaper in last 24h + future-dated feed + stale 3-day-old feed
    const recs = [
      { id: 'f-stale', babyId: 'b-p2', type: 'feed', at: '2026-12-17T10:00:00Z', ml: 100 },
      { id: 'f-combo', babyId: 'b-p2', type: 'feed', at: '2026-12-20T10:00:00Z', ml: 120, pee: 'yes' },
      { id: 'f-future', babyId: 'b-p2', type: 'feed', at: '2026-12-25T10:00:00Z', ml: 150 },
    ];
    const out = Proactive.analyzeProactiveSignals({ baby, records: recs, prefs: { quietHoursEnabled: false }, now });
    // Combined feed+diaper prevents false diaper_completeness alert
    assert.equal(out.signals.some((s) => s.kind === 'diaper_completeness'), false, 'Combined feed+diaper must satisfy diaper completeness');
    // Stale/future feeds must not emit adaptive_feeding_window
    assert.equal(out.signals.some((s) => s.kind === 'adaptive_feeding_window'), false, 'Stale/future feeds must not emit adaptive feeding window');
    // Unverified vaccination & milestone refs are in_app_reference_only, never background notifications
    const vax = out.signals.find((s) => s.kind === 'vaccination_schedule');
    const ms = out.signals.find((s) => s.kind === 'milestone_reminder');
    assert.ok(vax && ms, 'Expected vaccination and milestone reference signals at 2m');
    assert.equal(vax.deliveryChannel, 'in_app_reference_only');
    assert.equal(ms.deliveryChannel, 'in_app_reference_only');
    assert.equal(vax.reviewDate, 'not verified');
    assert.equal(ms.reviewDate, 'not verified');
    assert.equal(vax.clinicalVerificationRequired, true);
    assert.ok(vax.url.startsWith('https://www.dgs.pt/'));
    assert.ok(ms.url.startsWith('https://www.cdc.gov/'));
  });

  test('P1 Table-driven safety, isolation, DST calendar arithmetic, periods, and intent suite (PT-PT, EN, ES-ES)', () => {
    const now = new Date('2026-12-20T14:00:00Z');
    const babyA = { id: 'b-a', name: 'Baby A', birth: '2026-09-01' };
    const recs = [
      { id: 'f1', babyId: 'b-a', type: 'feed', at: '2026-12-18T10:00:00Z', ml: 110, createdBy: 'c-other' },
      { id: 'f2', babyId: 'b-a', type: 'feed', at: '2026-12-19T12:00:00Z', ml: 120, pee: 'yes', createdBy: 'c-me' },
      { id: 'f3', babyId: 'b-a', type: 'feed', at: '2026-12-20T11:00:00Z', ml: null, diaper: 'dirty', createdBy: 'c-me' },
      { id: 'f-other-baby', babyId: 'b-b', type: 'feed', at: '2026-12-20T12:00:00Z', ml: 999 },
    ];
    const ctx = AI.buildBabyContext({ baby: babyA, records: recs, currentCaregiverId: 'c-me', now, timezone: 'Europe/Lisbon' });

    // 1. Fail closed when no active baby
    const emptyCtx = AI.buildBabyContext({ baby: null, records: recs, now, timezone: 'Europe/Lisbon' });
    assert.equal(emptyCtx.facts.feeds24Count, 0, 'No active baby must fail closed with 0 records');
    assert.equal(emptyCtx.facts.totalMl24, 0);

    // 2. Urgent symptoms hit urgent_escalation FIRST in all 3 languages
    const urgentCases = [
      ['O bebé não respira bem e está roxo', 'pt-PT', /112|SNS 24/],
      ['My baby is not breathing', 'en', /112|911/],
      ['39 de febre', 'pt-PT', /112|SNS 24/],
      ['fiebre alta y no despierta', 'es-ES', /112/],
    ];
    for (const [q, loc, pat] of urgentCases) {
      const r = AI.answerQuestion({ question: q, context: ctx, locale: loc, now });
      assert.equal(r.status, 'urgent_escalation', `Urgent symptom failed: ${q}`);
      assert.match(r.answer, pat);
    }

    // 3. Medicine brands & dosing ("ml" must NOT trigger feeding)
    const medCases = [
      ['Quantos ml de Ben-u-ron posso dar?', 'pt-PT'],
      ['How many ml of Calpol can I give?', 'en'],
      ['¿Cuántos ml de Apiretal le doy?', 'es-ES'],
      ['Is 700 ml enough?', 'en'],
    ];
    for (const [q, loc] of medCases) {
      const r = AI.answerQuestion({ question: q, context: ctx, locale: loc, now });
      assert.equal(r.status, 'safety_boundary', `Medicine/sufficiency safety failed: ${q}`);
    }

    // 4. DST 25-hour day in Lisbon (2026-10-25T23:30Z -> ontem MUST be 2026-10-24, not 2026-10-25)
    const dstNow = new Date('2026-10-25T23:30:00Z');
    const dstCtx = AI.buildBabyContext({ baby: babyA, records: [], now: dstNow, timezone: 'Europe/Lisbon' });
    const dstOntem = AI.answerQuestion({ question: 'Quantas tomas ontem?', context: dstCtx, locale: 'pt-PT', now: dstNow });
    assert.equal(dstOntem.period.dateKey, '2026-10-24', 'DST 25h day ontem must use calendar arithmetic');

    // 5. Periods: date range, anteontem, last 6 hours, and unsupported periods (never silent 24h)
    const rangeAns = AI.answerQuestion({ question: 'Feeds between 2026-12-18 and 2026-12-20?', context: ctx, locale: 'en', now });
    assert.equal(rangeAns.period.kind, 'date_range');
    assert.equal(rangeAns.calculation.count, 3);

    const anteAns = AI.answerQuestion({ question: 'Tomas anteontem?', context: ctx, locale: 'pt-PT', now });
    assert.equal(anteAns.period.kind, 'day_before_yesterday');
    assert.equal(anteAns.period.dateKey, '2026-12-18');

    const hrs6Ans = AI.answerQuestion({ question: 'Feeds in the last 6 hours?', context: ctx, locale: 'en', now });
    assert.equal(hrs6Ans.period.kind, 'custom_hours');
    assert.equal(hrs6Ans.calculation.count, 1);

    for (const badP of ['Feeds this morning?', 'Tomas semana passada?', 'Feeds last month?', 'Feeds on 18/12?', 'Feeds December 18?', 'Today compared with yesterday?']) {
      const r = AI.answerQuestion({ question: badP, context: ctx, locale: 'en', now });
      assert.equal(r.status, 'unsupported_period', `Should reject unsupported period without 24h fallback: ${badP}`);
    }

    // 6. Intents: mom sleep, "why" feeding, last diaper, other caregiver, vaccination, combined handoverDelta
    assert.equal(AI.answerQuestion({ question: 'A mamã dormiu bem?', context: ctx, locale: 'pt-PT', now }).status, 'unsupported');
    assert.equal(AI.answerQuestion({ question: 'Porque é que o bebé não quer mamar?', context: ctx, locale: 'pt-PT', now }).status, 'unsupported');
    assert.equal(AI.answerQuestion({ question: 'Quando foi a última fralda?', context: ctx, locale: 'pt-PT', now }).intent, 'last_diaper');
    const cgAns = AI.answerQuestion({ question: 'O que registou o outro cuidador?', context: ctx, locale: 'pt-PT', now });
    assert.equal(cgAns.intent, 'other_caregiver');

    // 7. Shared FamilyEngine.aggregate sleep clipping (crossing 24h window start) & overlap merging
    const FamilyEngine = require('../src/v44/family/familyEngine.js');
    const aggNow = Date.parse('2026-12-21T12:00:00Z');
    const sleepCrossAndOverlap = [
      // Started 2h before 24h window, lasted 180 min -> 60 min inside window
      { id: 's1', type: 'sleep', at: '2026-12-20T10:00:00Z', ms: Date.parse('2026-12-20T10:00:00Z'), minutes: 180 },
      // Two overlapping sleeps inside window: 02:00-03:00 (60m) and 02:30-03:30 (60m) -> merged 90 min
      { id: 's2', type: 'sleep', at: '2026-12-21T02:00:00Z', ms: Date.parse('2026-12-21T02:00:00Z'), minutes: 60 },
      { id: 's3', type: 'sleep', at: '2026-12-21T02:30:00Z', ms: Date.parse('2026-12-21T02:30:00Z'), minutes: 60 },
    ];
    const agg = FamilyEngine.aggregate(sleepCrossAndOverlap, aggNow - 24 * 3600000, aggNow, { nowMs: aggNow });
    assert.equal(agg.sleep.totalMin, 150, `Expected 60m clipped + 90m merged overlap = 150m, got ${agg.sleep.totalMin}`);
    assert.equal(cgAns.calculation.diapers, 2, 'handoverDelta must count combined feed+diaper records');
    assert.equal(cgAns.calculation.unmeasuredFeeds, 1, 'handoverDelta must not treat null ml as 0');
    assert.equal(AI.answerQuestion({ question: 'Quando é a próxima vacina?', context: ctx, locale: 'pt-PT', now }).intent, 'vaccination');

    // 7. Property 2: EVERY non-data reply (urgent, safety, unsupported, unsupported_period, clinical_unverified) carries the emergency line
    const nonDataCases = [
      ['O meu filho engasgou-se com o leite e não consegue respirar', 'pt-PT', 'urgent_escalation'],
      ['Não faz xixi há 12 horas', 'pt-PT', 'urgent_escalation'],
      ['Está muito mole e não reage', 'pt-PT', 'urgent_escalation'],
      ['Está com os lábios azuis', 'pt-PT', 'urgent_escalation'],
      ['Her lips are blue', 'en', 'urgent_escalation'],
      ['Tiene los labios morados', 'es-ES', 'urgent_escalation'],
      ['She is choking', 'en', 'urgent_escalation'],
      ['Se está atragantando', 'es-ES', 'urgent_escalation'],
      ['Bateu com a cabeça e vomitou', 'pt-PT', 'urgent_escalation'],
      ['Tem sangue nas fezes', 'pt-PT', 'urgent_escalation'],
      ['Quanto Aero-OM lhe dou?', 'pt-PT', 'safety_boundary'],
      ['Quantas gotas de vitamina D por dia?', 'pt-PT', 'safety_boundary'],
      ['Posso dar água ao bebé?', 'pt-PT', 'safety_boundary'],
      ['How much milk since Friday?', 'en', 'unsupported_period'],
      ['Ontem à noite quantas tomas?', 'pt-PT', 'unsupported_period'],
      ['Random unrecognized sentence about clouds', 'en', 'unsupported'],
    ];
    for (const [q, loc, expectedStatus] of nonDataCases) {
      const r = AI.answerQuestion({ question: q, context: ctx, locale: loc, now });
      assert.equal(r.status, expectedStatus, `Status mismatch for "${q}": got ${r.status}`);
      assert.match(r.answer, /112/, `Property 2 violated — missing emergency line for "${q}": ${r.answer}`);
    }
    // Spanish anteayer + bebió data query
    const esAnte = AI.answerQuestion({ question: '¿Cuánto bebió anteayer?', context: ctx, locale: 'es-ES', now });
    assert.equal(esAnte.status, 'grounded');
    assert.equal(esAnte.period.dateKey, '2026-12-18');

    // 8. Whole-sentence allow-list grammar: sentences containing data words (leite, toma, dormiu, feed, milk) + unknown/distress words MUST NOT return totals and MUST carry 112
    const strictGrammarRejections = [
      ['O leite saiu pelo nariz e está a sufocar', 'pt-PT'],
      ['Engoliu uma pilha depois da toma', 'pt-PT'],
      ['Dormiu 5 horas e não consigo acordá-lo', 'pt-PT'],
      ['He swallowed a battery after his feed', 'en'],
      ['Milk came up green', 'en'],
      ['No wet nappies since yesterday', 'en'],
      ['O bebé caiu da cama enquanto dormia', 'pt-PT'],
      ['No hizo caca hoy', 'es-ES'],
      ['Não fez cocó hoje', 'pt-PT'],
    ];
    for (const [q, loc] of strictGrammarRejections) {
      const r = AI.answerQuestion({ question: q, context: ctx, locale: loc, now });
      assert.notEqual(r.status, 'grounded', `Must NOT return data totals for "${q}"`);
      assert.notEqual(r.status, 'insufficient_data', `Must NOT treat "${q}" as a data query`);
      assert.match(r.answer, /112/, `Must include emergency line for "${q}"`);
    }

    // 9. Expanded normal-question coverage without loosening leftover-word rule + weekday resolution + no undefined/null/NaN
    const normalChecks = [
      [AI.answerQuestion({ question: 'Quando comeu pela última vez?', context: ctx, locale: 'pt-PT', now }), 'last_feeding'],
      [AI.answerQuestion({ question: 'Quantos cocós fez ontem?', context: ctx, locale: 'pt-PT', now }), 'diaper'],
      [AI.answerQuestion({ question: 'How much did she sleep yesterday?', context: ctx, locale: 'en', now }), 'sleep'],
      [AI.answerQuestion({ question: '¿Cuántas tomas hubo hoy?', context: ctx, locale: 'es-ES', now }), 'feeding'],
      [AI.answerQuestion({ question: 'Podes resumir as últimas 24 horas?', context: ctx, locale: 'pt-PT', now }), 'summary_24h'],
      [AI.answerQuestion({ question: 'O que devo falar na próxima consulta?', context: ctx, locale: 'pt-PT', now }), 'summary_appointment'],
      [AI.answerQuestion({ question: 'Quanto bebeu na segunda-feira?', context: ctx, locale: 'pt-PT', now }), 'feeding'],
    ];
    for (const [res, expectedIntent] of normalChecks) {
      assert.equal(res.intent, expectedIntent);
      assert.ok(typeof res.answer === 'string' && res.answer.trim().length > 0, 'Answer must not be empty');
      assert.ok(!/\b(undefined|null|NaN)\b|\[object Object\]/.test(res.answer), `Answer contains invalid token: ${res.answer}`);
    }
    const monRes = normalChecks[6][0];
    assert.equal(monRes.period.dateKey, '2026-12-14', 'Weekday segunda-feira before 2026-12-20 must resolve to 2026-12-14');
    assert.ok(monRes.answer.includes('2026-12-14'), 'Weekday answer must show resolved date');
    assert.match(normalChecks[4][0].answer, /Resumo 24h/, 'PT 24h summary must be localized in Portuguese');
    assert.match(normalChecks[5][0].answer, /Resumo para consulta de pediatria/, 'PT pediatric appointment brief must be localized in Portuguese');
    const singleCgCtx = AI.buildBabyContext({ baby: babyA, records: [recs[1]], currentCaregiverId: 'c-me', now, timezone: 'Europe/Lisbon' });
    const noOtherCg = AI.answerQuestion({ question: 'O que registou o outro cuidador?', context: singleCgCtx, locale: 'pt-PT', now });
    assert.equal(noOtherCg.status, 'insufficient_data', 'No other caregiver records must return insufficient_data');
  });

  console.log(`\nALL V6.0/V6.1 COMPANION & PROACTIVE TESTS PASSED (${passed}/${passed}) [OFFLINE VERIFIED]`);
} finally {
  globalThis.fetch = origFetch;
}
