/* Nurture V5.0 — Centralized Version, Storage Metadata & What's New */
(function (root) {
  'use strict';

  const api = {
    APP_NAME: 'Nurture',
    APP_VERSION: '5.0.0-rc.1',
    RELEASE_DATE: '2026-12-10',
    CANONICAL_IDB_NAME: 'nurture-universal-local',
    LEGACY_IDB_NAMES: ['nurture-v45-local', 'nurture-v46-local'],
    LEGACY_STORAGE_KEY: 'francisco-care-v1',
    // Lightweight What's New (shown once per version; PT-PT / EN / ES-ES)
    WHATS_NEW: [
      {
        id: 'account-deletion',
        'pt-PT': 'Eliminar conta: remove a tua conta e dados pessoais da cloud, sem apagar os registos dos outros cuidadores.',
        en: 'Delete account: removes your account and personal cloud data without erasing other caregivers\' records.',
        'es-ES': 'Eliminar cuenta: borra tu cuenta y datos personales de la nube sin borrar los registros de otros cuidadores.',
      },
      {
        id: 'web-push',
        'pt-PT': 'Notificações por dispositivo (pré-visualização): mensagens genéricas, horas de silêncio e lembretes. Mantém sempre um alarme independente.',
        en: 'Per-device notifications (preview): generic messages, quiet hours and reminders. Always keep an independent alarm.',
        'es-ES': 'Notificaciones por dispositivo (vista previa): mensajes genéricos, horas de silencio y recordatorios. Mantén siempre una alarma independiente.',
      },
      {
        id: 'privacy-controls',
        'pt-PT': 'Privacidade mais clara: exportação dos teus dados, consentimento e limpeza local que não toca nos dados partilhados.',
        en: 'Clearer privacy: export your data, consent controls and a local clear that never touches shared family data.',
        'es-ES': 'Privacidad más clara: exporta tus datos, consentimiento y limpieza local que no toca los datos compartidos.',
      },
      {
        id: 'accessibility',
        'pt-PT': 'Acessibilidade e ecrãs grandes: melhor navegação por teclado, foco visível e mais informação no computador.',
        en: 'Accessibility and large screens: better keyboard navigation, visible focus and denser desktop layout.',
        'es-ES': 'Accesibilidad y pantallas grandes: mejor navegación por teclado, foco visible y más información en el ordenador.',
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
