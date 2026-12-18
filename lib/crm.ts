import { Timestamp, type DocumentData, type Query } from "firebase-admin/firestore";
import { extractCrmProfile } from "./extract.js";
import { crmEmpresaId, getDb } from "./firebase.js";
import { SCHEDULING_LINK } from "./prompt.js";
import { hasAnuncio, origemFromReferral, type AdReferral } from "./referral.js";
import { leadHasAccount } from "./cta.js";
import type { ChatMessage } from "./store.js";

export type LeadProfile = {
  id?: string;
  nome?: string | null;
  segmento?: string | null;
  demanda?: string | null;
  nota?: number | null;
  sentimento?: string | null;
  empresa?: string | null;
  resumo?: string | null;
  urgencia?: string | null;
  volume?: string | null;
  etapa?: string | null;
  handoff?: boolean;
  anuncio?: AdReferral | null;
};

const ETAPAS = ["novo", "qualificando", "reuniao_agendada", "proposta", "ganho", "perdido"] as const;
const URGENCIAS = ["baixa", "media", "alta"] as const;
const SENTIMENTOS = ["positivo", "neutro", "negativo"] as const;
const ORIGENS = ["site", "instagram", "linkedin", "indicacao", "outro"] as const;
const INTERACAO_TIPOS = ["whatsapp_entrada", "whatsapp_saida", "nota", "ligacao", "reuniao"] as const;

const ENUM_ALIASES: Record<string, string> = {
  qualificacao: "qualificando",
  "qualificação": "qualificando",
  "qualificaçao": "qualificando",
  média: "media",
  media: "media",
  indicação: "indicacao",
  indicacão: "indicacao",
  indicaçao: "indicacao",
};

function clampEnum<T extends string>(value: unknown, allowed: readonly T[], fallback?: T | null): T | null {
  const raw = String(value ?? "").trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const aliased = (ENUM_ALIASES[String(value ?? "").trim().toLowerCase()] ?? ENUM_ALIASES[raw] ?? raw) as T;
  if ((allowed as readonly string[]).includes(aliased)) return aliased;
  return fallback === undefined ? null : fallback;
}

export const clampEtapa = (v: unknown, fallback: (typeof ETAPAS)[number] | null = "novo") =>
  clampEnum(v, ETAPAS, fallback);
export const clampUrgencia = (v: unknown, fallback: (typeof URGENCIAS)[number] | null = "media") =>
  clampEnum(v, URGENCIAS, fallback);
export const clampSentimento = (v: unknown, fallback: (typeof SENTIMENTOS)[number] | null = "neutro") =>
  clampEnum(v, SENTIMENTOS, fallback);
export const clampOrigem = (v: unknown, fallback: (typeof ORIGENS)[number] | null = "outro") =>
  clampEnum(v, ORIGENS, fallback);
export const clampInteracaoTipo = (v: unknown) => clampEnum(v, INTERACAO_TIPOS, null);

const ETAPA_RANK: Record<(typeof ETAPAS)[number], number> = {
  novo: 0,
  qualificando: 1,
  reuniao_agendada: 2,
  proposta: 3,
  ganho: 4,
  perdido: 4,
};

/** Drop invalid enums; never write an out-of-enum value. */
function sanitizeEnums(data: DocumentData): DocumentData {
  const out: DocumentData = { ...data };
  if ("etapa" in out) {
    const v = clampEtapa(out.etapa, null);
    if (v) out.etapa = v;
    else delete out.etapa;
  }
  if ("urgencia" in out) {
    const v = clampUrgencia(out.urgencia, null);
    if (v) out.urgencia = v;
    else delete out.urgencia;
  }
  if ("sentimento" in out) {
    const v = clampSentimento(out.sentimento, null);
    if (v) out.sentimento = v;
    else delete out.sentimento;
  }
  if ("origem" in out) {
    const v = clampOrigem(out.origem, null);
    if (v) out.origem = v;
    else delete out.origem;
  }
  return out;
}

export const digits = (s: string) => (s || "").replace(/\D/g, "");

function anuncioDoc(r: AdReferral): DocumentData {
  let recebido = Timestamp.now();
  const t = Date.parse(r.recebido_em);
  if (Number.isFinite(t)) recebido = Timestamp.fromMillis(t);
  return {
    source_id: r.source_id,
    source_type: r.source_type,
    source_url: r.source_url,
    headline: r.headline,
    ctwa_clid: r.ctwa_clid,
    recebido_em: recebido,
  };
}

function toAdReferral(v: unknown): AdReferral | null {
  if (!hasAnuncio(v)) return null;
  const o = v as Record<string, any>;
  let recebido_em = new Date().toISOString();
  if (o.recebido_em?.toDate) recebido_em = o.recebido_em.toDate().toISOString();
  else if (typeof o.recebido_em === "string" && o.recebido_em.trim()) recebido_em = o.recebido_em;
  const str = (x: unknown, max: number) => {
    if (x == null) return null;
    const s = String(x).trim();
    return s ? s.slice(0, max) : null;
  };
  return {
    source_id: str(o.source_id, 128),
    source_type: str(o.source_type, 64),
    source_url: str(o.source_url, 2000),
    headline: str(o.headline, 300),
    ctwa_clid: str(o.ctwa_clid, 512),
    recebido_em,
  };
}

function resolveOrigem(messages: ChatMessage[], referral?: AdReferral | null) {
  const fromText = inferOrigem(messages);
  const fromAd = origemFromReferral(referral);
  if ((!fromText || fromText === "outro") && fromAd === "instagram") return "instagram";
  return fromText;
}

function inferOrigem(messages: ChatMessage[]): "site" | "instagram" | "linkedin" | "indicacao" | "outro" {
  const t = messages.map((m) => m.content).join(" ").toLowerCase();
  if (/\b(vim|venho|entrei|acessei).{0,40}site\b|pelo site|do site do or[aá]culo|vim pelo site/.test(t)) {
    return "site";
  }
  if (/\b(instagram|insta)\b/.test(t)) return "instagram";
  if (/\blinkedin\b/.test(t)) return "linkedin";
  if (/\bindica[cç][aã]o\b|\bindicou\b|\bindicado\b/.test(t)) return "indicacao";
  return "outro";
}

function shouldExtract(history: ChatMessage[], handoff: boolean) {
  if (handoff) return true;
  const inbound = history.filter((m) => m.role === "user").length;
  return inbound >= 2 && inbound % 2 === 0;
}

function isSet(v: unknown) {
  return v != null && String(v).trim() !== "";
}

function canAdvanceEtapa(from: string | undefined, to: string) {
  const a = clampEtapa(from, null);
  const b = clampEtapa(to, null);
  if (!a || !b || a === b) return false;
  if (a === "ganho" || a === "perdido") return false;
  return ETAPA_RANK[b] > ETAPA_RANK[a];
}

async function findLeadRef(telefone: string) {
  const db = getDb();
  if (!db) return null;
  const eid = crmEmpresaId();
  let q: Query = db.collection("leads").where("telefone", "==", telefone);
  if (eid) q = q.where("empresa_id", "==", eid);
  const snap = await q.limit(2).get();
  return snap.docs[0] ?? null;
}

export async function upsertLeadAndLog(opts: {
  wa_id: string;
  name?: string;
  history: ChatMessage[];
  inbound?: string;
  outbound?: string;
  handoff?: boolean;
  referral?: AdReferral | null;
  skipExtract?: boolean;
  /** Force a pipeline stage (opt-out → perdido, "Quero ver editais" → qualificando). */
  etapa?: "perdido" | "qualificando";
  /** Free-text CRM note (interacao tipo nota), not the numeric lead score. */
  notaTexto?: string;
  /** Persistent "already has an account" flag. Only ever set true. */
  jaTemConta?: boolean;
}): Promise<LeadProfile | null> {
  const db = getDb();
  if (!db) return null;

  const telefone = digits(opts.wa_id);
  if (!telefone) return null;
  const eid = crmEmpresaId();
  const now = Timestamp.now();
  const nome = emptyToNull(opts.name, 120);
  const origem = resolveOrigem(opts.history, opts.referral);
  const jaTemConta = Boolean(opts.jaTemConta) || leadHasAccount(opts.history);

  const leadId = await db.runTransaction(async (tx) => {
    let q: Query = db.collection("leads").where("telefone", "==", telefone);
    if (eid) q = q.where("empresa_id", "==", eid);
    const snap = await tx.get(q.limit(2));
    if (snap.empty) {
      const ref = db.collection("leads").doc();
      const data: DocumentData = {
        nome,
        telefone,
        empresa: null,
        segmento: null,
        demanda: null,
        volume: null,
        urgencia: "media",
        sentimento: "neutro",
        nota: 5,
        origem,
        etapa: "novo",
        resumo: null,
        handoff: Boolean(opts.handoff),
        proximo_passo: null,
        data_proximo_passo: null,
        responsavel: null,
        created_at: now,
        updated_at: now,
      };
      if (eid) data.empresa_id = eid;
      else data.empresa_id = null;
      if (opts.handoff) data.etapa = "qualificando";
      if (opts.etapa === "perdido") data.etapa = "perdido";
      else if (opts.etapa === "qualificando") data.etapa = "qualificando";
      if (opts.referral) data.anuncio = anuncioDoc(opts.referral);
      if (jaTemConta) data.ja_tem_conta = true;
      tx.set(ref, sanitizeEnums(data));
      return ref.id;
    }
    const doc = snap.docs[0];
    const cur = doc.data();
    const updates: DocumentData = { updated_at: now };
    if (!isSet(cur.nome) && nome) updates.nome = nome;
    if ((!cur.origem || cur.origem === "outro") && origem !== "outro") updates.origem = origem;
    if (!hasAnuncio(cur.anuncio) && opts.referral) updates.anuncio = anuncioDoc(opts.referral);
    if (opts.handoff) {
      updates.handoff = true;
      if (!cur.etapa || cur.etapa === "novo") updates.etapa = "qualificando";
      else if (canAdvanceEtapa(cur.etapa, "qualificando")) updates.etapa = "qualificando";
    }
    if (jaTemConta) updates.ja_tem_conta = true;
    if (opts.etapa === "perdido") {
      updates.etapa = "perdido";
    } else if (opts.etapa === "qualificando") {
      if (!cur.etapa || cur.etapa === "novo" || canAdvanceEtapa(cur.etapa, "qualificando")) {
        updates.etapa = "qualificando";
      }
    }
    tx.update(doc.ref, sanitizeEnums(updates));
    return doc.id;
  });

  if (opts.inbound) {
    await addInteracao(leadId, "whatsapp_entrada", opts.inbound, opts.referral);
  }
  if (opts.outbound) {
    await addInteracao(leadId, "whatsapp_saida", opts.outbound);
  }
  if (opts.notaTexto) {
    await addInteracao(leadId, "nota", opts.notaTexto);
  }

  if (!opts.skipExtract && shouldExtract(opts.history, Boolean(opts.handoff))) {
    try {
      const extracted = await extractCrmProfile(opts.history);
      if (extracted) await applyExtraction(leadId, extracted, opts.history, Boolean(opts.handoff));
    } catch (e) {
      console.error("crm extract failed", e);
    }
  }

  const latest = await db.collection("leads").doc(leadId).get();
  const d = latest.data() || {};
  return {
    id: leadId,
    nome: d.nome ?? nome,
    segmento: d.segmento ?? null,
    demanda: d.demanda ?? null,
    nota: d.nota ?? null,
    sentimento: d.sentimento ?? null,
    empresa: d.empresa ?? null,
    resumo: d.resumo ?? null,
    urgencia: d.urgencia ?? null,
    volume: d.volume ?? null,
    etapa: d.etapa ?? null,
    handoff: Boolean(d.handoff),
    anuncio: toAdReferral(d.anuncio) ?? opts.referral ?? null,
  };
}

/** Stamp the 6h team-notice window on the lead. Never writes a phone into the doc id. */
export async function recordHandoffNotified(leadId: string, at: number): Promise<void> {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(leadId) || /^\d{8,}$/.test(leadId)) return;
  const db = getDb();
  if (!db) return;
  await db.collection("leads").doc(leadId).set(
    { handoff_notified_at: at, updated_at: Timestamp.now() },
    { merge: true },
  );
}

async function applyExtraction(
  leadId: string,
  extracted: Awaited<ReturnType<typeof extractCrmProfile>> & {},
  history: ChatMessage[],
  handoff: boolean,
) {
  const db = getDb();
  if (!db || !extracted) return;
  const ref = db.collection("leads").doc(leadId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const cur = snap.data() || {};
    const updates: DocumentData = { updated_at: Timestamp.now() };
    if (extracted.empresa && !isSet(cur.empresa)) updates.empresa = extracted.empresa;
    else if (extracted.empresa) updates.empresa = extracted.empresa;
    if (extracted.segmento) updates.segmento = extracted.segmento;
    if (extracted.demanda) updates.demanda = extracted.demanda;
    if (extracted.volume) updates.volume = extracted.volume;
    if (extracted.urgencia) updates.urgencia = extracted.urgencia;
    if (extracted.sentimento) updates.sentimento = extracted.sentimento;
    if (extracted.nota != null) updates.nota = extracted.nota;
    if (extracted.resumo) updates.resumo = extracted.resumo;
    if (handoff) {
      updates.handoff = true;
      if (!cur.etapa || cur.etapa === "novo") updates.etapa = "qualificando";
    }
    const agreed =
      extracted.calendly_agendado ||
      (Boolean(SCHEDULING_LINK) && history.some((m) => m.role === "assistant" && m.content.includes(SCHEDULING_LINK)) &&
        /vou agendar|j[aá] agendei|agendei|pode ser|vamos marcar|ok,? (vou|vamos) agend/i.test(
          history.filter((m) => m.role === "user").slice(-2).map((m) => m.content).join(" "),
        ));
    if (agreed && !isSet(cur.proximo_passo)) {
      updates.proximo_passo = "Conversa agendada com a equipe do Oráculo Cultural";
    }
    // never touch responsavel or an already-set proximo_passo
    tx.update(ref, sanitizeEnums(updates));
  });
}

async function addInteracao(
  leadId: string,
  tipo: "whatsapp_entrada" | "whatsapp_saida" | "nota",
  conteudo: string,
  referral?: AdReferral | null,
) {
  const db = getDb();
  if (!db) return;
  const tipoOk = clampInteracaoTipo(tipo);
  if (!tipoOk) return;
  const data: DocumentData = {
    lead_id: leadId,
    tipo: tipoOk,
    conteudo: (conteudo || "").slice(0, 4000),
    created_at: Timestamp.now(),
  };
  if (referral) data.anuncio = anuncioDoc(referral);
  const eid = crmEmpresaId();
  if (eid) data.empresa_id = eid;
  else data.empresa_id = null;
  await db.collection("interacoes").add(data);
}

function emptyToNull(v: string | undefined | null, max: number): string | null {
  if (v == null) return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
}

export async function syncCrmSafe(opts: Parameters<typeof upsertLeadAndLog>[0]): Promise<LeadProfile | null> {
  try {
    return await upsertLeadAndLog(opts);
  } catch (e) {
    console.error("crm sync failed", e);
    return null;
  }
}

export { findLeadRef };
