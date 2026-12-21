/* Nurture — Import Authorization Cryptographic Binding (shared by UI, persistence, and tests).
 * Fail-closed SHA-256 over raw source bytes, accountId, familyId, babyId, and explicit babyMapping.
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.NurtureImportAuth = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  async function sha256Hex(bytes) {
    if (!globalThis.crypto?.subtle) {
      throw new Error('WebCrypto SHA-256 unavailable; cannot bind import authorization.');
    }
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', u8);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function computeBatchHash(sources) {
    const entries = await Promise.all(
      (sources || []).map(async (s) => {
        const hash = await sha256Hex(s.bytes);
        return `${s.name}:${hash}`;
      })
    );
    const canonical = entries.sort().join('\n');
    return sha256Hex(new TextEncoder().encode(canonical));
  }

  async function hashBabyMapping(mapping) {
    const canonical = Object.entries(mapping || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=>${v}`)
      .join('\n');
    return sha256Hex(new TextEncoder().encode(canonical));
  }

  async function verifyImportAuthorization(binding, live) {
    if (!binding || !binding.sourceHash) {
      return { ok: false, reason: 'Missing import authorization binding.' };
    }
    const liveSourceHash = Array.isArray(live.sources)
      ? await computeBatchHash(live.sources)
      : live.sourceHash;
    const liveMappingHash = live.babyMapping !== undefined
      ? await hashBabyMapping(live.babyMapping)
      : live.babyMappingHash;

    if (!liveSourceHash || binding.sourceHash !== liveSourceHash) {
      return { ok: false, reason: 'Source file bytes or set changed after authorization.' };
    }
    if (binding.accountId !== live.accountId) {
      return { ok: false, reason: 'Authenticated account changed after authorization.' };
    }
    if (binding.familyId !== live.familyId) {
      return { ok: false, reason: 'Destination family changed after authorization.' };
    }
    if (binding.babyId !== live.babyId) {
      return { ok: false, reason: 'Destination baby changed after authorization.' };
    }
    if (binding.babyMappingHash !== liveMappingHash) {
      return { ok: false, reason: 'Explicit baby mapping changed after authorization.' };
    }
    return { ok: true };
  }

  return { sha256Hex, computeBatchHash, hashBabyMapping, verifyImportAuthorization };
});
