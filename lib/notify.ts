import type { LeadProfile } from "./crm.js";
import { isHandoffEnabled } from "./flags.js";
import { formatHandoffNotification, formatTeamWhatsAppNotice, teamNoticeDue } from "./handoff.js";
import type { Handoff } from "./store.js";
import { sendText } from "./whatsapp.js";

const digits = (s: string) => s.replace(/\D/g, "");

/** Team inbox. HANDOFF_NOTIFY_WHATSAPP wins; HANDOFF_NOTIFY_WA stays as the old name. */
export function notifyNumber() {
  return digits(process.env.HANDOFF_NOTIFY_WHATSAPP || process.env.HANDOFF_NOTIFY_WA || "");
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

export type NotifyResult = {
  channel: "whatsapp" | "email" | "log";
  skippedSelf?: boolean;
  skippedRecent?: boolean;
  error?: string;
  emailed?: boolean;
  /** Set only when the team WhatsApp was actually sent. Persist this. */
  notifiedAt?: number;
};

export type TeamNoticeContext = {
  send?: (to: string, text: string) => Promise<unknown>;
  sendEmail?: (subject: string, body: string) => Promise<boolean>;
  now?: number;
  lastNotifiedAt?: number;
  leadId?: string;
  motivo?: string;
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

export async function notifyHandoff(
  h: Handoff,
  profile?: LeadProfile | null,
  ctx: TeamNoticeContext = {},
): Promise<NotifyResult> {
  const now = ctx.now ?? Date.now();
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
    leadId: ctx.leadId || profile?.id || null,
  };
  console.log("[handoff]", JSON.stringify(payload));

  let emailed = false;
  if (isHandoffEnabled()) {
    const reason = (safeLeadText(ctx.motivo) || safeLeadText(h.summary) || h.trigger || "handoff").slice(0, 200);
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
      emailed = await (ctx.sendEmail ?? sendHandoffEmail)(note.subject, note.body);
    } catch (e) {
      console.error("[handoff] email notify failed", e);
    }
  }

  const to = notifyNumber();
  if (!to) {
    console.log("[handoff] WhatsApp notify skipped: HANDOFF_NOTIFY_WHATSAPP empty");
    return { channel: emailed ? "email" : "log", emailed };
  }
  if (!teamNoticeDue(ctx.lastNotifiedAt, now)) {
    console.log("[handoff] WhatsApp notify skipped: within 6h");
    return { channel: emailed ? "email" : "log", emailed, skippedRecent: true };
  }
  if (isSelfNotify(h.wa_id)) {
    console.log("[handoff] WhatsApp notify skipped: same number as the lead");
    return { channel: emailed ? "email" : "log", emailed, skippedSelf: true };
  }

  const motivo = safeLeadText(ctx.motivo) || safeLeadText(h.summary);
  const text = formatTeamWhatsAppNotice({
    nome: h.name || profile?.nome,
    telefone: h.wa_id,
    motivo,
    ultimaMensagem: safeLeadText(h.trigger),
    leadId: ctx.leadId || profile?.id,
  });
  try {
    await (ctx.send ?? sendText)(to, text);
    console.log("[handoff] WhatsApp notify sent");
    return { channel: "whatsapp", emailed, notifiedAt: now };
  } catch (e) {
    console.error("[handoff] WhatsApp notify failed", e);
    return { channel: emailed ? "email" : "log", emailed, error: "notify_failed" };
  }
}
