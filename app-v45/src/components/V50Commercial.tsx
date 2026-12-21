import React, { useEffect, useMemo, useState } from 'react';
import Version from '@v44/version.js';
import AccountDeletion from '@v44/account/deletionPolicy.js';
import WebPush from '@v44/notifications/webPush.js';
import type { Locale } from '../lib/i18n';
import type { BabyProfile, CareRecordItem } from '../types';

// Typed dictionary: a missing key in any language fails `tsc`, guaranteeing PT-PT / EN / ES-ES coverage.
const KEYS = [
  'acct_title', 'acct_intro', 'acct_scope_loading', 'acct_scope_deleted', 'acct_scope_left', 'acct_scope_blocked',
  'acct_scope_always', 'acct_scope_never', 'acct_type_confirm', 'acct_password', 'acct_password_hint', 'acct_delete_btn',
  'acct_deleting', 'acct_done', 'acct_reauth', 'acct_rate', 'acct_retry', 'acct_blocked_msg', 'acct_unavailable',
  'acct_export_title', 'acct_export_btn', 'acct_export_hint', 'acct_none', 'acct_retry_btn',
  'push_title', 'push_preview', 'push_enable', 'push_disable', 'push_enabled', 'push_disabled', 'push_ios', 'push_unsupported',
  'push_insecure', 'push_not_configured', 'push_permission_denied', 'push_alarm', 'push_states', 'push_signin',
  'push_feed_after', 'push_sleep_after', 'push_schedule', 'push_scheduled', 'push_hours', 'push_off', 'push_error',
  'ver_title', 'ver_released', 'ver_whats_new', 'ver_close', 'ver_free',
] as const;
type Key = (typeof KEYS)[number];

const DICT: Record<Locale, Record<Key, string>> = {
  'pt-PT': {
    acct_title: 'Conta e dados pessoais',
    acct_intro: 'Eliminar a conta é definitivo. Antes de continuar, vê exatamente o que acontece:',
    acct_scope_loading: 'A verificar as tuas famílias…',
    acct_scope_deleted: 'Famílias só tuas que serão eliminadas (com bebés e registos):',
    acct_scope_left: 'Famílias partilhadas de que sais (os registos ficam para os outros cuidadores):',
    acct_scope_blocked: 'Bloqueado: és o único proprietário destas famílias com outros membros. Transfere a propriedade ou elimina a família primeiro:',
    acct_scope_always: 'Sempre eliminado: conta de login, perfil, preferências de privacidade e notificações, subscrições push, sessões e cache local deste dispositivo.',
    acct_scope_never: 'Nunca eliminado: registos dos outros cuidadores em famílias partilhadas e cópias de segurança que tenhas exportado.',
    acct_type_confirm: 'Escreve DELETE MY ACCOUNT para confirmar',
    acct_password: 'Palavra-passe atual',
    acct_password_hint: 'Obrigatória se não iniciaste sessão nos últimos 15 minutos.',
    acct_delete_btn: 'Eliminar conta definitivamente',
    acct_deleting: 'A eliminar…',
    acct_done: 'Conta eliminada. Os dados desta conta foram removidos deste dispositivo.',
    acct_reauth: 'Por segurança, introduz a tua palavra-passe atual (ou inicia sessão de novo) e tenta outra vez.',
    acct_rate: 'Demasiadas tentativas. Tenta novamente daqui a uma hora.',
    acct_retry: 'A eliminação não terminou. Podes tentar de novo em segurança — nada é feito duas vezes.',
    acct_blocked_msg: 'Transfere a propriedade ou elimina as famílias indicadas antes de eliminar a conta.',
    acct_unavailable: 'A eliminação completa da conta ainda não está ativa neste servidor. Usa "Remover o meu acesso cloud" ou contacta o suporte.',
    acct_export_title: 'Os teus dados',
    acct_export_btn: 'Exportar os meus dados (JSON)',
    acct_export_hint: 'Inclui os bebés e registos deste dispositivo/família e os dados da tua conta. Guarda o ficheiro num local seguro.',
    acct_none: 'Nenhuma',
    acct_retry_btn: 'Tentar novamente',
    push_title: 'Notificações neste dispositivo',
    push_preview: 'Pré-visualização: a entrega em telemóveis reais ainda está em validação.',
    push_enable: 'Ativar notificações',
    push_disable: 'Desativar neste dispositivo',
    push_enabled: 'Ativas neste dispositivo.',
    push_disabled: 'Desativadas neste dispositivo.',
    push_ios: 'No iPhone/iPad, instala primeiro o Nurture no ecrã principal (Partilhar → Adicionar ao ecrã principal) e abre-o a partir daí.',
    push_unsupported: 'Este navegador não suporta notificações push.',
    push_insecure: 'As notificações exigem uma ligação segura (https).',
    push_not_configured: 'As notificações push não estão configuradas nesta versão.',
    push_permission_denied: 'Permissão recusada. Podes ativá-la nas definições do navegador.',
    push_alarm: 'Os lembretes podem atrasar ou falhar. Mantém sempre um alarme independente para as tomas.',
    push_states: 'Estados: agendada → aceite pelo serviço push → confirmada quando tocas na notificação. "Aceite" não garante que o telemóvel a mostrou.',
    push_signin: 'Inicia sessão numa família para ativar notificações.',
    push_feed_after: 'Lembrar após a última toma (opcional)',
    push_sleep_after: 'Lembrar sono ativo após',
    push_schedule: 'Agendar lembretes',
    push_scheduled: 'Lembretes agendados',
    push_hours: 'h',
    push_off: 'desligado',
    push_error: 'Não foi possível concluir. Tenta novamente.',
    ver_title: 'Versão e novidades',
    ver_released: 'Publicada em',
    ver_whats_new: 'Novidades',
    ver_close: 'Fechar',
    ver_free: 'As funcionalidades essenciais são gratuitas: sem anúncios, sem pagamentos e sem IA externa.',
  },
  en: {
    acct_title: 'Account and personal data',
    acct_intro: 'Deleting your account is permanent. Before continuing, see exactly what happens:',
    acct_scope_loading: 'Checking your families…',
    acct_scope_deleted: 'Families only you use, which will be deleted (with babies and records):',
    acct_scope_left: 'Shared families you will leave (records stay for the other caregivers):',
    acct_scope_blocked: 'Blocked: you are the only owner of these families with other members. Transfer ownership or delete the family first:',
    acct_scope_always: 'Always deleted: login account, profile, privacy and notification preferences, push subscriptions, sessions and this device\'s local cache.',
    acct_scope_never: 'Never deleted: other caregivers\' records in shared families and backups you exported yourself.',
    acct_type_confirm: 'Type DELETE MY ACCOUNT to confirm',
    acct_password: 'Current password',
    acct_password_hint: 'Required if you have not signed in during the last 15 minutes.',
    acct_delete_btn: 'Permanently delete account',
    acct_deleting: 'Deleting…',
    acct_done: 'Account deleted. This account\'s data was removed from this device.',
    acct_reauth: 'For your security, enter your current password (or sign in again) and retry.',
    acct_rate: 'Too many attempts. Try again in an hour.',
    acct_retry: 'Deletion did not finish. You can safely retry — nothing is done twice.',
    acct_blocked_msg: 'Transfer ownership or delete the listed families before deleting your account.',
    acct_unavailable: 'Full account deletion is not active on this server yet. Use "Remove my cloud access" or contact support.',
    acct_export_title: 'Your data',
    acct_export_btn: 'Export my data (JSON)',
    acct_export_hint: 'Includes babies and records on this device/family and your account details. Store the file somewhere safe.',
    acct_none: 'None',
    acct_retry_btn: 'Retry',
    push_title: 'Notifications on this device',
    push_preview: 'Preview: delivery on real phones is still being validated.',
    push_enable: 'Enable notifications',
    push_disable: 'Disable on this device',
    push_enabled: 'Enabled on this device.',
    push_disabled: 'Disabled on this device.',
    push_ios: 'On iPhone/iPad, first add Nurture to the Home Screen (Share → Add to Home Screen) and open it from there.',
    push_unsupported: 'This browser does not support push notifications.',
    push_insecure: 'Notifications require a secure (https) connection.',
    push_not_configured: 'Push notifications are not configured in this build.',
    push_permission_denied: 'Permission denied. You can allow it in your browser settings.',
    push_alarm: 'Reminders can be delayed or missed. Always keep an independent alarm for feeds.',
    push_states: 'States: scheduled → accepted by the push service → acknowledged when you tap it. "Accepted" does not guarantee your phone displayed it.',
    push_signin: 'Sign in to a family to enable notifications.',
    push_feed_after: 'Remind after the last feed (optional)',
    push_sleep_after: 'Remind about an active sleep timer after',
    push_schedule: 'Schedule reminders',
    push_scheduled: 'Reminders scheduled',
    push_hours: 'h',
    push_off: 'off',
    push_error: 'Could not complete. Please try again.',
    ver_title: 'Version and what\'s new',
    ver_released: 'Released',
    ver_whats_new: 'What\'s new',
    ver_close: 'Close',
    ver_free: 'Essential features are free: no ads, no payments and no external AI.',
  },
  'es-ES': {
    acct_title: 'Cuenta y datos personales',
    acct_intro: 'Eliminar la cuenta es definitivo. Antes de continuar, mira exactamente qué ocurre:',
    acct_scope_loading: 'Comprobando tus familias…',
    acct_scope_deleted: 'Familias solo tuyas que se eliminarán (con bebés y registros):',
    acct_scope_left: 'Familias compartidas que abandonas (los registros se quedan para los demás cuidadores):',
    acct_scope_blocked: 'Bloqueado: eres el único propietario de estas familias con otros miembros. Transfiere la propiedad o elimina la familia primero:',
    acct_scope_always: 'Siempre se elimina: cuenta de acceso, perfil, preferencias de privacidad y notificaciones, suscripciones push, sesiones y la caché local de este dispositivo.',
    acct_scope_never: 'Nunca se elimina: los registros de otros cuidadores en familias compartidas y las copias de seguridad que hayas exportado.',
    acct_type_confirm: 'Escribe DELETE MY ACCOUNT para confirmar',
    acct_password: 'Contraseña actual',
    acct_password_hint: 'Obligatoria si no has iniciado sesión en los últimos 15 minutos.',
    acct_delete_btn: 'Eliminar la cuenta definitivamente',
    acct_deleting: 'Eliminando…',
    acct_done: 'Cuenta eliminada. Los datos de esta cuenta se han borrado de este dispositivo.',
    acct_reauth: 'Por seguridad, introduce tu contraseña actual (o inicia sesión de nuevo) y vuelve a intentarlo.',
    acct_rate: 'Demasiados intentos. Inténtalo de nuevo dentro de una hora.',
    acct_retry: 'La eliminación no terminó. Puedes reintentarlo con seguridad: nada se hace dos veces.',
    acct_blocked_msg: 'Transfiere la propiedad o elimina las familias indicadas antes de eliminar la cuenta.',
    acct_unavailable: 'La eliminación completa de la cuenta aún no está activa en este servidor. Usa "Quitar mi acceso a la nube" o contacta con soporte.',
    acct_export_title: 'Tus datos',
    acct_export_btn: 'Exportar mis datos (JSON)',
    acct_export_hint: 'Incluye los bebés y registros de este dispositivo/familia y los datos de tu cuenta. Guarda el archivo en un lugar seguro.',
    acct_none: 'Ninguna',
    acct_retry_btn: 'Reintentar',
    push_title: 'Notificaciones en este dispositivo',
    push_preview: 'Vista previa: la entrega en móviles reales aún se está validando.',
    push_enable: 'Activar notificaciones',
    push_disable: 'Desactivar en este dispositivo',
    push_enabled: 'Activadas en este dispositivo.',
    push_disabled: 'Desactivadas en este dispositivo.',
    push_ios: 'En iPhone/iPad, primero añade Nurture a la pantalla de inicio (Compartir → Añadir a pantalla de inicio) y ábrelo desde ahí.',
    push_unsupported: 'Este navegador no admite notificaciones push.',
    push_insecure: 'Las notificaciones requieren una conexión segura (https).',
    push_not_configured: 'Las notificaciones push no están configuradas en esta versión.',
    push_permission_denied: 'Permiso denegado. Puedes permitirlo en los ajustes del navegador.',
    push_alarm: 'Los recordatorios pueden retrasarse o fallar. Mantén siempre una alarma independiente para las tomas.',
    push_states: 'Estados: programada → aceptada por el servicio push → confirmada al tocarla. "Aceptada" no garantiza que el móvil la mostrara.',
    push_signin: 'Inicia sesión en una familia para activar las notificaciones.',
    push_feed_after: 'Recordar tras la última toma (opcional)',
    push_sleep_after: 'Recordar un sueño activo tras',
    push_schedule: 'Programar recordatorios',
    push_scheduled: 'Recordatorios programados',
    push_hours: 'h',
    push_off: 'desactivado',
    push_error: 'No se pudo completar. Inténtalo de nuevo.',
    ver_title: 'Versión y novedades',
    ver_released: 'Publicada el',
    ver_whats_new: 'Novedades',
    ver_close: 'Cerrar',
    ver_free: 'Las funciones esenciales son gratuitas: sin anuncios, sin pagos y sin IA externa.',
  },
};

export function v50t(locale: Locale, key: Key): string {
  return DICT[locale]?.[key] ?? DICT['pt-PT'][key];
}

type Cloud = any;

/* ---------------- What's New (once per version) + Version card ---------------- */
const SEEN_KEY = 'nurture-whats-new-seen';

export function WhatsNewDialog({ locale, forceOpen, onClose }: { locale: Locale; forceOpen?: boolean; onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (forceOpen) { setOpen(true); return; }
    try {
      if (localStorage.getItem(SEEN_KEY) !== Version.APP_VERSION) setOpen(true);
    } catch {}
  }, [forceOpen]);
  if (!open) return null;
  const close = () => {
    try { localStorage.setItem(SEEN_KEY, Version.APP_VERSION); } catch {}
    setOpen(false);
    onClose?.();
  };
  return (
    <div className="sheet-backdrop" role="presentation" onClick={close}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="whats-new-title" onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
        <h2 id="whats-new-title" className="card-title">{v50t(locale, 'ver_whats_new')} · v{Version.APP_VERSION}</h2>
        <ul className="whats-new-list">
          {(Version.WHATS_NEW || []).map((item: any) => (
            <li key={item.id}>{item[locale] || item['pt-PT']}</li>
          ))}
        </ul>
        <p className="muted">{v50t(locale, 'ver_free')}</p>
        <div className="row">
          <button type="button" className="btn primary" onClick={close} autoFocus>{v50t(locale, 'ver_close')}</button>
        </div>
      </div>
    </div>
  );
}

export function VersionCard({ locale }: { locale: Locale }) {
  const [show, setShow] = useState(false);
  return (
    <section className="card" aria-labelledby="version-card-title">
      <div className="card-head">
        <h2 id="version-card-title" className="card-title">{v50t(locale, 'ver_title')}</h2>
        <span className="pill">v{Version.APP_VERSION}</span>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        {v50t(locale, 'ver_released')} {Version.RELEASE_DATE} · {v50t(locale, 'ver_free')}
      </p>
      <button type="button" className="btn" onClick={() => setShow(true)}>{v50t(locale, 'ver_whats_new')}</button>
      {show && <WhatsNewDialog locale={locale} forceOpen onClose={() => setShow(false)} />}
    </section>
  );
}

/* ---------------- Web Push controls ---------------- */
interface PushProps {
  familyId: string | null;
  locale: Locale;
  cloud: Cloud;
  signedInFamily: boolean;
  records: CareRecordItem[];
  babies: BabyProfile[];
  sleepTimers: Record<string, string>;
  onToast: (msg: string) => void;
}

function envSupport() {
  const nav: any = typeof navigator !== 'undefined' ? navigator : {};
  return WebPush.detectPushSupport({
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    standalone: Boolean((typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) || nav.standalone),
    hasServiceWorker: 'serviceWorker' in nav,
    hasPushManager: typeof window !== 'undefined' && 'PushManager' in window,
    hasNotification: typeof window !== 'undefined' && 'Notification' in window,
    secureContext: typeof window !== 'undefined' && window.isSecureContext,
  });
}

export function PushControls({ locale, cloud, signedInFamily, familyId, records, babies, sleepTimers, onToast }: PushProps) {
  const vapid = (import.meta as any).env?.VITE_VAPID_PUBLIC_KEY || '';
  const support = useMemo(envSupport, []);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedHours, setFeedHours] = useState<string>(() => { try { return localStorage.getItem('nurture-push-feed-hours') || ''; } catch { return ''; } });
  const [sleepHours, setSleepHours] = useState<string>(() => { try { return localStorage.getItem('nurture-push-sleep-hours') || ''; } catch { return ''; } });
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!support.supported) return;
    navigator.serviceWorker.getRegistration().then((reg) => reg?.pushManager.getSubscription()).then((s) => setSubscribed(Boolean(s))).catch(() => {});
  }, [support.supported]);

  const deviceId = () => WebPush.getOrCreateDeviceId(localStorage);

  async function enable() {
    setBusy(true); setMsg('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setMsg(v50t(locale, 'push_permission_denied')); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: WebPush.urlBase64ToUint8Array(vapid) });
      await cloud.registerPushSubscription({ deviceId: deviceId(), platform: support.platform, subscription: sub });
      await cloud.saveNotificationPreferences?.({ deviceId: deviceId(), enabled: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      setSubscribed(true);
      onToast(v50t(locale, 'push_enabled'));
    } catch {
      setMsg(v50t(locale, 'push_error'));
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setMsg('');
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
      await cloud.removePushSubscription(deviceId()).catch(() => {});
      setSubscribed(false);
      onToast(v50t(locale, 'push_disabled'));
    } catch {
      setMsg(v50t(locale, 'push_error'));
    } finally { setBusy(false); }
  }

  async function schedule() {
    setBusy(true); setMsg('');
    let count = 0;
    try {
      const now = Date.now();
      const dev = deviceId();
      for (const r of records) {
        if (r.type !== 'appointment' || !r.at) continue;
        const at = new Date(r.at).getTime() - 3600e3;
        if (at > now && at < now + 30 * 86400e3) {
          await cloud.scheduleReminder({ deviceId: dev, familyId, kind: 'appointment_reminder', at: new Date(at).toISOString(), dedupeKey: `appt:${r.id}`, expiresAt: r.at });
          count++;
        }
      }
      const fh = Number(feedHours);
      if (fh > 0) {
        try { localStorage.setItem('nurture-push-feed-hours', feedHours); } catch {}
        for (const b of babies) {
          const last = records.filter((r) => r.babyId === b.id && r.type === 'feed' && r.at).sort((x, y) => String(y.at).localeCompare(String(x.at)))[0];
          if (!last) continue;
          const at = new Date(last.at).getTime() + fh * 3600e3;
          if (at > now) {
            await cloud.scheduleReminder({ deviceId: dev, familyId, kind: 'feed_reminder', at: new Date(at).toISOString(), dedupeKey: `feed:${last.id}:${fh}` });
            count++;
          }
        }
      }
      const sh = Number(sleepHours);
      if (sh > 0) {
        try { localStorage.setItem('nurture-push-sleep-hours', sleepHours); } catch {}
        for (const [babyId, startIso] of Object.entries(sleepTimers || {})) {
          const at = new Date(startIso).getTime() + sh * 3600e3;
          if (at > now) {
            await cloud.scheduleReminder({ deviceId: dev, familyId, kind: 'sleep_reminder', at: new Date(at).toISOString(), dedupeKey: `sleep:${babyId}:${startIso}` });
            count++;
          }
        }
      }
      onToast(`${v50t(locale, 'push_scheduled')}: ${count}`);
    } catch {
      setMsg(v50t(locale, 'push_error'));
    } finally { setBusy(false); }
  }

  let status: string | null = null;
  if (!vapid) status = v50t(locale, 'push_not_configured');
  else if (!support.supported) status = v50t(locale, support.reason === 'ios_requires_home_screen' ? 'push_ios' : support.reason === 'insecure_context' ? 'push_insecure' : 'push_unsupported');
  else if (!signedInFamily) status = v50t(locale, 'push_signin');

  return (
    <section className="card" aria-labelledby="push-card-title">
      <div className="card-head">
        <h2 id="push-card-title" className="card-title">{v50t(locale, 'push_title')}</h2>
        <span className="pill">{subscribed ? v50t(locale, 'push_enabled') : v50t(locale, 'push_off')}</span>
      </div>
      <p className="alarm-warning" role="note"><strong>⚠</strong> {v50t(locale, 'push_alarm')}</p>
      <p className="muted" style={{ marginTop: 0 }}>{v50t(locale, 'push_preview')} {v50t(locale, 'push_states')}</p>
      {status ? (
        <p className="muted">{status}</p>
      ) : (
        <>
          <div className="row" style={{ marginBottom: 8 }}>
            {subscribed ? (
              <button type="button" className="btn" disabled={busy} onClick={disable}>{v50t(locale, 'push_disable')}</button>
            ) : (
              <button type="button" className="btn primary" disabled={busy} onClick={enable}>{v50t(locale, 'push_enable')}</button>
            )}
          </div>
          {subscribed && (
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <label className="field" style={{ margin: 0 }}>
                <span>{v50t(locale, 'push_feed_after')}</span>
                <select value={feedHours} onChange={(e) => setFeedHours(e.target.value)}>
                  <option value="">{v50t(locale, 'push_off')}</option>
                  {[1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6].map((h) => <option key={h} value={String(h)}>{h} {v50t(locale, 'push_hours')}</option>)}
                </select>
              </label>
              <label className="field" style={{ margin: 0 }}>
                <span>{v50t(locale, 'push_sleep_after')}</span>
                <select value={sleepHours} onChange={(e) => setSleepHours(e.target.value)}>
                  <option value="">{v50t(locale, 'push_off')}</option>
                  {[1, 2, 3, 4].map((h) => <option key={h} value={String(h)}>{h} {v50t(locale, 'push_hours')}</option>)}
                </select>
              </label>
              <button type="button" className="btn" disabled={busy} onClick={schedule}>{v50t(locale, 'push_schedule')}</button>
            </div>
          )}
        </>
      )}
      {msg && <p className="muted" role="status">{msg}</p>}
    </section>
  );
}

/* ---------------- Account lifecycle: export + complete deletion ---------------- */
interface AccountProps {
  locale: Locale;
  cloud: Cloud;
  persistence: any;
  userId: string;
  userEmail: string;
  babies: BabyProfile[];
  records: CareRecordItem[];
  onDeleted: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

export function AccountLifecycle({ locale, cloud, persistence, userId, userEmail, babies, records, onDeleted, onToast }: AccountProps) {
  const [scope, setScope] = useState<any>(null);
  const [confirm, setConfirm] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [blocking, setBlocking] = useState<any[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const fams = await cloud.listMyFamilies();
        const detailed = [];
        for (const f of fams || []) {
          const members = await cloud.listMembers(f.family_id).catch(() => []);
          detailed.push({ familyId: f.family_id, name: f.families?.name || f.family_id, role: f.role, activeMembers: (members || []).filter((m: any) => m.status === 'active') });
        }
        if (!cancelled) setScope(AccountDeletion.describeDeletionScope(userId, detailed));
      } catch {
        if (!cancelled) setScope(AccountDeletion.describeDeletionScope(userId, []));
      }
    })();
    return () => { cancelled = true; };
  }, [cloud, userId]);

  function exportData() {
    const data = {
      format: 'nurture-personal-export/v1',
      exportedAt: new Date().toISOString(),
      appVersion: Version.APP_VERSION,
      account: { email: userEmail, userId },
      babies,
      records,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `nurture-my-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function deleteAccount() {
    setBusy(true); setError(''); setBlocking([]);
    const key = AccountDeletion.getOrCreateIdempotencyKey(localStorage);
    try {
      await cloud.deleteAccountCompletely({ confirmText: confirm.trim(), password, idempotencyKey: key });
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        const sub = await reg?.pushManager?.getSubscription();
        if (sub) await sub.unsubscribe();
      } catch {}
      await AccountDeletion.purgeLocalAccountData(persistence, userId, localStorage);
      onToast(v50t(locale, 'acct_done'));
      await onDeleted();
    } catch (err: any) {
      const code = err?.details?.code;
      if (err?.status === 404) setError(v50t(locale, 'acct_unavailable'));
      else if (code === 'REAUTH_REQUIRED') setError(v50t(locale, 'acct_reauth'));
      else if (code === 'RATE_LIMITED') setError(v50t(locale, 'acct_rate'));
      else if (code === 'SOLE_OWNER_WITH_MEMBERS') { setError(v50t(locale, 'acct_blocked_msg')); setBlocking(err.details.blockingFamilies || []); }
      else setError(v50t(locale, 'acct_retry'));
    } finally {
      setBusy(false);
      setPassword('');
    }
  }

  const names = (list: any[]) => (list && list.length ? list.map((f) => f.name || f.familyId).join(', ') : v50t(locale, 'acct_none'));
  const canSubmit = scope?.canDelete && confirm.trim() === AccountDeletion.REQUIRED_CONFIRMATION && !busy;

  return (
    <section className="card" aria-labelledby="acct-card-title">
      <h2 id="acct-card-title" className="card-title" style={{ marginBottom: 8 }}>{v50t(locale, 'acct_title')}</h2>

      <h3 className="subhead">{v50t(locale, 'acct_export_title')}</h3>
      <p className="muted" style={{ marginTop: 0 }}>{v50t(locale, 'acct_export_hint')}</p>
      <button type="button" className="btn" onClick={exportData}>{v50t(locale, 'acct_export_btn')}</button>

      <details className="danger-zone" style={{ marginTop: 14 }}>
        <summary>{v50t(locale, 'acct_delete_btn')}</summary>
        <p>{v50t(locale, 'acct_intro')}</p>
        {!scope ? (
          <p className="muted">{v50t(locale, 'acct_scope_loading')}</p>
        ) : (
          <ul className="scope-list">
            <li><strong>{v50t(locale, 'acct_scope_deleted')}</strong> {names(scope.deletedFamilies)}</li>
            <li><strong>{v50t(locale, 'acct_scope_left')}</strong> {names(scope.leftFamilies)}</li>
            {scope.blockingFamilies.length > 0 && (
              <li className="scope-blocked"><strong>{v50t(locale, 'acct_scope_blocked')}</strong> {names(scope.blockingFamilies)}</li>
            )}
            <li>{v50t(locale, 'acct_scope_always')}</li>
            <li>{v50t(locale, 'acct_scope_never')}</li>
          </ul>
        )}
        <label className="field">
          <span>{v50t(locale, 'acct_type_confirm')}</span>
          <input type="text" autoComplete="off" spellCheck={false} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        <label className="field">
          <span>{v50t(locale, 'acct_password')}</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="acct-pw-hint" />
          <small id="acct-pw-hint" className="muted">{v50t(locale, 'acct_password_hint')}</small>
        </label>
        <button type="button" className="btn danger" disabled={!canSubmit} onClick={deleteAccount}>
          {busy ? v50t(locale, 'acct_deleting') : v50t(locale, 'acct_delete_btn')}
        </button>
        {error && <p className="error-text" role="alert">{error} {blocking.length > 0 && `(${blocking.length})`}</p>}
      </details>
    </section>
  );
}
