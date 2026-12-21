/* Nurture V4.5 — Production-oriented Supabase Cloud Adapter
 * Uses ONLY the public Supabase anon/publishable key (never service_role).
 * Supports Auth (register, sign-in, session persistence, refresh, password recovery),
 * atomic family creation, SHA-256 single-use caregiver invitations, membership revocation,
 * incremental sync transports (push/pull RPCs), and auto-reconnect sync.
 * Local-only mode remains 100% functional without an account or Supabase config.
 */
(function (root) {
  'use strict';

  const SESSION_META_KEY = 'supabase_session_v45';

  async function sha256Hex(text) {
    const data = new TextEncoder().encode(String(text));
    const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function randomInviteToken() {
    const bytes = new Uint8Array(18);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function assertNoServiceRoleKey(anonKey) {
    if (!anonKey || typeof anonKey !== 'string') return;
    // Detect JWT payload containing "role":"service_role"
    const parts = anonKey.split('.');
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (payload && payload.role === 'service_role') {
          throw new Error('SECURITY: service_role key must NEVER be exposed to the client.');
        }
      } catch (err) {
        if (err && String(err.message).startsWith('SECURITY:')) throw err;
      }
    }
  }

  function createSupabaseCloudAdapter(config) {
    const cfg = config || {};
    const syntheticOnly = Boolean(cfg.syntheticOnly);
    const url = syntheticOnly ? '' : String(cfg.url || '').replace(/\/+$/, '');
    const anonKey = syntheticOnly ? '' : String(cfg.anonKey || '');
    const fetchImpl = syntheticOnly ? null : (cfg.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null));
    const persistence = cfg.persistence || null;

    if (cfg.serviceRoleKey) {
      throw new Error('SECURITY: serviceRoleKey is forbidden in client configuration.');
    }
    assertNoServiceRoleKey(anonKey);

    let session = null;

    function isConfigured() {
      return !syntheticOnly && Boolean(url && anonKey && fetchImpl);
    }

    async function saveSession(next) {
      session = next || null;
      if (persistence && typeof persistence.writeMeta === 'function') {
        await persistence.writeMeta(SESSION_META_KEY, session);
      }
    }

    async function restoreSession() {
      if (persistence && typeof persistence.readMeta === 'function') {
        const saved = await persistence.readMeta(SESSION_META_KEY);
        if (saved && saved.access_token) {
          session = saved;
        }
      }
      return session ? { ...session } : null;
    }

    function getSession() {
      return session ? { ...session } : null;
    }

    async function rawRequest(path, options) {
      if (!isConfigured()) {
        throw new Error('Supabase cloud is not configured (running in local-only mode).');
      }
      const opts = options || {};
      const headers = {
        apikey: anonKey,
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        ...(opts.headers || {}),
      };
      const res = await fetchImpl(`${url}${path}`, {
        method: opts.method || 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { raw: text };
      }
      if (!res.ok) {
        const err = new Error(data?.msg || data?.message || data?.error_description || `HTTP ${res.status}`);
        err.status = res.status;
        err.details = data;
        throw err;
      }
      return data;
    }

    // Automatically refreshes expired access token once on 401 before failing.
    async function request(path, options) {
      try {
        return await rawRequest(path, options);
      } catch (err) {
        const isAuthEndpoint = path.startsWith('/auth/v1/token') || path.startsWith('/auth/v1/signup');
        if (err && err.status === 401 && !isAuthEndpoint && session?.refresh_token) {
          try {
            await refreshSession();
            return await rawRequest(path, options);
          } catch {
            await saveSession(null);
            throw err;
          }
        }
        throw err;
      }
    }

    async function rpc(fnName, params) {
      return request(`/rest/v1/rpc/${fnName}`, { method: 'POST', body: params || {} });
    }

    function getUserId(s) {
      const target = s || session;
      return target?.user?.id || target?.user_id || null;
    }

    function isEmailConfirmed(s) {
      const target = s || session;
      return Boolean(target?.user?.email_confirmed_at || target?.user?.confirmed_at);
    }

    async function getSelectedFamily(userId) {
      const uid = userId || getUserId();
      if (!uid || !persistence || typeof persistence.readMeta !== 'function') return null;
      return persistence.readMeta(`selected_family:${uid}`);
    }

    async function setSelectedFamily(familyId, userId) {
      const uid = userId || getUserId();
      if (!uid || !persistence || typeof persistence.writeMeta !== 'function') return;
      await persistence.writeMeta(`selected_family:${uid}`, familyId || null);
    }

    // --- Auth ---
    async function signUp(email, password, metadata) {
      const data = await rawRequest('/auth/v1/signup', {
        method: 'POST',
        body: { email: String(email).trim(), password, data: metadata || {} },
      });
      const needsEmailConfirmation = !data?.access_token;
      if (data?.access_token) await saveSession(data);
      return { ...data, needsEmailConfirmation };
    }

    async function signInWithPassword(email, password) {
      const data = await rawRequest('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { email: String(email).trim(), password },
      });
      await saveSession(data);
      return data;
    }

    async function signInWithMagicLink(email, redirectTo) {
      return rawRequest('/auth/v1/otp', {
        method: 'POST',
        body: { email: String(email).trim(), create_user: true, ...(redirectTo ? { email_redirect_to: redirectTo } : {}) },
      });
    }

    async function recoverPassword(email, redirectTo) {
      return rawRequest('/auth/v1/recover', {
        method: 'POST',
        body: { email: String(email).trim(), ...(redirectTo ? { redirect_to: redirectTo } : {}) },
      });
    }

    async function updatePassword(newPassword) {
      if (!session?.access_token) {
        throw new Error('Recovery or authenticated session is required to set a new password.');
      }
      return request('/auth/v1/user', {
        method: 'PUT',
        body: { password: newPassword },
      });
    }

    /**
     * Parses Supabase auth redirect hash (#access_token=...&refresh_token=...&type=recovery|signup)
     * and persists the session so email confirmation and password recovery complete cleanly.
     */
    async function consumeAuthRedirectFromUrl(hashString) {
      const rawHash = typeof hashString === 'string'
        ? hashString
        : (typeof window !== 'undefined' ? window.location.hash : '');
      if (!rawHash || !rawHash.includes('access_token=')) return null;
      const params = new URLSearchParams(rawHash.replace(/^#/, ''));
      const access_token = params.get('access_token');
      const refresh_token = params.get('refresh_token');
      const type = params.get('type') || 'magiclink';
      if (!access_token) return null;

      await saveSession({ access_token, refresh_token, token_type: params.get('token_type') || 'bearer' });
      try {
        const user = await rawRequest('/auth/v1/user', { method: 'GET' });
        await saveSession({ access_token, refresh_token, token_type: 'bearer', user });
      } catch {
        // Keep token session even if /user fetch fails offline
      }
      return { type, session: getSession() };
    }

    async function refreshSession() {
      if (!session?.refresh_token) return null;
      const data = await rawRequest('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: session.refresh_token },
      });
      await saveSession(data);
      return data;
    }

    async function signOut() {
      try {
        if (session?.access_token && isConfigured()) {
          await rawRequest('/auth/v1/logout', { method: 'POST' });
        }
      } finally {
        await saveSession(null);
      }
    }

    // --- Families, Invitations & Memberships ---
    async function createFamily(name) {
      return rpc('nurture_create_family', { p_name: name });
    }

    async function listMyFamilies() {
      const uid = getUserId();
      const filter = uid ? `&user_id=eq.${encodeURIComponent(uid)}` : '';
      const rows = await request(`/rest/v1/family_memberships?select=family_id,role,status,families(id,name)&status=eq.active${filter}`);
      if (!Array.isArray(rows)) return [];
      const seen = new Set();
      const deduped = [];
      for (const row of rows) {
        if (!row?.family_id || seen.has(row.family_id)) continue;
        seen.add(row.family_id);
        deduped.push(row);
      }
      return deduped;
    }

    async function listMembers(familyId) {
      return request(`/rest/v1/family_memberships?select=id,user_id,role,status,joined_at&family_id=eq.${encodeURIComponent(familyId)}`);
    }

    async function createInvitation(familyId, invitedEmail, role, ttlHours) {
      const token = randomInviteToken();
      const tokenHash = await sha256Hex(token);
      const invitation = await rpc('nurture_create_invitation', {
        p_family_id: familyId,
        p_invited_email: invitedEmail,
        p_role: role || 'caregiver',
        p_token_hash: tokenHash,
        p_ttl_hours: ttlHours || 72,
      });
      return { invitation, inviteToken: token };
    }

    async function acceptInvitation(inviteToken) {
      const tokenHash = await sha256Hex(String(inviteToken || '').trim());
      return rpc('nurture_accept_invitation', { p_token_hash: tokenHash });
    }

    async function revokeMembership(familyId, targetUserId) {
      return rpc('nurture_revoke_membership', {
        p_family_id: familyId,
        p_target_user_id: targetUserId,
      });
    }

    async function deleteMyCloudAccountData() {
      const res = await rpc('nurture_remove_my_cloud_access', {});
      await signOut();
      return res;
    }

    // V5.0: complete account deletion through the server-side Edge Function (service role stays server-side).
    // Uses rawRequest (no silent refresh) so a retry after a completed deletion reports clearly.
    async function deleteAccountCompletely({ confirmText, password, idempotencyKey }) {
      const res = await rawRequest('/functions/v1/delete-account', {
        method: 'POST',
        body: { confirmText, password: password || undefined, idempotencyKey },
      });
      if (res && res.ok) await saveSession(null);
      return res;
    }

    // V5.0: per-device standards-based Web Push subscription (endpoint + keys only; no baby data).
    async function registerPushSubscription({ deviceId, platform, subscription }) {
      const json = subscription && typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
      if (!json?.endpoint || !json?.keys?.p256dh || !json?.keys?.auth) throw new Error('Invalid push subscription');
      return rpc('nurture_register_push_subscription', {
        p_device_id: deviceId,
        p_platform: platform || 'web-pwa',
        p_endpoint: json.endpoint,
        p_p256dh: json.keys.p256dh,
        p_auth: json.keys.auth,
      });
    }

    async function removePushSubscription(deviceId) {
      return rpc('nurture_remove_push_subscription', { p_device_id: deviceId });
    }

    // V5.0: reminders are computed on the device (deterministic local rules); the server stores kind + time only.
    async function scheduleReminder({ deviceId, familyId, kind, at, dedupeKey, expiresAt }) {
      return rpc('nurture_schedule_reminder', {
        p_device_id: deviceId,
        p_family_id: familyId,
        p_kind: kind,
        p_scheduled_for: at,
        p_dedupe_key: dedupeKey,
        p_expires_at: expiresAt || null,
      });
    }

    async function saveNotificationPreferences({ deviceId, enabled, timezone, caregiverUpdates, feedReminders, appointmentReminders, sleepReminders, quietStartHour, quietEndHour }) {
      const uid = getUserId();
      if (!uid) throw new Error('Authentication required');
      const row = { user_id: uid, device_id: deviceId, enabled: Boolean(enabled), updated_at: new Date().toISOString() };
      if (timezone !== undefined) row.timezone = timezone;
      if (caregiverUpdates !== undefined) row.caregiver_updates = Boolean(caregiverUpdates);
      if (feedReminders !== undefined) row.feed_reminders = Boolean(feedReminders);
      if (appointmentReminders !== undefined) row.appointment_reminders = Boolean(appointmentReminders);
      if (sleepReminders !== undefined) row.sleep_reminders = Boolean(sleepReminders);
      if (quietStartHour !== undefined) row.quiet_start_hour = quietStartHour;
      if (quietEndHour !== undefined) row.quiet_end_hour = quietEndHour;
      return request('/rest/v1/notification_preferences', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: row,
      });
    }

    async function acknowledgeNotification(deliveryId) {
      return rpc('nurture_acknowledge_notification', { p_delivery_id: deliveryId });
    }

    async function transferFamilyOwnership(familyId, newOwnerUserId) {
      return rpc('nurture_transfer_family_ownership', {
        p_family_id: familyId,
        p_new_owner_id: newOwnerUserId,
      });
    }

    async function deleteFamily(familyId, confirmName) {
      return rpc('nurture_delete_family', {
        p_family_id: familyId,
        p_confirm_name: confirmName,
      });
    }

    async function savePrivacySettings({ consentVersion, retentionDays, allowAiConsent }) {
      const uid = getUserId();
      if (!uid) throw new Error('Authentication required');
      return request('/rest/v1/user_privacy_settings', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: {
          user_id: uid,
          consent_version: consentVersion || 'v4.9-draft-1',
          accepted_terms_at: new Date().toISOString(),
          retention_days: retentionDays ?? null,
          allow_ai_consent: Boolean(allowAiConsent),
        },
      });
    }

    async function readImportedRows(familyId, collection, ids) {
      const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
      if (!uuid.test(familyId) || !['babies', 'care_records', 'growth_measurements', 'appointments', 'observations'].includes(collection)
        || ids.length > 50 || !ids.every((id) => uuid.test(id))) {
        throw new Error('Invalid reconciliation query');
      }
      if (!ids.length) return [];
      return request(`/rest/v1/${collection}?family_id=eq.${familyId}&id=in.(${ids.join(',')})&deleted_at=is.null`);
    }

    // --- Incremental Sync Transports ---
    function createSyncTransports(familyId) {
      return {
        async pushTransport(op) {
          return rpc('nurture_push_sync_op', {
            p_family_id: familyId,
            p_collection: op.collection,
            p_record_id: op.recordId,
            p_expected_revision: op.expectedRevision ?? 0,
            p_idempotency_key: op.idempotencyKey,
            p_payload: op.payload || {},
            p_deleted_at: op.deletedAt || null,
          });
        },
        async pullTransport(sinceSeq, limit) {
          return rpc('nurture_pull_sync_events', {
            p_family_id: familyId,
            p_since_seq: sinceSeq || 0,
            p_limit: limit || 200,
          });
        },
      };
    }

    function attachAutoSync(syncEngine, familyId, opts) {
      const intervalMs = (opts && opts.intervalMs) || 30000;
      const onSync = opts && typeof opts.onSync === 'function' ? opts.onSync : null;
      const onError = opts && typeof opts.onError === 'function' ? opts.onError : null;
      const transports = createSyncTransports(familyId);
      let stopped = false;
      let inFlight;

      function syncOnce() {
        if (stopped) return Promise.resolve(null);
        if (!inFlight) inFlight = runSync().finally(() => { inFlight = undefined; });
        return inFlight;
      }

      async function runSync() {
        if (stopped || !session?.access_token) return null;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          syncEngine.setStatus('offline');
          return null;
        }
        try {
          const pushRes = await syncEngine.flushOutbox(transports.pushTransport);
          const pullRes = await syncEngine.pullAll(transports.pullTransport);
          const out = { pushRes, pullRes };
          if (onSync) onSync(out);
          return out;
        } catch (err) {
          if (onError) onError(err);
          throw err;
        }
      }

      const onOnline = () => { syncOnce().catch(() => {}); };
      const onVisibility = () => {
        if (typeof document !== 'undefined' && !document.hidden) syncOnce().catch(() => {});
      };

      if (typeof window !== 'undefined') window.addEventListener('online', onOnline);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
      const timer = setInterval(() => { syncOnce().catch(() => {}); }, intervalMs);

      if (!opts || opts.syncImmediately !== false) {
        syncOnce().catch(() => {});
      }

      return {
        syncOnce,
        stop() {
          stopped = true;
          clearInterval(timer);
          if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
          return inFlight?.catch(() => {});
        },
      };
    }

    /**
     * Explicit authorization gate for transferring existing local-only records into a cloud family.
     * Never transfers silently; durably enqueues into the target family's isolated outbox.
     */
    async function authorizeLocalTransferToFamily({ baby, entries, targetSyncEngine, authorized }) {
      if (authorized !== true) {
        throw new Error('Explicit user authorization is required before uploading existing local records.');
      }
      if (!targetSyncEngine || typeof targetSyncEngine.enqueueAndPersist !== 'function') {
        throw new Error('Target family sync engine is required.');
      }
      let queued = 0;
      if (baby) {
        await targetSyncEngine.enqueueAndPersist({
          collection: 'babies',
          recordId: baby.id,
          action: 'upsert',
          payload: { name: baby.name, birth_raw: baby.birth, feeding_mode: baby.feeding || 'mixed' },
          idempotencyKey: `transfer-baby-${targetSyncEngine.namespace}-${baby.id}`,
        });
        queued++;
      }
      for (const item of entries || []) {
        await targetSyncEngine.enqueueAndPersist({
          collection: 'care_records',
          recordId: item.id,
          action: 'upsert',
          payload: {
            baby_id: item.babyId || (baby && baby.id),
            record_type: item.type || 'feed',
            recorded_at: item.at,
            recorded_at_raw: item.at,
            payload: { summary: item.summary, ml: item.ml },
          },
          idempotencyKey: `transfer-rec-${targetSyncEngine.namespace}-${item.id}`,
        });
        queued++;
      }
      return { transferred: true, queued };
    }

    return {
      mode: isConfigured() ? 'supabase-cloud' : 'local-only',
      isConfigured,
      getSession,
      getUserId,
      isEmailConfirmed,
      getSelectedFamily,
      setSelectedFamily,
      restoreSession,
      signUp,
      signInWithPassword,
      signInWithMagicLink,
      recoverPassword,
      updatePassword,
      consumeAuthRedirectFromUrl,
      refreshSession,
      signOut,
      createFamily,
      listMyFamilies,
      listMembers,
      createInvitation,
      acceptInvitation,
      revokeMembership,
      deleteMyCloudAccountData,
      deleteAccountCompletely,
      registerPushSubscription,
      removePushSubscription,
      acknowledgeNotification,
      scheduleReminder,
      saveNotificationPreferences,
      transferFamilyOwnership,
      deleteFamily,
      savePrivacySettings,
      createSyncTransports,
      readImportedRows,
      attachAutoSync,
      authorizeLocalTransferToFamily,
      sha256Hex,
    };
  }

  const api = { createSupabaseCloudAdapter, sha256Hex, assertNoServiceRoleKey };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.SupabaseCloud = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
