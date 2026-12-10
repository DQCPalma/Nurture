/* Nurture V4.4 — Authentication Boundary
 * Defines the Zero-Setup auth interface for V4.5 (Supabase Auth) and provides
 * a clearly labeled simulated adapter for local testing and browser demos.
 */
(function (root) {
  'use strict';

  function createSimulatedZeroSetupAuth() {
    let session = null;

    return {
      mode: 'simulated',
      isSimulated: true,
      getSession() {
        return session ? { ...session } : null;
      },
      async signInWithMagicLink(email) {
        const clean = String(email || '').trim().toLowerCase();
        if (!clean || !clean.includes('@')) {
          throw new Error('Valid email is required.');
        }
        session = {
          userId: 'sim-user-' + clean.replace(/[^a-z0-9]/g, '').slice(0, 12),
          email: clean,
          familyId: null,
          familyName: null,
          role: null,
          provider: 'simulated-zero-setup',
          authenticatedAt: new Date().toISOString(),
        };
        return { ...session };
      },
      async createFamily(familyName) {
        if (!session) throw new Error('Sign in first.');
        const clean = String(familyName || '').trim();
        if (!clean) throw new Error('Family name is required.');
        session = {
          ...session,
          familyId: 'sim-family-' + Math.random().toString(36).slice(2, 10),
          familyName: clean,
          role: 'owner',
        };
        return { ...session };
      },
      async joinWithInviteCode(inviteCode) {
        if (!session) throw new Error('Sign in first.');
        const clean = String(inviteCode || '').trim().toUpperCase();
        if (clean.length < 6) throw new Error('Invite code must have at least 6 characters.');
        session = {
          ...session,
          familyId: 'sim-family-' + clean.slice(0, 8).toLowerCase(),
          familyName: 'Família Convidada (Simulada)',
          role: 'caregiver',
        };
        return { ...session };
      },
      async signOut() {
        session = null;
      },
    };
  }

  const api = { createSimulatedZeroSetupAuth };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.Auth = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
