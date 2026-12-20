// Nurture V5.0 — Supabase Edge Function: complete server-side account deletion.
// DO NOT DEPLOY REMOTELY WITHOUT CTO APPROVAL. Requires migration 202612100010.
//
// Security model
// - SUPABASE_SERVICE_ROLE_KEY is read from the Edge runtime environment only; never sent to clients.
// - Caller identity is verified by the Auth server (auth.getUser(jwt)), email must be confirmed.
// - Recent authentication (amr timestamp <= 15 min) OR current password re-entry is required.
// - Explicit confirmation text, idempotency key, 3 attempts/hour rate limit.
// - All database changes happen atomically in public.nurture_admin_purge_account_data();
//   the Auth user is deleted afterwards. Retrying with the same key is safe at every step.
//
// Deploy (after approval):  supabase functions deploy delete-account --project-ref <ref>
// The function keeps Supabase's default JWT verification enabled.

import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { runAccountDeletion } from '../_shared/accountDeletion.mjs';

const ALLOWED_ORIGINS = (Deno.env.get('NURTURE_ALLOWED_ORIGINS') || 'https://nurture-beta.pages.dev')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = origin && (ALLOWED_ORIGINS.includes(origin) || /^https:\/\/[a-z0-9-]+\.nurture-beta\.pages\.dev$/.test(origin));
  return {
    'Access-Control-Allow-Origin': allowed ? origin! : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'));
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !serviceKey || !anonKey) return reply(500, { error: 'Server configuration incomplete' });

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    return reply(400, { code: 'INVALID_BODY', error: 'Invalid JSON payload' });
  }

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  try {
    const result = await runAccountDeletion({ jwt, body }, {
      async verifyUser(token: string) {
        const { data, error } = await admin.auth.getUser(token);
        if (error && ![401, 403, 404].includes(error.status ?? 0)) throw error;
        if (!data?.user) return null;
        return { id: data.user.id, email: data.user.email ?? null, emailConfirmed: Boolean(data.user.email_confirmed_at) };
      },
      hash: sha256Hex,
      async getRequest(key: string) {
        const { data, error } = await admin.from('account_deletion_requests')
          .select('user_id_hash, status, summary, token_hash').eq('idempotency_key', key).maybeSingle();
        if (error) throw error;
        return data;
      },
      async beginAttempt(userId: string, userHash: string, key: string) {
        const { data, error } = await admin.rpc('nurture_admin_begin_account_deletion',
          { p_user_id: userId, p_user_hash: userHash, p_key: key });
        if (error) throw error;
        return data;
      },
      async saveRequest(key: string, lease: string, status: string, summary: unknown) {
        const now = new Date().toISOString();
        const { data, error } = await admin.from('account_deletion_requests')
          .update({ status, summary, lease: null, leased_until: null, updated_at: now,
            completed_at: status === 'completed' ? now : null })
          .eq('idempotency_key', key).eq('lease', lease).select('idempotency_key').maybeSingle();
        if (error || !data) throw error || new Error('Deletion lease lost');
      },
      async releaseAttempt(key: string, lease: string) {
        const { error } = await admin.from('account_deletion_requests')
          .update({ status: 'failed', lease: null, leased_until: null })
          .eq('idempotency_key', key).eq('lease', lease);
        if (error) throw error;
      },
      async verifyPassword(email: string, password: string) {
        const probe = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
        const { data, error } = await probe.auth.signInWithPassword({ email, password });
        if (error || !data?.session) return false;
        // Do not leave the verification session behind.
        await admin.auth.admin.signOut(data.session.access_token, 'local').catch(() => {});
        return true;
      },
      async authUserExists(userId: string) {
        const { data, error } = await admin.auth.admin.getUserById(userId);
        if (error?.status === 404 && error.code === 'user_not_found') return false;
        if (error || !data?.user) throw error || new Error('Indeterminate Auth lookup');
        return true;
      },
      async purgeAccountData(userId: string, key: string, lease: string, tokenHash: string) {
        const { data, error } = await admin.rpc('nurture_admin_checkpoint_account_purge',
          { p_user_id: userId, p_key: key, p_lease: lease, p_token_hash: tokenHash });
        if (error) throw Object.assign(new Error(error.message), { code: error.code, details: error.details });
        return data;
      },
      async revokeSessions(token: string) {
        const { error } = await admin.auth.admin.signOut(token, 'global');
        if (error) throw error;
      },
      async deleteAuthUser(userId: string) {
        const { error } = await admin.auth.admin.deleteUser(userId, false);
        if (error) throw error;
      },
    });

    return reply(result.status, result.body);
  } catch {
    return reply(503, { code: 'DELETION_TEMPORARILY_UNAVAILABLE', error: 'Retry with the same key.' });
  }
});
