/* Nurture V5.0 — Client-side account deletion helpers.
 * The authoritative checks run server-side (supabase/functions/_shared/accountDeletion.mjs +
 * public.nurture_admin_purge_account_data). This module only:
 *  - explains the deletion scope to the user BEFORE anything is sent,
 *  - creates a stable idempotency key so retries never repeat work,
 *  - purges this account's local caches after the server confirms deletion.
 */
(function (root) {
  'use strict';

  const REQUIRED_CONFIRMATION = 'DELETE MY ACCOUNT';
  const PENDING_KEY_STORAGE = 'nurture-account-deletion-key';

  /**
   * families: [{ familyId, name, role, activeMembers: [{ user_id, role, status }] }]
   * Returns the same categories the server applies, so the UI can say exactly what happens.
   */
  function describeDeletionScope(userId, families) {
    const deletedFamilies = [];
    const leftFamilies = [];
    const blockingFamilies = [];
    for (const f of families || []) {
      const others = (f.activeMembers || []).filter((m) => m.user_id !== userId && m.status === 'active');
      const otherOwners = others.filter((m) => m.role === 'owner');
      if (f.role === 'owner' && others.length > 0 && otherOwners.length === 0) {
        blockingFamilies.push({ familyId: f.familyId, name: f.name, otherActiveMembers: others.length });
      } else if (others.length === 0 && f.role === 'owner') {
        deletedFamilies.push({ familyId: f.familyId, name: f.name });
      } else {
        leftFamilies.push({ familyId: f.familyId, name: f.name, othersKeepRecords: true });
      }
    }
    return {
      canDelete: blockingFamilies.length === 0,
      deletedFamilies,
      leftFamilies,
      blockingFamilies,
      alwaysDeleted: ['login_account', 'profile', 'privacy_settings', 'notification_preferences', 'push_subscriptions', 'sessions', 'local_cache'],
      neverDeleted: ['other_caregivers_records_in_shared_families', 'backups_you_exported_yourself'],
    };
  }

  function randomKey() {
    const c = root.crypto || (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
    if (c && typeof c.randomUUID === 'function') return 'del_' + c.randomUUID().replace(/-/g, '');
    let s = 'del_';
    for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
    return s;
  }

  /** Same key across retries until the deletion completes (or the user cancels). */
  function getOrCreateIdempotencyKey(storage) {
    try {
      const existing = storage && storage.getItem(PENDING_KEY_STORAGE);
      if (existing && /^[A-Za-z0-9_-]{8,128}$/.test(existing)) return existing;
      const next = randomKey();
      if (storage) storage.setItem(PENDING_KEY_STORAGE, next);
      return next;
    } catch {
      return randomKey();
    }
  }

  function clearIdempotencyKey(storage) {
    try { if (storage) storage.removeItem(PENDING_KEY_STORAGE); } catch {}
  }

  /**
   * Removes every locally cached namespace and session belonging to `userId`
   * (account+family sync state, outbox, cursors). Leaves 'local' and 'demo' namespaces
   * and other accounts on this device untouched.
   */
  async function purgeLocalAccountData(persistence, userId, storage) {
    if (!userId) return { removedKeys: 0 };
    let removedKeys = 0;
    if (persistence && typeof persistence.listKeys === 'function') {
      const keys = await persistence.listKeys();
      const marker = `acct:${userId}:`;
      for (const key of keys) {
        if (String(key).includes(marker)) {
          if (typeof persistence.deleteRaw === 'function') await persistence.deleteRaw(key);
          else await persistence.writeRaw(key, null);
          removedKeys++;
        }
      }
    }
    try {
      if (storage) {
        for (const k of ['nurture-pending-invite', 'nurture-notif-prefs', 'nurture-push-device-id']) storage.removeItem(k);
      }
    } catch {}
    clearIdempotencyKey(storage);
    return { removedKeys };
  }

  const api = {
    REQUIRED_CONFIRMATION,
    describeDeletionScope,
    getOrCreateIdempotencyKey,
    clearIdempotencyKey,
    purgeLocalAccountData,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV50 = root.NurtureV50 || {};
    root.NurtureV50.AccountDeletion = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
