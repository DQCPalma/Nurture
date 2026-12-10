/* Nurture V5.1 — Versioned Evidence-Based Nutrition Knowledge Registry
 *
 * Strictly educational clinical reference layer.
 * - Every reference includes source, organization, publicationDate, population, applicability, and limitations.
 * - Never prescribes feeding quantities, diagnoses conditions, recommends formula concentration changes,
 *   or replaces individualized pediatric advice.
 * - Clearly separated from observed measurements and statistical trends (`category: 'clinical_reference'`).
 */
(function (root) {
  'use strict';

  const KNOWLEDGE_VERSION = '2026.12-v5.1';

  const SAFETY_NOTICE = {
    'pt-PT':
      'Estas referências são exclusivamente educativas e gerais. Não substituem o plano alimentar definido pelo pediatra ou enfermeiro de saúde infantil, não diagnosticam condições e não devem ser usadas para alterar a concentração da fórmula ou a quantidade prescrita.',
    en:
      'These references are strictly general and educational. They do not replace the feeding plan agreed with your pediatrician or child health nurse, do not diagnose conditions, and must not be used to alter formula concentration or prescribed volumes.',
    'es-ES':
      'Estas referencias son estrictamente generales y educativas. No sustituyen el plan de alimentación acordado con el pediatra o enfermería pediátrica, no diagnostican condiciones y no deben usarse para modificar la concentración de la fórmula ni las cantidades prescritas.',
  };

  /**
   * Authoritative, traceable clinical references.
   * No invented numerical thresholds; only published general guidance principles.
   */
  const REFERENCES = [
    {
      id: 'who-iycf-2023',
      sourceKey: 'who_iycf',
      organization: 'WHO / UNICEF',
      title: 'Infant and Young Child Feeding — Fact Sheet & Guiding Principles',
      publicationDate: '2023-12-20',
      url: 'https://www.who.int/news-room/fact-sheets/detail/infant-and-young-child-feeding',
      population: {
        'pt-PT': 'Lactentes e crianças pequenas de termo (0–24 meses)',
        en: 'Term infants and young children (0–24 months)',
        'es-ES': 'Lactantes y niños pequeños a término (0–24 meses)',
      },
      applicability: {
        ageRangeDays: [0, 730],
        feedingModes: ['breast', 'expressed', 'mixed', 'formula'],
        pretermSpecific: false,
      },
      limitations: {
        'pt-PT': 'Orientação populacional geral; bebés prematuros, com baixo peso ao nascer ou condições médicas requerem plano clínico individualizado.',
        en: 'Population-level guidance; preterm infants, low-birth-weight infants, or infants with medical conditions require individualized clinical plans.',
        'es-ES': 'Guía poblacional general; los bebés prematuros, con bajo peso al nacer o con condiciones médicas requieren un plan clínico individualizado.',
      },
      summary: {
        'pt-PT': 'A OMS recomenda aleitamento materno em exclusivo até cerca dos 6 meses sempre que possível, em regime livre (a pedido), e introdução gradual de alimentos complementares seguros a partir dos 6 meses mantendo o leite.',
        en: 'WHO recommends exclusive breastfeeding for around the first 6 months when possible, responsive on-demand feeding, and gradual introduction of safe complementary foods around 6 months alongside milk feeds.',
        'es-ES': 'La OMS recomienda lactancia materna exclusiva hasta alrededor de los 6 meses cuando es posible, alimentación a demanda y la introducción gradual de alimentos complementarios seguros a partir de los 6 meses junto con la leche.',
      },
      educationalPoints: {
        'pt-PT': [
          'No aleitamento materno direto, o volume ingerido não é diretamente visível; a frequência das tomas, o conforto do bebé, as fraldas molhadas e a evolução do peso em consulta são avaliados em conjunto.',
          'A procura de alimentação varia ao longo do dia e entre dias, incluindo períodos de maior frequência (cluster feeding).',
        ],
        en: [
          'During direct breastfeeding, intake volume is not directly visible; feeding frequency, baby comfort, wet diapers, and clinical weight tracking are interpreted together.',
          'Feeding demand naturally varies across the day and between days, including periods of closer feeds (cluster feeding).',
        ],
        'es-ES': [
          'En la lactancia materna directa, el volumen ingerido no es visible; la frecuencia de tomas, el bienestar del bebé, los pañales mojados y la evolución del peso en consulta se valoran en conjunto.',
          'La demanda alimentaria varía de forma natural a lo largo del día y entre días, incluidos periodos de tomas más seguidas.',
        ],
      },
    },
    {
      id: 'nhs-feeding-2023',
      sourceKey: 'nhs_formula_feeding',
      organization: 'NHS (UK)',
      title: 'Start for Life — Bottle Feeding & Responsive Formula Guidance',
      publicationDate: '2023-06-01',
      url: 'https://www.nhs.uk/conditions/baby/breastfeeding-and-bottle-feeding/bottle-feeding/formula-milk-questions/',
      population: {
        'pt-PT': 'Lactentes saudáveis nascidos de termo alimentados com fórmula ou alimentação mista (0–12 meses)',
        en: 'Healthy term infants fed formula or mixed feeds (0–12 months)',
        'es-ES': 'Lactantes sanos nacidos a término alimentados con fórmula o alimentación mixta (0–12 meses)',
      },
      applicability: {
        ageRangeDays: [0, 365],
        feedingModes: ['formula', 'mixed', 'expressed'],
        pretermSpecific: false,
      },
      limitations: {
        'pt-PT': 'Aplica-se a bebés saudáveis de termo; não se aplica a fórmulas especiais prescritas nem a recém-nascidos com indicação clínica específica.',
        en: 'Applies to healthy term babies; does not apply to prescribed specialty formulas or newborns with specific clinical feeding targets.',
        'es-ES': 'Se aplica a bebés sanos a término; no se aplica a fórmulas especiales prescritas ni a recién nacidos con objetivos clínicos específicos.',
      },
      summary: {
        'pt-PT': 'O NHS destaca a alimentação responsiva (guiada pelos sinais de fome e saciedade do bebé), respeitando sempre as instruções do fabricante na preparação da fórmula e sem forçar a terminar o biberão.',
        en: 'NHS emphasizes responsive bottle feeding guided by hunger and fullness cues, preparing formula strictly according to manufacturer instructions, and never forcing a baby to finish a bottle.',
        'es-ES': 'El NHS destaca la alimentación responsiva guiada por las señales de hambre y saciedad, preparando la fórmula estrictamente según las instrucciones del fabricante y sin forzar a terminar el biberón.',
      },
      educationalPoints: {
        'pt-PT': [
          'Os volumes por toma variam naturalmente de refeição para refeição; observar tendências ao longo de vários dias oferece mais contexto do que uma única toma isolada.',
          'Nunca alterar a proporção água/pó da fórmula sem indicação médica explícita.',
        ],
        en: [
          'Per-feed volumes naturally vary from feed to feed; multi-day trends provide better context than any single isolated feed.',
          'Never alter the water-to-powder ratio of infant formula without explicit medical instruction.',
        ],
        'es-ES': [
          'Los volúmenes por toma varían de forma natural de una toma a otra; las tendencias de varios días aportan mejor contexto que una toma aislada.',
          'Nunca modificar la proporción de agua y polvo de la fórmula sin indicación médica explícita.',
        ],
      },
    },
    {
      id: 'aap-nutrition-2022',
      sourceKey: 'aap_infant_nutrition',
      organization: 'AAP (American Academy of Pediatrics)',
      title: 'Policy Statement: Breastfeeding and the Use of Human Milk & Infant Feeding',
      publicationDate: '2022-07-01',
      url: 'https://publications.aap.org/pediatrics/article/150/1/e2022057988/188347/',
      population: {
        'pt-PT': 'Recém-nascidos e lactentes (0–24 meses)',
        en: 'Newborns and infants (0–24 months)',
        'es-ES': 'Recién nacidos y lactantes (0–24 meses)',
      },
      applicability: {
        ageRangeDays: [0, 730],
        feedingModes: ['breast', 'expressed', 'mixed', 'formula'],
        pretermSpecific: false,
      },
      limitations: {
        'pt-PT': 'Recomendações gerais da AAP; a adequação individual da ingestão é sempre avaliada pelo pediatra em função do crescimento, hidratação e estado clínico.',
        en: 'General AAP policy guidance; individual intake adequacy is always assessed by a pediatrician alongside growth, hydration, and clinical status.',
        'es-ES': 'Recomendaciones generales de la AAP; la adecuación individual de la ingesta siempre la evalúa el pediatra junto con el crecimiento, la hidratación y el estado clínico.',
      },
      summary: {
        'pt-PT': 'A AAP sublinha que o acompanhamento da alimentação deve ser interpretado em conjunto com o número de fraldas molhadas/sujas, o estado de alerta e o ganho ponderal acompanhado em consulta.',
        en: 'AAP emphasizes that feeding logs should be interpreted alongside wet/dirty diaper output, alertness, and longitudinal weight gain reviewed at pediatric visits.',
        'es-ES': 'La AAP subraya que el registro de tomas debe interpretarse junto con los pañales mojados/sucios, el estado de alerta y la ganancia de peso revisada en consulta pediátrica.',
      },
      educationalPoints: {
        'pt-PT': [
          'Nas primeiras semanas de vida, a alimentação noturna é fisiológica e esperada.',
          'Em alimentação mista, registar tanto o tempo ao peito como o volume medido no biberão ajuda o pediatra a compreender o padrão real sem estimativas artificiais.',
        ],
        en: [
          'In the early weeks and months, nighttime feeding is physiologically normal and expected.',
          'In mixed feeding, logging both breastfeeding duration and measured bottle volumes helps clinicians see the real pattern without artificial estimates.',
        ],
        'es-ES': [
          'En las primeras semanas y meses, las tomas nocturnas son fisiológicas y esperables.',
          'En alimentación mixta, registrar tanto la duración al pecho como el volumen medido en biberón ayuda al pediatra a ver el patrón real sin estimaciones artificiales.',
        ],
      },
    },
    {
      id: 'espghan-preterm-2022',
      sourceKey: 'espghan_preterm_term',
      organization: 'ESPGHAN',
      title: 'Enteral Nutrition in Preterm Infants: A Position Paper',
      publicationDate: '2022-11-01',
      url: 'https://journals.lww.com/jpgn/fulltext/2023/02000/enteral_nutrition_in_preterm_infants__a_position.20.aspx',
      population: {
        'pt-PT': 'Lactentes nascidos prematuros (< 37 semanas de gestação)',
        en: 'Preterm infants (< 37 weeks gestation)',
        'es-ES': 'Lactantes nacidos prematuros (< 37 semanas de gestación)',
      },
      applicability: {
        ageRangeDays: [0, 730],
        feedingModes: ['breast', 'expressed', 'mixed', 'formula'],
        pretermSpecific: true,
      },
      limitations: {
        'pt-PT': 'Documento técnico para contexto clínico; os objetivos nutricionais em prematuros (incluindo fortificação ou fórmulas pós-alta) são estritamente definidos pela equipa de neonatologia/pediatria.',
        en: 'Clinical position paper; nutritional targets for preterm infants (including fortification or post-discharge formulas) are strictly set by the neonatology/pediatric team.',
        'es-ES': 'Documento técnico de contexto clínico; los objetivos nutricionales en prematuros (incluyendo fortificación o fórmulas posalta) los define estrictamente el equipo de neonatología/pediatría.',
      },
      summary: {
        'pt-PT': 'A ESPGHAN recomenda usar a idade corrigida (até aos 24 meses) para contextualizar o crescimento e o desenvolvimento de bebés nascidos antes das 37 semanas, seguindo sempre o plano nutricional individualizado.',
        en: 'ESPGHAN recommends using corrected age (up to 24 months) when contextualizing growth and development in infants born before 37 weeks, always following the individualized clinical nutrition plan.',
        'es-ES': 'ESPGHAN recomienda usar la edad corregida (hasta los 24 meses) para contextualizar el crecimiento y desarrollo en bebés nacidos antes de las 37 semanas, siguiendo siempre el plan nutricional individualizado.',
      },
      educationalPoints: {
        'pt-PT': [
          'A idade corrigida desconta as semanas de prematuridade face às 40 semanas de termo.',
          'Registar a ingestão em ml/kg com o peso válido mais recente facilita a revisão na consulta de seguimento.',
        ],
        en: [
          'Corrected age adjusts chronological age for weeks born before 40 weeks full term.',
          'Tracking measured ml/kg alongside the latest valid weight supports structured review during follow-up visits.',
        ],
        'es-ES': [
          'La edad corregida descuenta las semanas de prematuridad respecto a las 40 semanas a término.',
          'Registrar los ml/kg medidos junto con el último peso válido facilita la revisión en las consultas de seguimiento.',
        ],
      },
    },
    {
      id: 'dgs-pt-pnsij-2023',
      sourceKey: 'dgs_pt_child_health',
      organization: 'DGS (Portugal)',
      title: 'Programa Nacional de Saúde Infantil e Juvenil (PNSIJ)',
      publicationDate: '2013-06-01',
      url: 'https://www.dgs.pt/documentos-e-publicacoes/programa-tipo-de-atuacao-em-saude-infantil-e-juvenil.aspx',
      population: {
        'pt-PT': 'Recém-nascidos, lactentes e crianças acompanhadas em saúde infantil (0–18 anos)',
        en: 'Newborns, infants, and children in routine child health surveillance (Portugal)',
        'es-ES': 'Recién nacidos, lactantes y niños en seguimiento de salud infantil (Portugal)',
      },
      applicability: {
        ageRangeDays: [0, 3650],
        feedingModes: ['breast', 'expressed', 'mixed', 'formula'],
        pretermSpecific: false,
      },
      limitations: {
        'pt-PT': 'Orientação nacional de vigilância em Portugal; não substitui a observação presencial nem os registos do Boletim de Saúde Infantil e Juvenil.',
        en: 'Portuguese national surveillance guidance; does not replace in-person clinical assessment or the official child health record.',
        'es-ES': 'Guía nacional de vigilancia en Portugal; no sustituye la evaluación presencial ni el registro oficial de salud infantil.',
      },
      summary: {
        'pt-PT': 'O PNSIJ da DGS enquadra as consultas regulares de vigilância (incluindo avaliação ponderal com curvas OMS, apoio ao aleitamento e introdução alimentar) como referência para decisões clínicas.',
        en: 'Portugal DGS child health guidance frames regular well-child visits (including WHO growth chart monitoring, feeding support, and complementary feeding review) as the reference for clinical decisions.',
        'es-ES': 'El programa de salud infantil de la DGS enmarca las consultas periódicas (incluida la vigilancia del peso con curvas OMS y el apoyo a la alimentación) como referencia para decisiones clínicas.',
      },
      educationalPoints: {
        'pt-PT': [
          'Levar o resumo dos últimos 7–14 dias de registos para a consulta ajuda a equipa de saúde a avaliar tendências reais.',
          'Em caso de dúvida sobre ingestão, perda de peso, redução de fraldas molhadas ou prostração, contactar o pediatra ou linha de saúde (SNS 24 em Portugal).',
        ],
        en: [
          'Bringing a 7–14 day summary of logged feeds and weights to well-child visits helps clinicians review real trends.',
          'If you have concerns about intake, weight loss, fewer wet diapers, or lethargy, contact your pediatrician or local medical helpline.',
        ],
        'es-ES': [
          'Llevar un resumen de los últimos 7–14 días de registros a la consulta ayuda al equipo de salud a valorar tendencias reales.',
          'Ante dudas sobre la ingesta, pérdida de peso, menos pañales mojados o decaimiento, contacta con tu pediatra o servicio de salud.',
        ],
      },
    },
    {
      id: 'who-growth-2006',
      sourceKey: 'who_growth_standards',
      organization: 'WHO',
      title: 'WHO Child Growth Standards (Weight-for-Age, Length-for-Age)',
      publicationDate: '2006-04-27',
      url: 'https://www.who.int/tools/child-growth-standards',
      population: {
        'pt-PT': 'Crianças dos 0 aos 60 meses nascidas de termo',
        en: 'Term children aged 0 to 60 months',
        'es-ES': 'Niños nacidos a término de 0 a 60 meses',
      },
      applicability: {
        ageRangeDays: [0, 1825],
        feedingModes: ['breast', 'expressed', 'mixed', 'formula'],
        pretermSpecific: false,
      },
      limitations: {
        'pt-PT': 'As curvas OMS descrevem padrões de crescimento populacional; uma medição isolada de peso ou a relação peso/ingestão não constituem diagnóstico.',
        en: 'WHO charts describe population growth standards; an isolated weight measurement or intake-to-weight ratio is not a diagnosis.',
        'es-ES': 'Las curvas OMS describen estándares poblacionales de crecimiento; una medición aislada de peso o la relación peso/ingesta no constituyen un diagnóstico.',
      },
      summary: {
        'pt-PT': 'Os padrões de crescimento da OMS permitem acompanhar a trajetória longitudinal do peso ao longo do tempo, que é mais informativa do que um único valor pontual.',
        en: 'WHO Child Growth Standards support tracking longitudinal weight trajectories over time, which is more informative than a single point measurement.',
        'es-ES': 'Los estándares de crecimiento de la OMS permiten seguir la trayectoria longitudinal del peso a lo largo del tiempo, más informativa que un único valor puntual.',
      },
      educationalPoints: {
        'pt-PT': [
          'O cálculo de ml/kg depende da existência de uma medição de peso recente e válida.',
          'Pequenas variações entre balanças diferentes podem afetar comparações em intervalos curtos.',
        ],
        en: [
          'Calculating ml/kg depends on having a recent, valid weight measurement.',
          'Small differences between scales can affect short-interval weight comparisons.',
        ],
        'es-ES': [
          'El cálculo de ml/kg depende de contar con una medición de peso reciente y válida.',
          'Pequeñas variaciones entre básculas distintas pueden afectar comparaciones en intervalos cortos.',
        ],
      },
    },
  ];

  function pickLocale(obj, locale) {
    if (!obj || typeof obj !== 'object') return '';
    const loc = locale === 'en' || locale === 'es-ES' ? locale : 'pt-PT';
    return obj[loc] || obj.en || obj['pt-PT'] || '';
  }

  function getApplicableReferences(options) {
    const opts = options || {};
    const loc = opts.locale === 'en' || opts.locale === 'es-ES' ? opts.locale : 'pt-PT';
    const ageDays = Number.isFinite(opts.correctedAgeDays)
      ? opts.correctedAgeDays
      : Number.isFinite(opts.chronologicalAgeDays)
        ? opts.chronologicalAgeDays
        : null;
    const isPreterm = Boolean(opts.isPreterm);
    const modes = Array.isArray(opts.feedingModes) && opts.feedingModes.length
      ? opts.feedingModes
      : null;

    return REFERENCES.filter((ref) => {
      if (ref.applicability.pretermSpecific && !isPreterm) return false;
      if (ageDays !== null) {
        const [minD, maxD] = ref.applicability.ageRangeDays;
        if (ageDays < minD || ageDays > maxD) return false;
      }
      if (modes && !modes.some((m) => ref.applicability.feedingModes.includes(m))) {
        return false;
      }
      return true;
    }).map((ref) => ({
      id: ref.id,
      category: 'clinical_reference',
      sourceKey: ref.sourceKey,
      organization: ref.organization,
      title: ref.title,
      publicationDate: ref.publicationDate,
      url: ref.url,
      population: pickLocale(ref.population, loc),
      applicability: { ...ref.applicability },
      limitations: pickLocale(ref.limitations, loc),
      summary: pickLocale(ref.summary, loc),
      educationalPoints: pickLocale(ref.educationalPoints, loc) || [],
    }));
  }

  function getSafetyNotice(locale) {
    return pickLocale(SAFETY_NOTICE, locale);
  }

  const api = {
    KNOWLEDGE_VERSION,
    REFERENCES,
    SAFETY_NOTICE,
    getApplicableReferences,
    getSafetyNotice,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.NutritionKnowledge = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
