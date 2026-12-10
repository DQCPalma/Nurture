/* Nurture V5.2 — Centralized Version, Storage Metadata & What's New */
(function (root) {
  'use strict';

  const api = {
    APP_NAME: 'Nurture',
    APP_VERSION: '5.2.0-rc.1',
    RELEASE_DATE: '2026-12-10',
    CANONICAL_IDB_NAME: 'nurture-universal-local',
    LEGACY_IDB_NAMES: ['nurture-v45-local', 'nurture-v46-local'],
    LEGACY_STORAGE_KEY: 'francisco-care-v1',
    WHATS_NEW: [
      {
        id: 'growth-who',
        'pt-PT': 'Inteligência de Crescimento: gráficos interativos OMS (peso, comprimento e PC), percentis/z-scores, velocidade de ganho e idade corrigida.',
        en: 'Growth Intelligence: interactive WHO charts (weight, length and HC), percentiles/z-scores, growth velocity and corrected age.',
        'es-ES': 'Inteligencia de Crecimiento: gráficos interactivos OMS (peso, longitud y PC), percentiles/z-scores, velocidad de crecimiento y edad corregida.',
      },
      {
        id: 'sleep-diaper',
        'pt-PT': 'Sono & Fraldas: análise descritiva de 24 h móveis e 3/7/14/30 dias, dia vs. noite, janelas de vigília e consolidação de registos sobrepostos.',
        en: 'Sleep & Diapers: descriptive rolling 24 h and 3/7/14/30-day analytics, day vs. night, wake windows and overlap merging.',
        'es-ES': 'Sueño y Pañales: análisis descriptivo de 24 h móviles y 3/7/14/30 días, día vs. noche, ventanas de vigilia y consolidación de solapamientos.',
      },
      {
        id: 'milestones-cdc',
        'pt-PT': 'Marcos de Desenvolvimento: explorador educativo por idade (CDC 2022 / OMS) com observações opcionais compatíveis sem migrações.',
        en: 'Development Milestones: age-based educational explorer (CDC 2022 / WHO) with optional caregiver observations using existing records.',
        'es-ES': 'Hitos del Desarrollo: explorador educativo por edad (CDC 2022 / OMS) con observaciones opcionales compatibles sin migraciones.',
      },
      {
        id: 'integrated-intelligence',
        'pt-PT': 'Inteligência Integrada + Precisão Nutricional: resumo semanal unificado 100% offline e correções de precisão histórica (ml/kg, pré-nascimento).',
        en: 'Integrated Intelligence + Nutrition accuracy: unified 100% offline weekly summary plus historical ml/kg and pre-birth accuracy fixes.',
        'es-ES': 'Inteligencia Integrada + Precisión Nutricional: resumen semanal unificado 100% sin conexión y mejoras de precisión histórica (ml/kg, prenascimento).',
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
