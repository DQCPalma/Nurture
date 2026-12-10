import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Persistence from '@v44/persistence/localAdapter.js';
import IncrementalSync from '@v44/sync/incrementalSync.js';
import SupabaseCloud from '@v44/cloud/supabaseAdapter.js';

interface BabyProfile {
  id: string;
  name: string;
  birth: string;
  feeding: string;
}

interface CareEntry {
  id: string;
  babyId: string;
  type: 'feed' | 'diaper' | 'sleep';
  at: string;
  summary: string;
  ml?: number;
}

interface FamilySummary {
  family_id: string;
  role: string;
  families?: { id: string; name: string };
}

interface ConflictItem {
  op: { collection: string; recordId: string };
  reason: string;
  serverRevision: number | null;
  serverRecord: any;
}

function makeUuid(): string {
  return globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function friendlySyncLabel(status: string, pending: number, conflicts: number): string {
  if (conflicts > 0) return 'Alteração em conflito — precisa de revisão';
  if (status === 'syncing') return 'A sincronizar…';
  if (status === 'offline') return pending > 0 ? `Sem ligação · ${pending} por enviar` : 'Sem ligação — guardado no dispositivo';
  if (status === 'partial') return `${pending} alteração(ões) por enviar`;
  if (status === 'synced' || status === 'synced-simulated') return 'Sincronizado com a família';
  return 'Só neste dispositivo';
}

function mapEngineToUi(engine: any): { baby: BabyProfile | null; entries: CareEntry[] } {
  const babies = engine.getActiveRecords('babies') || [];
  const care = engine.getActiveRecords('care_records') || [];

  const firstBaby = babies[0];
  const baby: BabyProfile | null = firstBaby
    ? {
        id: firstBaby.recordId,
        name: firstBaby.payload?.name || 'Bebé',
        birth: firstBaby.payload?.birth_raw || firstBaby.payload?.birth_at || '',
        feeding: firstBaby.payload?.feeding_mode || 'mixed',
      }
    : null;

  const entries: CareEntry[] = care
    .map((r: any) => {
      const p = r.payload || {};
      const nested = p.payload || p;
      const type = (p.record_type || nested.type || 'feed') as 'feed' | 'diaper' | 'sleep';
      const at = p.recorded_at || p.recorded_at_raw || nested.at || new Date().toISOString();
      const summary =
        nested.summary ||
        (type === 'feed'
          ? `Toma · ${nested.ml ?? 100} ml`
          : type === 'diaper'
            ? 'Fralda'
            : 'Sono');
      return {
        id: r.recordId,
        babyId: p.baby_id || baby?.id || '',
        type,
        at,
        summary,
        ml: nested.ml,
      };
    })
    .sort((a: CareEntry, b: CareEntry) => (a.at < b.at ? 1 : -1));

  return { baby, entries };
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [baby, setBaby] = useState<BabyProfile | null>(null);
  const [babyName, setBabyName] = useState('');
  const [babyBirth, setBabyBirth] = useState(new Date().toISOString().slice(0, 16));
  const [entries, setEntries] = useState<CareEntry[]>([]);
  const [mlInput, setMlInput] = useState('100');
  const [saveFeedback, setSaveFeedback] = useState('');

  // Account & explicit family selection state
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string>('');
  const [families, setFamilies] = useState<FamilySummary[]>([]);
  const [selectedFamilyId, setSelectedFamilyId] = useState<string | null>(null);
  const [needsRecoveryPassword, setNeedsRecoveryPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteCodeOut, setInviteCodeOut] = useState('');
  const [acceptCode, setAcceptCode] = useState('');
  const [cloudMessage, setCloudMessage] = useState('');

  // Explicit authorization gate for transferring pre-existing local-only records into a cloud family
  const [localOnlySnapshot, setLocalOnlySnapshot] = useState<{ baby: BabyProfile | null; entries: CareEntry[] }>({
    baby: null,
    entries: [],
  });
  const [authorizeTransfer, setAuthorizeTransfer] = useState(false);

  const [syncSnap, setSyncSnap] = useState({ status: 'local-only', pendingOutboxCount: 0, conflictCount: 0 });
  const [conflicts, setConflicts] = useState<ConflictItem[]>([]);

  const persistence = useMemo(() => {
    try {
      return Persistence.createIndexedDBAdapter('nurture-v45-local');
    } catch {
      return Persistence.createMemoryAdapter();
    }
  }, []);

  const cloud = useMemo(
    () =>
      SupabaseCloud.createSupabaseCloudAdapter({
        url: import.meta.env.VITE_SUPABASE_URL || '',
        anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
        persistence,
      }),
    [persistence]
  );

  // Strict namespace isolation by account + family (never shares local-only with cloud families)
  const activeNamespace = userId && selectedFamilyId ? `acct:${userId}:fam:${selectedFamilyId}` : 'local';
  const stateMetaKey = `ui_state:${activeNamespace}`;

  const syncEngine = useMemo(
    () =>
      IncrementalSync.createIncrementalSyncEngine({
        persistence,
        namespace: activeNamespace,
        initialStatus: userId && selectedFamilyId ? 'syncing' : 'local-only',
      }),
    [persistence, activeNamespace, userId, selectedFamilyId]
  );

  const autoSyncRef = useRef<{ syncOnce: () => Promise<any>; stop: () => void } | null>(null);

  const refreshViewFromScope = useCallback(async () => {
    const savedUi = await persistence.readMeta(stateMetaKey);
    const fromEngine = mapEngineToUi(syncEngine);
    // Display pulled cloud records in the actual baby profile and history UI
    const mergedBaby = fromEngine.baby || savedUi?.baby || null;
    const byId = new Map<string, CareEntry>();
    for (const e of savedUi?.entries || []) byId.set(e.id, e);
    for (const e of fromEngine.entries) byId.set(e.id, e);
    const mergedEntries = [...byId.values()].sort((a, b) => (a.at < b.at ? 1 : -1));

    setBaby(mergedBaby);
    setEntries(mergedEntries);
    setSyncSnap(syncEngine.getSnapshot());
    setConflicts(syncEngine.getConflicts());
  }, [persistence, stateMetaKey, syncEngine]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // 1. Restore session, handle email-confirmation / password-recovery redirect, and restore explicitly selected family
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const localSaved = await persistence.readMeta('ui_state:local');
      if (!cancelled && localSaved) {
        setLocalOnlySnapshot({ baby: localSaved.baby || null, entries: localSaved.entries || [] });
      }

      const redirect = await cloud.consumeAuthRedirectFromUrl();
      if (redirect && !cancelled) {
        if (typeof window !== 'undefined' && window.history?.replaceState) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        if (redirect.type === 'recovery') {
          setNeedsRecoveryPassword(true);
          setCloudMessage('Define uma nova palavra-passe para concluir a recuperação.');
        } else {
          setCloudMessage('Email confirmado e sessão iniciada.');
        }
      }

      const restored = (redirect && redirect.session) || (await cloud.restoreSession());
      if (!restored || cancelled) return;

      const uid = cloud.getUserId(restored);
      setUserId(uid);
      setUserEmail(restored.user?.email || '');

      if (cloud.isConfigured()) {
        try {
          const list = await cloud.listMyFamilies();
          if (cancelled) return;
          const activeList: FamilySummary[] = Array.isArray(list) ? list : [];
          setFamilies(activeList);

          const savedFam = await cloud.getSelectedFamily(uid);
          if (savedFam && activeList.some((f) => f.family_id === savedFam)) {
            setSelectedFamilyId(savedFam);
          } else if (activeList.length === 1) {
            setSelectedFamilyId(activeList[0].family_id);
            await cloud.setSelectedFamily(activeList[0].family_id, uid);
          }
        } catch {
          // Offline on startup: still restore explicitly selected family so offline sync works
          const savedFam = await cloud.getSelectedFamily(uid);
          if (!cancelled && savedFam) setSelectedFamilyId(savedFam);
        }
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cloud, persistence]);

  // 2. Hydrate isolated sync engine for the active namespace and subscribe to updates
  useEffect(() => {
    let cancelled = false;
    const unsub = syncEngine.subscribe(() => {
      if (!cancelled) {
        refreshViewFromScope().catch(() => {});
      }
    });
    (async () => {
      await syncEngine.hydrate();
      if (!cancelled) await refreshViewFromScope();
    })().catch(() => {});
    return () => {
      cancelled = true;
      unsub();
    };
  }, [syncEngine, refreshViewFromScope]);

  // 3. Wire automatic synchronization into React lifecycle (initial, reconnect, foreground, interval, cleanup)
  useEffect(() => {
    if (!cloud.isConfigured() || !userId || !selectedFamilyId) {
      return undefined;
    }
    const handle = cloud.attachAutoSync(syncEngine, selectedFamilyId, {
      intervalMs: 30000,
      syncImmediately: true,
      onSync: () => {
        refreshViewFromScope().catch(() => {});
      },
      onError: () => {
        setSyncSnap(syncEngine.getSnapshot());
      },
    });
    autoSyncRef.current = handle;
    return () => {
      handle.stop();
      if (autoSyncRef.current === handle) autoSyncRef.current = null;
    };
  }, [cloud, syncEngine, userId, selectedFamilyId, refreshViewFromScope]);

  async function saveScopeDurable(nextBaby: BabyProfile | null, nextEntries: CareEntry[]) {
    await persistence.writeMeta(stateMetaKey, { baby: nextBaby, entries: nextEntries });
    if (activeNamespace === 'local') {
      setLocalOnlySnapshot({ baby: nextBaby, entries: nextEntries });
    }
  }

  async function handleCreateBaby(e: React.FormEvent) {
    e.preventDefault();
    const clean = babyName.trim();
    if (!clean) return;
    const profile: BabyProfile = { id: makeUuid(), name: clean, birth: babyBirth, feeding: 'mixed' };
    try {
      await saveScopeDurable(profile, entries);
      await syncEngine.enqueueAndPersist({
        collection: 'babies',
        recordId: profile.id,
        action: 'upsert',
        payload: { name: profile.name, birth_raw: profile.birth, feeding_mode: profile.feeding },
        idempotencyKey: `baby-create-${activeNamespace}-${profile.id}`,
      });
      setBaby(profile);
      setSaveFeedback('Perfil guardado com segurança.');
      if (autoSyncRef.current) autoSyncRef.current.syncOnce().catch(() => {});
    } catch {
      setSaveFeedback('Não foi possível guardar neste dispositivo. Tenta novamente.');
    }
  }

  async function handleQuickLog(type: 'feed' | 'diaper' | 'sleep') {
    if (!baby) return;
    const id = makeUuid();
    const nowIso = new Date().toISOString();
    const ml = type === 'feed' ? Number(mlInput || 100) : undefined;
    const summary =
      type === 'feed' ? `Toma · ${ml} ml` : type === 'diaper' ? 'Fralda · Xixi' : 'Sono · 60 min';
    const next: CareEntry = { id, babyId: baby.id, type, at: nowIso, summary, ml };
    const updated = [next, ...entries];
    try {
      await saveScopeDurable(baby, updated);
      await syncEngine.enqueueAndPersist({
        collection: 'care_records',
        recordId: id,
        action: 'upsert',
        payload: {
          baby_id: baby.id,
          record_type: type,
          recorded_at: nowIso,
          recorded_at_raw: nowIso,
          payload: { summary, ml },
        },
        idempotencyKey: `rec-${activeNamespace}-${id}`,
      });
      setEntries(updated);
      setSaveFeedback('Registo guardado com segurança.');
      if (autoSyncRef.current) autoSyncRef.current.syncOnce().catch(() => {});
    } catch {
      setSaveFeedback('Erro ao guardar o registo localmente. Nenhuma alteração foi confirmada.');
    }
  }

  async function handleCloudAuth(mode: 'signup' | 'signin' | 'recover') {
    if (!cloud.isConfigured()) {
      setCloudMessage('A funcionar só neste dispositivo. Os teus registos ficam guardados localmente.');
      return;
    }
    try {
      if (mode === 'recover') {
        await cloud.recoverPassword(email, typeof window !== 'undefined' ? window.location.origin : undefined);
        setCloudMessage('Enviámos um email para recuperares o acesso. Abre o link recebido.');
        return;
      }
      if (mode === 'signup') {
        const res = await cloud.signUp(email, password);
        if (res.needsEmailConfirmation) {
          setCloudMessage('Conta criada! Confirma o teu email pelo link enviado antes de entrar.');
          return;
        }
      } else {
        await cloud.signInWithPassword(email, password);
      }

      const sess = cloud.getSession();
      const uid = cloud.getUserId(sess);
      setUserId(uid);
      setUserEmail(sess?.user?.email || email);

      const list = await cloud.listMyFamilies();
      const activeList: FamilySummary[] = Array.isArray(list) ? list : [];
      if (activeList.length > 0) {
        setFamilies(activeList);
        const savedFam = await cloud.getSelectedFamily(uid);
        const chosen = savedFam && activeList.some((f) => f.family_id === savedFam) ? savedFam : activeList[0].family_id;
        setSelectedFamilyId(chosen);
        await cloud.setSelectedFamily(chosen, uid);
      } else {
        const created = await cloud.createFamily(baby ? `Família ${baby.name}` : 'A nossa família');
        const newFamId = created.family.id;
        setFamilies([{ family_id: newFamId, role: 'owner', families: created.family }]);
        setSelectedFamilyId(newFamId);
        await cloud.setSelectedFamily(newFamId, uid);
      }
      setCloudMessage('Sessão iniciada. Os registos locais antigos não são enviados sem a tua autorização.');
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : 'Não foi possível iniciar sessão.');
    }
  }

  async function handleCompleteRecovery(e: React.FormEvent) {
    e.preventDefault();
    try {
      await cloud.updatePassword(newPassword);
      setNeedsRecoveryPassword(false);
      setNewPassword('');
      setCloudMessage('Palavra-passe atualizada com sucesso.');
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : 'Não foi possível atualizar a palavra-passe.');
    }
  }

  async function handleSelectFamily(nextFamId: string) {
    setSelectedFamilyId(nextFamId);
    if (userId) await cloud.setSelectedFamily(nextFamId, userId);
    setAuthorizeTransfer(false);
    setCloudMessage('Família selecionada. Os dados de cada família ficam separados.');
  }

  async function handleSignOut() {
    if (autoSyncRef.current) {
      autoSyncRef.current.stop();
      autoSyncRef.current = null;
    }
    await cloud.signOut();
    setUserId(null);
    setUserEmail('');
    setFamilies([]);
    setSelectedFamilyId(null);
    setAuthorizeTransfer(false);
    setCloudMessage('Sessão terminada. Voltaste ao modo só neste dispositivo.');
  }

  async function handleAuthorizeLocalTransfer() {
    if (!userId || !selectedFamilyId) return;
    try {
      const res = await cloud.authorizeLocalTransferToFamily({
        baby: localOnlySnapshot.baby,
        entries: localOnlySnapshot.entries,
        targetSyncEngine: syncEngine,
        authorized: authorizeTransfer,
      });
      setCloudMessage(`${res.queued} item(ns) locais preparados para envio para esta família.`);
      if (autoSyncRef.current) autoSyncRef.current.syncOnce().catch(() => {});
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : 'É necessária autorização explícita.');
    }
  }

  async function handleInvite() {
    if (!cloud.isConfigured() || !selectedFamilyId) {
      setCloudMessage('Inicia sessão e seleciona uma família para gerar um convite.');
      return;
    }
    try {
      const { inviteToken } = await cloud.createInvitation(selectedFamilyId, inviteEmail, 'caregiver', 72);
      setInviteCodeOut(inviteToken);
      setCloudMessage('Convite único criado (válido por 72 h).');
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : 'Não foi possível criar o convite.');
    }
  }

  async function handleAcceptInvite() {
    if (!cloud.isConfigured() || !userId) {
      setCloudMessage('Inicia sessão primeiro para aceitar o convite.');
      return;
    }
    try {
      const res = await cloud.acceptInvitation(acceptCode);
      const list = await cloud.listMyFamilies();
      setFamilies(Array.isArray(list) ? list : []);
      setSelectedFamilyId(res.family_id);
      await cloud.setSelectedFamily(res.family_id, userId);
      setAcceptCode('');
      setCloudMessage('Juntaste-te à família! A sincronizar registos…');
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : 'Código inválido, expirado ou email por confirmar.');
    }
  }

  async function handleSyncNow() {
    if (!autoSyncRef.current) {
      setCloudMessage('Os teus registos ficam guardados com segurança neste dispositivo.');
      return;
    }
    try {
      await autoSyncRef.current.syncOnce();
      setCloudMessage('Sincronização concluída.');
    } catch {
      setCloudMessage('Sem ligação de momento. As alterações ficam guardadas e serão enviadas automaticamente.');
    }
  }

  const hasLocalOnlyToTransfer =
    Boolean(userId && selectedFamilyId) &&
    Boolean(localOnlySnapshot.baby || localOnlySnapshot.entries.length > 0);

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <h1>Nurture</h1>
          <span className="muted">Cuidados do bebé · Zero Setup</span>
        </div>
        <div className="row">
          <span className="pill">{friendlySyncLabel(syncSnap.status, syncSnap.pendingOutboxCount, syncSnap.conflictCount)}</span>
          <button type="button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
            {theme === 'light' ? 'Orbit Dark' : 'Nurture Light'}
          </button>
        </div>
      </header>

      <p className="muted" style={{ marginBottom: 14 }}>
        Não é um dispositivo médico. Mantém sempre um alarme independente para as tomas.
      </p>

      {/* Plain-language conflict review */}
      {conflicts.length > 0 && (
        <section className="card">
          <h2>Alteração simultânea detetada</h2>
          <p className="muted">Outro cuidador alterou o mesmo registo ao mesmo tempo. Escolhe como resolver:</p>
          <ul className="list">
            {conflicts.map((c, idx) => (
              <li key={`${c.op.recordId}-${idx}`} className="row" style={{ justifyContent: 'space-between' }}>
                <span>Registo atualizado noutro dispositivo</span>
                <button type="button" onClick={() => syncEngine.resolveConflict(idx, 'accept-server')}>
                  Manter versão da família
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Password recovery completion */}
      {needsRecoveryPassword && (
        <section className="card">
          <h2>Definir nova palavra-passe</h2>
          <form onSubmit={handleCompleteRecovery} className="row">
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Nova palavra-passe (mín. 8 caracteres)"
              minLength={8}
              required
              style={{ flex: 1 }}
            />
            <button type="submit" className="primary">Guardar</button>
          </form>
        </section>
      )}

      {/* Step 1 & 2: Baby profile (shows pulled cloud profile or lets user create one) */}
      {!baby ? (
        <section className="card">
          <h2>1. Cria o perfil do bebé</h2>
          <p className="muted">Começa imediatamente neste dispositivo — sem conta obrigatória.</p>
          <form onSubmit={handleCreateBaby}>
            <div className="field">
              <label htmlFor="bname">Nome do bebé</label>
              <input id="bname" value={babyName} onChange={(e) => setBabyName(e.target.value)} placeholder="Ex.: Bebé" required />
            </div>
            <div className="field">
              <label htmlFor="bbirth">Data e hora de nascimento</label>
              <input id="bbirth" type="datetime-local" value={babyBirth} onChange={(e) => setBabyBirth(e.target.value)} required />
            </div>
            <button type="submit" className="primary">Começar a registar</button>
          </form>
          {saveFeedback && <p className="muted">{saveFeedback}</p>}
        </section>
      ) : (
        <section className="card">
          <h2>{baby.name} · Registo rápido</h2>
          <div className="row" style={{ marginBottom: 10 }}>
            <input
              aria-label="Quantidade em ml"
              style={{ width: 96 }}
              value={mlInput}
              onChange={(e) => setMlInput(e.target.value)}
            />
            <button type="button" className="primary" onClick={() => handleQuickLog('feed')}>+ Toma</button>
            <button type="button" onClick={() => handleQuickLog('diaper')}>+ Fralda</button>
            <button type="button" onClick={() => handleQuickLog('sleep')}>+ Sono</button>
          </div>
          {saveFeedback && <p className="muted">{saveFeedback}</p>}
          <ul className="list">
            {entries.length === 0 ? (
              <li className="muted">Sem registos ainda. Carrega num botão acima para começar.</li>
            ) : (
              entries.slice(0, 12).map((item) => (
                <li key={item.id}>
                  <strong>{item.summary}</strong> · {new Date(item.at).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}
                </li>
              ))
            )}
          </ul>
        </section>
      )}

      {/* Optional Account, Explicit Family Selection, Local Transfer Gate & Caregiver Invitations */}
      <section className="card">
        <h2>Partilhar com a família (opcional)</h2>
        {!userId ? (
          <>
            <p className="muted">
              {cloud.isConfigured()
                ? 'Cria conta para sincronizar automaticamente entre dispositivos.'
                : 'Modo local ativo — os registos ficam guardados neste dispositivo.'}
            </p>
            <div className="field">
              <label htmlFor="cemail">Email</label>
              <input id="cemail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pais@exemplo.com" />
            </div>
            <div className="field">
              <label htmlFor="cpass">Palavra-passe</label>
              <input id="cpass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="row">
              <button type="button" className="primary" onClick={() => handleCloudAuth('signup')}>Criar conta</button>
              <button type="button" onClick={() => handleCloudAuth('signin')}>Entrar</button>
              <button type="button" onClick={() => handleCloudAuth('recover')}>Recuperar acesso</button>
            </div>
          </>
        ) : (
          <>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <span className="muted">Sessão: <strong>{userEmail || 'Conta ativa'}</strong></span>
              <div className="row">
                <button type="button" onClick={handleSyncNow}>Sincronizar agora</button>
                <button type="button" onClick={handleSignOut}>Terminar sessão</button>
              </div>
            </div>

            {families.length > 0 && (
              <div className="field">
                <label htmlFor="famSelect">Família ativa</label>
                <select id="famSelect" value={selectedFamilyId || ''} onChange={(e) => handleSelectFamily(e.target.value)}>
                  {families.map((f) => (
                    <option key={f.family_id} value={f.family_id}>
                      {f.families?.name || 'Família'} ({f.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {hasLocalOnlyToTransfer && (
              <div className="field" style={{ padding: 10, borderRadius: 10, background: 'var(--surface-2)' }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text)' }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={authorizeTransfer}
                    onChange={(e) => setAuthorizeTransfer(e.target.checked)}
                  />
                  Autorizo enviar os registos guardados antes de entrar ({localOnlySnapshot.entries.length} registo(s)) para esta família.
                </label>
                <button
                  type="button"
                  style={{ marginTop: 8 }}
                  disabled={!authorizeTransfer}
                  onClick={handleAuthorizeLocalTransfer}
                >
                  Transferir registos locais para esta família
                </button>
              </div>
            )}

            <div className="field">
              <label htmlFor="iemail">Convidar outro cuidador (email)</label>
              <div className="row">
                <input id="iemail" type="email" style={{ flex: 1 }} value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="cuidador@exemplo.com" />
                <button type="button" onClick={handleInvite}>Gerar convite</button>
              </div>
              {inviteCodeOut && <p className="muted">Código de convite único: <code>{inviteCodeOut}</code></p>}
            </div>

            <div className="field">
              <label htmlFor="acode">Tens um código de convite?</label>
              <div className="row">
                <input id="acode" style={{ flex: 1 }} value={acceptCode} onChange={(e) => setAcceptCode(e.target.value)} placeholder="Cola o código de convite" />
                <button type="button" onClick={handleAcceptInvite}>Juntar-me</button>
              </div>
            </div>
          </>
        )}
        {cloudMessage && <p className="muted" style={{ marginTop: 10 }}>{cloudMessage}</p>}
      </section>
    </main>
  );
}
