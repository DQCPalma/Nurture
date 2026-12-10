// Nurture V5.0 — Account deletion workflow core (pure ES module, no Deno/Node APIs).
// Imported by supabase/functions/delete-account/index.ts and by test_v50_commercial.cjs.
// All side effects are injected through `ops`, so the exact production workflow is unit-tested.

export const REQUIRED_CONFIRMATION = 'DELETE MY ACCOUNT';
export const MAX_REAUTH_AGE_MS = 15 * 60 * 1000;
export const MAX_ATTEMPTS_PER_HOUR = 3;
export const RATE_LIMIT_ACTION = 'account_delete';

/** Decodes (does NOT verify) a JWT payload. Only call after the Auth server verified the token. */
export function decodeJwtClaims(jwt) {
  try {
    const part = String(jwt || '').split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const json = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    return JSON.parse(decodeURIComponent(escape(json)));
  } catch {
    return null;
  }
}

/**
 * Most recent real authentication time from the `amr` claim (seconds -> ms).
 * Unlike `iat`, `amr` timestamps survive token refreshes, so they prove an actual recent sign-in.
 */
export function latestAuthTimeMs(claims) {
  const amr = Array.isArray(claims?.amr) ? claims.amr : [];
  let best = NaN;
  for (const entry of amr) {
    const ts = Number(entry?.timestamp);
    if (Number.isFinite(ts) && (!Number.isFinite(best) || ts * 1000 > best)) best = ts * 1000;
  }
  return best;
}

export function isRecentlyAuthenticated(claims, nowMs = Date.now()) {
  const t = latestAuthTimeMs(claims);
  return Number.isFinite(t) && nowMs - t <= MAX_REAUTH_AGE_MS && t <= nowMs + 60_000;
}

export function validateRequestBody(body) {
  const confirmText = String(body?.confirmText ?? '').trim();
  const idempotencyKey = String(body?.idempotencyKey ?? '').trim();
  if (confirmText !== REQUIRED_CONFIRMATION) {
    return { ok: false, status: 400, code: 'CONFIRMATION_REQUIRED', error: `Type "${REQUIRED_CONFIRMATION}" to confirm.` };
  }
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(idempotencyKey)) {
    return { ok: false, status: 400, code: 'IDEMPOTENCY_KEY_REQUIRED', error: 'idempotencyKey must be 8-128 URL-safe characters.' };
  }
  const password = typeof body?.password === 'string' && body.password.length > 0 ? body.password : null;
  return { ok: true, confirmText, idempotencyKey, password };
}

/**
 * Runs the deletion workflow.
 * input: { jwt, body, nowMs? }
 * ops (all async):
 *   verifyUser(jwt)                -> { id, email, emailConfirmed } | null   (Auth server verification)
 *   hash(text)                     -> hex sha256
 *   getRequest(key)                -> { user_id_hash, status, summary } | null
 *   saveRequest(key, row)          -> void   (upsert)
 *   countRecentAttempts(userId)    -> number  (last hour)
 *   recordAttempt(userId)          -> void
 *   verifyPassword(email, pw)      -> boolean
 *   authUserExists(userId)         -> boolean
 *   purgeAccountData(userId)       -> summary  (throws {code:'NU409', details} when blocked)
 *   revokeSessions(jwt, userId)    -> void
 *   deleteAuthUser(userId)         -> void
 * Returns { status, body }.
 */
export async function runAccountDeletion(input, ops) {
  const nowMs = input.nowMs ?? Date.now();
  const parsed = validateRequestBody(input.body);
  if (!input.jwt) return { status: 401, body: { code: 'UNAUTHENTICATED', error: 'Bearer token required' } };

  const user = await ops.verifyUser(input.jwt);
  if (!user) {
    // Retry after a completed deletion: the Auth user no longer exists, so the token cannot be verified.
    // Only report success if this exact key belongs to the token's subject AND the account is really gone.
    const claims = decodeJwtClaims(input.jwt);
    if (parsed.ok && claims?.sub) {
      const prior = await ops.getRequest(parsed.idempotencyKey);
      if (prior && prior.user_id_hash === (await ops.hash(claims.sub)) && !(await ops.authUserExists(claims.sub))) {
        if (prior.status !== 'completed') {
          await ops.saveRequest(parsed.idempotencyKey, { user_id_hash: prior.user_id_hash, status: 'completed', summary: { ...(prior.summary || {}), deleted: true, recoveredOnRetry: true } });
        }
        return { status: 200, body: { ok: true, idempotentReplay: true, deleted: true } };
      }
    }
    return { status: 401, body: { code: 'UNAUTHENTICATED', error: 'Verified authenticated session required' } };
  }
  if (!user.emailConfirmed) return { status: 401, body: { code: 'EMAIL_NOT_CONFIRMED', error: 'Confirm your email first' } };
  if (!parsed.ok) return { status: parsed.status, body: { code: parsed.code, error: parsed.error } };

  const userHash = await ops.hash(user.id);
  const prior = await ops.getRequest(parsed.idempotencyKey);
  if (prior && prior.user_id_hash !== userHash) {
    return { status: 409, body: { code: 'IDEMPOTENCY_KEY_CONFLICT', error: 'Use a new idempotency key.' } };
  }
  if (prior?.status === 'completed') {
    return { status: 200, body: { ok: true, idempotentReplay: true, ...(prior.summary || {}) } };
  }

  if ((await ops.countRecentAttempts(user.id)) >= MAX_ATTEMPTS_PER_HOUR) {
    return { status: 429, body: { code: 'RATE_LIMITED', error: 'Too many deletion attempts. Try again in an hour.' } };
  }
  await ops.recordAttempt(user.id);

  const claims = decodeJwtClaims(input.jwt);
  let reauthenticated = isRecentlyAuthenticated(claims, nowMs);
  if (!reauthenticated && parsed.password && user.email) {
    reauthenticated = Boolean(await ops.verifyPassword(user.email, parsed.password));
  }
  if (!reauthenticated) {
    return { status: 403, body: { code: 'REAUTH_REQUIRED', error: 'Sign in again or enter your current password.' } };
  }

  await ops.saveRequest(parsed.idempotencyKey, { user_id_hash: userHash, status: 'in_progress', summary: { startedAt: new Date(nowMs).toISOString() } });

  const completedSteps = [];
  let purgeSummary = null;
  try {
    purgeSummary = await ops.purgeAccountData(user.id);
    completedSteps.push('cloud_data_purged');
  } catch (err) {
    if (err?.code === 'NU409') {
      let blockingFamilies = [];
      try { blockingFamilies = JSON.parse(err.details || '[]'); } catch {}
      await ops.saveRequest(parsed.idempotencyKey, { user_id_hash: userHash, status: 'blocked_sole_owner', summary: { blockingCount: blockingFamilies.length } });
      return {
        status: 409,
        body: { code: 'SOLE_OWNER_WITH_MEMBERS', error: 'Transfer ownership or delete your shared families first.', blockingFamilies },
      };
    }
    await ops.saveRequest(parsed.idempotencyKey, { user_id_hash: userHash, status: 'failed', summary: { completedSteps, retryable: true } });
    return { status: 500, body: { code: 'PARTIAL_FAILURE_RETRYABLE', error: 'Deletion did not finish. Retry with the same key.', completedSteps } };
  }

  try {
    await ops.revokeSessions(input.jwt, user.id);
    completedSteps.push('sessions_revoked');
  } catch {
    // Not fatal: deleting the Auth user below invalidates every refresh token anyway.
    completedSteps.push('sessions_revoke_deferred_to_user_deletion');
  }

  try {
    await ops.deleteAuthUser(user.id);
    completedSteps.push('auth_user_deleted');
  } catch {
    await ops.saveRequest(parsed.idempotencyKey, { user_id_hash: userHash, status: 'failed', summary: { completedSteps, retryable: true } });
    return { status: 500, body: { code: 'PARTIAL_FAILURE_RETRYABLE', error: 'Login account not removed yet. Retry with the same key.', completedSteps } };
  }

  const summary = { deleted: true, ...(purgeSummary || {}), completedSteps };
  delete summary.ok;
  try {
    await ops.saveRequest(parsed.idempotencyKey, { user_id_hash: userHash, status: 'completed', summary, completed_at: new Date(nowMs).toISOString() });
  } catch {
    // Audit write failure must not report the (already completed) deletion as failed.
  }
  return { status: 200, body: { ok: true, idempotentReplay: false, ...summary } };
}
