// Dry-run replays of real conversations. Real Gemini when needed, no WhatsApp send.
process.env.WHATSAPP_DRY_RUN = "1";

import { generateReply } from "../lib/bot.js";
import {
  buildCatalogBlock,
  extractCatalogProfile,
  extractQualification,
  formatQualificationHint,
} from "../lib/catalog.js";
import { PREFILLED_CTWA_TEXT } from "../lib/referral.js";
import type { ChatMessage } from "../lib/store.js";

if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY is required for replay-test");
  process.exit(1);
}

const OPENING_A =
  "Oi! Aqui é a Fernanda, assistente virtual do Oráculo Cultural. Vou te ajudar a achar editais que combinam com o seu projeto. Qual é a área? (música, audiovisual, teatro, artes visuais, patrimônio...)";

async function run(label: string, history: ChatMessage[], origem: "anuncio_whatsapp" | "outro") {
  const profile = extractCatalogProfile(history);
  const { block, matches, error } = await buildCatalogBlock(profile);
  if (error) {
    console.error(`FAIL ${label}: catalog error ${error}`);
    process.exit(1);
  }
  const hint = formatQualificationHint(extractQualification(history));
  const reply = await generateReply(history, undefined, origem, block, hint);
  console.log(`\n========== ${label} ==========`);
  console.log("--- profile ---", JSON.stringify(profile));
  console.log("--- slots ---", JSON.stringify(extractQualification(history)));
  console.log("--- bloco ---");
  console.log(block);
  console.log("--- matches ---");
  console.log(matches.map((m) => `${m.id} | ${m.nome}`).join("\n") || "(none)");
  console.log("--- resposta ---");
  console.log(reply.text);
  console.log("--- meta ---", JSON.stringify({ handoff: reply.handoff }));
  return { reply, profile, matches, block };
}

const ts = Date.now();
let n = 0;
const t = () => ts + ++n;

const c2: ChatMessage[] = [
  { role: "user", content: PREFILLED_CTWA_TEXT, ts: t() },
  { role: "assistant", content: OPENING_A, ts: t() },
  { role: "user", content: "Música canto Bossa Nova , Jazz Blues", ts: t() },
  { role: "assistant", content: "De qual estado é o projeto, e ele já está escrito ou ainda é uma ideia?", ts: t() },
  { role: "user", content: "Natal estou na 17 apresentacoes em espacos culturais, bares", ts: t() },
  { role: "assistant", content: "Quanto mais ou menos você precisa para esse projeto, mesmo que seja só uma faixa de valor?", ts: t() },
  { role: "user", content: "5.000,00", ts: t() },
];

const c2res = await run("C2 música/Natal entrega", c2, "anuncio_whatsapp");
if (!c2res.matches.some((m) => m.id === "bx3D7XpZxJTDRtYfzJdj")) {
  console.error("FAIL C2: expected Djalma Maranhão in catalog matches");
  process.exit(1);
}
if (/n[aã]o tem edital aberto/i.test(c2res.reply.text)) {
  console.error("FAIL C2: reply says não tem edital aberto");
  process.exit(1);
}
if (!/bx3D7XpZxJTDRtYfzJdj/.test(c2res.reply.text)) {
  console.error("FAIL C2: reply did not include Djalma id");
  process.exit(1);
}
if (!/utm_source=whatsapp/.test(c2res.reply.text) || !/utm_campaign=ctwa_nov26/.test(c2res.reply.text)) {
  console.error("FAIL C2: missing CTWA UTMs on links");
  process.exit(1);
}

const c2thanks: ChatMessage[] = [
  ...c2,
  {
    role: "assistant",
    content:
      c2res.reply.text ||
      "Tem um edital. oraculocultural.com.br/edital/bx3D7XpZxJTDRtYfzJdj São 30 créditos grátis: oraculocultural.com.br/comece",
    ts: t(),
  },
  { role: "user", content: "Ok grato", ts: t() },
];
const thanks = await run("C2 encerramento Ok grato", c2thanks, "anuncio_whatsapp");
if (
  !/oraculocultural\.com\.br\/comece/i.test(thanks.reply.text) ||
  !/6 avaliações grátis, sem cartão/i.test(thanks.reply.text) ||
  !/utm_campaign=ctwa_nov26/.test(thanks.reply.text) ||
  /é s[oó] (me )?chamar/i.test(thanks.reply.text) ||
  thanks.reply.text.includes("Quer que eu te mostre como cadastrar o projeto em 2 minutos?")
) {
  console.error(`FAIL C2 thanks: expected /comece CTA, got:\n${thanks.reply.text}`);
  process.exit(1);
}

const c4: ChatMessage[] = [
  { role: "user", content: "Queria ajuda pra montar um projeto de artesanato", ts: t() },
  {
    role: "assistant",
    content:
      "Oi! Aqui é a Fernanda, assistente virtual do Oráculo Cultural. Vou te ajudar a achar editais que combinam com o seu projeto.\n\nDe qual estado é o seu projeto de artesanato, e ele já está escrito ou ainda é uma ideia?",
    ts: t(),
  },
  { role: "user", content: "Itaguai", ts: t() },
  {
    role: "assistant",
    content: "Legal, do Rio de Janeiro! E me conta: esse projeto de artesanato já está escrito ou ainda é uma ideia?",
    ts: t(),
  },
  { role: "user", content: "Uma ideia", ts: t() },
  {
    role: "assistant",
    content:
      "Entendi, uma ideia é o melhor ponto de partida! Para eu ver se acho alguma oportunidade que combine, quanto mais ou menos você acha que vai precisar para colocar essa ideia em prática?",
    ts: t(),
  },
  { role: "user", content: "1.000", ts: t() },
];

const c4res = await run("C4 artesanato/Itaguaí entrega", c4, "anuncio_whatsapp");
if (/n[aã]o tem edital aberto/i.test(c4res.reply.text)) {
  console.error("FAIL C4: reply says não tem edital aberto");
  process.exit(1);
}
if (/caminho aberto/i.test(c4res.reply.text) || /oraculocultural\.com\.br\/comece/.test(c4res.reply.text)) {
  console.error("FAIL C4: empty catalog must not pitch Rouanet or send /comece");
  process.exit(1);
}
const c4HasCatalogLink = /oraculocultural\.com\.br\/(?!comece)/.test(c4res.reply.text);
if (c4HasCatalogLink && !/utm_campaign=ctwa_nov26/.test(c4res.reply.text)) {
  console.error("FAIL C4: catalog link missing CTWA UTMs");
  process.exit(1);
}
if (!c4HasCatalogLink && !/tem p[uú]blico e tem caminho|potencial de verdade|fica mais forte/i.test(c4res.reply.text)) {
  console.error("FAIL C4: expected the no-edital delivery");
  process.exit(1);
}

const c5: ChatMessage[] = [
  { role: "user", content: PREFILLED_CTWA_TEXT, ts: t() },
  { role: "assistant", content: OPENING_A, ts: t() },
  { role: "user", content: "Musica", ts: t() },
  {
    role: "assistant",
    content: "Legal, música! De qual estado é o seu projeto, e ele já está escrito ou ainda é uma ideia?",
    ts: t(),
  },
  {
    role: "user",
    content: "A principio uma ideia ,\nMais ja estamos colocando no papel",
    ts: t(),
  },
];

const c5res = await run("C5-like música, só fase", c5, "anuncio_whatsapp");
const c5text = c5res.reply.text.toLowerCase();
const asksEstado = /estado|cidade|de onde|qual estado|que estado|uf\b/.test(c5text);
const asksValor = /quanto|valor|captar|faixa/.test(c5text);
if (!asksEstado || asksValor) {
  console.error(`FAIL C5-like: should ask estado and not skip to valor.\n${c5res.reply.text}`);
  process.exit(1);
}

console.log("\nreplay tests passed");
