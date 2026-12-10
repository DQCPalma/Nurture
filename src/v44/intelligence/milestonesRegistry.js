/* Nurture V5.2 — Evidence-Based Developmental Milestones Registry
 *
 * Authoritative primary sources:
 * - CDC "Learn the Signs. Act Early." Developmental Milestones (2022 revision; Zubler et al., Pediatrics 2022)
 * - WHO Multicentre Growth Reference Study — Motor Development Milestones (2006)
 * - DGS Programa Nacional de Saúde Infantil e Juvenil (Portugal)
 *
 * Design invariants:
 * - Educational age-based explorer across Motor, Communication, Social, and Cognitive categories.
 * - Uses corrected age when clinically applicable (preterm < 37w, < 24 months).
 * - Optional caregiver observations stored in existing compatible `observations` records (no DB migration).
 * - NEVER classifies a child as developmentally delayed based on app observations.
 */
(function (root) {
  'use strict';

  const REGISTRY_VERSION = '2026.12-v5.2';
  const CATEGORIES = ['motor', 'communication', 'social', 'cognitive'];

  const SOURCES = [
    {
      id: 'cdc-milestones-2022',
      sourceKey: 'cdc_milestones',
      organization: 'CDC / AAP',
      title: 'Learn the Signs. Act Early. — Developmental Milestones (2022 revision)',
      publicationDate: '2022-02-08',
      url: 'https://www.cdc.gov/ncbddd/actearly/milestones/index.html',
      population: {
        'pt-PT': 'Lactentes e crianças dos 2 meses aos 5 anos (referência populacional de ≥75%)',
        en: 'Infants and children from 2 months to 5 years (≥75% population benchmark)',
        'es-ES': 'Lactantes y niños de 2 meses a 5 años (referencia poblacional de ≥75%)',
      },
      limitations: {
        'pt-PT': 'Lista educativa de referência; não é instrumento de rastreio nem diagnóstico. A avaliação do desenvolvimento cabe sempre ao pediatra ou equipa de saúde infantil.',
        en: 'Educational reference checklist; not a screening or diagnostic tool. Developmental evaluation is always performed by a pediatrician or child health specialist.',
        'es-ES': 'Lista educativa de referencia; no es una herramienta de cribado ni diagnóstico. La evaluación del desarrollo corresponde siempre al pediatra.',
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
        'pt-PT': 'Crianças saudáveis de termo dos 4 aos 24 meses',
        en: 'Healthy term children aged 4 to 24 months',
        'es-ES': 'Niños sanos a término de 4 a 24 meses',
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
      label: { 'pt-PT': 'Sorri quando falas ou sorris para ele', en: 'Smiles when you talk to or smile at them', 'es-ES': 'Sonríe cuando le hablas o le sonríes' } },
    { id: 'cdc-2m-com-1', stageMonths: 2, ageRangeDays: [30, 105], category: 'communication', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Emite sons além do choro (palrar)', en: 'Makes sounds other than crying', 'es-ES': 'Emite sonidos además del llanto' } },
    { id: 'cdc-2m-cog-1', stageMonths: 2, ageRangeDays: [30, 105], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Acompanha com o olhar enquanto te moves', en: 'Watches you as you move', 'es-ES': 'Te sigue con la mirada mientras te mueves' } },
    { id: 'cdc-2m-mot-1', stageMonths: 2, ageRangeDays: [30, 105], category: 'motor', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Levanta a cabeça quando está de barriga para baixo', en: 'Holds head up when on tummy', 'es-ES': 'Levanta la cabeza cuando está boca abajo' } },

    // 4 months (~120 days)
    { id: 'cdc-4m-soc-1', stageMonths: 4, ageRangeDays: [90, 165], category: 'social', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Ri à gargalhada ou sorri espontaneamente para chamar atenção', en: 'Chuckles when you try to make them laugh', 'es-ES': 'Se ríe cuando intentas hacerlo reír' } },
    { id: 'cdc-4m-com-1', stageMonths: 4, ageRangeDays: [90, 165], category: 'communication', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Responde com sons ("oooo", "aaaa") quando falas', en: 'Makes cooing sounds ("oooo", "aahh")', 'es-ES': 'Hace sonidos como "oooo" o "aaaa" al hablarle' } },
    { id: 'cdc-4m-cog-1', stageMonths: 4, ageRangeDays: [90, 165], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Olha para as próprias mãos com interesse', en: 'Looks at their hands with interest', 'es-ES': 'Se mira las manos con interés' } },
    { id: 'cdc-4m-mot-1', stageMonths: 4, ageRangeDays: [90, 165], category: 'motor', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Mantém a cabeça firme sem apoio ao colo', en: 'Holds head steady without support when held', 'es-ES': 'Mantiene la cabeza firme sin apoyo cuando está en brazos' } },

    // 6 months (~180 days)
    { id: 'cdc-6m-soc-1', stageMonths: 6, ageRangeDays: [150, 240], category: 'social', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Reconhece pessoas familiares e gosta de se ver ao espelho', en: 'Knows familiar people and likes looking in a mirror', 'es-ES': 'Reconoce a personas familiares y le gusta mirarse al espejo' } },
    { id: 'cdc-6m-com-1', stageMonths: 6, ageRangeDays: [150, 240], category: 'communication', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Alterna sons contigo numa "conversa"', en: 'Takes turns making sounds with you', 'es-ES': 'Alterna sonidos contigo en una "conversación"' } },
    { id: 'cdc-6m-cog-1', stageMonths: 6, ageRangeDays: [150, 240], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Estica a mão para agarrar brinquedos de interesse', en: 'Reaches to grab a toy they want', 'es-ES': 'Estira la mano para agarrar un juguete que quiere' } },
    { id: 'cdc-6m-mot-1', stageMonths: 6, ageRangeDays: [150, 240], category: 'motor', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Rola da barriga para as costas', en: 'Rolls from tummy to back', 'es-ES': 'Se da la vuelta de boca abajo a boca arriba' } },

    // 9 months (~270 days)
    { id: 'cdc-9m-soc-1', stageMonths: 9, ageRangeDays: [230, 330], category: 'social', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Olha quando o chamas pelo nome', en: 'Looks when you call their name', 'es-ES': 'Mira cuando le llamas por su nombre' } },
    { id: 'cdc-9m-com-1', stageMonths: 9, ageRangeDays: [230, 330], category: 'communication', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Balbucia sílabas repetidas ("mamama", "bababa")', en: 'Makes different sounds like "mamamama" and "babababa"', 'es-ES': 'Balbucea sílabas repetidas ("mamama", "bababa")' } },
    { id: 'cdc-9m-cog-1', stageMonths: 9, ageRangeDays: [230, 330], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Procura objetos quando os vê cair fora da vista', en: 'Looks for objects when dropped out of sight', 'es-ES': 'Busca objetos cuando los ve caer fuera de su vista' } },
    { id: 'cdc-9m-mot-1', stageMonths: 9, ageRangeDays: [230, 330], category: 'motor', sourceId: 'who-motor-2006',
      label: { 'pt-PT': 'Senta-se sem apoio', en: 'Sits without support', 'es-ES': 'Se sienta sin apoyo' } },

    // 12 months (~365 days)
    { id: 'cdc-12m-soc-1', stageMonths: 12, ageRangeDays: [320, 450], category: 'social', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Participa em jogos interativos como "palminhas"', en: 'Plays games with you like pat-a-cake', 'es-ES': 'Participa en juegos contigo como dar palmitas' } },
    { id: 'cdc-12m-com-1', stageMonths: 12, ageRangeDays: [320, 450], category: 'communication', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Acena adeus e usa gestos simples', en: 'Waves "bye-bye" and uses simple gestures', 'es-ES': 'Dice adiós con la mano y usa gestos simples' } },
    { id: 'cdc-12m-cog-1', stageMonths: 12, ageRangeDays: [320, 450], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Coloca objetos dentro de um recipiente', en: 'Puts something in a container', 'es-ES': 'Mete objetos dentro de un recipiente' } },
    { id: 'cdc-12m-mot-1', stageMonths: 12, ageRangeDays: [320, 450], category: 'motor', sourceId: 'who-motor-2006',
      label: { 'pt-PT': 'Põe-se de pé apoiado e dá passos apoiado na mobília', en: 'Pulls up to stand and walks holding onto furniture', 'es-ES': 'Se pone de pie con apoyo y camina sujetándose a muebles' } },

    // 18 months (~548 days)
    { id: 'cdc-18m-soc-1', stageMonths: 18, ageRangeDays: [480, 640], category: 'social', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Aponta para mostrar algo interessante', en: 'Points to show you something interesting', 'es-ES': 'Señala para mostrarte algo interesante' } },
    { id: 'cdc-18m-com-1', stageMonths: 18, ageRangeDays: [480, 640], category: 'communication', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Tenta dizer três ou mais palavras além de "mamã"/"papá"', en: 'Tries to say three or more words besides "mama"/"dada"', 'es-ES': 'Intenta decir tres o más palabras aparte de "mamá"/"papá"' } },
    { id: 'cdc-18m-cog-1', stageMonths: 18, ageRangeDays: [480, 640], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Imita gestos do dia a dia (ex.: varrer, pentear)', en: 'Copies you doing chores like sweeping', 'es-ES': 'Imita tareas cotidianas como barrer' } },
    { id: 'cdc-18m-mot-1', stageMonths: 18, ageRangeDays: [480, 640], category: 'motor', sourceId: 'who-motor-2006',
      label: { 'pt-PT': 'Anda sozinho sem se apoiar', en: 'Walks without holding onto anyone or anything', 'es-ES': 'Camina solo sin sujetarse' } },

    // 24 months (~730 days)
    { id: 'cdc-24m-soc-1', stageMonths: 24, ageRangeDays: [640, 900], category: 'social', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Repara quando alguém está triste ou magoado', en: 'Notices when others are hurt or upset', 'es-ES': 'Nota cuando otras personas están tristes o lastimadas' } },
    { id: 'cdc-24m-com-1', stageMonths: 24, ageRangeDays: [640, 900], category: 'communication', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Combina pelo menos duas palavras juntas', en: 'Says at least two words together', 'es-ES': 'Junta al menos dos palabras al hablar' } },
    { id: 'cdc-24m-cog-1', stageMonths: 24, ageRangeDays: [640, 900], category: 'cognitive', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Usa um objeto enquanto segura outro', en: 'Holds something in one hand while using the other', 'es-ES': 'Sujeta algo con una mano mientras usa la otra' } },
    { id: 'cdc-24m-mot-1', stageMonths: 24, ageRangeDays: [640, 900], category: 'motor', sourceId: 'cdc-milestones-2022',
      label: { 'pt-PT': 'Chuta uma bola e corre', en: 'Kicks a ball and runs', 'es-ES': 'Patea una pelota y corre' } },
  ];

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
    if (ageDays !== null) {
      const ageMonths = ageDays / 30.4375;
      recommendedStage = stages.reduce((best, st) => (Math.abs(st - ageMonths) < Math.abs(best - ageMonths) ? st : best), stages[0]);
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
          url: src.url,
        },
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
