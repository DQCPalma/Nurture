/* Nurture V5.2 (audited V5.3) — Evidence-Based Developmental Milestones Registry
 *
 * Authoritative primary sources:
 * - CDC "Learn the Signs. Act Early." Developmental Milestones (2022 revision; Zubler et al., Pediatrics 2022)
 * - WHO Multicentre Growth Reference Study — Motor Development Milestones (2006)
 *
 * V5.3 audit: every entry maps to exactly ONE checklist item, quoted verbatim in `sourceText` and checked by
 * test_v53_family.cjs against tests/fixtures/cdc_milestones_2022.json. PT/ES labels are Nurture translations.
 * `ageRangeDays` is an app display window, not a CDC/WHO value. `whoWindowMonths` is the WHO 1st–99th centile window.
 *
 * Design invariants:
 * - Educational age-based explorer across Motor, Communication, Social, and Cognitive categories.
 * - Uses corrected age when clinically applicable (preterm < 37w, < 24 months).
 * - Optional caregiver observations stored in existing compatible `observations` records (no DB migration).
 * - NEVER classifies a child as developmentally delayed based on app observations.
 */
(function (root) {
  'use strict';

  const REGISTRY_VERSION = '2026.12-v5.3';
  const CATEGORIES = ['motor', 'communication', 'social', 'cognitive'];

  const SOURCES = [
    {
      id: 'cdc-milestones-2022',
      sourceKey: 'cdc_milestones',
      organization: 'CDC / AAP',
      title: 'Learn the Signs. Act Early. — Developmental Milestones (2022 revision)',
      publicationDate: '2022-02-08',
      url: 'https://www.cdc.gov/act-early/milestones/index.html',
      population: {
        'pt-PT': 'Lactentes e crianças dos 2 meses aos 5 anos (referência populacional de ≥75%)',
        en: 'Infants and children from 2 months to 5 years (≥75% population benchmark)',
        'es-ES': 'Lactantes y niños de 2 meses a 5 años (referencia poblacional de ≥75%)',
      },
      limitations: {
        'pt-PT': 'Tradução Nurture (não oficial) da lista CDC. Lista educativa de referência; não é instrumento de rastreio nem diagnóstico. A avaliação do desenvolvimento cabe sempre ao pediatra ou equipa de saúde infantil.',
        en: 'Educational reference checklist; not a screening or diagnostic tool. Developmental evaluation is always performed by a pediatrician or child health specialist.',
        'es-ES': 'Traducción de Nurture (no oficial) de la lista CDC. Lista educativa de referencia; no es una herramienta de cribado ni diagnóstico. La evaluación del desarrollo corresponde siempre al pediatra.',
      },
    },
    {
      id: 'who-motor-2006',
      sourceKey: 'who_growth_standards',
      organization: 'WHO',
      title: 'WHO Motor Development Study: Windows of Achievement for Six Gross Motor Milestones',
      publicationDate: '2006-04-27',
      url: 'https://www.who.int/tools/child-growth-standards/standards/motor-development-milestones',
      population: {
        'pt-PT': 'Crianças saudáveis dos 4 aos 24 meses (Gana, Índia, Noruega, Omã, EUA)',
        en: 'Healthy children aged 4 to 24 months (Ghana, India, Norway, Oman, USA)',
        'es-ES': 'Niños sanos de 4 a 24 meses (Ghana, India, Noruega, Omán, EE. UU.)',
      },
      limitations: {
        'pt-PT': 'As janelas motoras da OMS mostram ampla variação normal entre bebés saudáveis.',
        en: 'WHO motor windows show wide normal variation among healthy children.',
        'es-ES': 'Las ventanas motoras de la OMS muestran una amplia variación normal entre niños sanos.',
      },
    },
  ];

  const SAFETY_NOTICE = {
    'pt-PT': 'Cada bebé desenvolve-se ao seu próprio ritmo. Estas observações são apenas educativas para ajudar a preparar as consultas de vigilância — nunca classificam atrasos nem substituem a avaliação pediátrica.',
    en: 'Every baby develops at their own pace. These observations are purely educational to help prepare for well-child visits — they never classify delays or replace pediatric evaluation.',
    'es-ES': 'Cada bebé se desarrolla a su propio ritmo. Estas observaciones son solo educativas para preparar las consultas pediátricas — nunca clasifican retrasos ni sustituyen la evaluación pediátrica.',
  };

  // Curated CDC 2022 milestones across 2m, 4m, 6m, 9m, 12m, 18m, 24m (all 4 categories)
  const MILESTONES = [
    // 2 months (~60 days)
    { id: 'cdc-2m-soc-1', stageMonths: 2, ageRangeDays: [30, 105], category: 'social', sourceId: 'cdc-milestones-2022',
      sourceText: 'Smiles when you talk to or smile at her',
      label: { 'pt-PT': 'Sorri quando falas ou lhe sorris', en: 'Smiles when you talk to or smile at them', 'es-ES': 'Sonríe cuando le hablas o le sonríes' } },
    { id: 'cdc-2m-com-1', stageMonths: 2, ageRangeDays: [30, 105], category: 'communication', sourceId: 'cdc-milestones-2022',
      sourceText: 'Makes sounds other than crying',
      label: { 'pt-PT': 'Faz outros sons além do choro', en: 'Makes sounds other than crying', 'es-ES': 'Hace sonidos además del llanto' } },
    { id: 'cdc-2m-cog-1', stageMonths: 2, ageRangeDays: [30, 105], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      sourceText: 'Watches you as you move',
      label: { 'pt-PT': 'Segue-te com o olhar enquanto te moves', en: 'Watches you as you move', 'es-ES': 'Te sigue con la mirada mientras te mueves' } },
    { id: 'cdc-2m-mot-1', stageMonths: 2, ageRangeDays: [30, 105], category: 'motor', sourceId: 'cdc-milestones-2022',
      sourceText: 'Holds head up when on tummy',
      label: { 'pt-PT': 'Mantém a cabeça levantada quando está de barriga para baixo', en: 'Holds head up when on tummy', 'es-ES': 'Mantiene la cabeza levantada cuando está boca abajo' } },

    // 4 months (~120 days)
    { id: 'cdc-4m-soc-1', stageMonths: 4, ageRangeDays: [90, 165], category: 'social', sourceId: 'cdc-milestones-2022',
      sourceText: 'Chuckles (not yet a full laugh) when you try to make him laugh',
      label: { 'pt-PT': 'Dá risinhos (ainda não uma gargalhada) quando tentas fazê-lo rir', en: 'Chuckles (not yet a full laugh) when you try to make them laugh', 'es-ES': 'Suelta risitas (aún no una carcajada) cuando intentas hacerle reír' } },
    { id: 'cdc-4m-com-1', stageMonths: 4, ageRangeDays: [90, 165], category: 'communication', sourceId: 'cdc-milestones-2022',
      sourceText: 'Makes sounds like “oooo”, “aahh” (cooing)',
      label: { 'pt-PT': 'Faz sons como "oooo", "aaah" (palrar)', en: 'Makes sounds like "oooo", "aahh" (cooing)', 'es-ES': 'Hace sonidos como "oooo", "aaah" (gorjeos)' } },
    { id: 'cdc-4m-cog-1', stageMonths: 4, ageRangeDays: [90, 165], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      sourceText: 'Looks at her hands with interest',
      label: { 'pt-PT': 'Olha para as próprias mãos com interesse', en: 'Looks at their hands with interest', 'es-ES': 'Se mira las manos con interés' } },
    { id: 'cdc-4m-mot-1', stageMonths: 4, ageRangeDays: [90, 165], category: 'motor', sourceId: 'cdc-milestones-2022',
      sourceText: 'Holds head steady without support when you are holding him',
      label: { 'pt-PT': 'Mantém a cabeça firme, sem apoio, quando está ao colo', en: 'Holds head steady without support when you are holding them', 'es-ES': 'Mantiene la cabeza firme, sin apoyo, cuando está en brazos' } },

    // 6 months (~180 days)
    { id: 'cdc-6m-soc-1', stageMonths: 6, ageRangeDays: [150, 240], category: 'social', sourceId: 'cdc-milestones-2022',
      sourceText: 'Knows familiar people',
      label: { 'pt-PT': 'Reconhece pessoas familiares', en: 'Knows familiar people', 'es-ES': 'Reconoce a personas familiares' } },
    { id: 'cdc-6m-com-1', stageMonths: 6, ageRangeDays: [150, 240], category: 'communication', sourceId: 'cdc-milestones-2022',
      sourceText: 'Takes turns making sounds with you',
      label: { 'pt-PT': 'Faz sons à vez contigo', en: 'Takes turns making sounds with you', 'es-ES': 'Hace sonidos por turnos contigo' } },
    { id: 'cdc-6m-cog-1', stageMonths: 6, ageRangeDays: [150, 240], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      sourceText: 'Reaches to grab a toy she wants',
      label: { 'pt-PT': 'Estica-se para agarrar um brinquedo que quer', en: 'Reaches to grab a toy they want', 'es-ES': 'Se estira para agarrar un juguete que quiere' } },
    { id: 'cdc-6m-mot-1', stageMonths: 6, ageRangeDays: [150, 240], category: 'motor', sourceId: 'cdc-milestones-2022',
      sourceText: 'Rolls from tummy to back',
      label: { 'pt-PT': 'Rola de barriga para baixo para barriga para cima', en: 'Rolls from tummy to back', 'es-ES': 'Se da la vuelta de boca abajo a boca arriba' } },

    // 9 months (~270 days)
    { id: 'cdc-9m-soc-1', stageMonths: 9, ageRangeDays: [230, 330], category: 'social', sourceId: 'cdc-milestones-2022',
      sourceText: 'Looks when you call her name',
      label: { 'pt-PT': 'Olha quando o chamas pelo nome', en: 'Looks when you call their name', 'es-ES': 'Mira cuando le llamas por su nombre' } },
    { id: 'cdc-9m-com-1', stageMonths: 9, ageRangeDays: [230, 330], category: 'communication', sourceId: 'cdc-milestones-2022',
      sourceText: 'Makes a lot of different sounds like “mamamama” and “bababababa”',
      label: { 'pt-PT': 'Faz muitos sons diferentes, como "mamamama" e "bababababa"', en: 'Makes a lot of different sounds like "mamamama" and "bababababa"', 'es-ES': 'Hace muchos sonidos diferentes, como "mamamama" y "bababababa"' } },
    { id: 'cdc-9m-cog-1', stageMonths: 9, ageRangeDays: [230, 330], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      sourceText: 'Looks for objects when dropped out of sight (like his spoon or toy)',
      label: { 'pt-PT': 'Procura objetos que caem fora da vista (como a colher ou um brinquedo)', en: 'Looks for objects when dropped out of sight (like a spoon or toy)', 'es-ES': 'Busca objetos que caen fuera de su vista (como la cuchara o un juguete)' } },
    { id: 'cdc-9m-mot-1', stageMonths: 9, ageRangeDays: [230, 330], category: 'motor', sourceId: 'cdc-milestones-2022',
      sourceText: 'Sits without support',
      whoWindow: { milestone: 'sitting_without_support', months: [3.8, 9.2] },
      label: { 'pt-PT': 'Senta-se sem apoio', en: 'Sits without support', 'es-ES': 'Se sienta sin apoyo' } },

    // 12 months (~365 days)
    { id: 'cdc-12m-soc-1', stageMonths: 12, ageRangeDays: [320, 450], category: 'social', sourceId: 'cdc-milestones-2022',
      sourceText: 'Plays games with you, like pat-a-cake',
      label: { 'pt-PT': 'Brinca contigo a jogos, como bater palminhas', en: 'Plays games with you, like pat-a-cake', 'es-ES': 'Juega contigo, por ejemplo a dar palmitas' } },
    { id: 'cdc-12m-com-1', stageMonths: 12, ageRangeDays: [320, 450], category: 'communication', sourceId: 'cdc-milestones-2022',
      sourceText: 'Waves “bye-bye”',
      label: { 'pt-PT': 'Acena "adeus"', en: 'Waves "bye-bye"', 'es-ES': 'Dice "adiós" con la mano' } },
    { id: 'cdc-12m-cog-1', stageMonths: 12, ageRangeDays: [320, 450], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      sourceText: 'Puts something in a container, like a block in a cup',
      label: { 'pt-PT': 'Põe algo dentro de um recipiente, como um cubo num copo', en: 'Puts something in a container, like a block in a cup', 'es-ES': 'Mete algo en un recipiente, como un cubo en un vaso' } },
    { id: 'cdc-12m-mot-1', stageMonths: 12, ageRangeDays: [320, 450], category: 'motor', sourceId: 'cdc-milestones-2022',
      sourceText: 'Walks, holding on to furniture',
      whoWindow: { milestone: 'walking_with_assistance', months: [6.0, 13.7] },
      label: { 'pt-PT': 'Anda apoiado na mobília', en: 'Walks, holding on to furniture', 'es-ES': 'Camina sujetándose a los muebles' } },

    // 18 months (~548 days)
    { id: 'cdc-18m-soc-1', stageMonths: 18, ageRangeDays: [480, 640], category: 'social', sourceId: 'cdc-milestones-2022',
      sourceText: 'Points to show you something interesting',
      label: { 'pt-PT': 'Aponta para te mostrar algo interessante', en: 'Points to show you something interesting', 'es-ES': 'Señala para mostrarte algo interesante' } },
    { id: 'cdc-18m-com-1', stageMonths: 18, ageRangeDays: [480, 640], category: 'communication', sourceId: 'cdc-milestones-2022',
      sourceText: 'Tries to say three or more words besides “mama” or “dada”',
      label: { 'pt-PT': 'Tenta dizer três ou mais palavras além de "mamã" ou "papá"', en: 'Tries to say three or more words besides "mama" or "dada"', 'es-ES': 'Intenta decir tres o más palabras además de "mamá" o "papá"' } },
    { id: 'cdc-18m-cog-1', stageMonths: 18, ageRangeDays: [480, 640], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      sourceText: 'Copies you doing chores, like sweeping with a broom',
      label: { 'pt-PT': 'Imita-te nas tarefas, como varrer com uma vassoura', en: 'Copies you doing chores, like sweeping with a broom', 'es-ES': 'Te imita en las tareas, como barrer con una escoba' } },
    { id: 'cdc-18m-mot-1', stageMonths: 18, ageRangeDays: [480, 640], category: 'motor', sourceId: 'cdc-milestones-2022',
      sourceText: 'Walks without holding on to anyone or anything',
      whoWindow: { milestone: 'walking_alone', months: [8.2, 17.6] },
      label: { 'pt-PT': 'Anda sem se apoiar em ninguém nem em nada', en: 'Walks without holding on to anyone or anything', 'es-ES': 'Camina sin sujetarse a nadie ni a nada' } },

    // 24 months (~730 days)
    { id: 'cdc-24m-soc-1', stageMonths: 24, ageRangeDays: [640, 900], category: 'social', sourceId: 'cdc-milestones-2022',
      sourceText: 'Notices when others are hurt or upset, like pausing or looking sad when someone is crying',
      label: { 'pt-PT': 'Repara quando alguém está magoado ou triste (ex.: para ou fica triste quando alguém chora)', en: 'Notices when others are hurt or upset, like pausing or looking sad when someone is crying', 'es-ES': 'Nota cuando alguien está herido o triste (p. ej., se detiene o se entristece cuando alguien llora)' } },
    { id: 'cdc-24m-com-1', stageMonths: 24, ageRangeDays: [640, 900], category: 'communication', sourceId: 'cdc-milestones-2022',
      sourceText: 'Says at least two words together, like “More milk.”',
      label: { 'pt-PT': 'Diz pelo menos duas palavras juntas, como "Mais leite"', en: 'Says at least two words together, like "More milk."', 'es-ES': 'Dice al menos dos palabras juntas, como "Más leche"' } },
    { id: 'cdc-24m-cog-1', stageMonths: 24, ageRangeDays: [640, 900], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      sourceText: 'Holds something in one hand while using the other hand; for example, holding a container and taking the lid off',
      label: { 'pt-PT': 'Segura algo com uma mão enquanto usa a outra (ex.: segurar um recipiente e tirar a tampa)', en: 'Holds something in one hand while using the other hand; for example, holding a container and taking the lid off', 'es-ES': 'Sujeta algo con una mano mientras usa la otra (p. ej., sujetar un recipiente y quitar la tapa)' } },
    { id: 'cdc-24m-mot-1', stageMonths: 24, ageRangeDays: [640, 900], category: 'motor', sourceId: 'cdc-milestones-2022',
      sourceText: 'Kicks a ball',
      label: { 'pt-PT': 'Dá pontapés numa bola', en: 'Kicks a ball', 'es-ES': 'Patea una pelota' } },
  ];

  const STAGE_PAGES = { 2: '2-months', 4: '4-months', 6: '6-months', 9: '9-months', 12: '1-year', 18: '18-months', 24: '2-years' };
  const STAGE_URLS = Object.fromEntries(
    Object.entries(STAGE_PAGES).map(([m, page]) => [m, `https://www.cdc.gov/act-early/milestones/${page}.html`])
  );

  function pickLoc(obj, locale) {
    if (!obj || typeof obj !== 'object') return '';
    const loc = locale === 'en' || locale === 'es-ES' ? locale : 'pt-PT';
    return obj[loc] || obj.en || obj['pt-PT'] || '';
  }

  /**
   * Extracts milestone observations stored in existing `observations` records (no new DB migration).
   * Matches either `extraPayload.milestoneId` or note prefix `[milestone:<id>]`.
   */
  function extractMilestoneObservations(records, babyId) {
    const map = new Map();
    if (!Array.isArray(records) || !babyId) return map;
    for (const r of records) {
      if ((r.babyId ?? r.baby) !== babyId) continue;
      if (r.type !== 'observation' && r.collection !== 'observations') continue;
      let mId = r.extraPayload && r.extraPayload.milestoneId ? String(r.extraPayload.milestoneId) : null;
      let cleanNote = String(r.note || '');
      const match = cleanNote.match(/^\[milestone:([a-z0-9-]+)\]\s*/i);
      if (match) {
        if (!mId) mId = match[1];
        cleanNote = cleanNote.slice(match[0].length);
      }
      if (!mId) continue;
      const existing = map.get(mId);
      if (!existing || Date.parse(r.at || 0) >= Date.parse(existing.at || 0)) {
        map.set(mId, {
          recordId: r.id,
          milestoneId: mId,
          observedAt: r.at,
          note: cleanNote,
        });
      }
    }
    return map;
  }

  function buildMilestoneView(input) {
    const cfg = input || {};
    const baby = cfg.baby || null;
    const loc = cfg.locale === 'en' || cfg.locale === 'es-ES' ? cfg.locale : 'pt-PT';
    const ageDays = Number.isFinite(cfg.correctedAgeDays)
      ? cfg.correctedAgeDays
      : Number.isFinite(cfg.chronologicalAgeDays)
        ? cfg.chronologicalAgeDays
        : null;
    const usesCorrectedAge = Number.isFinite(cfg.correctedAgeDays);

    const obsMap = extractMilestoneObservations(cfg.records || [], baby && baby.id);
    const stages = [2, 4, 6, 9, 12, 18, 24];
    let recommendedStage = 2;
    if (baby && (baby.birth || baby.birthDate) && !usesCorrectedAge) {
      const bStr = String(baby.birth || baby.birthDate).slice(0, 10);
      const bmMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bStr);
      if (bmMatch) {
        const nowD = cfg.now instanceof Date ? cfg.now : new Date(cfg.now || Date.now());
        const by = Number(bmMatch[1]), bm = Number(bmMatch[2]) - 1, bd = Number(bmMatch[3]);
        const ny = nowD.getUTCFullYear(), nm = nowD.getUTCMonth(), nd = nowD.getUTCDate();
        let calMonths = (ny - by) * 12 + (nm - bm);
        const dim = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
        if (nd < Math.min(bd, dim)) calMonths -= 1;
        calMonths = Math.max(0, calMonths);
        recommendedStage = stages.reduce((best, st) => (Math.abs(st - calMonths) < Math.abs(best - calMonths) ? st : best), stages[0]);
      }
    } else if (ageDays !== null) {
      const approxMonths = Math.max(0, Math.round(ageDays / 30));
      recommendedStage = stages.reduce((best, st) => (Math.abs(st - approxMonths) < Math.abs(best - approxMonths) ? st : best), stages[0]);
    }

    const items = MILESTONES.map((m) => {
      const obs = obsMap.get(m.id) || null;
      const src = SOURCES.find((s) => s.id === m.sourceId) || SOURCES[0];
      return {
        id: m.id,
        category: m.category,
        stageMonths: m.stageMonths,
        ageRangeDays: m.ageRangeDays,
        label: pickLoc(m.label, loc),
        source: {
          id: src.id,
          organization: src.organization,
          title: src.title,
          publicationDate: src.publicationDate,
          url: STAGE_URLS[m.stageMonths] || src.url,
        },
        sourceText: m.sourceText,
        whoWindow: m.whoWindow || null,
        observed: Boolean(obs),
        observedAt: obs ? obs.observedAt : null,
        observationNote: obs ? obs.note : '',
        observationRecordId: obs ? obs.recordId : null,
      };
    });

    return {
      registryVersion: REGISTRY_VERSION,
      category: 'educational_milestones',
      usesCorrectedAge,
      referenceAgeDays: ageDays,
      recommendedStageMonths: recommendedStage,
      stages,
      categories: CATEGORIES,
      safetyNotice: pickLoc(SAFETY_NOTICE, loc),
      sources: SOURCES.map((s) => ({
        ...s,
        population: pickLoc(s.population, loc),
        limitations: pickLoc(s.limitations, loc),
      })),
      items,
      observedCount: items.filter((i) => i.observed).length,
    };
  }

  function formatObservationPayload(milestoneId, note) {
    const clean = String(note || '').trim();
    return {
      note: clean ? `[milestone:${milestoneId}] ${clean}` : `[milestone:${milestoneId}]`,
      extraPayload: { milestoneId },
    };
  }

  const api = {
    REGISTRY_VERSION,
    CATEGORIES,
    SOURCES,
    MILESTONES,
    extractMilestoneObservations,
    buildMilestoneView,
    formatObservationPayload,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.MilestonesRegistry = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
