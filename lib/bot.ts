import { generateWithFallback } from "./llm.js";
import {
  alreadyDeliveredEditais,
  buildCatalogBlock,
  extractQualification,
  formatEditaisDelivery,
  isEditaisQualificationReady,
  nextQualificationSlot,
} from "./catalog.js";
import {
  alreadySentComece,
  isPasteStruggle,
  formatAckCta,
  formatAlreadySentReply,
  formatPasteHelp,
  formatPasteHelpStillStuck,
  formatRewriteReply,
  formatUrlShareReply,
  ensureActiveClose,
  enforceComeceWindow,
  pickActiveCtaPath,
} from "./cta.js";
import { formatDemoOfferMessage, shouldOfferDemo } from "./demoOffer.js";
import {
  alreadySentNoEditalDelivery,
  alreadySentRouanetLater,
  answeredAreaUnrecognizedThenState,
  asksAboutOpenEditais,
  formatNoEditalDelivery,
  freeAreaLabel,
  asksOrPastesProjectForEvaluation,
  formatMediaOnlyTextReply,
  guardOutbound,
  isMediaInbound,
  rouanetAllowed,
  stripRepeatedExplanations,
  suppressDisallowedRouanet,
  NO_CHAT_EVALUATION_TEXT,
  NO_EDITAL_TOLD_TEXT,
  ROUANET_LATER_TEXT,
  toldAboutProject,
} from "./noEdital.js";
import { isHandoffEnabled, isDemoOfferEnabled } from "./flags.js";
import { HANDOFF_LEAD_MESSAGE, isHotLeadHandoff } from "./handoff.js";
import { isEditaisCta } from "./optout.js";
import { HANDOFF_MESSAGE, SYSTEM_PROMPT } from "./prompt.js";
export { HANDOFF_MESSAGE };
import { isPrefilledCtwaMessage, type ConversaOrigem } from "./referral.js";

export type ReplyContext = { jaTemConta?: boolean; leadId?: string };
import type { ChatMessage } from "./store.js";
import { applyOraculoUtms } from "./utm.js";

export { FALLBACK_MODEL, MODEL } from "./llm.js";

const HUMAN_RE =
  /\b(humano|atendente|pessoa de verdade|falar com (a )?equipe|falar com algu[eé]m|pessoa real|quero falar com (um |uma )?(humano|pessoa|atendente))\b/i;
const COMPLAINT_RE =
  /\b(p[eé]ssimo|horr[ií]vel|inaceit[aá]vel|estou (muito )?insatisfeit[ao]|isso n[aã]o funciona|quero cancelar|absurdo|p[eé]ssimo atendimento|reclam[ao])\b/i;

export type BotReply = { text: string; handoff: boolean; summary?: string; demoOffered?: boolean };

/** Pictographic emoji sequences, including ZWJ and variation selectors. */
const EMOJI_RE =
  /\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*/gu;

export function sanitizeReply(text: string): string {
  let out = text.replace(/\s+$/u, "");
  // Never leave an emoji at the end of the delivery/CTA.
  out = out.replace(new RegExp("(?:\\s*" + EMOJI_RE.source + ")+\\s*$", "gu"), "").trimEnd();
  const matches = [...out.matchAll(new RegExp(EMOJI_RE.source, "gu"))];
  if (matches.length > 1) {
    let kept = 0;
    out = out.replace(new RegExp(EMOJI_RE.source, "gu"), (m) => {
      kept += 1;
      return kept === 1 ? m : "";
    });
    out = out.replace(/[ \t]+\n/g, "\n").replace(/ {2,}/g, " ").trim();
    out = out.replace(new RegExp("(?:\\s*" + EMOJI_RE.source + ")+\\s*$", "gu"), "").trimEnd();
  }
  return out;
}

export const SIGNUP_HELP_QUESTION = "Quer que eu te mostre como cadastrar o projeto em 2 minutos?";

/** First reply when the person taps or writes "Quero ver editais" and has not given an area yet. */
export const EDITAIS_CTA_OPENING =
  "Beleza! Posso te ajudar a deixar o seu projeto mais forte para os editais. Me diz a sua área: música, audiovisual, teatro, dança, artes visuais, patrimônio ou outra?";

/** Primeira resposta do anúncio. Pelo nome, sem "assistente virtual" e sem link. */
export const ANUNCIO_OPENING =
  "Oi! Aqui é a Fernanda, do Oráculo Cultural. Esse final de ano é a hora de ajustar o seu projeto para os editais que estão vindo, e a avaliação é grátis. Me diz a sua área: música, audiovisual, teatro, dança, artes visuais, patrimônio ou outra?";

export const BOT_IDENTITY_TEXT =
  "Sou a Fernanda, assistente virtual do Oráculo Cultural. Não sou uma pessoa.";

const ASKS_IF_BOT_RE =
  /rob[oô]|voc[eê]s?\s+[eé]\s+(um |uma )?(bot|ia|pessoa|humana|humano|gente)|intelig[eê]ncia artificial|\bé um bot\b/i;

function isArrivalTurn(history: ChatMessage[]): boolean {
  if (history.some((m) => m.role === "assistant")) return false;
  const last = [...history].reverse().find((m) => m.role === "user");
  return isPrefilledCtwaMessage(last?.content);
}

export const EDITAIS_UF_QUESTION = "E em qual estado o projeto acontece? É para eu filtrar os editais daí.";

const EDITAIS_CTA_HINT = `[PEDIDO] A pessoa tocou ou escreveu "Quero ver editais". Entre direto no fluxo de editais: qualifique só com área e estado (UF), uma pergunta por vez, e entregue em seguida 2 ou 3 editais abertos do bloco [EDITAIS DO CATÁLOGO], com o link do Oráculo que veio no bloco. Não inclua oraculocultural.com.br/comece nesta entrega. O /comece sai uma única vez, numa mensagem seguinte, quando a pessoa demonstrar interesse ou pedir o próximo passo. Se o bloco estiver vazio ou disser que nenhum encaixa, use a entrega sem edital (valorize o potencial do projeto, sem dizer que não tem edital e sem o /comece). Não pergunte se o projeto está escrito nem o valor a captar antes da entrega. NÃO pergunte se ela já criou a conta. Nunca mande link que não seja oraculocultural.com.br.`;


const COMECE_RE = /oraculocultural\.com\.br\/comece/i;
const THANKS_RE =
  /\b((ok|ola|oi|tudo bem)[,!.\s]*)?(muito\s+)?(obrigad[oa]s?|obg|vlw|valeu|grat[oa]|brigad[oa])\b/i;
const SIGNED_UP_RE =
  /\b(criei (minha |a )?conta|ja (me )?cadastrei|ja fiz o cadastro|me cadastrei|ja estou cadastrad[oa]|ja entrei na (conta|plataforma)|ja me inscrevi na plataforma)\b/i;

export function shouldOfferSignupHelp(history: ChatMessage[]): boolean {
  const last = history[history.length - 1];
  if (!last || last.role !== "user") return false;
  if (!THANKS_RE.test(last.content)) return false;
  if (SIGNED_UP_RE.test(last.content)) return false;
  const assistant = history.filter((m) => m.role === "assistant");
  if (assistant.some((m) => m.content.includes(SIGNUP_HELP_QUESTION))) return false;
  if (!assistant.some((m) => COMECE_RE.test(m.content))) return false;
  if (history.some((m) => m.role === "user" && SIGNED_UP_RE.test(m.content))) return false;
  return true;
}

const CONTINUE_LINE = "Pode me contar mais, que eu sigo daqui.";

/**
 * Trava única antes do envio: marcadores, explicação repetida, /comece só no fechamento.
 */
export function shapeOutbound(
  text: string,
  history: ChatMessage[] = [],
  origem: ConversaOrigem = "outro",
  ctx: ReplyContext = {},
): string {
  const guarded = guardOutbound(sanitizeReply(text), history);
  if (guarded.stripped || guarded.replaced) {
    console.info(JSON.stringify({ event: "outbound_guard", stripped: guarded.stripped, replaced: guarded.replaced, reasons: guarded.reasons }));
  }
  const noRouanet = suppressDisallowedRouanet(guarded.text, history);
  const deduped = stripRepeatedExplanations(noRouanet, history);
  const windowed = enforceComeceWindow(deduped, history, ctx);
  return applyOraculoUtms(windowed, origem, ctx.leadId).trim();
}

function finishReply(
  text: string,
  origem: ConversaOrigem,
  extra?: { handoff?: true; summary?: string; demoOffered?: boolean },
  history: ChatMessage[] = [],
  ctx: ReplyContext = {},
): BotReply {
  const shaped = shapeOutbound(text, history, origem, ctx);
  if (extra?.handoff) {
    const fallback = isHandoffEnabled() ? HANDOFF_LEAD_MESSAGE : HANDOFF_MESSAGE;
    return { text: shaped || fallback, handoff: true, summary: extra.summary, demoOffered: extra.demoOffered };
  }
  return { text: shaped || CONTINUE_LINE, handoff: false, demoOffered: extra?.demoOffered };
}

function immediateHandoff(last: string): boolean {
  return HUMAN_RE.test(last) || COMPLAINT_RE.test(last);
}

export async function generateReply(
  history: ChatMessage[],
  name?: string,
  origem: ConversaOrigem = "outro",
  catalogBlock?: string | null,
  qualifyHint?: string | null,
  ctx: ReplyContext = {},
): Promise<BotReply> {
  const last = history[history.length - 1]?.content ?? "";
  if (immediateHandoff(last) || (isHandoffEnabled() && isHotLeadHandoff(last))) {
    const text = isHandoffEnabled() ? HANDOFF_LEAD_MESSAGE : HANDOFF_MESSAGE;
    return { text, handoff: true, summary: `Mensagem: "${last.slice(0, 200)}"` };
  }
  // Imagem, áudio, vídeo ou documento: só diz que não vê imagem nem ouve áudio e pede texto.
  if (isMediaInbound(last)) {
    return finishReply(formatMediaOnlyTextReply(history), origem, undefined, history, ctx);
  }
  // Chegada do anúncio, inclusive "Oi! Quero avaliar meu projeto no Oráculo."
  if (isArrivalTurn(history)) {
    return finishReply(ANUNCIO_OPENING, "anuncio_whatsapp", undefined, history, ctx);
  }
  if (ASKS_IF_BOT_RE.test(last)) {
    return finishReply(BOT_IDENTITY_TEXT, origem, undefined, history, ctx);
  }
  // Projeto colado ou pedido de avaliação/nota no chat: a Fernanda não avalia por aqui.
  if (asksOrPastesProjectForEvaluation(last) && !isPasteStruggle(last)) {
    return finishReply(NO_CHAT_EVALUATION_TEXT, origem, undefined, history, ctx);
  }
  const activePath = pickActiveCtaPath(history);
  if (activePath === "paste-stuck") {
    return finishReply(formatPasteHelpStillStuck(), origem, undefined, history, ctx);
  }
  if (activePath === "paste-help") {
    return finishReply(formatPasteHelp(history), origem, undefined, history, ctx);
  }
  if (activePath === "url-share") {
    return finishReply(formatUrlShareReply(history), origem, undefined, history, ctx);
  }
  if (activePath === "rewrite") {
    // 16/12 09:59: pedido de resumo não gera texto do projeto no chat.
    return finishReply(formatRewriteReply(history), origem, undefined, history, ctx);
  }
  if (activePath === "already-sent") {
    return finishReply(formatAlreadySentReply(history), origem, undefined, history, ctx);
  }
  const qualification = extractQualification(history);
  const wantsEditais = isEditaisCta(last);
  if (wantsEditais && !qualification.area) {
    return finishReply(EDITAIS_CTA_OPENING, origem, undefined, history, ctx);
  }
  const nextSlot = nextQualificationSlot(qualification);
  if (nextSlot === "estado") {
    return finishReply(EDITAIS_UF_QUESTION, origem, undefined, history, ctx);
  }
  // Área respondida com texto não reconhecido + estado informado: entrega sem edital, sem deixar o modelo inventar.
  if (
    answeredAreaUnrecognizedThenState(history) &&
    !alreadyDeliveredEditais(history)
  ) {
    const q0 = extractQualification(history);
    const text = toldAboutProject(history)
      ? NO_EDITAL_TOLD_TEXT
      : formatNoEditalDelivery({ areaLabel: freeAreaLabel(history), uf: q0.uf });
    return finishReply(text, origem, undefined, history, ctx);
  }
  const deliveredAlready = alreadyDeliveredEditais(history);
  if (isEditaisQualificationReady(qualification) && !deliveredAlready) {
    const delivery = await buildEditaisDelivery(history, qualification);
    if (
      isDemoOfferEnabled() &&
      shouldOfferDemo({ history, qualification, deliveredEditais: true })
    ) {
      const offer = formatDemoOfferMessage();
      if (offer) return finishReply(`${delivery}\n\n${offer}`, origem, { demoOffered: true }, history, ctx);
    }
    return finishReply(delivery, origem, undefined, history, ctx);
  }
  // Lei Rouanet só depois da entrega sem edital, se a pessoa perguntar de edital aberto.
  // Reciclagem, ONG pequena e tema fora da cultura não recebem esse texto.
  if (
    alreadySentNoEditalDelivery(history) &&
    !alreadySentRouanetLater(history) &&
    asksAboutOpenEditais(last) &&
    rouanetAllowed(history)
  ) {
    return finishReply(ROUANET_LATER_TEXT, origem, undefined, history, ctx);
  }
  if (isDemoOfferEnabled() && shouldOfferDemo({ history, qualification, deliveredEditais: deliveredAlready })) {
    const offer = formatDemoOfferMessage();
    if (offer) return finishReply(offer, origem, { demoOffered: true }, history, ctx);
  }
  if (activePath === "ack") {
    if (nextSlot === "area" && !alreadySentComece(history) && !deliveredAlready) {
      return finishReply(EDITAIS_CTA_OPENING, origem, undefined, history, ctx);
    }
    return finishReply(formatAckCta(history), origem, undefined, history, ctx);
  }
  const qualifyPrefix = qualifyHint?.trim() ? `${qualifyHint.trim()}\n\n` : "";
  const catalogPrefix = catalogBlock?.trim() ? `${catalogBlock.trim()}\n\n` : "";
  const editaisPrefix = wantsEditais ? `${EDITAIS_CTA_HINT}\n\n` : "";
  const { text } = await generateWithFallback({
    system:
      `[ORIGEM] ${origem}\n\n` +
      SYSTEM_PROMPT +
      (name ? `\n\nO nome do contato no WhatsApp é: ${name}.` : "") +
      (editaisPrefix ? `\n\n${editaisPrefix.trim()}` : "") +
      (qualifyPrefix ? `\n\n${qualifyPrefix.trim()}` : "") +
      (catalogPrefix ? `\n\n${catalogPrefix.trim()}` : ""),
    messages: history.map((m) => ({ role: m.role, content: m.content })),
    maxOutputTokens: 1500,
    temperature: 0.6,
  });
  const out = text.trim();
  if (out.includes("[HANDOFF]")) {
    const [visible, ...rest] = out.split("[HANDOFF]");
    const summary = rest.join("[HANDOFF]").trim().slice(0, 300) || last.slice(0, 200);
    if (isHandoffEnabled()) {
      return { text: HANDOFF_LEAD_MESSAGE, handoff: true, summary };
    }
    const visibleText = visible.replace(/\*\*(.+?)\*\*/g, "*$1*").trim();
    return finishReply(visibleText, origem, { handoff: true, summary }, history, ctx);
  }
  return finishReply(ensureActiveClose(out.replace(/\*\*(.+?)\*\*/g, "*$1*")), origem, undefined, history, ctx);
}

async function buildEditaisDelivery(
  history: ChatMessage[],
  qualification: ReturnType<typeof extractQualification>,
) {
  const { matches } = await buildCatalogBlock({ area: qualification.area, uf: qualification.uf });
  const areaLabel = areaLabelFromHistory(history, qualification.area);
  return formatEditaisDelivery({
    matches,
    areaLabel,
    uf: qualification.uf,
    toldAboutProject: toldAboutProject(history),
  });
}

function areaLabelFromHistory(history: ChatMessage[], fallback?: string): string | undefined {
  const users = history.filter((m) => m.role === "user").map((m) => m.content.trim());
  for (const text of users) {
    if (/^hip[\s-]?hop\b/i.test(text)) return "hip hop";
  }
  return fallback;
}

