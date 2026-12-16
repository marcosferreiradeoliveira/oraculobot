import type { Qualification } from "./catalog.js";
import type { ChatMessage } from "./store.js";

/**
 * Public aicrm booking URL lives at https://buildaicrm.web.app/agendar/{slug}.
 * Only the Build AI tenant slug (buildaidev) exists today. Oráculo has no slug yet.
 * Never default to the Build AI page. Set DEMO_BOOKING_URL after the Oráculo agenda is created.
 */
export function demoBookingUrl(): string {
  return (process.env.DEMO_BOOKING_URL || process.env.SCHEDULING_LINK || "").trim();
}

/** Exact proposed text. `{URL}` is replaced by demoBookingUrl(). Used only when DEMO_OFFER_ENABLED=1. */
export const DEMO_OFFER_TEMPLATE =
  "Se quiser, dá para marcar uma conversa rápida com a equipe e ver o Oráculo na prática: {URL}\n\nÉ só escolher um horário.";

export function formatDemoOfferMessage(url = demoBookingUrl()): string | null {
  const link = (url || "").trim();
  if (!link) return null;
  return DEMO_OFFER_TEMPLATE.replace("{URL}", link);
}

export function alreadyOfferedDemo(history: ChatMessage[]): boolean {
  const needle = "marcar uma conversa rápida com a equipe e ver o Oráculo na prática";
  return history.some((m) => m.role === "assistant" && (m.content || "").includes(needle));
}

const WRITTEN_PROJECT_RE =
  /\b(j[aá] (est[aá]|ta) escrito|projeto escrito|j[aá] contemplad[oa]|contemplado por um edital|pronto para (inscrever|enviar|avaliar))\b/i;
const INTENT_RE =
  /\b(quero (me )?cadastrar|criar (minha |a )?conta|avaliar (o )?projeto|quero come[cç]ar|marcar (uma )?(demo|demonstra[cç][aã]o|reuni[aã]o|conversa)|agendar|consultoria|planos?|pre[cç]os?)\b/i;

/**
 * Mature lead: already past área+UF (or already received editais), and either
 * has a written/contemplated project or asked to start, evaluate, book or talk commercial.
 * "Hip hop" + "SP" alone is not enough.
 */
export function isMatureLead(history: ChatMessage[], q: Qualification, opts?: { deliveredEditais?: boolean }): boolean {
  const ready = Boolean(q.area && q.uf) || Boolean(opts?.deliveredEditais);
  if (!ready) return false;
  const userText = history
    .filter((m) => m.role === "user")
    .map((m) => m.content)
    .join("\n");
  if (q.phase === "escrito" || WRITTEN_PROJECT_RE.test(userText)) return true;
  if (INTENT_RE.test(userText)) return true;
  return false;
}

export function shouldOfferDemo(opts: {
  history: ChatMessage[];
  qualification: Qualification;
  deliveredEditais?: boolean;
  bookingUrl?: string;
}): boolean {
  if (!formatDemoOfferMessage(opts.bookingUrl)) return false;
  if (alreadyOfferedDemo(opts.history)) return false;
  return isMatureLead(opts.history, opts.qualification, { deliveredEditais: opts.deliveredEditais });
}
