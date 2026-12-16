process.env.WHATSAPP_DRY_RUN = "1";

import { EDITAIS_UF_QUESTION, generateReply } from "../lib/bot.js";
import { extractQualification, nextQualificationSlot } from "../lib/catalog.js";
import type { ChatMessage } from "../lib/store.js";

function check(name: string, cond: boolean, extra?: string) {
  if (!cond) throw new Error(`FAIL: ${name}${extra ? " " + extra : ""}`);
  console.log("ok", name);
}

const ts = Date.now();
let n = 0;
const t = () => ts + ++n;

const midFlow: ChatMessage[] = [
  { role: "user", content: "Quero ver editais", ts: t() },
  {
    role: "assistant",
    content: "Beleza! Vou te ajudar a achar editais abertos que combinam com o seu projeto. Qual é a área? (música, audiovisual, teatro, artes visuais, patrimônio...)",
    ts: t(),
  },
  { role: "user", content: "Hip hop", ts: t() },
  { role: "assistant", content: "De qual estado é o projeto?", ts: t() },
  { role: "user", content: "Sp", ts: t() },
  { role: "assistant", content: "O projeto já está escrito ou ainda é uma ideia?", ts: t() },
  { role: "user", content: "escrito e ja contemplado por um edital PROAC Hip Hop em 2024", ts: t() },
  {
    role: "assistant",
    content: "Legal! E quanto mais ou menos você precisa captar ou qual é a faixa de valor para o próximo passo?",
    ts: t(),
  },
];

const q = extractQualification(midFlow);
check("ready before next inbound", q.area === "musica" && q.uf === "SP" && nextQualificationSlot(q) === null);

const nextInbound: ChatMessage[] = [...midFlow, { role: "user", content: "pode ser uns 40 mil", ts: t() }];
const reply = await generateReply(nextInbound, undefined, "outro");
check("does not hand off", reply.handoff === false);
check("does not ask phase or value again", !/j[aá] est[aá] escrito|ainda [eé] uma ideia|precisa captar|faixa de valor/i.test(reply.text));
const editalLinks = reply.text.match(/oraculocultural\.com\.br\/(?:edital\/|[a-z0-9]+(?:-[a-z0-9]+)+)/gi) || [];
check("includes Oráculo edital link", editalLinks.length > 0, reply.text);
check("delivery does not include /comece", !/oraculocultural\.com\.br\/comece/i.test(reply.text));
check("uses existing UTMs", /utm_source=whatsapp/.test(reply.text) && /utm_medium=bot/.test(reply.text));
check("links are Oráculo only", !/(https?:\/\/)(?!oraculocultural\.com\.br)[^\s]+/i.test(reply.text));
check("at most three edital links", editalLinks.length <= 3, String(editalLinks.length));

const onlyArea: ChatMessage[] = [
  { role: "user", content: "Quero ver editais", ts: t() },
  { role: "assistant", content: "Qual é a área?", ts: t() },
  { role: "user", content: "Teatro", ts: t() },
];
const ufAsk = await generateReply(onlyArea, undefined, "anuncio_whatsapp");
check("after area, asks only UF", ufAsk.text === EDITAIS_UF_QUESTION || /^de qual estado/i.test(ufAsk.text));
check("UF question does not include phase or value", !/escrito|ideia|captar/i.test(ufAsk.text));

const already: ChatMessage[] = [
  ...nextInbound,
  { role: "assistant", content: reply.text, ts: t() },
  { role: "user", content: "obrigado", ts: t() },
];
const after = await generateReply(already, undefined, "outro");
const firstIds = new Set((reply.text.match(/oraculocultural\.com\.br\/edital\/[A-Za-z0-9]+/g) || []));
const afterIds = new Set((after.text.match(/oraculocultural\.com\.br\/edital\/[A-Za-z0-9]+/g) || []));
const repeatedList = firstIds.size > 0 && afterIds.size === firstIds.size && [...firstIds].every((id) => afterIds.has(id)) && after.text.includes("Separei editais abertos");
check("does not automatically re-send the same delivery list", !repeatedList);
check("thanks after delivery is the one /comece", (after.text.match(/oraculocultural\.com\.br\/comece/gi) || []).length === 1 && /6 avaliações grátis, sem cartão/.test(after.text), after.text);

console.log("all short-flow tests passed");
console.log("--- sample next-inbound reply ---");
console.log(reply.text);
