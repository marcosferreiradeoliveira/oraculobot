import type { LeadProfile } from "./crm.js";
import { isHandoffEnabled } from "./flags.js";
import { formatHandoffNotification } from "./handoff.js";
import { adNoticeLine } from "./referral.js";
import type { Handoff } from "./store.js";
import { sendText } from "./whatsapp.js";

const digits = (s: string) => s.replace(/\D/g, "");

export function notifyNumber() {
  return digits(process.env.HANDOFF_NOTIFY_WA || "");
}

/** Same person as the lead — don't ping the conversation being tested. */
export function isSelfNotify(wa_id: string) {
  const to = notifyNumber();
  const from = digits(wa_id);
  return Boolean(to && from && (to === from || to.endsWith(from) || from.endsWith(to)));
}

/** True when a string looks like a raw internal/API error, not a lead summary. */
export function looksLikeInternalError(s?: string | null): boolean {
  if (!s) return false;
  return /IA indisponível|AI_RetryError|AI_APICallError|APICallError|RESOURCE_EXHAUSTED|generativelanguage\.googleapis|Failed after\s*\d+\s*attempts|exceeded your current quota|rate-limits?|quota exceeded|ECONNRESET|stack:?\s*Error/i.test(s);
}

export function safeLeadText(s?: string | null): string | null {
  const t = (s ?? "").trim();
  if (!t || looksLikeInternalError(t)) return null;
  return t;
}

export function formatHandoffMessage(h: Handoff, profile?: LeadProfile | null) {
  const name = h.name || profile?.nome || "sem nome";
  const when = new Date(h.timestamp).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const demanda = safeLeadText(profile?.demanda);
  const resumo = safeLeadText(profile?.resumo) || safeLeadText(h.summary);
  const lines = [
    "Novo contato pediu para falar com a equipe no WhatsApp do Oráculo Cultural.",
    "",
    `Nome: ${name}`,
    `WhatsApp: ${h.wa_id}`,
    `Quando: ${when} (horário de Brasília)`,
  ];
  if (safeLeadText(profile?.empresa)) lines.push(`Organização: ${profile!.empresa}`);
  lines.push(`Linguagem: ${safeLeadText(profile?.segmento) || "ainda não informada"}`);
  lines.push(`Demanda: ${demanda || "ainda não analisado"}`);
  lines.push(`Nota: ${profile?.nota != null ? `${profile.nota}/10` : "—"}`);
  lines.push(`Sentimento: ${safeLeadText(profile?.sentimento) || "—"}`);
  if (resumo && resumo !== demanda) lines.push(`Resumo: ${resumo}`);
  lines.push(`Última mensagem: ${h.trigger || "—"}`);
  const adLine = adNoticeLine(h.referral || profile?.anuncio);
  if (adLine) lines.push(adLine);
  return lines.join("\n");
}

export type NotifyResult = {
  channel: "whatsapp" | "email" | "log";
  skippedSelf?: boolean;
  error?: string;
  emailed?: boolean;
};

async function sendHandoffEmail(subject: string, body: string): Promise<boolean> {
  const to = (process.env.HANDOFF_NOTIFY_EMAIL || "").trim();
  const from = (process.env.HANDOFF_NOTIFY_FROM || "").trim();
  const key = (process.env.BREVO_API_KEY || "").trim();
  if (!to || !from || !key) return false;
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": key, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      sender: { email: from, name: "Oráculo Cultural" },
      to: [{ email: to }],
      subject,
      textContent: body,
    }),
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    throw new Error(`brevo smtp ${res.status} ${raw.slice(0, 180)}`);
  }
  return true;
}

export async function notifyHandoff(h: Handoff, profile?: LeadProfile | null): Promise<NotifyResult> {
  const payload = {
    wa_id: h.wa_id,
    name: h.name,
    summary: safeLeadText(h.summary),
    trigger: h.trigger,
    timestamp: h.timestamp,
    segmento: safeLeadText(profile?.segmento),
    demanda: safeLeadText(profile?.demanda),
    nota: profile?.nota ?? null,
    sentimento: safeLeadText(profile?.sentimento),
  };
  console.log("[handoff]", JSON.stringify(payload));

  if (isHandoffEnabled()) {
    const reason = (h.summary || h.trigger || "handoff").slice(0, 200);
    const note = formatHandoffNotification({
      whenIso: h.timestamp,
      reason,
      trigger: h.trigger || "",
      segmento: safeLeadText(profile?.segmento),
      demanda: safeLeadText(profile?.demanda),
      etapa: profile?.etapa ?? "qualificando",
      nome: h.name || profile?.nome,
      whatsapp: h.wa_id,
    });
    try {
      const emailed = await sendHandoffEmail(note.subject, note.body);
      if (emailed) {
        // Also keep the existing WhatsApp path if a notify number is configured.
        const to = notifyNumber();
        if (to && !isSelfNotify(h.wa_id)) {
          try {
            await sendText(to, note.body);
            return { channel: "whatsapp", emailed: true };
          } catch (e) {
            console.error("[handoff] WhatsApp notify failed", e);
            return { channel: "email", emailed: true, error: "notify_failed" };
          }
        }
        return { channel: "email", emailed: true };
      }
    } catch (e) {
      console.error("[handoff] email notify failed", e);
    }
  }

  const to = notifyNumber();
  if (!to) return { channel: "log" };
  if (isSelfNotify(h.wa_id)) {
    console.log("[handoff] WhatsApp notify skipped: same number as the lead");
    return { channel: "log", skippedSelf: true };
  }
  try {
    await sendText(to, formatHandoffMessage(h, profile));
    console.log("[handoff] WhatsApp notify sent");
    return { channel: "whatsapp" };
  } catch (e) {
    console.error("[handoff] WhatsApp notify failed", e);
    return { channel: "log", error: "notify_failed" };
  }
}
