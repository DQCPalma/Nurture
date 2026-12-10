// Nurture V5.0 — Supabase Edge Function: privacy-safe Web Push dispatcher (VAPID, RFC 8030/8291/8292).
// DO NOT DEPLOY REMOTELY WITHOUT CTO APPROVAL. Requires migration 202612100010.
// Physical-device delivery has NOT been verified yet (see docs/V50_NOTIFICATIONS.md).
//
// Invocations (server-to-server only, authenticated by a shared secret header, never by end users):
//   1. Database Webhook on public.care_records INSERT/UPDATE  -> body { type, table, record }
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
    let status = 0;
    try {
      const res = await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_secret } },
        JSON.stringify(payload),
        { TTL: Math.max(60, ttlSeconds), urgency: kind === 'family_update' ? 'normal' : 'high', topic: kind.replace(/_/g, '-') },
      );
      status = res.statusCode;
    } catch (err) {
      // deno-lint-ignore no-explicit-any
      status = (err as any)?.statusCode || 0;
    }
    await admin.rpc('nurture_admin_record_push_result', { p_subscription_id: subscriptionId, p_http_status: status || 599 });
    return WebPush.classifyPushResponse(status || 599);
  }

  // 1. Family update from a Database Webhook
  if (body?.table === 'care_records' && body?.record?.family_id) {
    const familyId = String(body.record.family_id);
    const actor = String(body.record.updated_by || body.record.created_by || '');
    const { data: members } = await admin.from('family_memberships').select('user_id').eq('family_id', familyId).eq('status', 'active');
    const userIds = (members || []).map((m: { user_id: string }) => m.user_id);
    if (!userIds.length) return reply(200, { ok: true, sent: 0 });
    const { data: subs } = await admin.from('push_subscriptions').select('id, user_id, device_id, endpoint, p256dh, auth_secret').in('user_id', userIds);
    const recipients: Recipient[] = [];
    for (const s of subs || []) {
      recipients.push({ userId: s.user_id, deviceId: s.device_id, subscriptionId: s.id, prefs: await loadPrefs(s.user_id, s.device_id), sub: s });
    }
    const plan = WebPush.planFamilyUpdate({ familyId, actorUserId: actor, at: body.record.updated_at || new Date().toISOString(), recipients });
    let sent = 0;
    for (const item of plan.send) {
      // Insert first: the UNIQUE(user_id, device_id, dedupe_key) constraint is the deduplication guard.
      const { data: row, error } = await admin.from('notification_deliveries')
        .insert({ user_id: item.userId, device_id: item.deviceId, dedupe_key: item.dedupeKey, kind: 'family_update', expires_at: item.expiresAt })
        .select('id').maybeSingle();
      if (error || !row) continue; // duplicate within bucket -> skip
      const r = recipients.find((x) => x.subscriptionId === item.subscriptionId)!;
      const outcome = await sendOne(r.sub, item.subscriptionId, WebPush.buildPayload('family_update', item.locale, row.id), 7200, 'family_update');
      await admin.from('notification_deliveries').update(
        outcome.delivery === 'delivered' ? { status: 'delivered', delivered_at: new Date().toISOString() } : { status: 'failed' },
      ).eq('id', row.id);
      if (outcome.delivery === 'delivered') sent++;
    }
    return reply(200, { ok: true, sent, skipped: plan.skipped.length });
  }

  // 2. Due reminders
  if (body?.mode === 'due') {
    const nowIso = new Date().toISOString();
    const { data: due } = await admin.from('notification_deliveries')
      .select('id, user_id, device_id, kind, scheduled_for, expires_at')
      .eq('status', 'scheduled').lte('scheduled_for', nowIso).order('scheduled_for').limit(200);
    let sent = 0, held = 0, expired = 0;
    for (const d of due || []) {
      const prefs = await loadPrefs(d.user_id, d.device_id);
      const decision = WebPush.decideDueReminder(d, prefs, nowIso);
      if (decision.action === 'hold' || decision.action === 'wait') { held++; continue; }
      if (decision.action === 'expire') {
        await admin.from('notification_deliveries').update({ status: 'expired' }).eq('id', d.id).eq('status', 'scheduled');
        expired++;
        continue;
      }
      const { data: s } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth_secret')
        .eq('user_id', d.user_id).eq('device_id', d.device_id).maybeSingle();
      if (!s) {
        await admin.from('notification_deliveries').update({ status: 'failed' }).eq('id', d.id);
        continue;
      }
      const ttl = Math.floor((new Date(d.expires_at).getTime() - Date.now()) / 1000);
      const outcome = await sendOne(s, s.id, WebPush.buildPayload(d.kind, prefs.locale, d.id), ttl, d.kind);
      if (outcome.delivery === 'retry') continue; // stays scheduled; retried next run until it expires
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
