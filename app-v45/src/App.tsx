import WebPush from '@v44/notifications/webPush.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Version from '@v44/version.js';
import Persistence from '@v44/persistence/localAdapter.js';
import IncrementalSync from '@v44/sync/incrementalSync.js';
import SupabaseCloud from '@v44/cloud/supabaseAdapter.js';
import LegacyMigration from '@v44/migration/legacyMigration.js';
import ImportAuth from '@v44/migration/importAuthorization.js';
import Platform from '@v44/platform/adapters.js';
import type { BabyProfile, CareRecordItem, ConflictItem, FamilySummary, FeedMethod, NavTab, ThemeMode } from './types';
import { detectLocale, saveLocale, translate, type Locale } from './lib/i18n';
import { AccountLifecycle, PushControls, VersionCard, WhatsNewDialog } from './components/V50Commercial';
import { NutritionDashboard } from './components/NutritionDashboard';
const FamilyHub = React.lazy(() => import('./components/FamilyHub').then((m) => ({ default: m.FamilyHub })));
const CompanionHub = React.lazy(() => import('./components/CompanionHub').then((m) => ({ default: m.CompanionHub })));
import { ExpectingOnboardingCard } from './components/ExpectingOnboardingCard';
import RecordMapping from '@v44/sync/recordMapping.js';
import FamilyEngine from '@v44/family/familyEngine.js';
// The two large hubs load on first use; the service worker precaches their chunks for offline use.
const GrowthDevelopmentHub = React.lazy(() => import('./components/GrowthDevelopmentHub').then((m) => ({ default: m.GrowthDevelopmentHub })));
import MilestonesRegistry from '@v44/intelligence/milestonesRegistry.js';
import {
  buildDailySeries,
  buildSyntheticDemoSeed,
  computeWhoWeightPercentile,
  describeRecord,
  formatBabyAge,
  formatDuration,
  formatElapsed,
  formatShortDate,
  formatTime,
  friendlySyncLabel,
  setHelpersLocale,
  localDateKey,
  makeUuid,
  toLocalDateTimeInput,
} from './lib/nurtureHelpers';
import {
  IconAnalytics,
  IconDiaper,
  IconEdit,
  IconFamily,
  IconFeed,
  IconGrowth,
  IconHealth,
  IconHistory,
  IconMoon,
  IconMore,
  IconPlus,
  IconSleep,
  IconSun,
  IconToday,
  IconTrash,
} from './components/Icons';
import { QuickLogSheet } from './components/QuickLogSheet';
import { ParityTools } from './components/ParityTools';

// Release gate (V5.4.1). Off unless the build sets VITE_SHARED_COORDINATION=1, because a client older than 5.4 that
// edits a shared note or task and deletes its [nurture:…] prefix turns it into a plain note.
const SHARED_COORDINATION_ENABLED = import.meta.env.VITE_SHARED_COORDINATION === '1';

const mapEngineRecords = (engine: any): { babies: BabyProfile[]; records: CareRecordItem[] } => RecordMapping.mapEngineRecords(engine);

function HubLoading({ label }: { label: string }) {
  return <section className="card" role="status" aria-live="polite"><p className="muted" style={{ margin: 0 }}>{label}</p></section>;
}

function recordIcon(type: CareRecordItem['type']) {
  if (type === 'feed') return <IconFeed size={18} />;
  if (type === 'diaper') return <IconDiaper size={18} />;
  if (type === 'sleep') return <IconSleep size={18} />;
  if (type === 'growth') return <IconGrowth size={18} />;
  return <IconHealth size={18} />;
}

export function App() {
  const SYNTHETIC_PREVIEW_LOCKED =
    import.meta.env.VITE_SYNTHETIC_PREVIEW === '1' || import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const initialDemo =
    SYNTHETIC_PREVIEW_LOCKED ||
    (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1');

  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return (localStorage.getItem('nurture-theme') as ThemeMode) || 'light';
    } catch {
      return 'light';
    }
  });
  const [locale, setLocale] = useState<Locale>(() => detectLocale());
  setHelpersLocale(locale); // idempotent: keeps shared display helpers in the UI language
  const t = useCallback((key: string) => translate(locale, key), [locale]);
  const [nav, setNav] = useState<NavTab>('today');
  const [demoMode, setDemoMode] = useState<boolean>(initialDemo);

  // Domain view state derived strictly from active syncEngine (prevents tombstone resurrection)
  const [babies, setBabies] = useState<BabyProfile[]>([]);
  const [records, setRecords] = useState<CareRecordItem[]>([]);
  const [activeBabyId, setActiveBabyId] = useState<string>('');
  const [sleepTimers, setSleepTimers] = useState<Record<string, string>>({});

  // Quick Log / Edit sheet
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetKind, setSheetKind] = useState<'feed' | 'diaper' | 'sleep' | 'growth' | 'appointment' | 'observation'>('feed');
  const [editingRecord, setEditingRecord] = useState<CareRecordItem | null>(null);

  // Onboarding / Add baby form
  const [showAddBaby, setShowAddBaby] = useState(false);
  const [newBabyName, setNewBabyName] = useState('');
  const [newBabyBirth, setNewBabyBirth] = useState(toLocalDateTimeInput());
  const [newBabySex, setNewBabySex] = useState<'X' | 'F' | 'M'>('X');
  const [newBabyGest, setNewBabyGest] = useState('');

  // History filters
  const [historyFilter, setHistoryFilter] = useState<string>('all');
  const [historyDate, setHistoryDate] = useState<string>('');

  // Account & Family sharing state
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState('');
  const [families, setFamilies] = useState<FamilySummary[]>([]);
  const [selectedFamilyId, setSelectedFamilyId] = useState<string | null>(null);
  // true only after the server listed this account's memberships in this session
  const [membershipConfirmed, setMembershipConfirmed] = useState(false);
  const [needsRecoveryPassword, setNeedsRecoveryPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteCodeOut, setInviteCodeOut] = useState('');
  const [acceptCode, setAcceptCode] = useState(() => {
    try {
      // Prefer hash fragment (#invite=...) so invite tokens never leak in URLs/server logs/Referers
      const hash = typeof window !== 'undefined' ? window.location.hash : '';
      const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
      const fromHash = hashParams.get('invite');
      if (fromHash) {
        localStorage.setItem('nurture-pending-invite', fromHash.trim());
        return fromHash.trim();
      }
      return localStorage.getItem('nurture-pending-invite') || '';
    } catch {
      return '';
    }
  });
  const [newFamilyName, setNewFamilyName] = useState('');
  const [familyMembers, setFamilyMembers] = useState<any[]>([]);
  const [deleteFamilyConfirm, setDeleteFamilyConfirm] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);
  const [cloudMessage, setCloudMessage] = useState('');
  const [authorizeTransfer, setAuthorizeTransfer] = useState(false);
  const [localOnlyCount, setLocalOnlyCount] = useState(0);

  // Sync & hydration guards
  const [hydratedNamespace, setHydratedNamespace] = useState<string | null>(null);
  const [syncSnap, setSyncSnap] = useState({ status: 'local-only', pendingOutboxCount: 0, conflictCount: 0 });
  const [conflicts, setConflicts] = useState<ConflictItem[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [demoCaregiver, setDemoCaregiver] = useState(() => (locale === 'pt-PT' ? 'Pai (Demo)' : locale === 'es-ES' ? 'Padre (Demo)' : 'Father (Demo)'));
  useEffect(() => {
    setDemoCaregiver((prev) => {
      if (/^(Pai|Father|Padre) \(Demo\)$/.test(prev)) return locale === 'pt-PT' ? 'Pai (Demo)' : locale === 'es-ES' ? 'Padre (Demo)' : 'Father (Demo)';
      if (/^(Mãe|Mother|Madre) \(Demo\)$/.test(prev)) return locale === 'pt-PT' ? 'Mãe (Demo)' : locale === 'es-ES' ? 'Madre (Demo)' : 'Mother (Demo)';
      if (/^(Avó|Grandmother|Abuela) \(Demo\)$/.test(prev)) return locale === 'pt-PT' ? 'Avó (Demo)' : locale === 'es-ES' ? 'Abuela (Demo)' : 'Grandmother (Demo)';
      return prev;
    });
  }, [locale]);
  const [toast, setToast] = useState<{ text: string; undoRecord?: CareRecordItem; undoScopeGen?: number; undoNamespace?: string } | null>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [swWaiting, setSwWaiting] = useState<ServiceWorker | null>(null);

  const scopeGenRef = useRef(0);
  const autoSyncRef = useRef<{ syncOnce: () => Promise<any>; stop: () => Promise<unknown> } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const persistence = useMemo(() => {
    if (demoMode) return Persistence.createMemoryAdapter();
    try {
      return Persistence.createUnifiedIndexedDBAdapter(Version.CANONICAL_IDB_NAME, Version.LEGACY_IDB_NAMES);
    } catch {
      return Persistence.createMemoryAdapter();
    }
  }, [demoMode]);

  const cloud = useMemo(() => {
    const blocked = SYNTHETIC_PREVIEW_LOCKED || demoMode;
    return SupabaseCloud.createSupabaseCloudAdapter({
      url: blocked ? '' : import.meta.env.VITE_SUPABASE_URL || '',
      anonKey: blocked ? '' : import.meta.env.VITE_SUPABASE_ANON_KEY || '',
      syntheticOnly: blocked,
      persistence,
    });
  }, [persistence, SYNTHETIC_PREVIEW_LOCKED, demoMode]);

  // Strict namespace isolation: demo vs local vs account+family
  const activeNamespace = demoMode
    ? 'demo'
    : userId && selectedFamilyId
      ? `acct:${userId}:fam:${selectedFamilyId}`
      : 'local';

  const syncEngine = useMemo(
    () =>
      IncrementalSync.createIncrementalSyncEngine({
        persistence,
        namespace: activeNamespace,
        simulated: demoMode,
        initialStatus: demoMode ? 'synced-simulated' : userId && selectedFamilyId ? 'syncing' : 'local-only',
      }),
    [persistence, activeNamespace, demoMode, userId, selectedFamilyId]
  );

  const showToast = useCallback((text: string, undoRecord?: CareRecordItem) => {
    setToast({
      text,
      undoRecord,
      undoScopeGen: undoRecord ? scopeGenRef.current : undefined,
      undoNamespace: undoRecord ? activeNamespace : undefined,
    });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), undoRecord ? 5500 : 3200);
  }, [activeNamespace]);

  // V5.0: acknowledge a tapped push notification (distinct from delivery), then scrub the id from the URL
  useEffect(() => {
    if (typeof window === 'undefined' || !userId || !cloud.isConfigured()) return;
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ack = (id: unknown) => {
      if (typeof id === 'string' && uuidRe.test(id)) cloud.acknowledgeNotification(id).catch(() => {});
    };
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('ack');
    if (fromUrl) {
      params.delete('ack');
      const qs = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
      ack(fromUrl);
    }
    const onMsg = (e: MessageEvent) => {
      if (e.data && e.data.type === 'NURTURE_PUSH_ACK') ack(e.data.deliveryId);
    };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, [userId, cloud]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  // Members (ids, roles, status only) belong to one family: drop them on every switch, reload for the Family hub
  useEffect(() => {
    setFamilyMembers([]);
    if (nav !== 'family' || demoMode || !userId || !selectedFamilyId || !cloud.isConfigured()) return undefined;
    let cancelled = false;
    cloud.listMembers(selectedFamilyId)
      .then((m: any) => { if (!cancelled && Array.isArray(m)) setFamilyMembers(m); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [nav === 'family', cloud, userId, selectedFamilyId, demoMode]);

  // Prevent stale dialogs or Undo actions from crossing baby/account/family boundaries
  useEffect(() => {
    setSheetOpen(false);
    setEditingRecord(null);
    setToast(null);
  }, [activeNamespace, activeBabyId]);

  // PWA install prompt & safe service worker registration (disabled in demo/native)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);

    const platform = Platform.detectPlatform();
    const isSecure = window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (!demoMode && isSecure && (platform === 'web' || platform === 'pwa') && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          if (reg.waiting) setSwWaiting(reg.waiting);
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                setSwWaiting(installing);
              }
            });
          });
        })
        .catch(() => {});
    }
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, [demoMode]);

  const syncUiFromEngine = useCallback(() => {
    const mapped = mapEngineRecords(syncEngine);
    setBabies(mapped.babies);
    setRecords(mapped.records);
    setActiveBabyId((prev) => (mapped.babies.some((b) => b.id === prev) ? prev : mapped.babies[0]?.id || ''));
    setSyncSnap(syncEngine.getSnapshot());
    setConflicts(syncEngine.getConflicts());
  }, [syncEngine]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('nurture-theme', theme); } catch {}
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('lang', locale);
    saveLocale(locale);
  }, [locale]);

  // Scrub #invite= token from URL hash immediately so it never stays in browser history or leaks
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash || '';
    if (hash.includes('invite=')) {
      const token = new URLSearchParams(hash.replace(/^#/, '')).get('invite');
      if (token) {
        setAcceptCode(token.trim());
        setNav('more');
      }
      if (window.history?.replaceState) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, []);

  // 1. Restore session, handle auth redirects, and restore explicitly selected family
  useEffect(() => {
    if (demoMode) return;
    let cancelled = false;
    (async () => {
      const localMeta = await persistence.readMeta('sync_engine_v45:local');
      if (!cancelled && localMeta?.records) {
        const activeLocal = localMeta.records.filter(([, v]: any) => v && !v.deletedAt).length;
        setLocalOnlyCount(activeLocal);
      }

      const redirect = await cloud.consumeAuthRedirectFromUrl();
      if (redirect && !cancelled) {
        if (typeof window !== 'undefined' && window.history?.replaceState) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        if (redirect.type === 'recovery') {
          setNeedsRecoveryPassword(true);
          setNav('more');
          setCloudMessage(t('auth_recover'));
        } else {
          setCloudMessage(t('auth_confirmed'));
        }
      }

      const restored = (redirect && redirect.session) || (await cloud.restoreSession());
      if (!restored || cancelled) return;
      const uid = cloud.getUserId(restored);
      setUserId(uid);
      setUserEmail(restored.user?.email || '');

      if (cloud.isConfigured()) {
        try {
          // If a pending invite code survived email confirmation, auto-accept it once authenticated!
          let pendingInv = '';
          try { pendingInv = localStorage.getItem('nurture-pending-invite') || ''; } catch {}
          if (pendingInv) {
            try {
              const joined = await cloud.acceptInvitation(pendingInv);
              try { localStorage.removeItem('nurture-pending-invite'); } catch {}
              if (!cancelled) {
                setAcceptCode('');
                setSelectedFamilyId(joined.family_id);
                await cloud.setSelectedFamily(joined.family_id, uid);
                setCloudMessage(t('invite_auto'));
              }
            } catch {
              // Keep code visible in #m-acc so user can retry or inspect error
            }
          }

          const list = await cloud.listMyFamilies();
          if (cancelled) return;
          setFamilies(list);
          setMembershipConfirmed(true);
          persistence.writeMeta(`memberships:${uid}`, list).catch(() => {});
          const savedFam = await cloud.getSelectedFamily(uid);
          if (savedFam && list.some((f: FamilySummary) => f.family_id === savedFam)) {
            setSelectedFamilyId(savedFam);
          } else if (list.length === 1) {
            setSelectedFamilyId(list[0].family_id);
            await cloud.setSelectedFamily(list[0].family_id, uid);
          } else if (list.length === 0) {
            // Never auto-create an empty family; route user to explicit Create vs Join choice
            setNav('more');
          }
        } catch {
          // Offline or server unreachable: use the memberships remembered from the last confirmation, marked as such.
          const cached = await persistence.readMeta(`memberships:${uid}`).catch(() => null);
          const savedFam = await cloud.getSelectedFamily(uid);
          if (cancelled) return;
          setFamilies(Array.isArray(cached) ? cached : []);
          setMembershipConfirmed(false);
          if (savedFam && Array.isArray(cached) && cached.some((f: FamilySummary) => f.family_id === savedFam)) setSelectedFamilyId(savedFam);
        }
      }
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [cloud, persistence, demoMode]);

  // 2. Hydrate isolated syncEngine FIRST (preventing stale cross-scope callbacks via scopeGenRef)
  useEffect(() => {
    const gen = ++scopeGenRef.current;
    setHydratedNamespace(null);
    setLastSyncedAt(null);

    const unsub = syncEngine.subscribe(() => {
      if (scopeGenRef.current === gen) syncUiFromEngine();
    });

    (async () => {
      await syncEngine.hydrate();
      if (scopeGenRef.current !== gen) return;

      // Seed synthetic multi-baby demo once in a single fast batch if demo namespace is empty
      if (demoMode && syncEngine.getActiveRecords('babies').length === 0) {
        const seed = buildSyntheticDemoSeed();
        let seq = 0;
        const events = [
          ...seed.babies.map((b) => ({
            seq: ++seq,
            collection: 'babies',
            record_id: b.id,
            record_revision: 1,
            payload: { name: b.name, birth_raw: b.birth, sex: b.sex, gestation: b.gestation, feeding_mode: b.feeding, milk_label: b.milk || '', clinical_plan: b.clinical || '' },
          })),
          ...seed.records.map((r) => ({
            seq: ++seq,
            collection: r.collection,
            record_id: r.id,
            record_revision: 1,
            payload: RecordMapping.buildRecordPayload(r, r.caregiver),
          })),
        ];
        syncEngine.applyRemoteEvents(events, seq);
        await syncEngine.persist();
        syncEngine.setStatus('synced-simulated');
      }

      if (scopeGenRef.current !== gen) return;
      const savedTimers = await persistence.readMeta(`sleep_timers:${activeNamespace}`);
      if (scopeGenRef.current === gen && savedTimers && typeof savedTimers === 'object') {
        setSleepTimers(savedTimers);
      } else if (scopeGenRef.current === gen) {
        setSleepTimers({});
      }

      const savedSync = await persistence.readMeta(`last_sync:${activeNamespace}`);
      if (scopeGenRef.current !== gen) return;
      setLastSyncedAt(savedSync?.at || null);

      syncUiFromEngine();
      setHydratedNamespace(activeNamespace);
    })().catch(() => {});

    return () => {
      unsub();
    };
  }, [syncEngine, activeNamespace, demoMode, persistence, syncUiFromEngine]);

  // 3. Start auto-sync ONLY AFTER hydration for activeNamespace completes
  useEffect(() => {
    if (demoMode || !cloud.isConfigured() || !userId || !selectedFamilyId) return undefined;
    if (hydratedNamespace !== activeNamespace) return undefined;

    const gen = scopeGenRef.current;
    const handle = cloud.attachAutoSync(syncEngine, selectedFamilyId, {
      intervalMs: 30000,
      syncImmediately: true,
      onSync: (out: any) => {
        if (scopeGenRef.current === gen) {
          setSessionExpired(false);
          // Only a sync that sent everything and pulled to the end counts as current.
          const complete = out?.pushRes && !out.pushRes.skippedBusy && out.pushRes.remaining === 0 && !out.pushRes.conflicts;
          if (complete) {
            const at = new Date().toISOString();
            setLastSyncedAt(at);
            persistence.writeMeta(`last_sync:${activeNamespace}`, { at }).catch(() => {});
          }
          syncUiFromEngine();
        }
      },
      onError: async (err: any) => {
        if (scopeGenRef.current !== gen) return;
        if (err && err.status === 401) {
          setSessionExpired(true);
        } else if (err && err.status === 403) {
          // Revoked membership or denied beta access: purge cached cloud records for this family immediately!
          handle.stop();
          await syncEngine.purgeNamespaceCache().catch(() => {});
          await persistence.writeMeta(`last_sync:${activeNamespace}`, null).catch(() => {});
          const revoked = selectedFamilyId;
          setFamilies((prev) => {
            const next = prev.filter((f) => f.family_id !== revoked);
            if (userId) persistence.writeMeta(`memberships:${userId}`, next).catch(() => {});
            return next;
          });
          setSelectedFamilyId(null);
          if (userId) await cloud.setSelectedFamily(null, userId).catch(() => {});
          setCloudMessage(t('family_revoked'));
        }
        setSyncSnap(syncEngine.getSnapshot());
      },
    });
    autoSyncRef.current = handle;
    return () => {
      handle.stop();
      if (autoSyncRef.current === handle) autoSyncRef.current = null;
    };
  }, [cloud, syncEngine, userId, selectedFamilyId, demoMode, hydratedNamespace, activeNamespace, syncUiFromEngine]);

  // Every Family Intelligence call is bound to this exact account + family; anything else is denied by the engine
  const familyScope = useMemo(() => ({
    namespace: activeNamespace,
    mode: demoMode ? 'demo' : userId && selectedFamilyId ? 'account' : 'local',
    familyId: demoMode ? null : selectedFamilyId,
    userId: demoMode ? null : userId,
    role: demoMode ? 'caregiver' : families.find((f) => f.family_id === selectedFamilyId)?.role || null,
    status: membershipConfirmed ? 'active' : 'cached',
  }), [activeNamespace, demoMode, userId, selectedFamilyId, families, membershipConfirmed]);

  const activeBaby = useMemo(() => babies.find((b) => b.id === activeBabyId) || babies[0] || null, [babies, activeBabyId]);
  const localizeDemoVal = useCallback((v?: string | null) => {
    if (!demoMode || !v) return v ?? undefined;
    const dict: Array<[RegExp, string, string, string]> = [
      [/^(Mãe|Mother|Madre) \(Demo\)$/, 'Mãe (Demo)', 'Mother (Demo)', 'Madre (Demo)'],
      [/^(Pai|Father|Padre) \(Demo\)$/, 'Pai (Demo)', 'Father (Demo)', 'Padre (Demo)'],
      [/^(Avó|Grandmother|Abuela) \(Demo\)$/, 'Avó (Demo)', 'Grandmother (Demo)', 'Abuela (Demo)'],
      [/^(Consulta de rotina|Routine checkup|Revisión de rutina) \(Demo\)$/, 'Consulta de rotina (Demo)', 'Routine checkup (Demo)', 'Revisión de rutina (Demo)'],
      [/^(O casaco está na cadeira\.|Jacket is on the chair\.|La chaqueta está en la silla\.)$/, 'O casaco está na cadeira.', 'Jacket is on the chair.', 'La chaqueta está en la silla.'],
      [/^(Comprar fraldas|Buy diapers|Comprar pañales)$/, 'Comprar fraldas', 'Buy diapers', 'Comprar pañales'],
    ];
    for (const [re, pt, en, es] of dict) {
      if (re.test(v)) return locale === 'pt-PT' ? pt : locale === 'es-ES' ? es : en;
    }
    return v;
  }, [demoMode, locale]);

  const babyRecords = useMemo(() => {
    const scoped = activeBaby ? records.filter((r) => r.babyId === activeBaby.id) : [];
    if (!demoMode) return scoped;
    return scoped.map((r) => ({
      ...r,
      caregiver: localizeDemoVal(r.caregiver),
      createdBy: localizeDemoVal(r.createdBy),
      title: localizeDemoVal(r.title),
      note: localizeDemoVal(r.note),
    }));
  }, [records, activeBaby, demoMode, localizeDemoVal]);

  const todayKey = localDateKey(new Date());
  const todayRecords = useMemo(() => babyRecords.filter((r) => localDateKey(r.at) === todayKey), [babyRecords, todayKey]);
  const lastFeed = useMemo(() => babyRecords.find((r) => r.type === 'feed') || null, [babyRecords]);
  const latestGrowth = useMemo(() => babyRecords.find((r) => r.type === 'growth') || null, [babyRecords]);
  const whoPercentile = useMemo(() => computeWhoWeightPercentile(activeBaby, latestGrowth), [activeBaby, latestGrowth]);

  const todayStats = useMemo(() => {
    const feeds = todayRecords.filter((r) => r.type === 'feed');
    const ml = feeds.reduce((s, r) => s + (typeof r.ml === 'number' ? r.ml : 0), 0);
    const hasMl = feeds.some((r) => typeof r.ml === 'number' && r.ml > 0);
    const diapers = todayRecords.filter((r) => r.type === 'diaper' || (r.type === 'feed' && r.diaper && r.diaper !== 'unknown')).length;
    const nowMs = Date.now();
    const normForAgg = babyRecords.map((r) => ({ ...r, ms: Date.parse(r.at) })).filter((r) => Number.isFinite(r.ms));
    const agg24 = FamilyEngine.aggregate(normForAgg, nowMs - 24 * 3600000, nowMs, { nowMs });
    const sleepMin = agg24?.sleep?.totalMin || 0;
    return { feedCount: feeds.length, ml, hasMl, diapers, sleepMin };
  }, [todayRecords, babyRecords]);

  const dailySeries = useMemo(() => buildDailySeries(babyRecords, 7), [babyRecords]);

  const filteredHistory = useMemo(() => {
    return babyRecords.filter((r) => {
      if (historyFilter !== 'all' && r.type !== historyFilter) return false;
      if (historyDate && localDateKey(r.at) !== historyDate) return false;
      return true;
    });
  }, [babyRecords, historyFilter, historyDate]);

  async function handleCreateBaby(e: React.FormEvent) {
    e.preventDefault();
    const clean = newBabyName.trim();
    if (!clean) return;
    if (!FamilyEngine.resolveAccess(familyScope).canWrite) {
      showToast(t('fh_read_only'));
      return;
    }
    const id = makeUuid();
    try {
      await syncEngine.mutateAndEnqueue({
        collection: 'babies',
        recordId: id,
        action: 'upsert',
        payload: {
          name: clean,
          birth_raw: newBabyBirth,
          sex: newBabySex,
          gestation: newBabyGest,
          feeding_mode: 'mixed',
        },
        idempotencyKey: `baby-create-${activeNamespace}-${id}`,
      });
      setActiveBabyId(id);
      setNewBabyName('');
      setNewBabyGest('');
      setShowAddBaby(false);
      showToast(t('ui_profile_created').replace('{name}', clean));
      if (autoSyncRef.current) autoSyncRef.current.syncOnce().catch(() => {});
    } catch {
      showToast(t('ui_profile_failed'));
    }
  }

  async function handleSaveRecord(
    rec: Omit<CareRecordItem, 'id' | 'revision'>,
    existingId?: string,
    opts?: { clearSleepTimer?: boolean }
  ) {
    const startGen = scopeGenRef.current;
    if (!FamilyEngine.resolveAccess(familyScope).canWrite) throw new Error(t('fh_read_only'));
    const id = existingId || makeUuid();
    const caregiverName = userEmail ? userEmail.split('@')[0] : demoMode ? demoCaregiver : (locale === 'en' ? 'This device' : 'Este dispositivo');
    const payload = RecordMapping.buildRecordPayload(rec, caregiverName);
    if (scopeGenRef.current !== startGen) {
      throw new Error('O contexto da família mudou; guarda novamente no perfil ativo.');
    }
    await syncEngine.mutateAndEnqueue({
      collection: rec.collection,
      recordId: id,
      action: 'upsert',
      payload,
      idempotencyKey: `rec-${activeNamespace}-${id}-${Date.now()}`,
    });
    // Clear sleep timer ONLY AFTER the sleep record has been durably persisted!
    if (opts?.clearSleepTimer && sleepTimers[rec.babyId]) {
      const next = { ...sleepTimers };
      delete next[rec.babyId];
      setSleepTimers(next);
      await persistence.writeMeta(`sleep_timers:${activeNamespace}`, next).catch(() => {});
    }
    showToast(existingId ? t('ui_rec_updated') : t('ui_rec_saved'));
    if (autoSyncRef.current) autoSyncRef.current.syncOnce().catch(() => {});
  }

  async function handleDeleteRecord(item: CareRecordItem) {
    if (!FamilyEngine.resolveAccess(familyScope).canWrite) {
      showToast(t('fh_read_only'));
      return;
    }
    const startGen = scopeGenRef.current;
    try {
      if (scopeGenRef.current !== startGen) return;
      await syncEngine.mutateAndEnqueue({
        collection: item.collection,
        recordId: item.id,
        action: 'delete',
        deletedAt: new Date().toISOString(),
        idempotencyKey: `del-${activeNamespace}-${item.id}-${Date.now()}`,
      });
      showToast(t('ui_rec_removed'), item);
      if (autoSyncRef.current) autoSyncRef.current.syncOnce().catch(() => {});
    } catch {
      showToast(t('ui_rec_remove_failed'));
    }
  }

  async function handleUndoDelete(item: CareRecordItem, expectedGen?: number, expectedNs?: string) {
    setToast(null);
    if (
      (expectedGen !== undefined && scopeGenRef.current !== expectedGen) ||
      (expectedNs !== undefined && activeNamespace !== expectedNs)
    ) {
      showToast(t('ui_rec_restore_cancelled'));
      return;
    }
    await handleSaveRecord(item, item.id);
    showToast(t('ui_rec_restored'));
  }

  function startSleepTimer() {
    if (!activeBaby) return;
    const next = { ...sleepTimers, [activeBaby.id]: new Date().toISOString() };
    setSleepTimers(next);
    persistence.writeMeta(`sleep_timers:${activeNamespace}`, next).catch(() => {});
    showToast(t('ui_sleep_started'));
  }

  async function handleImportAuthorizedLegacyPlan(preview: any): Promise<any> {
    const familyId = !demoMode && userId ? selectedFamilyId : null;
    const liveAccountId = userId || 'local-device';
    const liveFamilyId = familyId || 'local-family';
    const liveBabyId = activeBaby?.id || null;
    const authCheck = await ImportAuth.verifyImportAuthorization(preview?.authorizationBinding, {
      sources: preview?.rawSources,
      sourceHash: preview?.sourceHash,
      accountId: liveAccountId,
      familyId: liveFamilyId,
      babyId: liveBabyId,
      babyMapping: preview?.explicitBabyMapping,
    });
    if (!authCheck.ok) {
      throw new Error(`Import authorization refused at persistence: ${authCheck.reason}`);
    }
    const scope = scopeGenRef.current;
    const checkpointKey = `migration_checkpoint:${activeNamespace}`;
    const savedState = (await persistence.readMeta(checkpointKey)) || { completedKeys: [], idMap: {} };
    const idMap: Record<string, string> = { ...(savedState.idMap || {}) };
    const toDstCol = (col: string) =>
      col === 'babies'
        ? 'babies'
        : col === 'measures'
          ? 'growth_measurements'
          : col === 'appointments'
            ? 'appointments'
            : col === 'observations'
              ? 'observations'
              : 'care_records';
    const mapKeyFor = (col: string, legacyId: string) =>
      col === 'babies' ? legacyId : `${toDstCol(col)}:${legacyId}`;
    const findPersistedRecord = (dstCol: string, legacyId: string, mappedUuid?: string) => {
      const active = syncEngine.getActiveRecords(dstCol);
      return active.find(
        (r: any) =>
          (mappedUuid && r.recordId === mappedUuid) ||
          (r.payload && r.payload.legacy_id === legacyId)
      );
    };
    const mapUuid = (col: string, legacyId: string) => {
      const k = mapKeyFor(col, legacyId);
      if (col === 'babies' && babies.some((b) => b.id === legacyId)) {
        idMap[k] = legacyId;
        return legacyId;
      }
      const dstCol = toDstCol(col);
      const existing = findPersistedRecord(dstCol, legacyId, idMap[k]);
      if (existing?.recordId) {
        idMap[k] = existing.recordId;
        return existing.recordId;
      }
      if (!idMap[k]) idMap[k] = makeUuid();
      return idMap[k];
    };

    const report = await LegacyMigration.runResumableLegacyImport(preview, {
      authorized: true,
      completedKeys: savedState.completedKeys || [],
      onCheckpoint: async (keys: string[]) => {
        await persistence.writeMeta(checkpointKey, { completedKeys: keys, idMap });
      },
      isAlreadyPersisted: (col: string, item: any) => {
        const dstCol = toDstCol(col);
        const k = mapKeyFor(col, item.legacyId);
        const existing = findPersistedRecord(dstCol, item.legacyId, idMap[k]);
        if (existing?.recordId) {
          idMap[k] = existing.recordId;
          return true;
        }
        return false;
      },
      prepareVerification: async () => {
        if (familyId) {
          const rows = new Map<string, any>();
          try {
            if (scopeGenRef.current !== scope) return rows;
            await autoSyncRef.current?.syncOnce();
            for (const [col, items] of Object.entries(preview.plan)) {
              if (!Array.isArray(items)) continue;
              const ids = items.map((item) => idMap[mapKeyFor(col, item.legacyId)]).filter(Boolean);
              const dst = toDstCol(col);
              for (let offset = 0; offset < ids.length; offset += 50) {
                if (scopeGenRef.current !== scope) return new Map();
                const page = await cloud.readImportedRows(familyId, dst, ids.slice(offset, offset + 50));
                for (const row of page) rows.set(`${dst}:${row.id}`, row);
              }
            }
          } catch {
            return new Map();
          }
          return scopeGenRef.current === scope ? rows : new Map();
        }
        const persisted = await persistence.readMeta(`sync_engine_v45:${activeNamespace}`);
        const entries: any[] = Array.isArray(persisted?.records) ? persisted.records : [];
        return entries.map(([, v]: any) => v).filter((v: any) => v && !v.deletedAt);
      },
      verifyPersisted: (col: string, item: any, persistedRecords: any) => {
        const dstCol = toDstCol(col);
        const k = mapKeyFor(col, item.legacyId);
        const expectedId = idMap[k];
        if (familyId) {
          return LegacyMigration.remoteImportRowMatches(persistedRecords.get(`${dstCol}:${expectedId}`), {
            familyId, id: expectedId, collection: dstCol, item,
            babyId: idMap[item.babyLegacyId || item.payload?.baby || ''],
          });
        }
        return persistedRecords.some(
          (r: any) =>
            r.collection === dstCol &&
            ((expectedId && r.recordId === expectedId) || r.payload?.legacy_id === item.legacyId)
        );
      },
      applyItem: async (col: string, item: any) => {
        const p = item.payload || {};
        if (col === 'babies') {
          const newBabyUuid = mapUuid('babies', item.legacyId);
          await syncEngine.mutateAndEnqueue({
            collection: 'babies',
            recordId: newBabyUuid,
            action: 'upsert',
            payload: {
              ...p,
              legacy_id: item.legacyId,
              name: item.name || p.name || 'Bebé',
              birth_at: item.birthIso || undefined,
              birth_raw: item.birthRaw || p.birth || '',
              birth_tz: item.birthTz || undefined,
              sex: p.sex || 'X',
              gestation: p.gestation || '',
              feeding_mode: p.feeding || 'mixed',
              milk_label: p.milk || '',
              clinical_plan: p.clinical || '',
            },
            idempotencyKey: item.idempotencyKey || `imp-baby-${activeNamespace}-${item.legacyId}`,
          });
          return;
        }
        const dstCol = toDstCol(col);
        const newRecUuid = mapUuid(col, item.legacyId);
        const mappedBabyUuid = mapUuid('babies', item.babyLegacyId || p.baby || '');
        await syncEngine.mutateAndEnqueue({
          collection: dstCol,
          recordId: newRecUuid,
          action: 'upsert',
          payload: {
            ...p,
            legacy_id: item.legacyId,
            baby_id: mappedBabyUuid,
            record_type: item.recordType || p.type || 'feed',
            recorded_at: item.recordedAtIso || undefined,
            recorded_at_raw: item.recordedAtRaw || p.at || '',
            timezone: item.timezone || undefined,
            measured_at: dstCol === 'growth_measurements' ? (item.recordedAtIso || undefined) : undefined,
            measured_at_raw: dstCol === 'growth_measurements' ? (item.recordedAtRaw || p.at || '') : undefined,
            scheduled_at: dstCol === 'appointments' ? (item.recordedAtIso || undefined) : undefined,
            scheduled_at_raw: dstCol === 'appointments' ? (item.recordedAtRaw || p.at || '') : undefined,
            observed_at: dstCol === 'observations' ? (item.recordedAtIso || undefined) : undefined,
            observed_at_raw: dstCol === 'observations' ? (item.recordedAtRaw || p.at || '') : undefined,
            weight_g: p.weight ?? p.weight_g ?? null,
            length_cm: p.length ?? p.length_cm ?? null,
            head_cm: p.head ?? p.head_cm ?? null,
            title: p.title || '',
            note: p.note || '',
            extraPayload: { ...p, legacy_id: item.legacyId },
            payload: p,
          },
          idempotencyKey: item.idempotencyKey || `imp-${dstCol}-${activeNamespace}-${item.legacyId}`,
        });
      },
    });
    if (familyId) report.reconciliationMode = 'remote-content';
    // Preserve idMap durably so re-importing the same backup never creates duplicate UUIDs
    await persistence.writeMeta(checkpointKey, {
      completedKeys: report.completedKeys || [],
      idMap,
      lastReconciledAt: report.reconciled ? new Date().toISOString() : null,
    });
    syncUiFromEngine();
    if (autoSyncRef.current) autoSyncRef.current.syncOnce().catch(() => {});
    return report;
  }

  async function handleCloudAuth(mode: 'signup' | 'signin' | 'recover') {
    if (demoMode) {
      setCloudMessage(t('auth_demo'));
      return;
    }
    if (!cloud.isConfigured()) {
      setCloudMessage(t('auth_unconfigured'));
      return;
    }
    try {
      if (mode === 'recover') {
        await cloud.recoverPassword(email, typeof window !== 'undefined' ? window.location.origin : undefined);
        setCloudMessage(t('auth_recovery_sent'));
        return;
      }
      if (mode === 'signup') {
        const res = await cloud.signUp(email, password);
        if (res.needsEmailConfirmation) {
          setCloudMessage(t('auth_confirm_email'));
          return;
        }
      } else {
        await cloud.signInWithPassword(email, password);
      }
      const sess = cloud.getSession();
      const uid = cloud.getUserId(sess);
      setUserId(uid);
      setUserEmail(sess?.user?.email || email);
      setSessionExpired(false);

      // If an invite link/code is waiting, accept it directly without creating an empty family
      const pendingInv = acceptCode.trim();
      if (pendingInv) {
        try {
          const joined = await cloud.acceptInvitation(pendingInv);
          try { localStorage.removeItem('nurture-pending-invite'); } catch {}
          setAcceptCode('');
          const listAfter = await cloud.listMyFamilies();
          setFamilies(listAfter);
          setMembershipConfirmed(true);
          if (userId) persistence.writeMeta(`memberships:${userId}`, listAfter).catch(() => {});
          setSelectedFamilyId(joined.family_id);
          await cloud.setSelectedFamily(joined.family_id, uid);
          setCloudMessage(t('auth_invite_joined'));
          return;
        } catch {
          // Continue to list existing families; user can retry invite code manually
        }
      }

      const list = await cloud.listMyFamilies();
      setFamilies(list);
      setMembershipConfirmed(true);
      if (userId) persistence.writeMeta(`memberships:${userId}`, list).catch(() => {});
      if (list.length > 0) {
        const savedFam = await cloud.getSelectedFamily(uid);
        const chosen = savedFam && list.some((f: FamilySummary) => f.family_id === savedFam) ? savedFam : list[0].family_id;
        setSelectedFamilyId(chosen);
        await cloud.setSelectedFamily(chosen, uid);
        setCloudMessage(t('auth_transfer'));
      } else {
        setSelectedFamilyId(null);
        setCloudMessage('Sessão iniciada! Escolhe "Criar nova família" ou "Juntar-me com convite".');
      }
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : t('auth_signin_failed'));
    }
  }

  async function handleSignOut() {
    if (autoSyncRef.current) {
      autoSyncRef.current.stop();
      autoSyncRef.current = null;
    }
    if (!demoMode && userId && 'serviceWorker' in navigator) {
      let pushDisabled = false;
      try {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager?.getSubscription();
        pushDisabled = !subscription || await subscription.unsubscribe();
      } catch {
        // The server-side revocation is still attempted when the browser is unavailable.
      }
      try {
        await cloud.removePushSubscription(WebPush.getOrCreateDeviceId(localStorage));
      } catch (error) {
        if (!pushDisabled) throw error;
      }
    }
    await cloud.signOut().catch(() => {
      // The adapter clears the local session even when remote logout fails.
    });
    setUserId(null);
    setUserEmail('');
    setFamilies([]);
    setMembershipConfirmed(false);
    setSelectedFamilyId(null);
    setAuthorizeTransfer(false);
    setCloudMessage(t('auth_signed_out'));
  }

  async function handleAuthorizeLocalTransfer() {
    if (!userId || !selectedFamilyId || !authorizeTransfer) return;
    const localEngine = IncrementalSync.createIncrementalSyncEngine({ persistence, namespace: 'local' });
    await localEngine.hydrate();
    const mapped = mapEngineRecords(localEngine);
    let count = 0;
    for (const b of mapped.babies) {
      await syncEngine.mutateAndEnqueue({
        collection: 'babies',
        recordId: b.id,
        action: 'upsert',
        payload: { name: b.name, birth_raw: b.birth, sex: b.sex, gestation: b.gestation, feeding_mode: b.feeding },
        idempotencyKey: `xfer-baby-${activeNamespace}-${b.id}`,
      });
      count++;
    }
    for (const r of mapped.records) {
      await syncEngine.mutateAndEnqueue({
        collection: r.collection,
        recordId: r.id,
        action: 'upsert',
        payload: RecordMapping.buildRecordPayload(r, r.caregiver),
        idempotencyKey: `xfer-rec-${activeNamespace}-${r.id}`,
      });
      count++;
    }
    setAuthorizeTransfer(false);
    setCloudMessage(`${count} registo(s) locais autorizados para sincronização nesta família.`);
    if (autoSyncRef.current) autoSyncRef.current.syncOnce().catch(() => {});
  }

  const syncLabel = friendlySyncLabel(syncSnap.status, syncSnap.pendingOutboxCount, syncSnap.conflictCount, demoMode);
  const syncPillClass = syncSnap.conflictCount > 0 ? 'pill warn' : syncSnap.status === 'synced' || syncSnap.status === 'synced-simulated' ? 'pill ok' : 'pill';

  function openQuickLog(kind: 'feed' | 'diaper' | 'sleep' | 'growth' | 'appointment' | 'observation') {
    if (!activeBaby) {
      setShowAddBaby(true);
      return;
    }
    setEditingRecord(null);
    setSheetKind(kind);
    setSheetOpen(true);
  }

  return (
    <div className="app-layout">
      {/* Desktop Sidebar */}
      <aside className="sidebar" aria-label={t('ui_nav_main')}>
        <div className="brand">
          <div className="brand-mark">N</div>
          <span className="brand-name">Nurture</span>
        </div>
        <button type="button" className={`nav-item ${nav === 'today' ? 'active' : ''}`} onClick={() => setNav('today')}>
          <IconToday /> {t('nav_today')}
        </button>
        <button type="button" className={`nav-item ${nav === 'history' ? 'active' : ''}`} onClick={() => setNav('history')}>
          <IconHistory /> {t('nav_history')}
        </button>
        <button type="button" className="nav-item primary-cta" onClick={() => openQuickLog('feed')}>
          <IconPlus /> {t('nav_quick')}
        </button>
        <button type="button" className={`nav-item ${nav === 'analytics' ? 'active' : ''}`} onClick={() => setNav('analytics')}>
          <IconAnalytics /> {t('nav_analytics')}
        </button>
        <button type="button" className={`nav-item ${nav === 'family' ? 'active' : ''}`} onClick={() => setNav('family')}>
          <IconFamily /> {t('fh_nav')}
        </button>
        <button type="button" className={`nav-item ${nav === 'more' ? 'active' : ''}`} onClick={() => setNav('more')}>
          <IconMore /> {t('nav_more')}
        </button>
        <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <button type="button" className="nav-item" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
            {theme === 'light' ? <IconMoon /> : <IconSun />}
            {theme === 'light' ? 'Orbit Dark' : 'Nurture Light'}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <a className="skip-link" href="#main-content">{t('skip_to_content')}</a>
      <main className="main-area" id="main-content" tabIndex={-1}>
        {demoMode && (
          <div className="demo-strip" role="status">
            <span>{SYNTHETIC_PREVIEW_LOCKED ? t('ni_demo_locked') : t('demo_strip')}</span>
            {!SYNTHETIC_PREVIEW_LOCKED && (
              <button type="button" className="btn ghost" onClick={() => setDemoMode(false)}>{t('exit_demo')}</button>
            )}
          </div>
        )}

        {/* Onboarding when no baby exists yet (allow navigating to More to sign in / accept invite) */}
        {(babies.length === 0 && nav !== 'more') || showAddBaby ? (
          <section className="card" style={{ maxWidth: 520, margin: '24px auto' }}>
            <h1 className="page-title" style={{ marginBottom: 6 }}>
              {babies.length === 0 ? t('welcome_title') : t('add_baby_title')}
            </h1>
            <p className="muted" style={{ marginBottom: 16 }}>
              {t('welcome_sub')}
            </p>
            <form onSubmit={handleCreateBaby}>
              <div className="field">
                <label htmlFor="ob-name">{t('baby_name')}</label>
                <input id="ob-name" type="text" value={newBabyName} onChange={(e) => setNewBabyName(e.target.value)} placeholder={locale === 'en' ? 'e.g. Emma' : 'Ex.: Inês'} required />
              </div>
              <div className="field">
                <label htmlFor="ob-birth">{t('birth_datetime')}</label>
                <input id="ob-birth" type="datetime-local" value={newBabyBirth} onChange={(e) => setNewBabyBirth(e.target.value)} required />
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="ob-sex">{t('sex_opt')}</label>
                  <select id="ob-sex" value={newBabySex} onChange={(e) => setNewBabySex(e.target.value as 'X' | 'F' | 'M')}>
                    <option value="X">{t('sex_unknown')}</option>
                    <option value="F">{t('sex_f')}</option>
                    <option value="M">{t('sex_m')}</option>
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="ob-gest">{t('gestation_opt')}</label>
                  <input id="ob-gest" type="number" min={24} max={43} value={newBabyGest} onChange={(e) => setNewBabyGest(e.target.value)} placeholder={locale === 'en' ? 'e.g. 39' : 'Ex.: 39'} />
                </div>
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <button type="submit" className="btn primary">{t('start_tracking')}</button>
                {babies.length > 0 && (
                  <button type="button" className="btn" onClick={() => setShowAddBaby(false)}>{t('cancel')}</button>
                )}
                {babies.length === 0 && !demoMode && (
                  <>
                    <button type="button" className="btn" onClick={() => setNav('more')}>{t('have_account_invite')}</button>
                    <button type="button" className="btn" onClick={() => setDemoMode(true)}>{t('explore_demo')}</button>
                  </>
                )}
              </div>
            </form>
          </section>
        ) : (
          <>
            {/* Multi-baby switcher */}
            {babies.length > 1 && (
              <div className="baby-pills" role="tablist" aria-label={t('ui_select_baby')}>
                {babies.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    role="tab"
                    aria-selected={b.id === activeBaby?.id}
                    className={`baby-pill ${b.id === activeBaby?.id ? 'active' : ''}`}
                    onClick={() => setActiveBabyId(b.id)}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}

            {/* Plain-language conflict alert */}
            {conflicts.length > 0 && (
              <section className="card" role="alert">
                <div className="card-head">
                  <h2 className="card-title">{t('ui_conflict_title')}</h2>
                  <button type="button" className="btn" onClick={() => syncEngine.resolveConflict(0, 'accept-server')}>
                    {t('ui_conflict_keep')}
                  </button>
                </div>
                <p className="muted" style={{ margin: 0 }}>{t('ui_conflict_body')}</p>
              </section>
            )}

            {/* TAB 1: TODAY */}
            {nav === 'today' && activeBaby && (
              <>
                <header className="page-head">
                  <div>
                    <h1 className="page-title">{activeBaby.name}</h1>
                    <p className="page-sub">{formatBabyAge(activeBaby.birth)} · {formatShortDate(todayKey)}</p>
                  </div>
                  <div className="row">
                    <span className={syncPillClass}>{syncLabel}</span>
                    <button
                      type="button"
                      className="btn ghost"
                      aria-label={t('ui_toggle_theme')}
                      onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
                    >
                      {theme === 'light' ? <IconMoon size={18} /> : <IconSun size={18} />}
                    </button>
                  </div>
                </header>

                {/* Hero: Latest feeding */}
                <section className="card hero-card">
                  <div className="card-head" style={{ marginBottom: 0 }}>
                    <span className="stat-label"><IconFeed size={16} /> {t('last_feed')}</span>
                    {lastFeed && <span className="muted">{formatTime(lastFeed.at)}</span>}
                  </div>
                  {lastFeed ? (
                    <>
                      <div className="hero-metric">{formatElapsed(lastFeed.at)}</div>
                      <div className="muted">
                        {describeRecord(lastFeed).title}
                        {lastFeed.caregiver ? ` · ${locale === 'en' ? 'by' : 'por'} ${lastFeed.caregiver}` : ''}
                      </div>
                    </>
                  ) : (
                    <div className="muted">{t('no_feeds_yet')}</div>
                  )}
                </section>

                {/* One-handed Quick Actions */}
                <div className="quick-row">
                  <button type="button" className="quick-btn primary" onClick={() => openQuickLog('feed')}>
                    <IconFeed size={22} /> {t('feed')}
                  </button>
                  <button type="button" className="quick-btn" onClick={() => openQuickLog('diaper')}>
                    <IconDiaper size={22} /> {t('diaper')}
                  </button>
                  <button type="button" className="quick-btn" onClick={() => openQuickLog('sleep')}>
                    <IconSleep size={22} /> {sleepTimers[activeBaby.id] ? t('sleep_active') : t('sleep')}
                  </button>
                </div>

                <button type="button" className="card fh-entry" data-testid="open-family" onClick={() => setNav('family')}>
                  <IconFamily size={22} />
                  <span><strong>{t('fh_entry_title')}</strong><span className="muted">{t('fh_entry_sub')}</span></span>
                </button>

                {/* Today Summaries (never fabricates missing values) */}
                <div className="stat-grid">
                  <div className="stat-tile">
                    <div className="stat-label"><IconFeed size={14} /> {t('feeds_today')}</div>
                    <div className="stat-value">{todayStats.feedCount}</div>
                    <div className="stat-sub">{todayStats.hasMl ? `${todayStats.ml} ml` : t('volume_not_recorded')}</div>
                  </div>
                  <div className="stat-tile">
                    <div className="stat-label"><IconDiaper size={14} /> {t('diapers')}</div>
                    <div className="stat-value">{todayStats.diapers}</div>
                    <div className="stat-sub">{t('nav_today')}</div>
                  </div>
                  <div className="stat-tile">
                    <div className="stat-label"><IconSleep size={14} /> {t('sleep')}</div>
                    <div className="stat-value">{todayStats.sleepMin > 0 ? formatDuration(todayStats.sleepMin) : '—'}</div>
                    <div className="stat-sub">24h</div>
                  </div>
                  <div className="stat-tile">
                    <div className="stat-label"><IconGrowth size={14} /> {t('last_weight')}</div>
                    <div className="stat-value">{latestGrowth?.weight_g ? `${(latestGrowth.weight_g / 1000).toFixed(2)} kg` : '—'}</div>
                    <div className="stat-sub">
                      {whoPercentile !== null ? `${locale === 'en' ? 'WHO' : 'OMS'} P${whoPercentile}` : latestGrowth ? formatShortDate(localDateKey(latestGrowth.at)) : t('no_measurement')}
                    </div>
                  </div>
                </div>

                {/* Recent Activity Timeline */}
                <section className="card">
                  <div className="card-head">
                    <h2 className="card-title">{t('recent_activity')}</h2>
                    <button type="button" className="btn ghost" onClick={() => setNav('history')}>{t('see_all')}</button>
                  </div>
                  {babyRecords.length === 0 ? (
                    <p className="muted">Sem registos ainda para {activeBaby.name}.</p>
                  ) : (
                    <ul className="timeline">
                      {babyRecords.slice(0, 8).map((item) => {
                        const d = describeRecord(item);
                        return (
                          <li key={item.id} className="timeline-item">
                            <div className="timeline-left">
                              <div className="timeline-icon">{recordIcon(item.type)}</div>
                              <div>
                                <div className="timeline-title">{d.title}</div>
                                <div className="timeline-meta">
                                  {formatShortDate(localDateKey(item.at))} · {formatTime(item.at)}
                                  {item.caregiver ? ` · ${item.caregiver}` : ''}
                                  {d.detail ? ` · ${d.detail}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="timeline-actions">
                              <button type="button" className="btn ghost" aria-label={t('ui_edit')} onClick={() => { setEditingRecord(item); setSheetOpen(true); }}>
                                <IconEdit size={16} />
                              </button>
                              <button type="button" className="btn ghost" aria-label={t('ui_remove')} onClick={() => handleDeleteRecord(item)}>
                                <IconTrash size={16} />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}

            {/* TAB 2: HISTORY */}
            {nav === 'history' && activeBaby && (
              <>
                <header className="page-head">
                  <div>
                    <h1 className="page-title">{t('nav_history')}</h1>
                    <p className="page-sub">{activeBaby.name} · {filteredHistory.length} {locale === 'en' ? 'record(s)' : locale === 'es-ES' ? 'registro(s)' : 'registo(s)'}</p>
                  </div>
                </header>

                <section className="card">
                  <div className="chip-group" style={{ marginBottom: 12 }}>
                    {([['all', t('filter_all')], ['feed', t('filter_feeds')], ['diaper', t('diapers')], ['sleep', t('sleep')], ['growth', t('filter_growth')], ['health', t('filter_health')]] as const).map(([val, lbl]) => (
                      <button key={val} type="button" className={`chip ${historyFilter === val ? 'active' : ''}`} onClick={() => setHistoryFilter(val)}>
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    <input type="date" aria-label={t('ui_filter_date')} value={historyDate} onChange={(e) => setHistoryDate(e.target.value)} style={{ maxWidth: 200 }} />
                    {historyDate && <button type="button" className="btn ghost" onClick={() => setHistoryDate('')}>{t('clear_date')}</button>}
                  </div>
                </section>

                <section className="card">
                  {filteredHistory.length === 0 ? (
                    <p className="muted">
                      {locale === 'en' ? 'No records match the selected filters.' : locale === 'es-ES' ? 'Ningún registro coincide con los filtros seleccionados.' : 'Nenhum registo corresponde aos filtros escolhidos.'}
                    </p>
                  ) : (
                    <ul className="timeline">
                      {filteredHistory.map((item) => {
                        const d = describeRecord(item);
                        return (
                          <li key={item.id} className="timeline-item">
                            <div className="timeline-left">
                              <div className="timeline-icon">{recordIcon(item.type)}</div>
                              <div>
                                <div className="timeline-title">{d.title}</div>
                                <div className="timeline-meta">
                                  {formatShortDate(localDateKey(item.at))} · {formatTime(item.at)}
                                  {item.caregiver ? ` · ${item.caregiver}` : ''}
                                  {d.detail ? ` · ${d.detail}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="timeline-actions">
                              <button type="button" className="btn ghost" aria-label={t('ui_edit')} onClick={() => { setEditingRecord(item); setSheetOpen(true); }}>
                                <IconEdit size={16} />
                              </button>
                              <button type="button" className="btn ghost" aria-label={t('ui_remove')} onClick={() => handleDeleteRecord(item)}>
                                <IconTrash size={16} />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}

            {/* TAB 3: GROWTH, DEVELOPMENT & NUTRITION INTELLIGENCE HUB (V5.2) */}
            {nav === 'analytics' && activeBaby && (
              <React.Suspense fallback={<HubLoading label={t('ui_loading')} />}>
              <GrowthDevelopmentHub
                baby={activeBaby}
                records={babyRecords}
                latestGrowth={latestGrowth}
                whoPercentile={whoPercentile}
                activeSleepStartIso={sleepTimers[activeBaby.id] || null}
                locale={locale}
                onLogGrowth={() => openQuickLog('growth')}
                onLogFeed={() => openQuickLog('feed')}
                onLogMilestoneObservation={async (milestoneId, note) => {
                  const formatted = MilestonesRegistry.formatObservationPayload(milestoneId, note);
                  await handleSaveRecord({
                    collection: 'observations',
                    babyId: activeBaby.id,
                    type: 'observation',
                    at: new Date().toISOString(),
                    note: formatted.note,
                    extraPayload: formatted.extraPayload,
                  });
                }}
              />
              </React.Suspense>
            )}

            {/* FAMILY INTELLIGENCE HUB (V5.3) — never rendered with another namespace's records */}
            {nav === 'family' && activeBaby && hydratedNamespace === activeNamespace && (
              <React.Suspense fallback={<HubLoading label={t('ui_loading')} />}>
              <FamilyHub
                key={activeNamespace}
                scope={familyScope}
                locale={locale}
                babies={babies}
                records={records}
                members={familyMembers}
                activeBaby={activeBaby}
                sleepTimers={sleepTimers}
                sync={{
                  status: syncSnap.status,
                  pendingCount: syncEngine.getPendingRecordKeys().length,
                  conflictCount: syncSnap.conflictCount,
                  lastSyncedAt,
                  online,
                }}
                demoCaregiver={demoMode ? demoCaregiver : null}
                coordinationEnabled={familyScope.mode !== 'account' || SHARED_COORDINATION_ENABLED}
                onDemoCaregiver={setDemoCaregiver}
                onSelectBaby={setActiveBabyId}
                onSave={(rec) => handleSaveRecord(rec)}
                onDelete={handleDeleteRecord}
                onLog={openQuickLog}
                onToast={(msg) => showToast(msg)}
              />
              <div style={{ marginTop: 16 }}>
                <CompanionHub activeBaby={activeBaby} records={records} locale={locale} />
              </div>
              </React.Suspense>
            )}

            {/* TAB 4: MORE (Babies, Family Sharing, Theme, Demo, Legacy parity note) */}
            {nav === 'more' && (
              <>
                <header className="page-head">
                  <div>
                    <h1 className="page-title">{t('nav_more')}</h1>
                    <p className="page-sub">{t('more_sub')}</p>
                  </div>
                </header>

                {/* Babies */}
                <ExpectingOnboardingCard locale={locale} />
                <section className="card">
                  <div className="card-head">
                    <h2 className="card-title">{locale === 'en' ? 'Baby profiles' : locale === 'es-ES' ? 'Perfiles de bebé' : 'Perfis de bebé'} ({babies.length})</h2>
                    <button type="button" className="btn" onClick={() => setShowAddBaby(true)}>{t('ui_add_baby')}</button>
                  </div>
                  <ul className="timeline">
                    {babies.map((b) => (
                      <li key={b.id} className="timeline-item">
                        <div>
                          <div className="timeline-title">{b.name}</div>
                          <div className="timeline-meta">{formatBabyAge(b.birth)}</div>
                        </div>
                        <button type="button" className={`chip ${b.id === activeBaby?.id ? 'active' : ''}`} onClick={() => setActiveBabyId(b.id)}>
                          {b.id === activeBaby?.id
                            ? (locale === 'en' ? 'Active' : locale === 'es-ES' ? 'Activo' : 'Ativo')
                            : (locale === 'en' ? 'Select' : locale === 'es-ES' ? 'Seleccionar' : 'Selecionar')}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>

                {/* Family Sharing (Zero Setup — Explicit Create vs Join, Invite Links & Member Management) */}
                <section className="card">
                  <div className="card-head">
                    <h2 className="card-title">{t('family_sharing')}</h2>
                    <span className={syncPillClass}>{syncLabel}</span>
                  </div>

                  {sessionExpired && (
                    <p className="error-text" role="alert">{t('session_expired')}</p>
                  )}
                  {!userId && acceptCode && (
                    <p className="pill ok" style={{ marginBottom: 10 }}>{t('pending_invite_banner')}</p>
                  )}

                  {needsRecoveryPassword && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await cloud.updatePassword(newPassword);
                        setNeedsRecoveryPassword(false);
                        setNewPassword('');
                        setCloudMessage(t('auth_password_saved'));
                      }}
                      className="row"
                      style={{ marginBottom: 12 }}
                    >
                      <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder={locale === 'en' ? 'New password' : locale === 'es-ES' ? 'Nueva contraseña' : 'Nova palavra-passe'} minLength={8} required style={{ flex: 1 }} />
                      <button type="submit" className="btn primary">{locale === 'en' ? 'Save' : locale === 'es-ES' ? 'Guardar' : 'Guardar'}</button>
                    </form>
                  )}

                  {!userId ? (
                    <>
                      <p className="muted" style={{ marginTop: 0 }}>
                        {locale === 'en'
                          ? 'Optional: create an account to sync records automatically with another caregiver.'
                          : locale === 'es-ES'
                            ? 'Opcional: crea una cuenta para sincronizar los registros automáticamente con otro cuidador.'
                            : 'Opcional: cria uma conta para sincronizar os registos automaticamente com outro cuidador.'}
                      </p>
                      <div className="field">
                        <label htmlFor="m-email">Email</label>
                        <input id="m-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={locale === 'en' ? 'parents@example.com' : 'pais@exemplo.com'} />
                      </div>
                      <div className="field">
                        <label htmlFor="m-pass">{locale === 'en' ? 'Password' : locale === 'es-ES' ? 'Contraseña' : 'Palavra-passe'}</label>
                        <input id="m-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
                      </div>
                      <div className="row">
                        <button type="button" className="btn primary" onClick={() => handleCloudAuth('signup')}>{t('create_account')}</button>
                        <button type="button" className="btn" onClick={() => handleCloudAuth('signin')}>{t('sign_in')}</button>
                        <button type="button" className="btn ghost" onClick={() => handleCloudAuth('recover')}>{t('recover_access')}</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
                        <span className="muted">{t('ui_session')}: <strong>{userEmail}</strong></span>
                        <button type="button" className="btn" onClick={() => handleSignOut().catch(() => setCloudMessage(t('auth_signout_retry')))}>{t('sign_out')}</button>
                      </div>

                      {families.length > 0 ? (
                        <div className="field">
                          <label htmlFor="m-fam">{t('ui_active_family')}</label>
                          <select
                            id="m-fam"
                            value={selectedFamilyId || ''}
                            onChange={async (e) => {
                              setSelectedFamilyId(e.target.value);
                              await cloud.setSelectedFamily(e.target.value, userId);
                            }}
                          >
                            {families.map((f) => (
                              <option key={f.family_id} value={f.family_id}>
                                {f.families?.name || 'Família'} ({f.role})
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div className="field" style={{ padding: 12, borderRadius: 12, background: 'var(--surface-2)' }}>
                          <label htmlFor="m-newfam">{t('create_family_path')}</label>
                          <div className="row">
                            <input
                              id="m-newfam"
                              type="text"
                              value={newFamilyName}
                              onChange={(e) => setNewFamilyName(e.target.value)}
                              placeholder={activeBaby ? `Família ${activeBaby.name}` : 'A nossa família'}
                              style={{ flex: 1 }}
                            />
                            <button
                              type="button"
                              className="btn primary"
                              onClick={async () => {
                                try {
                                  const created = await cloud.createFamily(newFamilyName.trim() || (activeBaby ? `Família ${activeBaby.name}` : 'A nossa família'));
                                  const fid = created.family.id;
                                  setFamilies([{ family_id: fid, role: 'owner', families: created.family }]);
                                  setSelectedFamilyId(fid);
                                  await cloud.setSelectedFamily(fid, userId);
                                  setNewFamilyName('');
                                  setCloudMessage(t('family_created'));
                                } catch (err) {
                                  setCloudMessage(err instanceof Error ? err.message : t('family_create_failed'));
                                }
                              }}
                            >
                              {t('create_family_path')}
                            </button>
                          </div>
                        </div>
                      )}

                      {localOnlyCount > 0 && (
                        <div className="field" style={{ padding: 12, borderRadius: 12, background: 'var(--surface-2)' }}>
                          <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text)' }}>
                            <input type="checkbox" style={{ width: 'auto' }} checked={authorizeTransfer} onChange={(e) => setAuthorizeTransfer(e.target.checked)} />
                            {locale === 'en'
                              ? `I authorize sending ${localOnlyCount} record(s) created before signing in to this family.`
                              : locale === 'es-ES'
                                ? `Autorizo enviar ${localOnlyCount} registro(s) creados antes de entrar a esta familia.`
                                : `Autorizo enviar ${localOnlyCount} registo(s) criados antes de entrar para esta família.`}
                          </label>
                          <button type="button" className="btn" style={{ marginTop: 8 }} disabled={!authorizeTransfer} onClick={handleAuthorizeLocalTransfer}>
                            {locale === 'en' ? 'Transfer local records' : locale === 'es-ES' ? 'Transferir registros locales' : 'Transferir registos locais'}
                          </button>
                        </div>
                      )}

                      <div className="field">
                        <label htmlFor="m-inv">{t('invite_caregiver')}</label>
                        <div className="row">
                          <input id="m-inv" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder={locale === 'en' ? 'caregiver@example.com' : locale === 'es-ES' ? 'cuidador@ejemplo.com' : 'cuidador@exemplo.com'} style={{ flex: 1 }} />
                          <button
                            type="button"
                            className="btn"
                            onClick={async () => {
                              if (!selectedFamilyId) return;
                              try {
                                const { inviteToken } = await cloud.createInvitation(selectedFamilyId, inviteEmail, 'caregiver', 72);
                                setInviteCodeOut(inviteToken);
                                setCloudMessage(t('family_invite_ready'));
                              } catch (err) {
                                setCloudMessage(err instanceof Error ? err.message : t('family_invite_failed'));
                              }
                            }}
                          >
                            {locale === 'en' ? 'Generate invite' : locale === 'es-ES' ? 'Generar invitación' : 'Gerar convite'}
                          </button>
                        </div>
                        {inviteCodeOut && (
                          <div style={{ marginTop: 6 }}>
                            <p className="muted" style={{ margin: '0 0 6px' }}>{t('ui_code')}: <code>{inviteCodeOut}</code></p>
                            <button
                              type="button"
                              className="btn"
                              onClick={() => {
                                // Use URL hash fragment (#invite=...) so tokens are never sent to servers or Referer logs
                                const link = `${window.location.origin}${window.location.pathname}#invite=${encodeURIComponent(inviteCodeOut)}`;
                                navigator.clipboard?.writeText(link).then(() => showToast(t('family_invite_copied'))).catch(() => {});
                              }}
                            >
                              {t('copy_invite_link')}
                            </button>
                          </div>
                        )}
                      </div>

                      {selectedFamilyId && (
                        <div className="field">
                          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                            <label style={{ margin: 0 }}>{t('members_title')}</label>
                            <button
                              type="button"
                              className="btn ghost"
                              onClick={async () => {
                                try {
                                  const m = await cloud.listMembers(selectedFamilyId);
                                  setFamilyMembers(Array.isArray(m) ? m : []);
                                } catch {}
                              }}
                            >
                              {locale === 'en' ? 'Refresh members' : locale === 'es-ES' ? 'Actualizar miembros' : 'Atualizar membros'}
                            </button>
                          </div>
                          {familyMembers.length > 0 && (
                            <ul className="timeline" style={{ marginBottom: 8 }}>
                              {familyMembers.map((m) => (
                                <li key={m.id || m.user_id} className="timeline-item">
                                  <span className="muted">{m.user_id.slice(0, 8)}… · <strong>{m.role}</strong> ({m.status})</span>
                                  {m.user_id !== userId && m.status === 'active' && (
                                    <div className="row">
                                      <button
                                        type="button"
                                        className="btn ghost"
                                        onClick={async () => {
                                          try {
                                            await cloud.transferFamilyOwnership(selectedFamilyId, m.user_id);
                                            setCloudMessage(t('family_transferred'));
                                          } catch (err) {
                                            setCloudMessage(err instanceof Error ? err.message : t('family_transfer_failed'));
                                          }
                                        }}
                                      >
                                        {t('transfer_ownership')}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn ghost"
                                        onClick={async () => {
                                          try {
                                            await cloud.revokeMembership(selectedFamilyId, m.user_id);
                                            setCloudMessage(t('family_access_revoked'));
                                          } catch (err) {
                                            setCloudMessage(err instanceof Error ? err.message : t('family_revoke_failed'));
                                          }
                                        }}
                                      >
                                        {t('revoke_member')}
                                      </button>
                                    </div>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="row">
                            <input
                              type="text"
                              value={deleteFamilyConfirm}
                              onChange={(e) => setDeleteFamilyConfirm(e.target.value)}
                              placeholder={locale === 'en' ? 'Type the exact family name to delete' : locale === 'es-ES' ? 'Escribe el nombre exacto de la familia para eliminar' : 'Escreve o nome exato da família para eliminar'}
                              style={{ flex: 1 }}
                            />
                            <button
                              type="button"
                              className="btn danger"
                              disabled={!deleteFamilyConfirm.trim()}
                              onClick={async () => {
                                try {
                                  await cloud.deleteFamily(selectedFamilyId, deleteFamilyConfirm.trim());
                                  setSelectedFamilyId(null);
                                  setFamilies((prev) => prev.filter((f) => f.family_id !== selectedFamilyId));
                                  setDeleteFamilyConfirm('');
                                  setCloudMessage(t('family_deleted'));
                                } catch (err) {
                                  setCloudMessage(err instanceof Error ? err.message : t('family_delete_failed'));
                                }
                              }}
                            >
                              {t('delete_family')}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="field">
                        <label htmlFor="m-acc">{t('accept_invite')}</label>
                        <div className="row">
                          <input id="m-acc" type="text" value={acceptCode} onChange={(e) => setAcceptCode(e.target.value)} placeholder={locale === 'en' ? 'Paste invite code' : locale === 'es-ES' ? 'Pega el código' : 'Cola o código'} style={{ flex: 1 }} />
                          <button
                            type="button"
                            className="btn"
                            onClick={async () => {
                              try {
                                const res = await cloud.acceptInvitation(acceptCode);
                                const list = await cloud.listMyFamilies();
                                setFamilies(list);
                                setMembershipConfirmed(true);
                                if (userId) persistence.writeMeta(`memberships:${userId}`, list).catch(() => {});
                                setSelectedFamilyId(res.family_id);
                                await cloud.setSelectedFamily(res.family_id, userId);
                                setAcceptCode('');
                                setCloudMessage(t('family_joined'));
                              } catch (err) {
                                setCloudMessage(err instanceof Error ? err.message : t('family_join_failed'));
                              }
                            }}
                          >
                            {t('join_now')}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                  {cloudMessage && <p className="muted" style={{ marginTop: 10 }}>{cloudMessage}</p>}
                </section>

                {/* Appearance, Language & Demo toggle */}
                <section className="card">
                  <h2 className="card-title" style={{ marginBottom: 10 }}>{t('appearance_title')}</h2>
                  <div className="row" style={{ marginBottom: 10 }}>
                    {(['pt-PT', 'en', 'es-ES'] as Locale[]).map((loc) => (
                      <button key={loc} type="button" className={`chip ${locale === loc ? 'active' : ''}`} onClick={() => setLocale(loc)}>
                        {loc === 'pt-PT' ? 'Português (PT)' : loc === 'en' ? 'English' : 'Español (ES)'}
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    <button type="button" className="btn" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
                      {theme === 'light' ? <IconMoon size={16} /> : <IconSun size={16} />}
                      {t('switch_to')} {theme === 'light' ? 'Orbit Dark' : 'Nurture Light'}
                    </button>
                    {!SYNTHETIC_PREVIEW_LOCKED && (
                      <button type="button" className="btn" onClick={() => setDemoMode((v) => !v)}>
                        {demoMode ? t('demo_off') : t('demo_on')}
                      </button>
                    )}
                  </div>
                </section>

                {/* Feature Parity Tools: Reports PDF/CSV, FCVault Backups, Resumable Migration, PDF/DOCX/OCR, Notifications, Privacy & PWA */}
                <ParityTools
                  locale={locale}
                  babies={babies}
                  records={records}
                  activeBaby={activeBaby}
                  theme={theme}
                  sleepTimers={sleepTimers}
                  installPrompt={installPrompt}
                  swUpdateReady={Boolean(swWaiting)}
                  isCloudSignedIn={Boolean(userId && cloud.isConfigured())}
                  accountId={userId || 'local-device'}
                  accountLabel={userEmail || t('local_only')}
                  familyId={(!demoMode && userId ? selectedFamilyId : null) || 'local-family'}
                  familyLabel={((families.find((f) => f.family_id === selectedFamilyId) as any)?.display_name || (families.find((f) => f.family_id === selectedFamilyId) as any)?.name || selectedFamilyId || t('local_only'))}
                  onApplySwUpdate={() => {
                    if (swWaiting) {
                      swWaiting.postMessage({ type: 'SKIP_WAITING' });
                      window.location.reload();
                    }
                  }}
                  onImportAuthorizedPlan={handleImportAuthorizedLegacyPlan}
                  onSavePrivacyPrefs={async ({ retentionDays, consentVersion }) => {
                    if (userId && cloud.isConfigured()) {
                      try {
                        await cloud.savePrivacySettings({ consentVersion, retentionDays, allowAiConsent: false });
                      } catch {}
                    }
                  }}
                  onApplyDocProposals={async (proposals) => {
                    if (!activeBaby || !proposals) return 0;
                    let added = 0;
                    for (const e of proposals.entries || []) {
                      await handleSaveRecord({
                        collection: 'care_records',
                        babyId: activeBaby.id,
                        type: e.type || 'feed',
                        at: e.at || new Date().toISOString(),
                        method: e.method,
                        ml: e.ml ?? null,
                        minutes: e.minutes ?? null,
                        note: e.note || '',
                      });
                      added++;
                    }
                    for (const m of proposals.measures || []) {
                      await handleSaveRecord({
                        collection: 'growth_measurements',
                        babyId: activeBaby.id,
                        type: 'growth',
                        at: m.at || new Date().toISOString(),
                        weight_g: m.weight ?? null,
                        length_cm: m.length ?? null,
                        head_cm: m.head ?? null,
                        note: m.note || '',
                      });
                      added++;
                    }
                    for (const a of proposals.appointments || []) {
                      await handleSaveRecord({
                        collection: 'appointments',
                        babyId: activeBaby.id,
                        type: 'appointment',
                        at: a.at || new Date().toISOString(),
                        title: a.title || 'Consulta',
                        note: a.note || '',
                      });
                      added++;
                    }
                    return added;
                  }}
                  onClearLocalDeviceData={async () => {
                    const sync = autoSyncRef.current;
                    autoSyncRef.current = null;
                    await sync?.stop();
                    await syncEngine.clearLocalRecords();
                    setRecords([]);
                    setBabies([]);
                    if (!demoMode && userId && selectedFamilyId) await handleSignOut();
                  }}
                  onDeleteCloudAccountData={async () => {
                    await cloud.deleteMyCloudAccountData();
                    await handleSignOut();
                  }}
                  onToast={(msg) => showToast(msg)}
                />

                {/* V5.0: notifications, account lifecycle, version & what's new */}
                <div className="more-grid">
                  <PushControls
                    familyId={selectedFamilyId}
                    locale={locale}
                    cloud={cloud}
                    signedInFamily={Boolean(userId && selectedFamilyId && cloud.isConfigured() && !demoMode)}
                    records={records}
                    babies={babies}
                    sleepTimers={sleepTimers}
                    onToast={(msg) => showToast(msg)}
                  />
                  <VersionCard locale={locale} />
                </div>
                {userId && cloud.isConfigured() && !demoMode && (
                  <AccountLifecycle
                    locale={locale}
                    cloud={cloud}
                    persistence={persistence}
                    userId={userId}
                    userEmail={userEmail}
                    babies={babies}
                    records={records}
                    onToast={(msg) => showToast(msg)}
                    onDeleted={async () => {
                      if (autoSyncRef.current) {
                        autoSyncRef.current.stop();
                        autoSyncRef.current = null;
                      }
                      await syncEngine.purgeNamespaceCache().catch(() => {});
                      await cloud.signOut().catch(() => {});
                      setUserId(null);
                      setUserEmail('');
                      setFamilies([]);
                      setMembershipConfirmed(false);
    setMembershipConfirmed(false);
                      setSelectedFamilyId(null);
                      setRecords([]);
                      setBabies([]);
                    }}
                  />
                )}
              </>
            )}
          </>
        )}
      </main>
      <WhatsNewDialog locale={locale} />

      {/* Mobile Bottom Navigation (5 primary areas) */}
      <nav className="bottom-nav" aria-label={t('ui_nav_bottom')}>
        <button type="button" className={`tab-btn ${nav === 'today' ? 'active' : ''}`} onClick={() => setNav('today')}>
          <IconToday size={20} /> {t('nav_today')}
        </button>
        <button type="button" className={`tab-btn ${nav === 'history' ? 'active' : ''}`} onClick={() => setNav('history')}>
          <IconHistory size={20} /> {t('nav_history')}
        </button>
        <button type="button" className="fab-btn" aria-label={t('nav_quick')} onClick={() => openQuickLog('feed')}>
          <IconPlus size={24} />
        </button>
        <button type="button" className={`tab-btn ${nav === 'analytics' ? 'active' : ''}`} onClick={() => setNav('analytics')}>
          <IconAnalytics size={20} /> {t('nav_analytics')}
        </button>
        <button type="button" className={`tab-btn ${nav === 'more' ? 'active' : ''}`} onClick={() => setNav('more')}>
          <IconMore size={20} /> {t('nav_more')}
        </button>
      </nav>

      {/* Quick Log / Edit Sheet */}
      {activeBaby && (
        <QuickLogSheet
          open={sheetOpen}
          locale={locale}
          initialKind={sheetKind}
          editingRecord={editingRecord}
          baby={activeBaby}
          allBabyIds={babies.map((b) => b.id)}
          lastFeedMl={typeof lastFeed?.ml === 'number' ? lastFeed.ml : null}
          lastFeedMethod={lastFeed?.method || null}
          sleepTimerStart={sleepTimers[activeBaby.id] || null}
          onStartSleepTimer={startSleepTimer}
          onClose={() => { setSheetOpen(false); setEditingRecord(null); }}
          onSave={handleSaveRecord}
        />
      )}

      {/* Undo Toast (scope-checked so it never writes into another baby/family) */}
      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.undoRecord && (
            <button type="button" onClick={() => handleUndoDelete(toast.undoRecord!, toast.undoScopeGen, toast.undoNamespace)}>
              {t('undo')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
