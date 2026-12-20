/* Nurture V5.0 — Product Intelligence foundation (interfaces + safety guards only).
 *
 * Future modules (V5.1–V6.0) plug in through `registerModule`. Every insight they return must pass
 * `validateInsight`, which enforces the product rules:
 *   - evidence-based: cites at least one source from SOURCES (or 'user_records' for purely descriptive facts)
 *   - explainable: carries a plain-language `explanation` and the record ids/aggregates it used
 *   - age-aware: declares the age range (days) it is valid for; outside it, the insight is suppressed
 *   - non-diagnostic: never diagnoses, never prescribes feeding/medication changes, never overrides
 *     a clinician plan; anything concerning becomes "talk to your clinician" (kind: 'discuss_with_clinician')
 *   - local-first: modules run on device with deterministic rules; `requiresExternalAI` must be false unless the
 *     user gave explicit consent (privacy settings allow_ai_consent) — V5.0 ships no external AI at all.
 */
(function (root) {
  'use strict';

  const MODULE_IDS = ['feeding_patterns', 'growth_trends', 'sleep_patterns', 'development_milestones', 'family_summary', 'companion'];
  const INSIGHT_KINDS = ['descriptive', 'pattern', 'reminder_suggestion', 'discuss_with_clinician'];
  const SOURCES = {
    user_records: 'Your own logged records (descriptive only)',
    who_growth_standards: 'WHO Child Growth Standards (2006)',
    who_iycf: 'WHO & UNICEF Infant and Young Child Feeding Guidance (2023)',
    nhs_formula_feeding: 'NHS Start for Life — Infant Formula & Feeding Guidance (2023)',
    aap_infant_nutrition: 'AAP Policy Statement on Breastfeeding and Infant Nutrition (2022–2023)',
    espghan_preterm_term: 'ESPGHAN Enteral Nutrition in Preterm & Term Infants (2017–2022)',
    aap_safe_sleep: 'AAP Safe Sleep recommendations (2022)',
    cdc_milestones: 'CDC Developmental Milestones (2022 revision)',
    dgs_pt_child_health: 'DGS Programa Nacional de Saúde Infantil e Juvenil (PT)',
  };

  // Prescriptive / diagnostic language that an insight must never contain (PT/EN/ES).
  const FORBIDDEN_PATTERNS = [
    /\b(increase|decrease|reduce|raise|lower|change|stop|start)\b[^.]{0,40}\b(feed|feeds|feeding|ml|formula|dose|medication|milk)\b/i,
    /\b(aumenta|aumentar|diminui|diminuir|reduz|reduzir|para de|deixa de|muda|mudar)\b[^.]{0,40}\b(toma|tomas|leite|ml|f[óo]rmula|dose|medica[çc][ãa]o)\b/i,
    /\b(aumenta|aumentar|disminuye|disminuir|reduce|reducir|deja de|cambia|cambiar)\b[^.]{0,40}\b(toma|tomas|leche|ml|f[óo]rmula|dosis|medicaci[óo]n)\b/i,
    /\b(diagnos\w*|has (a|an) (disease|disorder|condition)|is (sick|ill|underweight|overweight))\b/i,
    /\b(diagn[óo]stic\w*|tem (uma )?(doen[çc]a|dist[úu]rbio)|est[áa] (doente|abaixo do peso))\b/i,
    /\b(diagn[óo]stic\w*|tiene (una )?(enfermedad|trastorno)|est[áa] (enfermo|bajo de peso))\b/i,
    /\b(ignore|override|instead of) (your )?(doctor|clinician|pediatrician|plan)\b/i,
  ];

  function findForbiddenLanguage(text) {
    const s = String(text || '');
    return FORBIDDEN_PATTERNS.filter((re) => re.test(s)).map((re) => re.source);
  }

  /**
   * Insight shape:
   * { id, moduleId, kind, title, explanation, evidence: [{ source, detail }], basedOn: { recordIds?, window? },
   *   ageRangeDays: [min, max], confidence: 'low'|'medium'|'high', requiresExternalAI: false }
   */
  function validateInsight(insight, ctx) {
    const errors = [];
    const c = ctx || {};
    if (!insight || typeof insight !== 'object') return { valid: false, errors: ['not_an_object'] };
    if (!MODULE_IDS.includes(insight.moduleId)) errors.push('unknown_module');
    if (!INSIGHT_KINDS.includes(insight.kind)) errors.push('unknown_kind');
    if (!insight.title || !insight.explanation) errors.push('not_explainable');
    if (!Array.isArray(insight.evidence) || insight.evidence.length === 0 || insight.evidence.some((e) => !SOURCES[e?.source])) {
      errors.push('missing_or_unknown_evidence');
    }
    const range = insight.ageRangeDays;
    if (!Array.isArray(range) || range.length !== 2 || !(range[0] <= range[1])) errors.push('missing_age_range');
    else if (Number.isFinite(c.babyAgeDays) && (c.babyAgeDays < range[0] || c.babyAgeDays > range[1])) errors.push('outside_age_range');
    if (insight.requiresExternalAI && !c.externalAiConsent) errors.push('external_ai_without_consent');
    const bad = findForbiddenLanguage(`${insight.title} ${insight.explanation}`);
    if (bad.length) errors.push('prescriptive_or_diagnostic_language');
    if (c.hasClinicianPlan && insight.kind === 'reminder_suggestion' && !insight.respectsClinicianPlan) errors.push('may_conflict_with_clinician_plan');
    return { valid: errors.length === 0, errors };
  }

  function createRegistry() {
    const modules = new Map();
    function registerModule(mod) {
      if (!mod || !MODULE_IDS.includes(mod.id)) throw new Error(`Unknown intelligence module id: ${mod && mod.id}`);
      if (typeof mod.analyze !== 'function') throw new Error('Module must implement analyze(input) -> Insight[]');
      if (mod.usesExternalAI) throw new Error('External AI modules are not allowed in V5.0');
      modules.set(mod.id, mod);
    }
    /** Runs enabled modules; returns only validated insights plus a log of suppressed ones (for transparency). */
    function run(input, ctx, enabledIds) {
      const accepted = [];
      const suppressed = [];
      for (const [id, mod] of modules) {
        if (enabledIds && !enabledIds.includes(id)) continue;
        let out = [];
        try { out = mod.analyze(input, ctx) || []; } catch (err) { suppressed.push({ moduleId: id, errors: ['module_error'] }); continue; }
        for (const ins of out) {
          const v = validateInsight(ins, ctx);
          if (v.valid) accepted.push(ins);
          else suppressed.push({ moduleId: id, id: ins && ins.id, errors: v.errors });
        }
      }
      return { insights: accepted, suppressed };
    }
    return { registerModule, run, list: () => [...modules.keys()] };
  }

  /**
   * Reference module (descriptive only): average interval between logged feeds in the last 24 h.
   * Demonstrates the contract; it reports what was logged and never judges or recommends amounts.
   */
  const feedingIntervalSummaryModule = {
    id: 'feeding_patterns',
    usesExternalAI: false,
    analyze(input) {
      const now = new Date(input.now || Date.now()).getTime();
      const feeds = (input.records || [])
        .filter((r) => r.type === 'feed' && r.at && now - new Date(r.at).getTime() <= 24 * 3600e3 && new Date(r.at).getTime() <= now)
        .sort((a, b) => new Date(a.at) - new Date(b.at));
      if (feeds.length < 2) return [];
      let total = 0;
      for (let i = 1; i < feeds.length; i++) total += new Date(feeds[i].at) - new Date(feeds[i - 1].at);
      const avgMin = Math.round(total / (feeds.length - 1) / 60000);
      const h = Math.floor(avgMin / 60);
      const m = avgMin % 60;
      return [{
        id: `feeding_interval_24h:${feeds[feeds.length - 1].id}`,
        moduleId: 'feeding_patterns',
        kind: 'descriptive',
        title: `${feeds.length} feeds logged in the last 24 h`,
        explanation: `Average time between logged feeds: ${h} h ${String(m).padStart(2, '0')} min. This only describes your records; follow the plan agreed with your clinician.`,
        evidence: [{ source: 'user_records', detail: `${feeds.length} feed records` }],
        basedOn: { recordIds: feeds.map((f) => f.id), window: '24h' },
        ageRangeDays: [0, 3650],
        confidence: feeds.length >= 4 ? 'medium' : 'low',
        requiresExternalAI: false,
      }];
    },
  };

  const api = {
    MODULE_IDS,
    INSIGHT_KINDS,
    SOURCES,
    findForbiddenLanguage,
    validateInsight,
    createRegistry,
    feedingIntervalSummaryModule,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.IntelligenceContracts = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
