/* Nurture V4.7 — Unified Platform Adapters (Web, PWA, Electron Windows, Capacitor Android/iOS)
 * Keeps platform-specific code isolated in small, testable boundaries.
 */
(function (root) {
  'use strict';

  function detectPlatform() {
    if (typeof window === 'undefined') return 'node';
    if (window.FranciscoNative) return 'electron';
    if (window.Capacitor?.isNativePlatform?.()) {
      const p = window.Capacitor.getPlatform?.();
      return p === 'ios' ? 'capacitor-ios' : 'capacitor-android';
    }
    if (window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone) {
      return 'pwa';
    }
    return 'web';
  }

  /**
   * Cross-platform file export & native sharing:
   * - Electron: native "Save As" via FranciscoNative.saveFile
   * - Capacitor: Filesystem.writeFile + Share.share
   * - Web/PWA: Web Share API (if supported for files) or anchor download
   */
  async function exportFile({ filename, content, mimeType, isBase64 }) {
    const safeName = String(filename || 'nurture-export.txt').replace(/[^\w.\-]/g, '_');
    const mime = mimeType || 'application/octet-stream';

    if (typeof window !== 'undefined' && typeof window.FranciscoNative?.saveFile === 'function') {
      const res = await window.FranciscoNative.saveFile({
        name: safeName,
        data: content,
        encoding: isBase64 ? 'base64' : 'utf8',
        mime,
      });
      return { ok: true, channel: 'electron-save', result: res };
    }

    if (typeof window !== 'undefined' && window.Capacitor?.Plugins?.Filesystem && window.Capacitor?.Plugins?.Share) {
      const { Filesystem, Share } = window.Capacitor.Plugins;
      const writeRes = await Filesystem.writeFile({
        path: safeName,
        data: isBase64 ? content : btoa(unescape(encodeURIComponent(String(content)))),
        directory: 'CACHE',
      });
      await Share.share({ title: safeName, url: writeRes.uri });
      return { ok: true, channel: 'capacitor-share', uri: writeRes.uri };
    }

    if (typeof document !== 'undefined' && typeof Blob !== 'undefined') {
      let blob;
      if (isBase64) {
        const bin = atob(String(content));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        blob = new Blob([bytes], { type: mime });
      } else {
        blob = new Blob([String(content)], { type: mime });
      }

      const isMobileUa = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
      if (isMobileUa && typeof navigator.canShare === 'function' && typeof File !== 'undefined') {
        try {
          const file = new File([blob], safeName, { type: mime });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ title: safeName, files: [file] });
            return { ok: true, channel: 'web-share' };
          }
        } catch {
          // Fall through to browser download
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      return { ok: true, channel: 'browser-download' };
    }

    return { ok: false, channel: 'unsupported' };
  }

  /**
   * Local notification boundary. Never claims reliable locked-screen delivery.
   */
  async function scheduleLocalNotification({ title, body, at }) {
    const warning = 'Os lembretes do dispositivo podem atrasar; mantém sempre um alarme independente para as tomas.';
    if (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalNotifications) {
      const LN = window.Capacitor.Plugins.LocalNotifications;
      const perm = await LN.requestPermissions();
      if (perm?.display !== 'granted') {
        return { scheduled: false, deliveryMode: 'unavailable', channel: 'capacitor', independentAlarmRequired: true, warning };
      }
      await LN.schedule({
        notifications: [{ id: Math.floor(Date.now() % 2147483647), title, body, schedule: at ? { at: new Date(at) } : undefined }],
      });
      return { scheduled: true, deliveryMode: 'scheduled-native', channel: 'capacitor', independentAlarmRequired: true, warning };
    }

    if (typeof Notification !== 'undefined') {
      const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (perm === 'granted') {
        new Notification(title, { body });
        return {
          scheduled: false,
          immediateShown: true,
          deliveryMode: 'immediate-browser-preview',
          channel: 'web-notification',
          independentAlarmRequired: true,
          warning: 'Este aviso do navegador é imediato (não agenda alarmes futuros com o separador fechado). ' + warning,
        };
      }
    }

    return { scheduled: false, deliveryMode: 'unavailable', channel: 'unavailable', independentAlarmRequired: true, warning };
  }

  /**
   * Family push notification registration boundary (FCM on Capacitor, VAPID Web Push on PWA).
   * Explicitly marks delivery as unverified until end-to-end live push is tested on devices.
   */
  function getFamilyPushCapabilities() {
    const platform = detectPlatform();
    const hasCapacitorPush = typeof window !== 'undefined' && Boolean(window.Capacitor?.Plugins?.PushNotifications);
    const hasWebPush = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;
    return {
      platform,
      supported: hasCapacitorPush || hasWebPush,
      channel: hasCapacitorPush ? 'capacitor-fcm' : hasWebPush ? 'web-push-vapid' : 'none',
      liveDeliveryVerified: false,
      independentAlarmRequired: true,
    };
  }

  /**
   * Secure session storage adapter: prefers Electron DPAPI when available, falls back to persistence adapter.
   */
  function createSecureSessionStorage(fallbackPersistence) {
    const hasElectronDpapi =
      typeof window !== 'undefined' &&
      typeof window.FranciscoNative?.sessionSave === 'function' &&
      typeof window.FranciscoNative?.sessionLoad === 'function';

    return {
      backend: hasElectronDpapi ? 'electron-dpapi' : fallbackPersistence?.kind || 'memory',
      async readSession(key) {
        if (hasElectronDpapi) {
          const raw = await window.FranciscoNative.sessionLoad(key);
          return raw ? JSON.parse(raw) : null;
        }
        return fallbackPersistence ? fallbackPersistence.readMeta(key) : null;
      },
      async writeSession(key, value) {
        if (hasElectronDpapi) {
          await window.FranciscoNative.sessionSave(key, value ? JSON.stringify(value) : '');
          return;
        }
        if (fallbackPersistence) await fallbackPersistence.writeMeta(key, value);
      },
    };
  }

  const api = {
    detectPlatform,
    exportFile,
    scheduleLocalNotification,
    getFamilyPushCapabilities,
    createSecureSessionStorage,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.Platform = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
