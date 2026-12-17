/** Click-to-WhatsApp (CTWA) referral from a WhatsApp Cloud API inbound message. */

export type AdReferral = {
  source_id: string | null;
  source_type: string | null;
  source_url: string | null;
  headline: string | null;
  ctwa_clid: string | null;
  recebido_em: string; // ISO-8601
};

function emptyToNull(v: unknown, max: number): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

export function parseReferral(raw: unknown): AdReferral | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const source_id = emptyToNull(r.source_id, 128);
  const source_type = emptyToNull(r.source_type, 64);
  const source_url = emptyToNull(r.source_url, 2000);
  const headline = emptyToNull(r.headline, 300);
  const ctwa_clid = emptyToNull(r.ctwa_clid, 512);
  if (!source_id && !source_type && !source_url && !headline && !ctwa_clid) return null;
  return {
    source_id,
    source_type,
    source_url,
    headline,
    ctwa_clid,
    recebido_em: new Date().toISOString(),
  };
}

/** Closest valid CRM origem: instagram if the ad clearly came from Instagram; otherwise outro (e.g. Facebook). */
export function origemFromReferral(r: AdReferral | null | undefined): "instagram" | "outro" {
  if (!r) return "outro";
  const blob = `${r.source_url || ""} ${r.source_type || ""}`.toLowerCase();
  if (/(instagram|instagr\.am|ig\.me)\b/.test(blob)) return "instagram";
  return "outro";
}

/** Line for the team's handoff notice, or null if there is no ad attribution. */
export function adNoticeLine(r: AdReferral | null | undefined): string | null {
  if (!r) return null;
  const label = (r.headline || r.source_id || "").trim();
  if (!label) return "Veio do anúncio";
  return `Veio do anúncio: ${label}`;
}

export function hasAnuncio(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return Boolean(
    (o.source_id && String(o.source_id).trim()) ||
      (o.source_url && String(o.source_url).trim()) ||
      (o.headline && String(o.headline).trim()) ||
      (o.ctwa_clid && String(o.ctwa_clid).trim()),
  );
}

/** Pre-filled Click-to-WhatsApp messages. The second is the arrival button that asks to evaluate. */
export const PREFILLED_CTWA_TEXT =
  "Oi! Quero ajuda para encontrar editais para o meu projeto cultural.";

export const PREFILLED_CTWA_AVALIAR_TEXT =
  "Oi! Quero avaliar meu projeto no Oráculo.";

const PREFILLED_CTWA_TEXTS = [PREFILLED_CTWA_TEXT, PREFILLED_CTWA_AVALIAR_TEXT];

export type ConversaOrigem = "anuncio_whatsapp" | "outro";

/** Lowercase, strip accents and punctuation, collapse whitespace. */
export function normalizeMessage(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isPrefilledCtwaMessage(text: string | null | undefined): boolean {
  if (!text) return false;
  const normalized = normalizeMessage(text);
  return PREFILLED_CTWA_TEXTS.some((phrase) => normalizeMessage(phrase) === normalized);
}

/**
 * Branch for the attendant prompt.
 * anuncio_whatsapp if first-touch referral exists OR the first inbound text
 * matches the pre-filled CTWA message (normalized); otherwise outro.
 */
export function detectOrigem(opts: {
  referral?: AdReferral | null;
  firstInboundText?: string | null;
}): ConversaOrigem {
  if (opts.referral) return "anuncio_whatsapp";
  if (isPrefilledCtwaMessage(opts.firstInboundText)) return "anuncio_whatsapp";
  return "outro";
}
