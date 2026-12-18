import type { ConversaOrigem } from "./referral.js";

export const UTM_SOURCE = "whatsapp";
export const UTM_MEDIUM = "bot";

export function utmCampaignFor(origem: ConversaOrigem): "ctwa_nov26" | "organico" {
  return origem === "anuncio_whatsapp" ? "ctwa_nov26" : "organico";
}

const HOST_RE = /^(?:https?:\/\/)?(?:www\.)?oraculocultural\.com\.br/i;

/** True if this token is an Oráculo Cultural URL (with or without scheme). */
export function isOraculoUrl(raw: string): boolean {
  return HOST_RE.test(raw.trim());
}

/**
 * Add utm_source=whatsapp, utm_medium=bot and utm_campaign (ctwa_nov26 | organico)
 * to an Oráculo URL. Idempotent: running twice with the same origem yields the same URL.
 * Existing non-UTM query params are preserved; our three UTM keys are set (or refreshed) in place.
 */
/** Firestore id. A phone number never qualifies. */
export function safeLeadId(leadId: string | undefined | null): string | null {
  const id = (leadId || "").trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) return null;
  if (/^\d{8,}$/.test(id)) return null;
  return id;
}

export function withOraculoUtms(raw: string, origem: ConversaOrigem, leadId?: string): string {
  const trimmed = raw.trim();
  if (!isOraculoUrl(trimmed)) return raw;
  const hadScheme = /^https?:\/\//i.test(trimmed);
  const hadWww = /^(?:https?:\/\/)?www\./i.test(trimmed);
  const absolute = hadScheme ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(absolute);
  } catch {
    return raw;
  }
  if (!/(?:^|\.)oraculocultural\.com\.br$/i.test(url.hostname)) return raw;
  url.searchParams.set("utm_source", UTM_SOURCE);
  url.searchParams.set("utm_medium", UTM_MEDIUM);
  url.searchParams.set("utm_campaign", utmCampaignFor(origem));
  const lead = safeLeadId(leadId);
  if (lead && /\/comece$/i.test(url.pathname)) url.searchParams.set("lead_id", lead);
  let out = url.toString();
  if (!hadScheme) out = out.replace(/^https:\/\//i, "");
  if (!hadWww) out = out.replace(/^(https?:\/\/)?www\./i, "$1");
  return out;
}

const LINK_RE = /(?:https?:\/\/)?(?:www\.)?oraculocultural\.com\.br(?:\/[^\s<>"'\]\)]*)?/gi;

/** Rewrite every oraculocultural.com.br link in free text. Idempotent. */
export function applyOraculoUtms(text: string, origem: ConversaOrigem, leadId?: string): string {
  return text.replace(LINK_RE, (match) => {
    let core = match;
    let tail = "";
    while (/[.,;:!?]$/.test(core)) {
      tail = core.slice(-1) + tail;
      core = core.slice(0, -1);
    }
    return withOraculoUtms(core, origem, leadId) + tail;
  });
}
