/**
 * Active next-step CTAs. Fernanda should never close with a goodbye
 * ("qualquer coisa é só chamar") and always point to a concrete step:
 * /comece, an Oráculo edital page, or (if mature) the demo link.
 */
import { extractQualification } from "./catalog.js";
import { NO_CHAT_EVALUATION_TEXT } from "./noEdital.js";
import { isDemoOfferEnabled, isHandoffEnabled } from "./flags.js";
import { HANDOFF_TEAM_LINK } from "./handoff.js";
import type { ChatMessage } from "./store.js";
import { formatDemoOfferMessage, shouldOfferDemo } from "./demoOffer.js";

export const COMECE_PATH = "oraculocultural.com.br/comece";

export const COMECE_CTA_LINE =
  "São 6 avaliações grátis, sem cartão: oraculocultural.com.br/comece";

/** Short ack, thanks, sticker or end-of-conversation close. Always includes /comece. */
export const ACK_CTA_TEXT =
  "Que bom! O próximo passo é cadastrar o projeto no Oráculo pra IA avaliar. Entra no link, cria a conta com o Google, toca na caixa e cola ou digita um resumo curto (o que é, onde acontece e quanto precisa captar). São 6 avaliações grátis, sem cartão: oraculocultural.com.br/comece";

/** Later ack, after the step-by-step was already sent. Still a concrete CTA, never a goodbye. */
export const ACK_CTA_SHORT_TEXT =
  "Pra avaliar o projeto, cadastra neste link. São 6 avaliações grátis, sem cartão: oraculocultural.com.br/comece";

/** Copy/paste or cadastro struggle: simple steps, then offer a human if they still struggle. */
export const PASTE_HELP_TEXT =
  "Sem problema, eu te mostro o passo a passo:\n\n1. Entra neste link e cria a conta com o Google: oraculocultural.com.br/comece\n2. Toca na caixa para enviar o projeto.\n3. Digita ou cola um resumo curto: o que é o projeto, onde acontece e quanto precisa captar.\n\nSão 6 avaliações grátis, sem cartão. Se ainda ficar difícil, me fala que eu te passo para alguém da equipe.";

export function formatPasteHelpStillStuck(): string {
  const team = isHandoffEnabled()
    ? `Sem problema, eu te passo para alguém da equipe te ajudar neste passo: ${HANDOFF_TEAM_LINK}`
    : "Sem problema, eu chamo alguém da equipe do Oráculo pra te ajudar neste passo.";
  return `${team}\n\nEnquanto isso, o cadastro do projeto está neste link, com 6 avaliações grátis, sem cartão: oraculocultural.com.br/comece`;
}

/** 16/12 09:59 (Marcos): link de projeto recebe o texto aprovado de "não avalio por aqui", sem resumo. */
export const URL_SHARE_TEXT = NO_CHAT_EVALUATION_TEXT;

/** Caminho antigo, não usado pelo bot desde 16/12 (mídia usa formatMediaOnlyTextReply). Mantido sem resumo. */
export const MEDIA_SHARE_TEXT =
  "Recebi, mas eu não consigo ver imagem nem ouvir áudio por aqui. Me conta em texto, rapidinho: qual é a área do projeto?";

const PLACEHOLDER_RE = /^\[(figurinha|imagem|documento|audio|v[ií]deo|arquivo)\]$/i;

const SHORT_ACK_RE =
  /^(ok|okay|okey|perfeito|combinado|legal|blz|beleza|show|top|certo|fechado|entendi|tranquilo|obrigad[oa]|obg|vlw|valeu|grat[oa]|brigad[oa]|ok grato|ok[,!.\s]*obrigad[oa]|ok[,!.\s]*grat[oa]|valeu[,!.\s]*obrigad[oa]|uhum|aham|sim|isso|isso a[ií]|t[aá]|t[aá] bom|ta bom|pode ser|👍|👌|✅|🙏|🙌|👏)[.!,]*$/i;

const THANKS_RE =
  /\b((ok|ola|oi|tudo bem)[,!.\s]*)?(muito\s+)?(obrigad[oa]s?|obg|vlw|valeu|grat[oa]|brigad[oa])\b/i;

const PASTE_STRUGGLE_RE =
  /\b(n[aã]o sei colar|n[aã]o (consigo|dou conta de) colar|como (que )?(eu )?col[oa]|como (fa[cç]o|fazer) pra colar|n[aã]o sei copiar|n[aã]o (consigo|sei) (enviar|mandar|colar|cadastrar|criar (a |minha )?conta)|como (cadastro|cadastrar|envio|enviar|colo) (o projeto|o texto)|travou (no cadastro|na conta|no site)|n[aã]o sei (usar|entrar no) (o )?site|como cria (a |minha )?conta)\b/i;

const ALREADY_SENT_RE = /\b(j[aá] (mandei|enviei|subi|colei|mandei l[aá]|enviei l[aá]|pus l[aá]|mando(u)?))\b/i;

const STILL_STUCK_RE =
  /\b(ainda (n[aã]o )?(consigo|deu|rolou)|contin(ua|uo) sem (conseguir|colar)|n[aã]o (deu|rolou)|mesmo assim (n[aã]o|num)|ainda (est[aá]|to|t[oô]|fico) (com )?dificuldade|n[aã]o consegui)\b/i;

const REWRITE_ASK_RE =
  /\b((monta|monte|escreve|escreva|prepara|prepare|faz|fa[cç]a|gera|gere|passa|passe|manda|mande) (aqui )?(um |o )?resumo|pronto pra colar|((pode|poderia|consegue|d[aá] pra) )?(montar|escrever|passar|fazer|mandar|preparar|gerar) (aqui )?(um |o )?resumo|(me )?(faz|manda|passa|d[aá]) (um |o )?resumo|resumo (do|de) (meu|o meu) projeto)\b/i;

const URL_RE = /https?:\/\/[^\s<>"']+/gi;

const SELF_HOST_RE = /(?:^|\.)(oraculocultural\.com\.br|wa\.me|api\.whatsapp\.com|buildaicrm\.web\.app)$/i;

const NO_EDITAL_RE =
  /n[aã]o (tem|h[aá]|encontrei|acho|achei|encontrou|existe[m]?) (mais )?(nenhum )?(edital|editais)( abertos?| compat[ií]ve(l|is)| pra voc[eê])?|nenhum (outro )?edital|n[aã]o (encaixa|encaixam|se encaixa)|cat[aá]logo/i;

const PASSIVE_CLOSE_RE =
  /((qualquer (d[uú]vida|coisa|outra coisa)[\s\S]{0,80}?(é s[oó] (me )?chamar|me chama))|(se precisar([\s\S]{0,60})?(é s[oó] (me )?chamar|me chama))|(é s[oó] (me )?chamar\.?\s*$)|(boa sorte[\s\S]{0,80}?(é s[oó]|se precisar))|(se precisar de ajuda com qualquer)|(fico [àa] disposi[cç][aã]o)|(qualquer coisa[,.]? (me )?chama))/i;

export function isInboundPlaceholder(text: string): boolean {
  return PLACEHOLDER_RE.test((text || "").trim());
}

export function isStickerPlaceholder(text: string): boolean {
  return /^\[figurinha\]$/i.test((text || "").trim());
}

export function isMediaPlaceholder(text: string): boolean {
  return /^\[(imagem|documento|audio|v[ií]deo|arquivo)\]$/i.test((text || "").trim());
}

export function isShortAck(text: string): boolean {
  const t = (text || "").trim();
  if (!t) return false;
  if (isStickerPlaceholder(t)) return true;
  if (PLACEHOLDER_RE.test(t)) return false;
  if (URL_RE.test(t) && extractExternalUrls(t).length) return false;
  if (SHORT_ACK_RE.test(t)) return true;
  if (THANKS_RE.test(t) && t.length <= 40) return true;
  // Emoji-only thumbs-up / ok style reactions
  if (/^(?:\p{Extended_Pictographic}[\uFE0F\uFE0E\u200D]*)+$/u.test(t) && t.length <= 8) return true;
  return false;
}

export function isPasteStruggle(text: string): boolean {
  return PASTE_STRUGGLE_RE.test(text || "");
}

export function isAlreadySentClaim(text: string): boolean {
  return ALREADY_SENT_RE.test(text || "");
}

export function isStillStuck(text: string): boolean {
  return STILL_STUCK_RE.test(text || "") || isPasteStruggle(text);
}

export function isRewriteRequest(text: string): boolean {
  return REWRITE_ASK_RE.test(text || "");
}

export function extractExternalUrls(text: string): string[] {
  const raw = text.match(URL_RE) || [];
  const out: string[] = [];
  for (const u of raw) {
    const cleaned = u.replace(/[),.;!?]+$/, "");
    try {
      const host = new URL(cleaned).hostname.replace(/^www\./i, "");
      if (SELF_HOST_RE.test(host)) continue;
      out.push(cleaned);
    } catch {
      continue;
    }
  }
  return out;
}

export function isExternalProjectShare(text: string): boolean {
  return extractExternalUrls(text).length > 0;
}

export function alreadySentPasteHelp(history: ChatMessage[]): boolean {
  return history.some((m) => m.role === "assistant" && m.content.includes("Toca na caixa para enviar o projeto"));
}

export function alreadySentAckCta(history: ChatMessage[]): boolean {
  return history.some(
    (m) =>
      m.role === "assistant" &&
      (m.content.includes(ACK_CTA_TEXT) ||
        m.content.includes(ACK_CTA_SHORT_TEXT) ||
        m.content.includes("cria a conta com o Google")),
  );
}

export function alreadySentComece(history: ChatMessage[]): boolean {
  return history.some((m) => m.role === "assistant" && /oraculocultural\.com\.br\/comece/i.test(m.content || ""));
}

/** 16/12 09:59: link de projeto (Google Docs, meta.ai, Drive etc.) = mesmo texto de "não avalio por aqui". */
export function formatUrlShareReply(_history?: ChatMessage[]): string {
  return URL_SHARE_TEXT;
}

export function formatMediaShareReply(_history?: ChatMessage[]): string {
  return MEDIA_SHARE_TEXT;
}

/** 16/12 09:59: pedido de resumo não gera texto do projeto no chat. */
export function formatRewriteReply(_history?: ChatMessage[]): string {
  return NO_CHAT_EVALUATION_TEXT;
}

export function formatPasteHelp(_history?: ChatMessage[]): string {
  return PASTE_HELP_TEXT;
}

export function formatAckCta(history: ChatMessage[]): string {
  const longAlready = alreadySentAckCta(history) || alreadySentPasteHelp(history);
  const base = longAlready ? ACK_CTA_SHORT_TEXT : ACK_CTA_TEXT;
  return maybeAppendDemo(base, history);
}

function maybeAppendDemo(text: string, history: ChatMessage[]): string {
  if (!isDemoOfferEnabled()) return text;
  const q = extractQualification(history);
  if (!shouldOfferDemo({ history, qualification: q, deliveredEditais: history.some((m) => /oraculocultural\.com\.br\/edital\//i.test(m.content || "")) })) {
    return text;
  }
  if (/agendar\//i.test(text)) return text;
  if (history.some((m) => m.role === "assistant" && /agendar\//i.test(m.content || ""))) return text;
  const offer = formatDemoOfferMessage();
  return offer ? `${text}\n\n${offer}` : text;
}

export function hasConcreteCta(text: string): boolean {
  return (
    /oraculocultural\.com\.br\/(comece|edital\/)/i.test(text) ||
    /buildaicrm\.web\.app\/agendar\//i.test(text) ||
    /wa\.me\/5521966225632/i.test(text)
  );
}

/** True when the last line of the reply contains a question to the lead. */
export function endsWithQuestion(text: string): boolean {
  const lines = (text || "").trim().split(/\n+/).filter((l) => l.trim());
  const last = lines[lines.length - 1] || "";
  return /\?/.test(last);
}

export function looksPassiveClose(text: string): boolean {
  return PASSIVE_CLOSE_RE.test(text || "");
}

export function saysNoEdital(text: string): boolean {
  return NO_EDITAL_RE.test(text || "");
}

/**
 * Safety net for LLM replies: never leave a goodbye without a next step,
 * and never leave a "não tem edital" claim standing.
 */
export function ensureActiveClose(text: string): string {
  let out = (text || "").trim();
  if (!out) return COMECE_CTA_LINE;

  if (looksPassiveClose(out)) {
    out = out
      .replace(
        /[^.!?\n]*((qualquer (d[uú]vida|coisa|outra coisa)[^.!?\n]*?(chamar|chama))|(se precisar[^.!?\n]*?(chamar|chama))|(boa sorte[^.!?\n]*)|(fico [àa] disposi[cç][aã]o[^.!?\n]*))[.!?]*\s*$/gi,
        "",
      )
      .trim();
  }

  // A reply that ends asking something (e.g. the opening "Qual é a área?") already
  // moves the conversation forward: don't push the /comece link on top of it.
  if (!hasConcreteCta(out) && !endsWithQuestion(out)) {
    out = out ? `${out}\n\n${COMECE_CTA_LINE}` : COMECE_CTA_LINE;
  }
  return out;
}

/** Used by generateReply to decide the deterministic next-step path. */
export function pickActiveCtaPath(
  history: ChatMessage[],
): "paste-stuck" | "paste-help" | "url-share" | "media-share" | "rewrite" | "ack" | "already-sent" | null {
  const last = history[history.length - 1];
  if (!last || last.role !== "user") return null;
  const text = last.content || "";

  if (isMediaPlaceholder(text)) return "media-share";
  if (isExternalProjectShare(text)) return "url-share";

  if (isRewriteRequest(text)) return "rewrite";

  if (isPasteStruggle(text) || (isStillStuck(text) && alreadySentPasteHelp(history))) {
    return alreadySentPasteHelp(history) ? "paste-stuck" : "paste-help";
  }

  if (isAlreadySentClaim(text)) return "already-sent";

  if (isShortAck(text)) return "ack";

  return null;
}

export function formatAlreadySentReply(_history?: ChatMessage[]): string {
  return [
    "Boa, obrigada por mandar! Se foi um link ou um arquivo, no Oráculo a avaliação precisa do texto colado ou digitado na plataforma.",
    "",
    "Entra neste link, cria a conta com o Google, toca na caixa e cola ou digita o texto do projeto (o que é, onde acontece e quanto precisa captar): oraculocultural.com.br/comece",
    "",
    "São 6 avaliações grátis, sem cartão.",
  ].join("\n");
}
