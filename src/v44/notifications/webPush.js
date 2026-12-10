/* Nurture V5.0 — Standards-based Web Push boundaries (pure, testable; shared by client, SW docs and tests).
 *
 * Lifecycle (never conflated):
 *   scheduled    -> stored in notification_deliveries, not yet sent
 *   delivered    -> the browser push service ACCEPTED the message (HTTP 201). This does NOT prove the
 *                   device displayed it (device may be off, OS may throttle, user may have muted it).
 *   acknowledged -> the user tapped the notification and the app confirmed it.
 *   expired      -> not sent before expires_at (e.g. quiet hours, device offline for too long).
 *   failed       -> push service rejected it.
 *
 * Medical safety: reminders are convenience only. They are NEVER a medical alarm and the app keeps
 * the independent feeding alarm warning visible wherever reminders are configured.
 */
(function (root) {
  'use strict';

  const STATES = ['scheduled', 'delivered', 'acknowledged', 'expired', 'failed'];
  const TRANSITIONS = {
    scheduled: ['delivered', 'expired', 'failed'],
    delivered: ['acknowledged'],
    acknowledged: [],
    expired: [],
    failed: [],
  };
  const KINDS = ['family_update', 'feed_reminder', 'appointment_reminder', 'sleep_reminder'];
  const DEFAULT_TTL_MS = {
    family_update: 2 * 3600e3,
    feed_reminder: 30 * 60e3,
    appointment_reminder: 2 * 3600e3,
    sleep_reminder: 60 * 60e3,
  };
  const INDEPENDENT_ALARM_WARNING = {
    'pt-PT': 'Os lembretes podem atrasar ou falhar. Mantém sempre um alarme independente para as tomas.',
    en: 'Reminders can be delayed or missed. Always keep an independent alarm for feeds.',
    'es-ES': 'Los recordatorios pueden retrasarse o fallar. Mantén siempre una alarma independiente para las tomas.',
  };

  function canTransition(from, to) {
    return Boolean(TRANSITIONS[from] && TRANSITIONS[from].includes(to));
  }

  /** Hour of day (0-23) in an IANA time zone; falls back to UTC on unknown zones. */
  function hourInTimeZone(date, timeZone) {
    const d = date instanceof Date ? date : new Date(date);
    try {
      const h = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: timeZone || 'UTC' }).format(d);
      return Number(h) % 24;
    } catch {
      return d.getUTCHours();
    }
  }

  function isQuietAt(date, prefs) {
    const s = prefs?.quietStartHour;
    const e = prefs?.quietEndHour;
    if (s === null || s === undefined || e === null || e === undefined || s === e) return false;
    const h = hourInTimeZone(date, prefs.timezone);
    return s < e ? h >= s && h < e : h >= s || h < e;
  }

  function categoryEnabled(kind, prefs) {
    if (!prefs || !prefs.enabled) return false;
    if (kind === 'family_update') return prefs.caregiverUpdates !== false;
    if (kind === 'feed_reminder') return Boolean(prefs.feedReminders);
    if (kind === 'appointment_reminder') return prefs.appointmentReminders !== false;
    if (kind === 'sleep_reminder') return Boolean(prefs.sleepReminders);
    return false;
  }

  /** Deterministic dedupe key: one family_update per family per 5-minute bucket. */
  function familyUpdateDedupeKey(familyId, at, bucketMs = 5 * 60e3) {
    const t = new Date(at).getTime();
    return `family_update:${familyId}:${Math.floor(t / bucketMs)}`;
  }

  const MESSAGES = {
    family_update: { 'pt-PT': 'Há alterações no histórico partilhado.', en: 'Shared family history has been updated.', 'es-ES': 'Hay cambios en el historial familiar.' },
    feed_reminder: { 'pt-PT': 'Lembrete de toma.', en: 'Feeding check-in reminder.', 'es-ES': 'Recordatorio de toma.' },
    appointment_reminder: { 'pt-PT': 'Tens um evento próximo no calendário.', en: 'You have an upcoming calendar event.', 'es-ES': 'Tienes un evento próximo en el calendario.' },
    sleep_reminder: { 'pt-PT': 'O cronómetro de sono continua ativo.', en: 'A sleep timer is still running.', 'es-ES': 'El cronómetro de sueño sigue activo.' },
  };

  function normLocale(locale) {
    const l = String(locale || 'pt-PT').toLowerCase();
    if (l.startsWith('en')) return 'en';
    if (l.startsWith('es')) return 'es-ES';
    return 'pt-PT';
  }

  /** Generic payload only: kind, generic text, delivery id for acknowledgement. Never names/volumes/clinical text. */
  function buildPayload(kind, locale, deliveryId) {
    const loc = normLocale(locale);
    const body = (MESSAGES[kind] || MESSAGES.family_update)[loc];
    return {
      v: 1,
      kind: KINDS.includes(kind) ? kind : 'family_update',
      title: 'Nurture',
      body,
      deliveryId: deliveryId || null,
      tag: `nurture-${kind}`,
    };
  }

  /** True if a payload object contains anything beyond the generic allow-listed fields. */
  function payloadIsPrivacySafe(payload) {
    const allowed = new Set(['v', 'kind', 'title', 'body', 'deliveryId', 'tag']);
    if (!payload || typeof payload !== 'object') return false;
    if (!Object.keys(payload).every((k) => allowed.has(k))) return false;
    const known = new Set(Object.values(MESSAGES).flatMap((m) => Object.values(m)));
    return payload.title === 'Nurture' && known.has(payload.body);
  }

  /**
   * Plans who gets a family_update push for a change made by `actorUserId`.
   * recipients: [{ userId, deviceId, subscriptionId, prefs: {enabled, caregiverUpdates, quietStartHour, quietEndHour, timezone, locale} }]
   */
  function planFamilyUpdate({ familyId, actorUserId, at, recipients, now }) {
    const nowDate = now ? new Date(now) : new Date();
    const dedupeKey = familyUpdateDedupeKey(familyId, at || nowDate);
    const send = [];
    const skipped = [];
    for (const r of recipients || []) {
      if (r.userId === actorUserId) { skipped.push({ deviceId: r.deviceId, reason: 'actor' }); continue; }
      if (!categoryEnabled('family_update', r.prefs)) { skipped.push({ deviceId: r.deviceId, reason: 'disabled' }); continue; }
      if (isQuietAt(nowDate, r.prefs)) { skipped.push({ deviceId: r.deviceId, reason: 'quiet_hours' }); continue; }
      send.push({
        userId: r.userId,
        deviceId: r.deviceId,
        subscriptionId: r.subscriptionId,
        kind: 'family_update',
        dedupeKey,
        expiresAt: new Date(nowDate.getTime() + DEFAULT_TTL_MS.family_update).toISOString(),
        locale: r.prefs?.locale,
      });
    }
    return { dedupeKey, send, skipped };
  }

  /**
   * Decides what to do with a due scheduled reminder at dispatch time.
   * Quiet hours: reminders are held (not dropped) until they expire — so a reminder can never be
   * silently moved to a time the parent did not expect; if it expires it is reported as expired.
   */
  function decideDueReminder(delivery, prefs, now) {
    const nowDate = now ? new Date(now) : new Date();
    if (new Date(delivery.expires_at).getTime() <= nowDate.getTime()) return { action: 'expire' };
    if (new Date(delivery.scheduled_for).getTime() > nowDate.getTime()) return { action: 'wait' };
    if (!categoryEnabled(delivery.kind, prefs)) return { action: 'expire', reason: 'disabled' };
    if (isQuietAt(nowDate, prefs)) return { action: 'hold', reason: 'quiet_hours' };
    return { action: 'send' };
  }

  /** Maps a push service HTTP status to the ledger/subscription action. */
  function classifyPushResponse(status) {
    if (status >= 200 && status < 300) return { delivery: 'delivered', subscription: 'ok' };
    if (status === 404 || status === 410) return { delivery: 'failed', subscription: 'remove' };
    if (status === 413 || status === 400) return { delivery: 'failed', subscription: 'count_failure' };
    if (status === 429 || status >= 500) return { delivery: 'retry', subscription: 'count_failure' };
    return { delivery: 'failed', subscription: 'count_failure' };
  }

  /** Client capability detection. iOS/iPadOS only supports Web Push for Home Screen web apps (16.4+). */
  function detectPushSupport(env) {
    const e = env || {};
    const ua = String(e.userAgent || '');
    const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && Number(e.maxTouchPoints || 0) > 1);
    const isAndroid = /Android/.test(ua);
    const platform = isIOS ? 'ios-pwa' : isAndroid ? 'android-pwa' : e.standalone ? 'desktop-pwa' : 'web-pwa';
    if (!e.hasServiceWorker || !e.hasPushManager || !e.hasNotification) {
      return { supported: false, platform, reason: isIOS && !e.standalone ? 'ios_requires_home_screen' : 'unsupported_browser' };
    }
    if (isIOS && !e.standalone) return { supported: false, platform, reason: 'ios_requires_home_screen' };
    if (!e.secureContext) return { supported: false, platform, reason: 'insecure_context' };
    return { supported: true, platform, reason: null };
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = typeof atob === 'function' ? atob(base64) : Buffer.from(base64, 'base64').toString('binary');
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; ++i) out[i] = raw.charCodeAt(i);
    return out;
  }

  /** Stable per-browser device id (random, not a fingerprint). */
  function getOrCreateDeviceId(storage) {
    try {
      const existing = storage && storage.getItem('nurture-push-device-id');
      if (existing) return existing;
      const id = 'dev_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      if (storage) storage.setItem('nurture-push-device-id', id);
      return id;
    } catch {
      return 'dev_ephemeral';
    }
  }

  const api = {
    STATES,
    KINDS,
    DEFAULT_TTL_MS,
    INDEPENDENT_ALARM_WARNING,
    canTransition,
    hourInTimeZone,
    isQuietAt,
    categoryEnabled,
    familyUpdateDedupeKey,
    buildPayload,
    payloadIsPrivacySafe,
    planFamilyUpdate,
    decideDueReminder,
    classifyPushResponse,
    detectPushSupport,
    urlBase64ToUint8Array,
    getOrCreateDeviceId,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.WebPush = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
