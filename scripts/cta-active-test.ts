process.env.WHATSAPP_DRY_RUN = "1";
delete process.env.HANDOFF_ENABLED;
delete process.env.DEMO_OFFER_ENABLED;
delete process.env.DEMO_BOOKING_URL;

import {
  ACK_CTA_SHORT_TEXT,
  ACK_CTA_TEXT,
  COMECE_CTA_LINE,
  PASTE_HELP_TEXT,
  alreadySentPasteHelp,
  ensureActiveClose,
  formatAckCta,
  formatAlreadySentReply,
  formatPasteHelp,
  formatPasteHelpStillStuck,
  formatUrlShareReply,
  isExternalProjectShare,
  isPasteStruggle,
  isShortAck,
  looksPassiveClose,
  pickActiveCtaPath,
  saysNoEdital,
} from "../lib/cta.js";
import { guardOutbound } from "../lib/noEdital.js";
import { generateReply, EDITAIS_CTA_OPENING, EDITAIS_UF_QUESTION } from "../lib/bot.js";
import { formatEditaisDelivery } from "../lib/catalog.js";
import { FOLLOWUP_24_TEXT, FOLLOWUP_48_TEXT, isQuietHours, brtToUtcMs, QUIET_END_HOUR, QUIET_END_MINUTE, QUIET_START_HOUR, QUIET_START_MINUTE } from "../lib/followups.js";
import { inboundTextFromWhatsApp } from "../lib/whatsapp.js";
import { applyOraculoUtms } from "../lib/utm.js";
import type { ChatMessage } from "../lib/store.js";

function check(name: string, cond: boolean, extra?: string) {
  if (!cond) throw new Error(`FAIL: ${name}${extra ? " " + extra : ""}`);
  console.log("ok", name);
}

check("ok is a short ack", isShortAck("ok"));
check("Perfeito is a short ack", isShortAck("Perfeito"));
check("figurinha is a short ack", isShortAck("[figurinha]"));
check("Ok grato is a short ack", isShortAck("Ok grato"));
check("long project text is not an ack", !isShortAck("escrito e ja contemplado por um edital PROAC Hip Hop em 2024"));
check("paste struggle detected", isPasteStruggle("Não sei colar"));
check("meta.ai is an external share", isExternalProjectShare("https://meta.ai/share/abc123"));
check("oraculo link is not an external share", !isExternalProjectShare("https://oraculocultural.com.br/comece"));

const mid: ChatMessage[] = [
  { role: "user", content: "Quero ver editais", ts: 1 },
  { role: "assistant", content: "Qual é a área?", ts: 2 },
  { role: "user", content: "Hip hop", ts: 3 },
  { role: "assistant", content: "De qual estado é o projeto?", ts: 4 },
  { role: "user", content: "Sp", ts: 5 },
  { role: "assistant", content: "O projeto já está escrito ou ainda é uma ideia?", ts: 6 },
  { role: "user", content: "escrito e ja contemplado por um edital PROAC Hip Hop em 2024", ts: 7 },
  { role: "assistant", content: "Quanto você precisa captar?", ts: 8 },
  { role: "user", content: "pode ser uns 40 mil", ts: 9 },
];
const afterDelivery: ChatMessage[] = [
  ...mid,
  {
    role: "assistant",
    content: "Separei editais abertos que combinam. oraculocultural.com.br/edital/abc\n\nE o seu projeto fica mais forte ainda quando entra no Oráculo: a IA lê a proposta como uma banca leria e mostra os pontos fortes e o que ajustar antes de inscrever.",
    ts: 10,
  },
];

const stickerHist: ChatMessage[] = [...afterDelivery, { role: "user", content: "[figurinha]", ts: 11 }];
const ackSticker = await generateReply(stickerHist, undefined, "outro");
check("sticker after delivery does not goodbye", !looksPassiveClose(ackSticker.text) && !/é s[oó] (me )?chamar/i.test(ackSticker.text), ackSticker.text);
check("sticker after delivery has /comece CTA", /oraculocultural\.com\.br\/comece/i.test(ackSticker.text) && /6 avaliações grátis, sem cartão/i.test(ackSticker.text), ackSticker.text);
check("sticker after delivery keeps organico UTMs", /utm_source=whatsapp/.test(ackSticker.text) && /utm_medium=bot/.test(ackSticker.text) && /utm_campaign=organico/.test(ackSticker.text), ackSticker.text);
check("sticker path is ack", pickActiveCtaPath(stickerHist) === "ack");

const perfeitoHist: ChatMessage[] = [...afterDelivery, { role: "user", content: "Perfeito", ts: 11 }];
const ackPerfeito = await generateReply(perfeitoHist, undefined, "outro");
check("Perfeito after delivery is CTA not goodbye", ackPerfeito.handoff === false && /comece/.test(ackPerfeito.text) && !/boa sorte/i.test(ackPerfeito.text) && !/é s[oó] (me )?chamar/i.test(ackPerfeito.text), ackPerfeito.text);

const thanksHist: ChatMessage[] = [...afterDelivery, { role: "user", content: "Ok grato", ts: 11 }];
const thanks = await generateReply(thanksHist, undefined, "anuncio_whatsapp");
check("thanks after delivery uses ack CTA with CTWA UTMs", thanks.text.includes("cria a conta com o Google") && /utm_campaign=ctwa_nov26/.test(thanks.text) && !thanks.text.includes("Quer que eu te mostre como cadastrar o projeto em 2 minutos?"), thanks.text);

const alreadyCta: ChatMessage[] = [
  ...thanksHist,
  { role: "assistant", content: ACK_CTA_TEXT, ts: 12 },
  { role: "user", content: "Perfeito", ts: 13 },
];
const second = await generateReply(alreadyCta, undefined, "outro");
check("second ack does not repeat the /comece", !/comece/.test(second.text) && !/6 avaliações grátis/.test(second.text) && !/é s[oó] (me )?chamar/i.test(second.text), second.text);

const emptyDelivery = formatEditaisDelivery({ matches: [], rouanet: { id: "rouanet123", nome: "Lei Rouanet" } as any });
// 16/12/2026: sem correspondência no catálogo, a entrega valoriza o projeto e puxa para as avaliações grátis (sem Lei Rouanet).
check("no-match delivery never says there is no edital", !saysNoEdital(emptyDelivery) && !/cat[aá]logo/i.test(emptyDelivery) && !/Lei Rouanet/i.test(emptyDelivery), emptyDelivery);
check("no-match delivery praises potential and has no /comece", /tem p[uú]blico e tem caminho/.test(emptyDelivery) && !/6 avaliações grátis/.test(emptyDelivery) && !/oraculocultural\.com\.br\/comece/.test(emptyDelivery), emptyDelivery);

const llmGoodbye = ensureActiveClose(
  "Combinado! Boa sorte com o projeto das músicas e do show. Se precisar de ajuda por aqui, é só chamar.",
);
check("ensureActiveClose strips goodbye and does not append /comece", !/é s[oó] (me )?chamar/i.test(llmGoodbye) && !/comece/.test(llmGoodbye), llmGoodbye);
check(
  "outbound guard replaces 'não tem edital' with the no-edital delivery",
  guardOutbound("Nesse perfil não tem edital aberto no momento.").replaced &&
    /tem p[uú]blico e tem caminho/.test(guardOutbound("Nesse perfil não tem edital aberto no momento.").text),
);

check("fu24 is CTA-driven with /comece", /oraculocultural\.com\.br\/comece/.test(FOLLOWUP_24_TEXT) && /6 avaliações grátis, sem cartão/.test(FOLLOWUP_24_TEXT));
check("fu24 is not only a passive question", !/^Ficou alguma dúvida\?/.test(FOLLOWUP_24_TEXT));
check("fu48 after the link has no /comece and no offer", !/oraculocultural\.com\.br\/comece/.test(FOLLOWUP_48_TEXT) && !/6 avaliações grátis/.test(FOLLOWUP_48_TEXT) && !/cadastrar/.test(FOLLOWUP_48_TEXT));
check("fu48 is not only 'Conseguiu criar a conta?'", !/^Conseguiu criar a conta\?/.test(FOLLOWUP_48_TEXT));
const fu24utm = applyOraculoUtms(FOLLOWUP_24_TEXT, "anuncio_whatsapp");
const fu48utm = applyOraculoUtms(FOLLOWUP_48_TEXT, "outro");
check("fu24 keeps existing UTMs", /utm_source=whatsapp/.test(fu24utm) && /utm_medium=bot/.test(fu24utm) && /utm_campaign=ctwa_nov26/.test(fu24utm), fu24utm);
check("fu48 freeform has no link to tag", !/comece/.test(fu48utm) && fu48utm === FOLLOWUP_48_TEXT, fu48utm);

// Quiet window unchanged: 19:30–09:30 BRT
const justBeforeOpen = brtToUtcMs(2026, 11, 27, 9, 29);
const atOpen = brtToUtcMs(2026, 11, 27, QUIET_END_HOUR, QUIET_END_MINUTE);
const justAfterClose = brtToUtcMs(2026, 11, 26, QUIET_START_HOUR, QUIET_START_MINUTE);
check("quiet hours window unchanged (09:30–19:30 sending window)", isQuietHours(justBeforeOpen) && !isQuietHours(atOpen) && isQuietHours(justAfterClose));

const pasteHist: ChatMessage[] = [
  ...afterDelivery,
  { role: "user", content: "Não sei colar", ts: 11 },
];
check("paste struggle path", pickActiveCtaPath(pasteHist) === "paste-help");
const paste = await generateReply(pasteHist, undefined, "outro");
check("paste help has the three steps and /comece", /cria a conta com o Google/.test(paste.text) && /Toca na caixa/.test(paste.text) && /resumo curto/.test(paste.text) && /o que é/.test(paste.text) && /comece/.test(paste.text), paste.text);
check("paste help is not a goodbye", !/é s[oó] (me )?chamar/i.test(paste.text) && !/boa sorte/i.test(paste.text), paste.text);
check("paste help does not write a project summary (16/12 09:59)", !/resumo pronto|pronto pra colar/i.test(paste.text) && !/40 mil/.test(paste.text), paste.text);

const stillHist: ChatMessage[] = [
  ...pasteHist,
  { role: "assistant", content: PASTE_HELP_TEXT, ts: 12 },
  { role: "user", content: "Ainda não consigo colar", ts: 13 },
];
check("already sent paste help detected", alreadySentPasteHelp(stillHist));
check("still stuck path", pickActiveCtaPath(stillHist) === "paste-stuck");
process.env.HANDOFF_ENABLED = "1";
const stuck = await generateReply(stillHist, undefined, "outro");
check("still stuck offers handoff wa.me and does not repeat /comece", /wa\.me\/5521966225632/.test(stuck.text) && !/comece/.test(stuck.text), stuck.text);
delete process.env.HANDOFF_ENABLED;

const alreadyHist: ChatMessage[] = [...afterDelivery, { role: "user", content: "Já mandei", ts: 11 }];
const already = await generateReply(alreadyHist, undefined, "outro");
check("já mandei does not give up", /precisa do texto/.test(already.text) && /comece/.test(already.text) && !/boa sorte/i.test(already.text), already.text);
check("já mandei does not write a project summary (16/12 09:59)", !/pronto pra colar|resumo pronto/i.test(already.text) && !/40 mil/.test(already.text), already.text);

const urlHist: ChatMessage[] = [...afterDelivery, { role: "user", content: "https://www.meta.ai/share/abcd1234", ts: 11 }];
check("url path", pickActiveCtaPath(urlHist) === "url-share");
const urlReply = await generateReply(urlHist, undefined, "outro");
check("url share answers with the approved 'Eu não avalio por aqui' text and /comece", urlReply.text.startsWith("Eu não avalio por aqui, quem avalia é a IA da plataforma") && /comece/.test(urlReply.text) && !/boa sorte/i.test(urlReply.text) && !/qualquer outra coisa/i.test(urlReply.text), urlReply.text);
check("url share does not treat the link as the project nor write a summary", !/vou considerar isso como o seu projeto/.test(urlReply.text) && !/resumo pronto|pronto pra colar/i.test(urlReply.text) && !/40 mil/.test(urlReply.text), urlReply.text);
check("formatUrlShareReply equals the approved text", formatUrlShareReply(urlHist) === "Eu não avalio por aqui, quem avalia é a IA da plataforma, e é rápido: cola esse texto em oraculocultural.com.br/comece e a primeira avaliação sai na hora, grátis.");
const rewriteHist: ChatMessage[] = [...afterDelivery, { role: "user", content: "Pode montar um resumo pra mim?", ts: 11 }];
check("resumo request path", pickActiveCtaPath(rewriteHist) === "rewrite");
const rewriteReply = await generateReply(rewriteHist, undefined, "outro");
check("resumo request answers 'Eu não avalio por aqui' without summary", rewriteReply.text.startsWith("Eu não avalio por aqui") && !/resumo pronto|montei um resumo/i.test(rewriteReply.text) && !/40 mil/.test(rewriteReply.text), rewriteReply.text);

check("sticker inbound becomes [figurinha]", inboundTextFromWhatsApp({ type: "sticker" }) === "[figurinha]");
check("image without caption becomes [imagem]", inboundTextFromWhatsApp({ type: "image" }) === "[imagem]");
check("image caption is used as text", inboundTextFromWhatsApp({ type: "image", image: { caption: "Perfeito" } }) === "Perfeito");

const areaOnly: ChatMessage[] = [
  { role: "user", content: "Quero ver editais", ts: 1 },
  { role: "assistant", content: EDITAIS_CTA_OPENING, ts: 2 },
  { role: "user", content: "ok", ts: 3 },
];
const midAck = await generateReply(areaOnly, undefined, "outro");
check("ack mid-qualification keeps asking area, does not jump to goodbye", /[aá]rea/i.test(midAck.text) && midAck.text === EDITAIS_CTA_OPENING, midAck.text);

console.log("all active-cta tests passed");

// Print the proposed before/after examples for the approval report
console.log("\n===== EXAMPLE TEXTS =====");
console.log("--- ACK_CTA_TEXT ---\n" + ACK_CTA_TEXT);
console.log("--- ACK_CTA_SHORT_TEXT ---\n" + ACK_CTA_SHORT_TEXT);
console.log("--- NO MATCH ---\n" + emptyDelivery);
console.log("--- FU24 ---\n" + FOLLOWUP_24_TEXT);
console.log("--- FU48 ---\n" + FOLLOWUP_48_TEXT);
console.log("--- PASTE_HELP ---\n" + formatPasteHelp(pasteHist));
console.log("--- STILL STUCK (flag on) ---\n" + (process.env.HANDOFF_ENABLED = "1") && formatPasteHelpStillStuck());
console.log("--- URL (link de projeto) ---\n" + formatUrlShareReply(urlHist));
console.log("--- ALREADY SENT ---\n" + formatAlreadySentReply(alreadyHist));
delete process.env.HANDOFF_ENABLED;

const opening = ensureActiveClose(
  "Oi! Aqui é a Fernanda, assistente virtual do Oráculo Cultural. Vou te ajudar a achar editais que combinam com o seu projeto. Qual é a área? (música, audiovisual, teatro, artes visuais, patrimônio...)",
);
check("opening question gets no /comece appended", !/comece/.test(opening), opening);
check("estado question gets no /comece", !/comece/.test(ensureActiveClose("Legal! E o projeto é de qual estado?")));
