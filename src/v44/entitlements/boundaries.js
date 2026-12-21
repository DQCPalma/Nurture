/* Nurture V4.9 — Future Commercial Entitlements & Optional AI Consent Boundary
 * - Current beta and all core features are 100% FREE with NO paywalls or payment processing.
 * - External AI inference is strictly disabled in V4.9 and requires explicit consent + provider review in future releases.
 */
(function (root) {
  'use strict';

  const CORE_FREE_FEATURES = [
    'tracking',
    'multi_baby',
    'family_sharing',
    'reports_pdf_csv',
    'encrypted_backups',
    'legacy_migration',
    'local_document_import',
    'local_intelligence',
    'pwa_offline',
  ];

  const FUTURE_PREMIUM_FEATURES = [
    'multi_family_archive',
    'optional_ai_companion',
  ];

  function createEntitlements(config) {
    const edition = (config && config.edition) || 'beta-free';
    const aiConsent = Boolean(config && config.allowExternalAI === true);

    function isFeatureEnabled(featureKey) {
      if (CORE_FREE_FEATURES.includes(featureKey)) return true;
      if (edition === 'beta-free' && featureKey !== 'optional_ai_companion') return true;
      if (featureKey === 'optional_ai_companion') return false; // Always disabled in V4.9
      return false;
    }

    function assertExternalAIAllowed() {
      // Never send baby data to an external AI provider in V4.9
      if (!aiConsent || true) {
        throw new Error('External AI is disabled in Nurture V4.9; no baby records are transmitted to external AI providers.');
      }
    }

    return {
      edition,
      paymentsEnabled: false,
      externalAIEnabled: false,
      CORE_FREE_FEATURES,
      FUTURE_PREMIUM_FEATURES,
      isFeatureEnabled,
      assertExternalAIAllowed,
    };
  }

  const api = { createEntitlements, CORE_FREE_FEATURES, FUTURE_PREMIUM_FEATURES };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.Entitlements = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
