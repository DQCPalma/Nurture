/* Nurture V4.9 — Privacy-Safe Notification & Reminder Engine
 * - Supports caregiver updates, feeding reminders, appointment reminders, sleep timer reminders.
 * - Enforces quiet hours, per-device preferences, and deterministic deduplication.
 * - NEVER places baby names, volumes, or clinical details in push payloads.
 * - Always retains the independent feeding alarm warning.
 */
(function (root) {
  'use strict';

  const DEFAULT_PREFS = {
    enabled: false,
    caregiverUpdates: true,
    feedReminders: false,
    appointmentReminders: true,
    sleepReminders: false,
    quietStartHour: 22,
    quietEndHour: 7,
  };

  function isWithinQuietHours(date, quietStartHour, quietEndHour) {
    if (quietStartHour === null || quietStartHour === undefined || quietEndHour === null || quietEndHour === undefined) {
      return false;
    }
    const h = (date instanceof Date ? date : new Date(date)).getHours();
    if (quietStartHour === quietEndHour) return false;
    if (quietStartHour < quietEndHour) {
      return h >= quietStartHour && h < quietEndHour;
    }
    // Overnight window (e.g., 22 -> 7)
    return h >= quietStartHour || h < quietEndHour;
  }

  /**
   * Builds a strictly privacy-safe generic notification payload (zero baby names, weights, or medical details).
   */
  function buildPrivacySafePayload(kind, locale) {
    const lang = String(locale || 'pt-PT').toLowerCase();
    const isEn = lang.startsWith('en');
    const isEs = lang.startsWith('es');

    const map = {
      family_update: {
        title: 'Nurture',
        body: isEn ? 'Shared family history has been updated.' : isEs ? 'Hay cambios en el historial familiar.' : 'Há alterações no histórico partilhado.',
      },
      feed_reminder: {
        title: 'Nurture',
        body: isEn ? 'Feeding check-in reminder. Keep an independent alarm.' : isEs ? 'Recordatorio de toma. Mantén una alarma independiente.' : 'Lembrete de toma. Mantém sempre um alarme independente.',
      },
      appointment_reminder: {
        title: 'Nurture',
        body: isEn ? 'Upcoming scheduled calendar event.' : isEs ? 'Evento próximo en el calendario.' : 'Tens um evento próximo no calendário.',
      },
      sleep_reminder: {
        title: 'Nurture',
        body: isEn ? 'Active sleep timer is still running.' : isEs ? 'El cronómetro de sueño sigue activo.' : 'O cronómetro de sono continua ativo.',
      },
    };
    const msg = map[kind] || map.family_update;
    return {
      kind,
      title: msg.title,
      body: msg.body,
      containsSensitiveData: false,
      independentAlarmRequired: true,
    };
  }

  function createReminderEngine(initialPrefs) {
    let prefs = { ...DEFAULT_PREFS, ...(initialPrefs || {}) };
    const seenKeys = new Map(); // dedupeKey -> expiresAtMs

    function setPreferences(next) {
      prefs = { ...prefs, ...(next || {}) };
      return { ...prefs };
    }

    function getPreferences() {
      return { ...prefs };
    }

    function shouldEmit({ kind, dedupeKey, now = new Date(), dedupeWindowMs = 300000 }) {
      if (!prefs.enabled) return { emit: false, reason: 'disabled' };
      if (kind === 'family_update' && !prefs.caregiverUpdates) return { emit: false, reason: 'category_disabled' };
      if (kind === 'feed_reminder' && !prefs.feedReminders) return { emit: false, reason: 'category_disabled' };
      if (kind === 'appointment_reminder' && !prefs.appointmentReminders) return { emit: false, reason: 'category_disabled' };
      if (kind === 'sleep_reminder' && !prefs.sleepReminders) return { emit: false, reason: 'category_disabled' };

      if (isWithinQuietHours(now, prefs.quietStartHour, prefs.quietEndHour)) {
        return { emit: false, reason: 'quiet_hours' };
      }

      const nowMs = now instanceof Date ? now.getTime() : Date.now();
      for (const [k, exp] of seenKeys.entries()) {
        if (exp <= nowMs) seenKeys.delete(k);
      }
      if (dedupeKey && seenKeys.has(dedupeKey)) {
        return { emit: false, reason: 'duplicate' };
      }
      if (dedupeKey) {
        seenKeys.set(dedupeKey, nowMs + dedupeWindowMs);
      }

      return { emit: true, reason: null, payload: buildPrivacySafePayload(kind, prefs.locale) };
    }

    return { setPreferences, getPreferences, shouldEmit };
  }

  const api = {
    DEFAULT_PREFS,
    isWithinQuietHours,
    buildPrivacySafePayload,
    createReminderEngine,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.Reminders = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
