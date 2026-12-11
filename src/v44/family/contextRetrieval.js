/* Nurture V5.3 — Provider-independent context retrieval (foundation for a possible V6.0 companion).
 *
 * There is no AI here and nothing leaves the device: retrieval is a filtered read of local records, and
 * `answerQuestion` is keyword matching plus templates. Requests for an external destination are always refused in
 * this version, whatever the stored consent says. There is no provider, endpoint or key.
 */
(function (root) {
  'use strict';

  const req = typeof require === 'function';
  const V44 = root.NurtureV44 || {};
  const F = req ? require('./familyEngine.js') : V44.FamilyEngine;
  const NutritionEngine = req ? require('../intelligence/nutritionEngine.js') : V44.NutritionEngine;

  const EXTERNAL_AI_AVAILABLE = false;
  const CONSENT_VERSION = 'v5.3-external-ai-1';
  const MAX_WINDOW_DAYS = 90;
  const MAX_RECORDS = 200;

  // Data minimisation: only these fields are ever returned per domain. Names, birth dates, caregivers and clinical
  // plans are never included; free text needs `includeNotes`.
  const DOMAIN_FIELDS = {
    feed: ['method', 'ml', 'minutes', 'diaper'],
    diaper: ['diaper'],
    sleep: ['minutes'],
    growth: ['weight_g', 'length_cm', 'head_cm'],
    health: ['temperature'],
    appointment: [],
    observation: [],
  };

  function createConsent() {
    return { version: CONSENT_VERSION, externalAi: false, scope: null, grantedAt: null };
  }
  /** Consent is tied to one account and one family; it never carries over to another. */
  function grantExternalAiConsent(scope, confirmation, now) {
    if (!F.resolveAccess(scope).canRead) throw new Error('not_permitted');
    if (!confirmation || confirmation.explicit !== true || confirmation.version !== CONSENT_VERSION) throw new Error('explicit_consent_required');
    return { version: CONSENT_VERSION, externalAi: true, scope: scope.namespace, grantedAt: new Date(now || Date.now()).toISOString() };
  }
  const consentValid = (c, scope) => Boolean(c && c.externalAi === true && c.version === CONSENT_VERSION && c.scope && c.scope === scope.namespace);

  function retrieveContext(request) {
    const q = request || {};
    const scope = q.scope || {};
    const refuse = (reason) => ({ ok: false, reason, records: [], evidenceIds: [] });
    if (q.destination && q.destination !== 'local') {
      if (!consentValid(q.consent, scope)) return refuse('external_ai_consent_missing');
      if (!EXTERNAL_AI_AVAILABLE) return refuse('external_ai_not_available');
    }
    const data = F.scopeData(scope, q.babies, q.records);
    if (!data.access.canRead) return refuse(data.access.reason);
    const baby = data.babies.find((b) => b.id === q.babyId);
    if (!baby) return refuse('baby_not_in_family');
    const domains = (Array.isArray(q.domains) ? q.domains : []).filter((d) => DOMAIN_FIELDS[d]);
    if (!domains.length) return refuse('no_domain_requested');

    const nowMs = q.now == null ? Date.now() : new Date(q.now).getTime();
    const to = q.toIso ? Date.parse(q.toIso) : nowMs;
    const from = q.fromIso ? Date.parse(q.fromIso) : to - Number(q.hours || 24) * 3600000;
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) return refuse('invalid_window');
    if (to - from > MAX_WINDOW_DAYS * 86400000) return refuse('window_too_large');

    const limit = Math.min(MAX_RECORDS, Math.max(1, Number(q.limit) || 50));
    const matched = data.records.filter((r) => r.babyId === baby.id && domains.includes(r.type) && !F.readCoord(r) && r.ms >= from && r.ms <= to);
    const records = matched.slice(0, limit).map((r) => {
      const out = { id: r.id, type: r.type, at: r.at };
      for (const k of DOMAIN_FIELDS[r.type]) if (r[k] !== null && r[k] !== undefined) out[k] = r[k];
      if (q.includeNotes === true && r.note) out.note = r.note;
      return out;
    });
    const age = NutritionEngine.computeBabyAgeInfo(baby, nowMs);
    return {
      ok: true, reason: null,
      baby: { ageDays: age.chronologicalAgeDays, correctedAgeDays: age.correctedAgeDays, sex: baby.sex || 'X' },
      window: { fromIso: new Date(from).toISOString(), toIso: new Date(to).toISOString() },
      domains, records, evidenceIds: records.map((r) => r.id),
      truncated: matched.length > records.length,
      omitted: ['name', 'birth_date', 'caregivers', 'clinical_plan', ...(q.includeNotes === true ? [] : ['notes'])],
    };
  }

  // ---------- Deterministic question answering ----------
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const ADVICE = /\b(should|shall|can i|may i|how much to|is it (ok|okay|safe)|normal|worried|worry|next (feed|bottle)|when (will|is) .*(feed|eat)|wake|devo|deve|posso|pode|preocupad\w*|proxima (toma|mamada)|acordar|debo|debe|puedo|puede|despertar|fever|febre|fiebre|sick|ill|doente|enfermo|enferma|dose|dosis|medicine|medication|medicamento\w*|medicacao|medicacion)\b/;
  const DIAPER = '(diaper|diapers|nappy|nappies|fralda|fraldas|panal|panales)';
  const MANY = '(how many|quantas|quantos|cuantos|cuantas)';
  const INTENTS = [
    ['open_tasks', /\b(task|tasks|tarefa|tarefas|tarea|tareas|to do|pendente|pendentes|pendiente|pendientes)\b/],
    ['next_appointment', /\b(appointment|appointments|consulta|consultas|cita|citas|vacina|vacuna|vaccine)\b/],
    ['last_handover', /\b(handover|passagem|relevo)\b/],
    ['weight', /\b(weight|weigh|weighs|peso|pesa|pesava)\b/],
    ['diaper_count', new RegExp(`\\b${MANY}\\b.*\\b${DIAPER}\\b`)],
    ['last_diaper', new RegExp(`\\b${DIAPER}\\b`)],
    ['sleep_total', /\b(sleep|slept|asleep|dormiu|sono|sonos|dormir|durmio|dormido|sueno)\b/],
    ['intake_total', /\b(how much|quanto|quanta|quantos ml|cuanto|cuanta|cuantos ml|total)\b.*\b(drink|drank|drunk|milk|ml|eat|eaten|leite|bebeu|comeu|leche|bebio|bebido|comio|comido|tomo|tomou)\b/],
    ['feed_count', new RegExp(`\\b${MANY}\\b.*\\b(feed|feeds|toma|tomas|mamada|mamadas)\\b`)],
    ['last_feed', /\b(last|latest|ultima|ultimo|when|quando|cuando)\b.*\b(feed|feeding|fed|ate|eat|toma|mamada|mamou|comeu|bebeu|comio|bebio)\b/],
  ];
  const A = {
    unsupported: ['Só consigo responder a perguntas simples sobre registos: última toma, totais, fraldas, sono, peso, consultas, tarefas e passagens.', 'I can only answer simple questions about your records: last feed, totals, diapers, sleep, weight, appointments, tasks and handovers.', 'Solo puedo responder a preguntas sencillas sobre los registros: última toma, totales, pañales, sueño, peso, citas, tareas y relevos.'],
    advice: ['Essa pergunta pede orientação de cuidados, que o Nurture não dá. Segue o plano combinado com a tua equipa de saúde e contacta-a em caso de dúvida.', 'That asks for care guidance, which Nurture does not give. Follow the plan agreed with your care team and contact them if unsure.', 'Eso pide orientación sobre cuidados, que Nurture no ofrece. Sigue el plan acordado con tu equipo de salud y contacta con él si tienes dudas.'],
    none: ['Não há registos para responder.', 'There are no records to answer that.', 'No hay registros para responder.'],
    denied: ['Sem acesso aos dados desta família.', 'No access to this family’s data.', 'Sin acceso a los datos de esta familia.'],
    last_feed: ['Última toma registada: {at}, {q}.', 'Last recorded feed: {at}, {q}.', 'Última toma registrada: {at}, {q}.'],
    noMl: ['sem volume medido', 'no measured volume', 'sin volumen medido'],
    feed_count: ['Tomas registadas nas últimas 24 horas: {n}.', 'Feeds recorded in the last 24 hours: {n}.', 'Tomas registradas en las últimas 24 horas: {n}.'],
    intake_total: ['Volume medido nas últimas 24 horas: {n} ml. Tomas sem volume medido: {u}.', 'Measured volume in the last 24 hours: {n} ml. Feeds with no measured volume: {u}.', 'Volumen medido en las últimas 24 horas: {n} ml. Tomas sin volumen medido: {u}.'],
    noMeasured: ['Nenhum volume medido nas últimas 24 horas. Tomas sem volume medido: {u}.', 'No volume was measured in the last 24 hours. Feeds with no measured volume: {u}.', 'Ningún volumen medido en las últimas 24 horas. Tomas sin volumen medido: {u}.'],
    last_diaper: ['Última fralda registada: {at}.', 'Last recorded diaper: {at}.', 'Último pañal registrado: {at}.'],
    diaper_count: ['Fraldas registadas nas últimas 24 horas: {n}.', 'Diapers recorded in the last 24 hours: {n}.', 'Pañales registrados en las últimas 24 horas: {n}.'],
    sleep_total: ['Sono registado nas últimas 24 horas: {h}h {m}m.', 'Sleep recorded in the last 24 hours: {h}h {m}m.', 'Sueño registrado en las últimas 24 horas: {h}h {m}m.'],
    weight: ['Último peso registado: {n} kg, {at}.', 'Last recorded weight: {n} kg, {at}.', 'Último peso registrado: {n} kg, {at}.'],
    next_appointment: ['Próxima consulta registada: {t}, {at}.', 'Next recorded appointment: {t}, {at}.', 'Próxima cita registrada: {t}, {at}.'],
    open_tasks: ['Tarefas por concluir ({n}): {t}.', 'Open tasks ({n}): {t}.', 'Tareas pendientes ({n}): {t}.'],
    last_handover: ['Última passagem, {at}: "{t}"', 'Last handover, {at}: "{t}"', 'Último relevo, {at}: "{t}"'],
  };

  function answerQuestion(input) {
    const c = input || {};
    const i = c.locale === 'en' ? 1 : c.locale === 'es-ES' ? 2 : 0;
    const loc = ['pt-PT', 'en', 'es-ES'][i];
    const text = norm(c.question);
    const say = (key, v) => A[key][i].replace(/\{(\w+)\}/g, (_, k) => String(v && v[k] != null ? v[k] : ''));
    const reply = (supported, intent, key, v, evidenceIds) => ({
      supported, intent, answer: say(key, v), evidenceIds: evidenceIds || [], method: 'deterministic_local', generativeAi: false,
    });
    if (!F.resolveAccess(c.scope).canRead) return reply(false, null, 'denied');
    if (ADVICE.test(text)) return reply(false, 'care_guidance', 'advice');
    const hit = INTENTS.find(([, re]) => re.test(text));
    if (!hit) return reply(false, null, 'unsupported');

    const intent = hit[0];
    const fam = F.analyzeFamily(c);
    const view = fam.babies.find((b) => b.baby.id === c.babyId);
    if (!view) return reply(false, null, 'denied');
    const when = (iso, dateOnly) => new Date(iso).toLocaleString(loc, { day: 'numeric', month: 'short', ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit' }), timeZone: c.timezone });
    const found = (v, ids, key) => reply(true, intent, key || intent, v, ids);
    const none = () => reply(true, intent, 'none');
    const { feeds, diapers, sleep } = view.rolling24h;

    switch (intent) {
      case 'last_feed': {
        const r = view.latest.feed;
        return r ? found({ at: when(r.at), q: r.ml != null ? `${r.ml} ml` : say('noMl') }, [r.id]) : none();
      }
      case 'feed_count': return feeds.count ? found({ n: feeds.count }, feeds.recordIds) : none();
      case 'intake_total':
        if (!feeds.count) return none();
        return found({ n: feeds.measuredMl, u: feeds.unmeasuredCount }, feeds.recordIds, feeds.measuredMl === null ? 'noMeasured' : intent);
      case 'diaper_count': return diapers.count ? found({ n: diapers.count }, diapers.recordIds) : none();
      case 'last_diaper': {
        const r = view.latest.diaper;
        return r ? found({ at: when(r.at) }, [r.id]) : none();
      }
      case 'sleep_total':
        return sleep.totalMin === null ? none() : found({ h: Math.floor(sleep.totalMin / 60), m: String(sleep.totalMin % 60).padStart(2, '0') }, sleep.recordIds);
      case 'weight': {
        const r = view.latest.weight;
        return r ? found({ n: new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(r.weight_g / 1000), at: when(r.at, true) }, [r.id]) : none();
      }
      case 'next_appointment': {
        const nowMs = Date.parse(fam.generatedAt);
        const r = F.scopeData(c.scope, c.babies, c.records).records
          .filter((x) => x.babyId === c.babyId && x.type === 'appointment' && x.ms >= nowMs).sort((a, b) => a.ms - b.ms)[0];
        return r ? found({ t: r.title || '—', at: when(r.at) }, [r.id]) : none();
      }
      case 'open_tasks': {
        const list = fam.tasks.filter((x) => x.babyId === c.babyId && !x.done);
        return list.length ? found({ n: list.length, t: list.slice(0, 5).map((x) => x.text).join('; ') }, list.map((x) => x.id)) : none();
      }
      default: {
        const h = fam.handovers.find((x) => x.babyId === c.babyId);
        return h ? found({ at: when(h.at), t: h.text }, [h.id]) : none();
      }
    }
  }

  const api = { EXTERNAL_AI_AVAILABLE, CONSENT_VERSION, DOMAIN_FIELDS, createConsent, grantExternalAiConsent, consentValid, retrieveContext, answerQuestion };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.NurtureV44 = root.NurtureV44 || {}; root.NurtureV44.ContextRetrieval = api; }
})(typeof window === 'undefined' ? globalThis : window);
