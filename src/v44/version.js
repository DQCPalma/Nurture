/* Nurture V4.7 — Centralized Version & Storage Metadata */
(function (root) {
  'use strict';

  const api = {
    APP_NAME: 'Nurture',
    APP_VERSION: '4.8.0-beta.1',
    CANONICAL_IDB_NAME: 'nurture-universal-local',
    LEGACY_IDB_NAMES: ['nurture-v45-local', 'nurture-v46-local'],
    LEGACY_STORAGE_KEY: 'francisco-care-v1',
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.Version = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
