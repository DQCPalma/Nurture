/* Nurture V5.1 — Centralized Version, Storage Metadata & What's New */
(function (root) {
  'use strict';

  const api = {
    APP_NAME: 'Nurture',
    APP_VERSION: '5.1.0-rc.1',
    RELEASE_DATE: '2026-12-10',
    CANONICAL_IDB_NAME: 'nurture-universal-local',
    LEGACY_IDB_NAMES: ['nurture-v45-local', 'nurture-v46-local'],
    LEGACY_STORAGE_KEY: 'francisco-care-v1',
    // Lightweight What's New (shown once per version; PT-PT / EN / ES-ES)
    WHATS_NEW: [
      {
        id: 'nutrition-engine',
        'pt-PT': 'Inteligência Nutricional: ingestão nas últimas 24 h vs. dia civil, ml/kg com peso mais recente, distribuição dia/noite e tendências de 3, 7, 14 e 30 dias.',
        en: 'Nutrition Intelligence: rolling 24 h vs. calendar-day intake, ml/kg using the latest valid weight, day/night split, and 3, 7, 14 and 30-day trends.',
        'es-ES': 'Inteligencia Nutricional: ingesta en 24 h móviles frente a día natural, ml/kg con el último peso válido, reparto día/noche y tendencias de 3, 7, 14 y 30 días.',
      },
      {
        id: 'nutrition-insights',
        'pt-PT': 'Observações explicáveis e referências clínicas: resumos gerados localmente a partir dos teus registos, separados das referências educativas (OMS, NHS, AAP, ESPGHAN, DGS).',
        en: 'Explainable insights & clinical references: locally generated summaries traced to your records, clearly separated from educational references (WHO, NHS, AAP, ESPGHAN, DGS).',
        'es-ES': 'Observaciones explicables y referencias clínicas: resúmenes generados localmente a partir de tus registros, separados de las referencias educativas (OMS, NHS, AAP, ESPGHAN, DGS).',
      },
      {
        id: 'mixed-feeding-honesty',
        'pt-PT': 'Aleitamento materno e alimentação mista transparentes: a duração ao peito é acompanhada separadamente sem nunca inventar volumes em ml.',
        en: 'Transparent breastfeeding & mixed feeding: direct breastfeeding duration is tracked separately without ever estimating ml volumes.',
        'es-ES': 'Lactancia materna y alimentación mixta transparentes: la duración al pecho se registra por separado sin estimar nunca volúmenes en ml.',
      },
      {
        id: 'privacy-preview-isolation',
        'pt-PT': '100% offline e isolado: sem IA externa, sem novas migrações e pré-visualizações sintéticas bloqueadas de aceder à base de dados de produção.',
        en: '100% offline and isolated: no external AI, no new production migrations, and synthetic previews structurally blocked from production cloud.',
        'es-ES': '100% sin conexión y aislado: sin IA externa, sin nuevas migraciones y vistas previas sintéticas bloqueadas de la base de datos de producción.',
      },
    ],
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.Version = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
