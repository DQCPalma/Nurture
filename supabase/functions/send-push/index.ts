// Nurture V5.0 — Supabase Edge Function: privacy-safe Web Push dispatcher (VAPID, RFC 8030/8291/8292).
// DO NOT DEPLOY REMOTELY WITHOUT CTO APPROVAL. Requires migration 202612100010.
// Physical-device delivery has NOT been verified yet (see docs/V50_NOTIFICATIONS.md).
//
// Invocations (server-to-server only, authenticated by a shared secret header, never by end users):
//   1. Trusted event producer -> body { mode: "family_update", familyId, actorUserId }
//      => generic "family history updated" to other caregivers' devices (deduplicated per 5 min).
//   2. Scheduler (pg_cron + pg_net, or any free cron) every 5 min -> body { mode: "due" }
//      => sends due reminders scheduled by devices, holds them during quiet hours, expires stale ones.
//
// Secrets (Edge runtime env): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NURTURE_DISPATCH_SECRET,
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https: contact).
// Deploy (after approval): supabase functions deploy send-push --no-verify-jwt --project-ref <ref>

import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import webpush from 'npm:web-push@3.6.7';
import '../_shared/webPush.js';
import { isTrustedPushEndpoint, isFamilyEvent, postPush } from '../_shared/pushTransport.mjs';

// deno-lint-ignore no-explicit-any
const WebPush = (globalThis as any).NurtureV44.WebPush;

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

type Recipient = { userId: string; deviceId: string; subscriptionId: string; prefs: Record<string, unknown>; sub: { endpoint: string; p256dh: string; auth_secret: string } };

Deno.serve(async (req: Request) => {
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  const secret = Deno.env.get('NURTURE_DISPATCH_SECRET') || '';
  const given = req.headers.get('x-nurture-dispatch-secret') || '';
  if (secret.length < 32 || !timingSafeEqual(given, secret)) return reply(401, { error: 'Unauthorized' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Deno.env.get('VAPID_SUBJECT');
  if (!url || !serviceKey || !vapidPublic || !vapidPrivate || !vapidSubject) return reply(500, { error: 'Server configuration incomplete' });
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  // deno-lint-ignore no-explicit-any
  let body: any = {};
  try { body = await req.json(); } catch { return reply(400, { error: 'Invalid JSON' }); }

  async function loadPrefs(userId: string, deviceId: string) {
    const { data } = await admin.from('notification_preferences')
      .select('enabled, caregiver_updates, feed_reminders, appointment_reminders, sleep_reminders, quiet_start_hour, quiet_end_hour, timezone')
      .eq('user_id', userId).eq('device_id', deviceId).maybeSingle();
    const { data: profile } = await admin.from('profiles').select('locale').eq('id', userId).maybeSingle();
    return {
      enabled: Boolean(data?.enabled),
      caregiverUpdates: data?.caregiver_updates !== false,
      feedReminders: Boolean(data?.feed_reminders),
      appointmentReminders: data?.appointment_reminders !== false,
      sleepReminders: Boolean(data?.sleep_reminders),
      quietStartHour: data?.quiet_start_hour ?? null,
      quietEndHour: data?.quiet_end_hour ?? null,
      timezone: data?.timezone || 'UTC',
      locale: profile?.locale || 'pt-PT',
    };
  }

  async function sendOne(sub: Recipient['sub'], subscriptionId: string, payload: unknown, ttlSeconds: number, kind: string) {
    if (!WebPush.payloadIsPrivacySafe(payload)) throw new Error('Refusing non-generic payload');
    if (!isTrustedPushEndpoint(sub.endpoint)) return { delivery: 'failed' };
    let status = 0;
    try {
      const request = webpush.generateRequestDetails(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_secret } },
        JSON.stringify(payload),
        { TTL: Math.max(0, ttlSeconds), urgency: kind === 'family_update' ? 'normal' : 'high', topic: kind.replace(/_/g, '-') },
      );
      status = await postPush(sub.endpoint, request);
    } catch (err) {
      // deno-lint-ignore no-explicit-any
      status = (err as any)?.statusCode || 0;
    }
    await admin.rpc('nurture_admin_record_push_result', { p_subscription_id: subscriptionId, p_http_status: status || 599 });
    return WebPush.classifyPushResponse(status || 599);
  }

  async function canDeliver(subscriptionId: string, familyId: string) {
    const { data, error } = await admin.rpc('nurture_admin_push_allowed',
      { p_subscription_id: subscriptionId, p_family_id: familyId });
    return !error && data === true;
  }

  // Accept only a minimal event from the authenticated producer.
  if (isFamilyEvent(body)) {
    const { familyId, actorUserId: actor } = body;
    const { data: members } = await admin.from('family_memberships').select('user_id').eq('family_id', familyId).eq('status', 'active');
    const userIds = (members || []).map((m: { user_id: string }) => m.user_id);
    if (!userIds.includes(actor)) return reply(200, { ok: true, sent: 0 });
    const { data: subs } = await admin.from('push_subscriptions').select('id, user_id, device_id, endpoint, p256dh, auth_secret').in('user_id', userIds);
    const recipients: Recipient[] = [];
    for (const s of subs || []) {
      recipients.push({ userId: s.user_id, deviceId: s.device_id, subscriptionId: s.id, prefs: await loadPrefs(s.user_id, s.device_id), sub: s });
    }
    const plan = WebPush.planFamilyUpdate({ familyId, actorUserId: actor, at: new Date().toISOString(), recipients });
    let sent = 0;
    for (const item of plan.send) {
      // Insert first: the UNIQUE(user_id, device_id, dedupe_key) constraint is the deduplication guard.
      const { data: row, error } = await admin.from('notification_deliveries')
        .insert({ user_id: item.userId, device_id: item.deviceId, family_id: familyId, claimed_at: new Date().toISOString(), dedupe_key: item.dedupeKey, kind: 'family_update', expires_at: item.expiresAt })
        .select('id').maybeSingle();
      if (error || !row) continue; // duplicate within bucket -> skip
      const r = recipients.find((x) => x.subscriptionId === item.subscriptionId)!;
      if (!(await canDeliver(r.subscriptionId, familyId))) {
        await admin.from('notification_deliveries').update({ status: 'failed' }).eq('id', row.id);
        continue;
      }
      const outcome = await sendOne(r.sub, item.subscriptionId, WebPush.buildPayload('family_update', item.locale, row.id), 7200, 'family_update');
      await admin.from('notification_deliveries').update(
        outcome.delivery === 'delivered' ? { status: 'delivered', delivered_at: new Date().toISOString() } : { status: 'failed' },
      ).eq('id', row.id);
      if (outcome.delivery === 'delivered') sent++;
    }
    return reply(200, { ok: true, sent, skipped: plan.skipped.length });
  }

  // 2. Due reminders
  if (body?.mode === 'due' && Object.keys(body).length === 1) {
    const nowIso = new Date().toISOString();
    const { data: due } = await admin.from('notification_deliveries')
      .select('id, user_id, device_id, family_id, kind, scheduled_for, expires_at')
      .eq('status', 'scheduled').is('claimed_at', null).lte('scheduled_for', nowIso).order('scheduled_for').limit(200);
    let sent = 0, held = 0, expired = 0;
    for (const d of due || []) {
      const prefs = await loadPrefs(d.user_id, d.device_id);
      const decision = WebPush.decideDueReminder(d, prefs, nowIso);
      if (decision.action === 'hold' || decision.action === 'wait') { held++; continue; }
      if (decision.action === 'expire') {
        await admin.from('notification_deliveries').update({ status: 'expired' }).eq('id', d.id).eq('status', 'scheduled').is('claimed_at', null);
        expired++;
        continue;
      }
      const { data: s } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth_secret')
        .eq('user_id', d.user_id).eq('device_id', d.device_id).maybeSingle();
      // Compare and set in PostgreSQL before the external side effect. An uncertain
      // provider result is terminal, because repeating it could deliver twice.
      const { data: claim, error: claimError } = await admin.from('notification_deliveries')
        .update({ claimed_at: new Date().toISOString() }).eq('id', d.id).eq('status', 'scheduled')
        .is('claimed_at', null).eq('scheduled_for', d.scheduled_for).eq('expires_at', d.expires_at)
        .gt('expires_at', new Date().toISOString()).select('id').maybeSingle();
      if (claimError || !claim) continue;
      if (!s || !(await canDeliver(s.id, d.family_id))) {
        await admin.from('notification_deliveries').update({ status: 'failed' }).eq('id', d.id);
        continue;
      }
      const ttl = Math.floor((new Date(d.expires_at).getTime() - Date.now()) / 1000);
      const outcome = await sendOne(s, s.id, WebPush.buildPayload(d.kind, prefs.locale, d.id), ttl, d.kind);
      await admin.from('notification_deliveries').update(
        outcome.delivery === 'delivered' ? { status: 'delivered', delivered_at: new Date().toISOString() } : { status: 'failed' },
      ).eq('id', d.id).eq('status', 'scheduled');
      if (outcome.delivery === 'delivered') sent++;
    }
    const { data: maint } = await admin.rpc('nurture_admin_expire_notifications');
    return reply(200, { ok: true, sent, held, expired, maintenance: maint });
  }

  return reply(400, { error: 'Unknown dispatch request' });
});
