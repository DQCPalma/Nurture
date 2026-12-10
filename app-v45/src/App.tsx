import React, { useEffect, useMemo, useState } from 'react';
// Reuse V4.4/V4.5 modular domain, persistence, sync, and Supabase boundaries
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
}

function makeUuid(): string {
  return globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [baby, setBaby] = useState<BabyProfile | null>(null);
  const [babyName, setBabyName] = useState('');
  const [babyBirth, setBabyBirth] = useState(new Date().toISOString().slice(0, 16));
  const [entries, setEntries] = useState<CareEntry[]>([]);
  const [mlInput, setMlInput] = useState('100');

  // Optional Zero-Setup Cloud state (no server URLs, IPs, or technical config exposed)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteCodeOut, setInviteCodeOut] = useState('');
  const [acceptCode, setAcceptCode] = useState('');
  const [familyId, setFamilyId] = useState<string | null>(null);
  const [cloudMessage, setCloudMessage] = useState('');
  const [syncSnap, setSyncSnap] = useState({ status: 'local-only', pendingOutboxCount: 0, pullCursor: 0 });

  const persistence = useMemo(() => {
    try {
      return Persistence.createIndexedDBAdapter('nurture-v45-local');
    } catch {
      return Persistence.createMemoryAdapter();
    }
  }, []);

  const syncEngine = useMemo(
    () => IncrementalSync.createIncrementalSyncEngine({ persistence, initialStatus: 'local-only' }),
    [persistence]
  );

  const cloud = useMemo(
    () =>
      SupabaseCloud.createSupabaseCloudAdapter({
        url: import.meta.env.VITE_SUPABASE_URL || '',
        anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
        persistence,
      }),
    [persistence]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    (async () => {
      await syncEngine.hydrate();
      const saved = await persistence.readState();
      if (saved?.baby) setBaby(saved.baby);
      if (Array.isArray(saved?.entries)) setEntries(saved.entries);
      await cloud.restoreSession();
      setSyncSnap(syncEngine.getSnapshot());
    })().catch(() => {});
  }, [cloud, persistence, syncEngine]);

  async function saveLocal(nextBaby: BabyProfile | null, nextEntries: CareEntry[]) {
    await persistence.writeState({ baby: nextBaby, entries: nextEntries });
  }

  async function handleCreateBaby(e: React.FormEvent) {
    e.preventDefault();
    const clean = babyName.trim();
    if (!clean) return;
    const profile: BabyProfile = { id: makeUuid(), name: clean, birth: babyBirth, feeding: 'mixed' };
    setBaby(profile);
    await saveLocal(profile, entries);
    syncEngine.enqueue({
      collection: 'babies',
      recordId: profile.id,
      action: 'upsert',
      payload: { name: profile.name, birth_raw: profile.birth, feeding_mode: profile.feeding },
      idempotencyKey: `baby-create-${profile.id}`,
    });
    setSyncSnap(syncEngine.getSnapshot());
  }

  async function handleQuickLog(type: 'feed' | 'diaper' | 'sleep') {
    if (!baby) return;
    const id = makeUuid();
    const nowIso = new Date().toISOString();
    const summary =
      type === 'feed'
        ? `Toma · ${mlInput || '100'} ml`
        : type === 'diaper'
          ? 'Fralda · Xixi'
          : 'Sono · 60 min';
    const next: CareEntry = { id, babyId: baby.id, type, at: nowIso, summary };
    const updated = [next, ...entries];
    setEntries(updated);
    await saveLocal(baby, updated);
    syncEngine.enqueue({
      collection: 'care_records',
      recordId: id,
      action: 'upsert',
      payload: { baby_id: baby.id, record_type: type, recorded_at: nowIso, recorded_at_raw: nowIso, payload: { summary, ml: type === 'feed' ? Number(mlInput || 100) : undefined } },
      idempotencyKey: `rec-${id}`,
    });
    setSyncSnap(syncEngine.getSnapshot());
  }

  async function handleCloudAuth(mode: 'signup' | 'signin' | 'recover') {
    if (!cloud.isConfigured()) {
      setCloudMessage('Modo local ativo: os teus registos ficam guardados neste dispositivo. A conta cloud ativa-se quando o ambiente Supabase estiver configurado.');
      return;
    }
    try {
      if (mode === 'recover') {
        await cloud.recoverPassword(email);
        setCloudMessage('Email de recuperação enviado.');
        return;
      }
      if (mode === 'signup') {
        await cloud.signUp(email, password);
      } else {
        await cloud.signInWithPassword(email, password);
      }
      const fams = await cloud.listMyFamilies();
      if (Array.isArray(fams) && fams.length > 0) {
        setFamilyId(fams[0].family_id);
      } else {
        const created = await cloud.createFamily(baby ? `Família ${baby.name}` : 'A nossa família');
        setFamilyId(created.family.id);
      }
      setCloudMessage('Sessão iniciada com sucesso. Sincronização automática pronta.');
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : 'Não foi possível ligar à conta.');
    }
  }

  async function handleInvite() {
    if (!cloud.isConfigured() || !familyId) {
      setCloudMessage('Inicia sessão na conta familiar primeiro para gerar um convite seguro.');
      return;
    }
    try {
      const { inviteToken } = await cloud.createInvitation(familyId, inviteEmail, 'caregiver', 72);
      setInviteCodeOut(inviteToken);
      setCloudMessage('Convite único criado (válido por 72 h). Partilha o código com o outro cuidador.');
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : 'Erro ao criar convite.');
    }
  }

  async function handleAcceptInvite() {
    if (!cloud.isConfigured()) return;
    try {
      const res = await cloud.acceptInvitation(acceptCode);
      setFamilyId(res.family_id);
      setCloudMessage('Juntaste-te à família! A sincronização está pronta.');
    } catch (err) {
      setCloudMessage(err instanceof Error ? err.message : 'Código inválido ou expirado.');
    }
  }

  async function handleSyncNow() {
    if (!cloud.isConfigured() || !familyId) {
      setCloudMessage('Modo local-only: sem conta cloud ligada; os registos mantêm-se seguros em IndexedDB.');
      return;
    }
    try {
      const transports = cloud.createSyncTransports(familyId);
      await syncEngine.flushOutbox(transports.pushTransport);
      await syncEngine.pullAll(transports.pullTransport);
      setSyncSnap(syncEngine.getSnapshot());
      setCloudMessage('Sincronização concluída.');
    } catch (err) {
      setSyncSnap(syncEngine.getSnapshot());
      setCloudMessage(err instanceof Error ? err.message : 'Sem ligação. As alterações ficam guardadas offline.');
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <h1>Nurture</h1>
          <span className="muted">Cuidados do bebé · Zero Setup</span>
        </div>
        <div className="row">
          <span className="pill">{syncSnap.status} · fila: {syncSnap.pendingOutboxCount}</span>
          <button type="button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
            {theme === 'light' ? 'Orbit Dark' : 'Nurture Light'}
          </button>
        </div>
      </header>

      <p className="muted" style={{ marginBottom: 14 }}>
        Não é um dispositivo médico. Mantém sempre um alarme independente para as tomas.
      </p>

      {/* Step 1 & 2: Create Baby Profile */}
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
        </section>
      ) : (
        <>
          {/* Step 3: Start tracking immediately */}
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
            <ul className="list">
              {entries.length === 0 ? (
                <li className="muted">Sem registos ainda. Carrega num botão acima para começar.</li>
              ) : (
                entries.slice(0, 6).map((item) => (
                  <li key={item.id}>
                    <strong>{item.summary}</strong> · {new Date(item.at).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}
                  </li>
                ))
              )}
            </ul>
          </section>

          {/* Step 4, 5 & 6: Optional Account, Caregiver Invite & Sync */}
          <section className="card">
            <h2>Partilhar com a família (opcional)</h2>
            <p className="muted">
              {cloud.isConfigured()
                ? 'Cria conta para sincronizar automaticamente entre telemóveis e PC.'
                : 'A funcionar em modo local-only (cloud desativada neste ambiente).'}
            </p>
            <div className="field">
              <label htmlFor="cemail">Email</label>
              <input id="cemail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pais@exemplo.com" />
            </div>
            <div className="field">
              <label htmlFor="cpass">Palavra-passe</label>
              <input id="cpass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="row" style={{ marginBottom: 12 }}>
              <button type="button" className="primary" onClick={() => handleCloudAuth('signup')}>Criar conta</button>
              <button type="button" onClick={() => handleCloudAuth('signin')}>Entrar</button>
              <button type="button" onClick={() => handleCloudAuth('recover')}>Recuperar acesso</button>
              <button type="button" onClick={handleSyncNow}>Sincronizar agora</button>
            </div>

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

            {cloudMessage && <p className="muted">{cloudMessage}</p>}
          </section>
        </>
      )}
    </main>
  );
}
