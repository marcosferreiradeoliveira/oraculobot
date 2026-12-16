import { generateWithFallback } from "./llm.js";
import { safeLeadText } from "./notify.js";
import type { ChatMessage } from "./store.js";

export type CrmExtraction = {
  empresa: string | null;
  segmento: string | null;
  demanda: string | null;
  volume: string | null;
  urgencia: "baixa" | "media" | "alta" | null;
  sentimento: "positivo" | "neutro" | "negativo" | null;
  nota: number | null;
  resumo: string | null;
  calendly_agendado: boolean;
};

const EXTRACT_PROMPT = `Você analisa uma conversa de WhatsApp entre a assistente virtual do Oráculo Cultural e uma pessoa interessada (produtora/produtor cultural, artista, coletivo ou instituição).
Extraia um JSON com o perfil do lead. Responda SOMENTE um objeto JSON, sem markdown e sem texto extra, neste formato:
{"empresa":string|null,"segmento":string|null,"demanda":string|null,"volume":string|null,"urgencia":"baixa"|"media"|"alta"|null,"sentimento":"positivo"|"neutro"|"negativo"|null,"nota":number|null,"resumo":string|null,"calendly_agendado":boolean}

Regras:
- Use só o que está na conversa. Se não souber, use null. Não invente.
- empresa: nome da organização, coletivo, produtora ou instituição do contato, se tiver sido dito.
- segmento: linguagem ou área cultural do projeto (ex.: música, teatro, audiovisual, artes visuais, literatura, patrimônio).
- demanda: o que a pessoa quer (ex.: achar edital, avaliar projeto para um edital específico), em até 2 frases (máx. 500 caracteres).
- volume: edital de interesse, cidade/estado ou quantidade de projetos mencionados (ex.: "3 projetos, edital da Lei Paulo Gustavo em SP").
- urgencia: só baixa, media ou alta, com base no que a pessoa disse. Sem sinal, null.
- sentimento: positivo, neutro ou negativo em relação à conversa/proposta.
- nota: inteiro de 0 a 10 com o interesse/fit percebido (5 = neutro).
- resumo: resumo objetivo em português, máx. 1500 caracteres, para a equipe do Oráculo Cultural.
- calendly_agendado: true só se o link de agendamento foi enviado E a pessoa concordou em agendar ou disse que já agendou.
- Nunca inclua preço ou valores de planos.
- Não invente editais, prazos ou valores que não apareceram na conversa.`;

function parseJsonObject(text: string): any | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

const URGENCIA = new Set(["baixa", "media", "alta"]);
const SENTIMENTO = new Set(["positivo", "neutro", "negativo"]);
function normEnum(v: unknown) {
  return String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function fallbackExtract(history: ChatMessage[]): CrmExtraction {
  const user = history.filter((m) => m.role === "user").map((m) => m.content).join("\n");
  const all = history.map((m) => m.content).join("\n");
  const lower = user.toLowerCase();
  let segmento: string | null = null;
  if (/m[uú]sica|show|banda|[aá]lbum|disco/.test(lower)) segmento = "música";
  else if (/teatro|espet[aá]culo|dan[çc]a|circo/.test(lower)) segmento = "artes cênicas";
  else if (/audiovisual|filme|curta|document[aá]rio|cinema/.test(lower)) segmento = "audiovisual";
  else if (/literatura|livro|publica[çc][aã]o/.test(lower)) segmento = "literatura";
  else if (/exposi[çc][aã]o|artes visuais|pintura|fotografia/.test(lower)) segmento = "artes visuais";
  else if (/patrim[oô]nio|museu|mem[oó]ria/.test(lower)) segmento = "patrimônio";
  const vol = user.match(/\b\d+\s+projetos?\b/i);
  const urgencia = /\burgent[ei]|com urg[eê]ncia|o quanto antes|preciso j[aá]\b/i.test(user)
    ? "alta"
    : /\bsem pressa|quando der\b/i.test(user)
      ? "baixa"
      : null;
  const demanda = user
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length > 30 && !/ol[aá]|vim pelo site/i.test(s))
    .sort((a, b) => b.length - a.length)[0]?.slice(0, 500) ?? null;
  const calendly_agendado =
    /(calendly|agend)/i.test(all) && /vou agendar|j[aá] agendei|agendei|pode ser/i.test(user);
  const resumoParts = [segmento, vol?.[0], urgencia === "alta" ? "urgência alta" : null, demanda].filter(Boolean);
  return {
    empresa: null,
    segmento,
    demanda,
    volume: vol ? vol[0].trim().slice(0, 120) : null,
    urgencia,
    sentimento: /p[eé]ssimo|horr[ií]vel|insatisfeit/i.test(user) ? "negativo" : "neutro",
    nota: urgencia === "alta" ? 8 : 5,
    resumo: resumoParts.length ? resumoParts.join(" — ").slice(0, 2000) : null,
    calendly_agendado,
  };
}

export async function extractCrmProfile(history: ChatMessage[]): Promise<CrmExtraction | null> {
  const fallback = fallbackExtract(history);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return fallback;
  try {
  // Gemini rejects chats that end on a model turn; send the transcript as one user message.
  const transcript = history
    .map((m) => `${m.role === "user" ? "Cliente" : "Assistente"}: ${m.content}`)
    .join("\n");
  const { text } = await generateWithFallback({
    system: EXTRACT_PROMPT,
    messages: [{ role: "user", content: `Conversa:\n${transcript}` }],
    maxOutputTokens: 2000,
    temperature: 0.2,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(20_000),
    providerOptions: {
      google: {
        thinkingConfig: { thinkingBudget: 0 },
        structuredOutputs: true,
      },
    },
  });
  if (!text?.trim()) {
    console.error("crm extract empty response");
    return fallback;
  }
  const raw = parseJsonObject(text);
  if (!raw || typeof raw !== "object") {
    console.error("crm extract parse failed", text.slice(0, 180));
    return fallback;
  }
  const str = (v: unknown, max: number) => {
    if (v == null) return null;
    const s = String(v).trim();
    return s ? s.slice(0, max) : null;
  };
  let nota: number | null = null;
  if (typeof raw.nota === "number" && Number.isFinite(raw.nota)) {
    nota = Math.max(0, Math.min(10, Math.round(raw.nota)));
  }
  const urgenciaNorm = normEnum(raw.urgencia);
  const urgencia = URGENCIA.has(urgenciaNorm) ? (urgenciaNorm as CrmExtraction["urgencia"]) : null;
  const sentimentoNorm = normEnum(raw.sentimento);
  const sentimento = SENTIMENTO.has(sentimentoNorm) ? (sentimentoNorm as CrmExtraction["sentimento"]) : null;
  const gemini: CrmExtraction = {
    empresa: str(raw.empresa, 120),
    segmento: str(raw.segmento, 120),
    demanda: safeLeadText(str(raw.demanda, 500)),
    volume: str(raw.volume, 120),
    urgencia,
    sentimento,
    nota,
    resumo: safeLeadText(str(raw.resumo, 2000)),
    calendly_agendado: raw.calendly_agendado === true,
  };
    return {
      empresa: gemini.empresa ?? fallback.empresa,
      segmento: gemini.segmento ?? fallback.segmento,
      demanda: gemini.demanda ?? fallback.demanda,
      volume: gemini.volume ?? fallback.volume,
      urgencia: gemini.urgencia ?? fallback.urgencia,
      sentimento: gemini.sentimento ?? fallback.sentimento,
      nota: gemini.nota ?? fallback.nota,
      resumo: gemini.resumo ?? fallback.resumo,
      calendly_agendado: gemini.calendly_agendado || fallback.calendly_agendado,
    };
  } catch (e) {
    console.error("crm extract failed", String(e).slice(0, 200));
    return fallback;
  }
}
