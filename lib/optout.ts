/** Shared opt-out / campaign-button helpers for inbound WhatsApp text. */

export const OPT_OUT_CONFIRMATION =
  "Tudo bem. Não vou te mandar mais mensagens deste tipo. Se quiser falar comigo de novo, é só escrever aqui.";

export const EDITAIS_CTA = "Quero ver editais";
export const NO_INTEREST_CTA = "Não tenho interesse";

/** SAIR as a whole word (the template footer instruction). */
const SAIR_RE = /(^|[^a-zà-ÿ])sair([^a-zà-ÿ]|$)/i;
const NO_INTEREST_RE = /^n[aã]o tenho interesse[.!]?\s*$/i;
const EDITAIS_CTA_RE = /^quero ver editais[.!]?\s*$/i;

export function isOptOutText(text: string): boolean {
  const t = (text || "").trim();
  if (!t) return false;
  return NO_INTEREST_RE.test(t) || SAIR_RE.test(t);
}

export function isEditaisCta(text: string): boolean {
  return EDITAIS_CTA_RE.test((text || "").trim());
}
