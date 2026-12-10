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
    const url = String(cfg.url || '').replace(/\/+$/, '');
    const anonKey = String(cfg.anonKey || '');
    const fetchImpl = cfg.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const persistence = cfg.persistence || null;

    if (cfg.serviceRoleKey) {
      throw new Error('SECURITY: serviceRoleKey is forbidden in client configuration.');
    }
    assertNoServiceRoleKey(anonKey);

    let session = null;

    function isConfigured() {
      return Boolean(url && anonKey && fetchImpl);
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

    async function request(path, options) {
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

    async function rpc(fnName, params) {
      return request(`/rest/v1/rpc/${fnName}`, { method: 'POST', body: params || {} });
    }

    // --- Auth ---
    async function signUp(email, password, metadata) {
      const data = await request('/auth/v1/signup', {
        method: 'POST',
        body: { email: String(email).trim(), password, data: metadata || {} },
      });
      if (data?.access_token) await saveSession(data);
      return data;
    }

    async function signInWithPassword(email, password) {
      const data = await request('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { email: String(email).trim(), password },
      });
      await saveSession(data);
      return data;
    }

    async function signInWithMagicLink(email, redirectTo) {
      return request('/auth/v1/otp', {
        method: 'POST',
        body: { email: String(email).trim(), create_user: true, ...(redirectTo ? { email_redirect_to: redirectTo } : {}) },
      });
    }

    async function recoverPassword(email, redirectTo) {
      return request('/auth/v1/recover', {
        method: 'POST',
        body: { email: String(email).trim(), ...(redirectTo ? { redirect_to: redirectTo } : {}) },
      });
    }

    async function refreshSession() {
      if (!session?.refresh_token) return null;
      const data = await request('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: session.refresh_token },
      });
      await saveSession(data);
      return data;
    }

    async function signOut() {
      try {
        if (session?.access_token && isConfigured()) {
          await request('/auth/v1/logout', { method: 'POST' });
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
      return request('/rest/v1/family_memberships?select=family_id,role,status,families(id,name)&status=eq.active');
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
      const transports = createSyncTransports(familyId);
      let stopped = false;

      async function syncOnce() {
        if (stopped || !session?.access_token) return null;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          syncEngine.setStatus('offline');
          return null;
        }
        const pushRes = await syncEngine.flushOutbox(transports.pushTransport);
        const pullRes = await syncEngine.pullAll(transports.pullTransport);
        return { pushRes, pullRes };
      }

      const onOnline = () => { syncOnce().catch(() => {}); };
      const onVisibility = () => {
        if (typeof document !== 'undefined' && !document.hidden) syncOnce().catch(() => {});
      };

      if (typeof window !== 'undefined') window.addEventListener('online', onOnline);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
      const timer = setInterval(() => { syncOnce().catch(() => {}); }, intervalMs);

      return {
        syncOnce,
        stop() {
          stopped = true;
          clearInterval(timer);
          if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
        },
      };
    }

    return {
      mode: isConfigured() ? 'supabase-cloud' : 'local-only',
      isConfigured,
      getSession,
      restoreSession,
      signUp,
      signInWithPassword,
      signInWithMagicLink,
      recoverPassword,
      refreshSession,
      signOut,
      createFamily,
      listMyFamilies,
      listMembers,
      createInvitation,
      acceptInvitation,
      revokeMembership,
      createSyncTransports,
      attachAutoSync,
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
