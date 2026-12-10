// Nurture V5.0 — Account deletion workflow core (pure ES module, no Deno/Node APIs).
// Imported by supabase/functions/delete-account/index.ts and by test_v50_commercial.cjs.
// All side effects are injected through `ops`, so the exact production workflow is unit-tested.

export const REQUIRED_CONFIRMATION = 'DELETE MY ACCOUNT';
export const MAX_REAUTH_AGE_MS = 15 * 60 * 1000;
export const MAX_ATTEMPTS_PER_HOUR = 3;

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

const response = (status, code, error) => ({ status, body: { code, error } });

export async function runAccountDeletion(input, ops) {
  const nowMs = input.nowMs ?? Date.now();
  const parsed = validateRequestBody(input.body);
  if (!input.jwt) return response(401, 'UNAUTHENTICATED', 'Bearer token required');
  if (!parsed.ok) return response(parsed.status, parsed.code, parsed.error);

  const key = parsed.idempotencyKey;
  const tokenHash = await ops.hash(input.jwt);
  const claims = decodeJwtClaims(input.jwt);
  const user = await ops.verifyUser(input.jwt);
  if (!user) {
    // A replay must present the exact bearer verified before the purge.
    const prior = await ops.getRequest(key);
    if (typeof claims?.sub === 'string' && prior?.token_hash === tokenHash &&
        prior.user_id_hash === await ops.hash(claims.sub) &&
        (prior.status === 'completed' || prior.summary?.purge) &&
        !(await ops.authUserExists(claims.sub))) {
      return { status: 200, body: { ok: true, idempotentReplay: true, deleted: true } };
    }
    return response(401, 'UNAUTHENTICATED', 'Verified authenticated session required');
  }
  if (!user.emailConfirmed) return response(401, 'EMAIL_NOT_CONFIRMED', 'Confirm your email first');

  const userHash = await ops.hash(user.id);
  const claim = await ops.beginAttempt(user.id, userHash, key);
  if (claim.code === 'completed') {
    return { status: 200, body: { ok: true, idempotentReplay: true, ...claim.summary } };
  }
  if (claim.code === 'rate_limited') return response(429, 'RATE_LIMITED', 'Too many deletion attempts. Try again in an hour.');
  if (claim.code === 'busy') return response(409, 'DELETION_IN_PROGRESS', 'Retry with the same key.');
  if (claim.code !== 'claimed') return response(409, 'IDEMPOTENCY_KEY_CONFLICT', 'Deletion key conflicts with an existing request.');

  const lease = claim.lease;
  let purge = claim.summary?.purge;
  const save = (status, summary) => ops.saveRequest(key, lease, status, summary);
  const completedSteps = [];
  try {
    let reauthenticated = isRecentlyAuthenticated(claims, nowMs);
    if (!reauthenticated && parsed.password && user.email) {
      reauthenticated = Boolean(await ops.verifyPassword(user.email, parsed.password));
    }
    if (!reauthenticated) {
      await save('failed', purge ? { purge } : {});
      return response(403, 'REAUTH_REQUIRED', 'Sign in again or enter your current password.');
    }

    purge = await ops.purgeAccountData(user.id, key, lease, tokenHash);
    completedSteps.push('cloud_data_purged');
    try {
      await ops.revokeSessions(input.jwt);
      completedSteps.push('sessions_revoked');
    } catch {
      completedSteps.push('sessions_revoke_deferred_to_user_deletion');
    }
    try {
      await ops.deleteAuthUser(user.id);
    } catch (error) {
      if (await ops.authUserExists(user.id)) throw error;
    }
    completedSteps.push('auth_user_deleted');
    const { ok: _ok, ...counts } = purge;
    const summary = { deleted: true, ...counts, completedSteps };
    await save('completed', summary).catch(() => {});
    return { status: 200, body: { ok: true, idempotentReplay: false, ...summary } };
  } catch (error) {
    if (error?.code === 'NU409') {
      let blockingFamilies = [];
      try { blockingFamilies = JSON.parse(error.details || '[]'); } catch {}
      await save('blocked_sole_owner', { blockingCount: blockingFamilies.length });
      return { status: 409, body: { code: 'SOLE_OWNER_WITH_MEMBERS', error: 'Transfer ownership or delete your shared families first.', blockingFamilies } };
    }
    // Leave the SQL checkpoint in place if its response was lost after commit.
    if (purge) await save('failed', { purge, completedSteps });
    else await ops.releaseAttempt(key, lease);
    return { status: 500, body: { code: 'PARTIAL_FAILURE_RETRYABLE', error: 'Deletion did not finish. Retry with the same key.', completedSteps } };
  }
}
