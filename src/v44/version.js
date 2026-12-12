/* Nurture V5.4.1 — Centralized Version, Storage Metadata & What's New */
(function (root) {
  'use strict';

  const api = {
    APP_NAME: 'Nurture',
    APP_VERSION: '5.4.1-rc.1',
    RELEASE_DATE: '2026-12-12',
    CANONICAL_IDB_NAME: 'nurture-universal-local',
    LEGACY_IDB_NAMES: ['nurture-v45-local', 'nurture-v46-local'],
    LEGACY_STORAGE_KEY: 'francisco-care-v1',
    WHATS_NEW: [
      {
        id: 'v54-reliability',
        'pt-PT': 'Mais fiável: totais iguais em todos os ecrãs, tarefas e notas preservadas mesmo com versões antigas da app.',
        en: 'More reliable: the same totals on every screen, and tasks and notes kept even when edited in older app versions.',
        'es-ES': 'Más fiable: los mismos totales en todas las pantallas y tareas y notas conservadas aunque se editen en versiones antiguas.',
      },
      {
        id: 'family-hub',
        'pt-PT': 'Área Família: resumo por bebé, linha do tempo partilhada e estado real da sincronização.',
        en: 'Family hub: per-baby overview, shared timeline and honest sync status.',
        'es-ES': 'Área Familia: resumen por bebé, cronología compartida y estado real de la sincronización.',
      },
      {
        id: 'handover',
        'pt-PT': 'Passagem entre cuidadores: o último de cada registo, notas e confirmação de leitura.',
        en: 'Caregiver handover: the latest of each record, notes and read confirmation.',
        'es-ES': 'Relevo entre cuidadores: lo último de cada registro, notas y confirmación de lectura.',
      },
      {
        id: 'briefings',
        'pt-PT': 'Resumos do dia e da semana para ler, copiar ou imprimir. Nada é enviado sem a tua ação.',
        en: 'Daily and weekly briefings to read, copy or print. Nothing is sent unless you do it.',
        'es-ES': 'Resúmenes del día y de la semana para leer, copiar o imprimir. Nada se envía sin tu acción.',
      },
      {
        id: 'accuracy',
        'pt-PT': 'Mais rigor: referência OMS identificada como aproximada, comprimento distinto de altura e marcos revistos face ao CDC.',
        en: 'Better accuracy: WHO reference labelled approximate, length kept apart from height, milestones re-checked against CDC.',
        'es-ES': 'Más rigor: referencia OMS indicada como aproximada, longitud distinta de talla e hitos revisados frente a los CDC.',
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
