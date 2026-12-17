/**
 * Entrega sem edital do catálogo + travas de saída (especificação do Marcos, 16/12/2026).
 *
 * - Quando área e estado não trazem edital do catálogo, a entrega valoriza o projeto
 *   e puxa para as 6 avaliações grátis, sem cartão, em vez da Lei Rouanet.
 * - A Fernanda nunca avalia o projeto no chat.
 * - Imagem, áudio, vídeo ou documento: resposta fixa dizendo que não vê imagem nem ouve áudio.
 * - Antes do envio, marcadores internos são removidos e respostas com ausência de edital,
 *   "catálogo" ou parecer sobre o projeto são trocadas pela entrega sem edital.
 */
import { extractQualification } from "./catalog.js";
import { isEditaisCta } from "./optout.js";
import { isPrefilledCtwaMessage } from "./referral.js";
import type { ChatMessage } from "./store.js";

export const COMECE_BARE = "oraculocultural.com.br/comece";

const AREA_DISPLAY: Record<string, string> = {
  musica: "música",
  audiovisual: "audiovisual",
  teatro: "teatro",
  "artes visuais": "artes visuais",
  patrimonio: "patrimônio",
  literatura: "literatura",
  danca: "dança",
  circo: "circo",
  artesanato: "artesanato",
};

const UF_DISPLAY: Record<string, string> = {
  AC: "Acre",
  AL: "Alagoas",
  AP: "Amapá",
  AM: "Amazonas",
  BA: "Bahia",
  CE: "Ceará",
  DF: "Distrito Federal",
  ES: "Espírito Santo",
  GO: "Goiás",
  MA: "Maranhão",
  MT: "Mato Grosso",
  MS: "Mato Grosso do Sul",
  MG: "Minas Gerais",
  PA: "Pará",
  PB: "Paraíba",
  PR: "Paraná",
  PE: "Pernambuco",
  PI: "Piauí",
  RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul",
  RO: "Rondônia",
  RR: "Roraima",
  SC: "Santa Catarina",
  SP: "São Paulo",
  SE: "Sergipe",
  TO: "Tocantins",
};

export function areaDisplay(area?: string): string | undefined {
  if (!area) return undefined;
  return AREA_DISPLAY[area] ?? area;
}

const UF_NA = new Set(["BA", "PB"]);
const UF_EM = new Set(["SP", "SC", "GO", "MG", "PE", "AL", "SE", "RO", "RR"]);

/** "em São Paulo", "no Rio de Janeiro", "na Bahia". */
function estadoPrep(uf?: string): string {
  const u = (uf || "").toUpperCase();
  if (UF_NA.has(u)) return "na";
  if (UF_EM.has(u) || !UF_DISPLAY[u]) return "em";
  return "no";
}

export function ufDisplay(uf?: string): string | undefined {
  if (!uf) return undefined;
  return UF_DISPLAY[uf.toUpperCase()] ?? uf;
}

/**
 * Entrega sem edital do catálogo, sem o /comece.
 * O link e a oferta saem uma vez, no fechamento, via enforceComeceWindow.
 */
export function formatNoEditalDelivery(opts: { areaLabel?: string; uf?: string } = {}): string {
  const area = areaDisplay(opts.areaLabel);
  const estado = ufDisplay(opts.uf);
  const em = estado ? `${estadoPrep(opts.uf)} ${estado}` : "";
  const subject = area && estado ? `${area} ${em}` : area ? `de ${area}` : estado ? em : "cultural";
  return (
    `Que projeto bonito, ${subject} tem público e tem caminho. ` +
    "E ele fica mais forte ainda quando entra no Oráculo: a IA lê a proposta como uma banca leria e mostra os pontos fortes e o que ajustar antes de inscrever."
  );
}

/** Quando há edital do catálogo, a frase segue a lista. Sem /comece: o link sai no fechamento. */
export const EDITAL_STRONGER_TEXT =
  "E o seu projeto fica mais forte ainda quando entra no Oráculo: a IA lê a proposta como uma banca leria e mostra os pontos fortes e o que ajustar antes de inscrever.";

/** Variação quando a pessoa já contou algo do projeto. Sem /comece. */
export const NO_EDITAL_TOLD_TEXT =
  "Pelo que você contou, o projeto tem potencial de verdade. O que decide é como ele está escrito: orçamento, contrapartida, público. " +
  "Cola o resumo no Oráculo e vê a nota dele antes de qualquer banca.";

/** Texto aprovado: a pessoa colou o projeto ou pediu avaliação/nota no chat. */
export const NO_CHAT_EVALUATION_TEXT =
  `Eu não avalio por aqui, quem avalia é a IA da plataforma, e é rápido: cola esse texto em ${COMECE_BARE} e a primeira avaliação sai na hora, grátis.`;

/** Texto aprovado da Lei Rouanet, usado só quando a pessoa pergunta de edital aberto ou insiste, depois da entrega. */
export const ROUANET_LATER_TEXT =
  "Tem sim um caminho aberto pra você: a Lei Rouanet, que recebe projetos o ano todo. Você inscreve o projeto e, depois de aprovado, pode captar com empresas que patrocinam usando o imposto de renda. " +
  "No Oráculo a IA te ajuda a estruturar a proposta, e você ainda recebe um aviso quando abrir um edital do seu perfil.";

const MEDIA_PREFIX = "Recebi, mas eu não consigo ver imagem nem ouvir áudio por aqui. Me conta em texto, rapidinho";

/** Resposta fixa para imagem, áudio, vídeo ou documento, conforme o dado que falta. */
export function formatMediaOnlyTextReply(history: ChatMessage[]): string {
  const q = extractQualification(history);
  if (!q.area) return `${MEDIA_PREFIX}: qual é a área do projeto?`;
  if (!q.uf) return `${MEDIA_PREFIX}: em qual estado o projeto acontece?`;
  return `${MEDIA_PREFIX}, sobre o seu projeto?`;
}

export const MEDIA_PLACEHOLDER_RE = /^\[(imagem|documento|audio|v[ií]deo|arquivo)\]$/i;

export function isMediaInbound(text: string): boolean {
  return MEDIA_PLACEHOLDER_RE.test((text || "").trim());
}

const PLACEHOLDER_ANY_RE = /^\[(imagem|documento|audio|v[ií]deo|arquivo|figurinha)\]$/i;

const EVAL_ASK_RE =
  /\b(avali[ae]|avalie|avalia|avaliar|analisa|analise|analisar|revisa|revise)\b[^.?!]{0,40}\b(projeto|proposta|texto|resumo|aqui|pra mim|para mim)\b|\b(d[aá]|d[eê]|dar|me d[aá]|qual|que)\b[^.?!]{0,20}\bnota\b|\bnota\b[^.?!]{0,20}\b(projeto|proposta)\b|\bo que (voc[eê]|vc) acha\b|\bo que acha\b|\b(sua|tua) opini[aã]o\b|\b(pontos fortes|pontos fracos)\b.*\?/i;

const PROJECT_SECTION_RE =
  /\b(justificativa|objetivos?|metodologia|contrapartida|plano de divulga[cç][aã]o|cronograma|p[uú]blico[- ]alvo|ficha t[eé]cnica|sinopse)\b/i;

function userTexts(history: ChatMessage[]): string[] {
  return history
    .filter((m) => m.role === "user")
    .map((m) => (m.content || "").trim())
    .filter((t) => t && !isPrefilledCtwaMessage(t) && !PLACEHOLDER_ANY_RE.test(t));
}

/** A última mensagem cola o projeto (texto longo ou com seções de projeto) ou pede avaliação/nota no chat. */
export function asksOrPastesProjectForEvaluation(text: string): boolean {
  const t = (text || "").trim();
  if (!t || PLACEHOLDER_ANY_RE.test(t)) return false;
  // "Oi! Quero avaliar meu projeto no Oráculo." é a chegada do anúncio, não um pedido de nota.
  if (isPrefilledCtwaMessage(t)) return false;
  if (EVAL_ASK_RE.test(t)) return true;
  if (t.length >= 280) return true;
  if (t.length >= 160 && PROJECT_SECTION_RE.test(t)) return true;
  return false;
}

/** A pessoa já contou algo do projeto além de área e estado. */
export function toldAboutProject(history: ChatMessage[]): boolean {
  const q = extractQualification(history);
  if (q.phase || q.valor) return true;
  return userTexts(history).some((t) => {
    if (isEditaisCta(t)) return false;
    if (t.length < 45) return false;
    // Mensagens curtas de área/estado não contam.
    return /\b(projeto|shows?|espet[aá]culo|apresenta|oficinas?|livros?|filmes?|exposi[cç][aã]o|festiva|turn[eê]|circula|grava|álbuns|álbum|albuns|album|document[aá]rio|pe[cç]a)\b/i.test(t);
  });
}

const OPEN_EDITAL_ASK_RE =
  /\b(tem|h[aá]|existe|quais|qual|algum|alguma|abriu|vai abrir)\b[^.?!]{0,40}\b(edital|editais|chamada|chamamento)\b|\b(edital|editais)\b[^.?!]{0,30}\b(aberto|abertos|pra mim|para mim|dispon[ií]ve)\w*/i;

export function asksAboutOpenEditais(text: string): boolean {
  return OPEN_EDITAL_ASK_RE.test(text || "") || isEditaisCta(text || "");
}

export const NO_EDITAL_DELIVERY_MARK_RE = /tem p[uú]blico e tem caminho|tem potencial de verdade/i;

export function alreadySentNoEditalDelivery(history: ChatMessage[]): boolean {
  return history.some((m) => m.role === "assistant" && NO_EDITAL_DELIVERY_MARK_RE.test(m.content || ""));
}

export function alreadySentRouanetLater(history: ChatMessage[]): boolean {
  return history.some((m) => m.role === "assistant" && /caminho aberto pra voc[eê]: a Lei Rouanet/i.test(m.content || ""));
}

// ---------------------------------------------------------------------------
// Travas de saída
// ---------------------------------------------------------------------------

/** Linha que começa com marcador interno entre colchetes, ex.: [EDITAIS DO CATÁLOGO], [ORIGEM], [HANDOFF], [QUALIFICAÇÃO], [PEDIDO]. */
const INTERNAL_MARKER_LINE_RE = /^\s*\[[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9 _\/-]{2,}\][^\n]*$/;
const INTERNAL_MARKER_INLINE_RE = /\[(?:EDITAIS DO CAT[AÁ]LOGO|ORIGEM|HANDOFF|QUALIFICA[CÇ][AÃ]O|PEDIDO)\][^\n]*/gi;
/** Linhas internas que acompanham o bloco do catálogo quando o modelo as copia sem o marcador. */
const INTERNAL_CATALOG_LINE_RE =
  /^\s*(?:Nenhum edital do cat[aá]logo encaixa[^\n]*|Instru[cç][aã]o:[^\n]*|Pr[oó]xima pergunta obrigat[oó]ria[^\n]*|Qualifica[cç][aã]o completa[^\n]*|(?:Área|Estado|Area):\s*(?:preenchido|pendente|[^\n]{0,30}))\s*$/i;

export function stripInternalMarkers(text: string): string {
  const lines = (text || "").split("\n");
  const kept = lines
    .filter((line) => !INTERNAL_MARKER_LINE_RE.test(line) && !INTERNAL_CATALOG_LINE_RE.test(line))
    .map((line) => line.replace(INTERNAL_MARKER_INLINE_RE, "").trimEnd());
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const NO_EDITAL_CLAIM_RE =
  /\bnenhum\s+(?:outro\s+)?edital\b|\bn[aã]o\s+(?:tem|h[aá]|encontrei|acho|achei|encontrou|existe|existem|vejo|localizei)\s+(?:mais\s+)?(?:nenhum\s+)?(?:edital|editais)\b|\bn[aã]o\s+(?:h[aá]|tem|existe[m]?)\s+(?:mais\s+)?(?:nenhum\s+)?(?:edital|editais)\s+abert|\bn[aã]o\s+(?:encaixa|encaixam|se encaixa|combinam?|se aplica)\b|\bsem\s+edita(?:l|is)\s+(?:aberto|compat[ií]ve)\w*|\bcat[aá]logo\b/i;

const PROJECT_VERDICT_RE =
  /\bnota\s*(?:de\s*|[:=]\s*)?\d|\b\d{1,2}(?:[.,]\d)?\s*(?:\/\s*10|de\s*10|pontos)\b|\b(?:seu|o seu|teu)\s+projeto\s+(?:est[aá]|é|parece|ficou)\s+(?:muito\s+)?(?:aprovad\w*|fort\w*|frac\w*|[oó]tim\w*|excelente|ruim|fraco|bom|bem escrit\w*|pront\w*)\b|\b(?:vai|ser[aá]|estar[aá])\s+(?:ser\s+)?aprovad\w*\b|\baprova[cç][aã]o\s+(?:garantida|certa|assegurada)\b|\bgarant\w*\s+(?:a\s+)?(?:aprova[cç][aã]o|capta[cç][aã]o)\b|\bcom certeza\s+(?:vai\s+)?(?:ser\s+)?(?:aprovad\w*|contemplad\w*)\b/i;

export function claimsNoEditalOrCatalog(text: string): boolean {
  return NO_EDITAL_CLAIM_RE.test(text || "");
}

/** 16/12 09:59: a Fernanda não escreve resumo do projeto no chat. */
const PROJECT_SUMMARY_REPLY_RE =
  /resumo pronto|pronto (pra|para) colar|aqui vai (um|o) resumo|montei (um|o) resumo|segue (um|o) resumo|vou considerar isso como o seu projeto/i;

export function offersProjectSummary(text: string): boolean {
  return PROJECT_SUMMARY_REPLY_RE.test(text || "");
}

export function givesProjectVerdict(text: string): boolean {
  return PROJECT_VERDICT_RE.test(text || "");
}

export type GuardResult = { text: string; stripped: boolean; replaced: boolean; reasons: string[] };

/**
 * Trava final antes do envio. Remove marcadores internos; se sobrar ausência de edital,
 * menção a catálogo ou parecer sobre o projeto, troca tudo pela entrega sem edital.
 */
/** Frases da entrega sem edital e do reforço do Oráculo. Uma vez por conversa. */
const PITCH_FAMILY_RE =
  /tem p[uú]blico e tem caminho|tem potencial de verdade|fica mais forte ainda quando entra no or[aá]culo|cola o resumo no or[aá]culo e v[eê] a nota/i;
const ROUANET_PITCH_RE = /lei rouanet/i;
/** O parágrafo inteiro da Lei Rouanet, mesmo a frase que não repete o nome. */
const ROUANET_FAMILY_RE =
  /lei rouanet|caminho aberto pra voc[eê]|inscreve o projeto e, depois de aprovado|patrocinam usando o imposto de renda|aviso quando abrir um edital do seu perfil/i;

function splitChunks(text: string): string[] {
  return (text || "")
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const OUTSIDE_CULTURE_RE = /\b(reciclagem|lixo|res[ií]duos?|sucata)\b/i;
const SMALL_ONG_RE = /\b(menos de um ano|ong pequena|rec[eé]m[- ]criada|ainda n[aã]o tem um ano)\b/i;
const ASKS_ROUANET_RE = /\b(lei rouanet|pronac|incentivo fiscal|capta[cç][aã]o incentivada)\b/i;

function userBlob(history: ChatMessage[]): string {
  return history
    .filter((m) => m.role === "user")
    .map((m) => m.content || "")
    .join("\n");
}

/** Reciclagem, ONG pequena ou tema fora da cultura. Rouanet não é a resposta padrão. */
export function outsideCultureOrSmallOng(history: ChatMessage[]): boolean {
  const blob = userBlob(history);
  if (OUTSIDE_CULTURE_RE.test(blob)) return true;
  return /\bong\b/i.test(blob) && SMALL_ONG_RE.test(blob);
}

/**
 * Rouanet só quando a pessoa pede captação incentivada, ou quando o catálogo já
 * foi esgotado e ela pergunta de edital aberto. Reciclagem e ONG pequena ficam de fora.
 */
export function rouanetAllowed(history: ChatMessage[]): boolean {
  const last = [...history].reverse().find((m) => m.role === "user")?.content || "";
  if (ASKS_ROUANET_RE.test(last)) return true;
  if (outsideCultureOrSmallOng(history)) return false;
  return alreadySentNoEditalDelivery(history) && asksAboutOpenEditais(last);
}

/**
 * Tira o pitch da Lei Rouanet quando ele não cabe. Se a mensagem era só isso,
 * a primeira vez vira a entrega que valoriza o projeto, sem o link.
 */
export function suppressDisallowedRouanet(text: string, history: ChatMessage[]): string {
  const original = (text || "").trim();
  if (!original || rouanetAllowed(history) || !ROUANET_FAMILY_RE.test(original)) return original;
  const kept = splitChunks(original)
    .filter((chunk) => !ROUANET_FAMILY_RE.test(chunk))
    .filter((chunk) => !/\b30\s+cr[eé]ditos\b/i.test(chunk))
    .filter((chunk) => !/\b6\s+avalia[cç][oõ]es\s+gr[aá]tis\b/i.test(chunk))
    .filter((chunk) => !/oraculocultural\.com\.br\/comece/i.test(chunk))
    .join("\n")
    .trim();
  if (kept) return kept;
  const prior = history
    .filter((m) => m.role === "assistant")
    .map((m) => m.content || "")
    .join("\n");
  if (PITCH_FAMILY_RE.test(prior)) return "";
  const q = extractQualification(history);
  return formatNoEditalDelivery({ areaLabel: q.area, uf: q.uf });
}

/**
 * Se a explicação já saiu (Lei Rouanet ou a entrega sem edital), tira ela da mensagem nova.
 * O que a pessoa acabou de dizer fica; o parágrafo repetido não.
 */
export function stripRepeatedExplanations(text: string, history: ChatMessage[]): string {
  const prior = history
    .filter((m) => m.role === "assistant")
    .map((m) => m.content || "")
    .join("\n");
  const dropPitch = PITCH_FAMILY_RE.test(prior);
  const dropRouanet = ROUANET_PITCH_RE.test(prior);
  if (!dropPitch && !dropRouanet) return (text || "").trim();
  const kept = splitChunks(text).filter((chunk) => {
    if (dropPitch && PITCH_FAMILY_RE.test(chunk)) return false;
    if (dropRouanet && ROUANET_PITCH_RE.test(chunk)) return false;
    return true;
  });
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function guardOutbound(text: string, history: ChatMessage[] = []): GuardResult {
  const original = (text || "").trim();
  const strippedText = stripInternalMarkers(original);
  const stripped = strippedText !== original;
  const reasons: string[] = [];
  if (!strippedText) reasons.push("empty-after-strip");
  if (claimsNoEditalOrCatalog(strippedText) || claimsNoEditalOrCatalog(original)) reasons.push("no-edital-or-catalog");
  if (givesProjectVerdict(strippedText) || givesProjectVerdict(original)) reasons.push("project-verdict");
  if (offersProjectSummary(strippedText) || offersProjectSummary(original)) reasons.push("project-summary");
  if (!reasons.length) return { text: strippedText, stripped, replaced: false, reasons };
  // Mensagem vazia não vira a entrega sem edital. Quem decide o /comece é a janela de fechamento.
  if (reasons.length === 1 && reasons[0] === "empty-after-strip") {
    return { text: "", stripped, replaced: false, reasons };
  }
  const q = extractQualification(history);
  const fallback = toldAboutProject(history)
    ? NO_EDITAL_TOLD_TEXT
    : formatNoEditalDelivery({ areaLabel: q.area, uf: q.uf });
  // Resumo do projeto no chat: troca pelo texto aprovado de "não avalio por aqui".
  if (reasons.includes("project-summary") && !reasons.includes("no-edital-or-catalog") && !reasons.includes("project-verdict")) {
    return { text: NO_CHAT_EVALUATION_TEXT, stripped, replaced: true, reasons };
  }
  // A entrega já foi dita: não troca a mensagem inteira pelo mesmo texto.
  if (PITCH_FAMILY_RE.test(history.filter((m) => m.role === "assistant").map((m) => m.content || "").join("\n"))) {
    const withoutPitch = stripRepeatedExplanations(strippedText, history);
    const cleaned = splitChunks(withoutPitch)
      .filter((chunk) => !claimsNoEditalOrCatalog(chunk))
      .join("\n")
      .trim();
    return { text: cleaned, stripped: true, replaced: cleaned !== strippedText, reasons };
  }
  return { text: fallback, stripped, replaced: true, reasons };
}

const AREA_QUESTION_RE = /qual [ée] a (sua )?área|me diz a sua|qual a área|sua área/i;
const UF_QUESTION_RE = /qual estado|em qual estado|de qual estado|que estado/i;

/**
 * A pessoa respondeu a pergunta de área com algo que o código não reconhece como área
 * (ex.: "eventos/shows musicais") e depois informou o estado. Sem área reconhecida o catálogo
 * não é consultado, então a entrega determinística não acontece e o modelo ficava livre para inventar.
 */
export function answeredAreaUnrecognizedThenState(history: ChatMessage[]): boolean {
  const q = extractQualification(history);
  if (q.area || !q.uf) return false;
  const areaQ = history.findIndex((m) => m.role === "assistant" && AREA_QUESTION_RE.test(m.content || ""));
  if (areaQ < 0) return false;
  const ufQ = history.findIndex((m, i) => i > areaQ && m.role === "assistant" && UF_QUESTION_RE.test(m.content || ""));
  if (ufQ < 0) return false;
  const between = history.slice(areaQ + 1, ufQ).filter((m) => m.role === "user");
  return between.some((m) => {
    const t = (m.content || "").trim();
    return t.length > 0 && t.length <= 120 && !MEDIA_PLACEHOLDER_RE.test(t) && !/^\[figurinha\]$/i.test(t) && !isPrefilledCtwaMessage(t);
  });
}

/** Texto livre que a pessoa deu como área, para usar no elogio. */
export function freeAreaLabel(history: ChatMessage[]): string | undefined {
  const areaQ = history.findIndex((m) => m.role === "assistant" && AREA_QUESTION_RE.test(m.content || ""));
  if (areaQ < 0) return undefined;
  const ufQ = history.findIndex((m, i) => i > areaQ && m.role === "assistant" && UF_QUESTION_RE.test(m.content || ""));
  const between = history.slice(areaQ + 1, ufQ < 0 ? undefined : ufQ).filter((m) => m.role === "user");
  const t = between.map((m) => (m.content || "").trim()).find((x) => x && x.length <= 60 && !MEDIA_PLACEHOLDER_RE.test(x));
  return t ? t.toLowerCase() : undefined;
}
