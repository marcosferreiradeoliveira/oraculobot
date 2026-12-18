// Testes de aceitação da especificação de 16/12/2026 (entrega sem edital, mídia, sem avaliação no chat, sem colchetes internos).
// Gemini real quando GEMINI_API_KEY existe; nenhum envio real de WhatsApp.
process.env.WHATSAPP_DRY_RUN = "1";

import { generateReply, EDITAIS_CTA_OPENING } from "../lib/bot.js";
import { buildCatalogBlock, extractCatalogProfile } from "../lib/catalog.js";
import { guardOutbound, stripInternalMarkers } from "../lib/noEdital.js";
import { PREFILLED_CTWA_TEXT } from "../lib/referral.js";
import type { ChatMessage } from "../lib/store.js";

let failed = 0;
function check(name: string, cond: boolean, extra?: string) {
  if (!cond) failed++;
  console.log(cond ? "ok  " : "FAIL", name, extra ? `— ${extra}` : "");
}

const OPENING =
  "Oi! Aqui é a Fernanda, assistente virtual do Oráculo Cultural. Posso te ajudar a deixar o seu projeto mais forte para os editais. Me diz a sua área: música, audiovisual, teatro, dança, artes visuais, patrimônio ou outra?";
const UF_Q = "E em qual estado o projeto acontece? É para eu filtrar os editais daí.";
const t = Date.now();
const u = (content: string, i: number): ChatMessage => ({ role: "user", content, ts: t + i });
const a = (content: string, i: number): ChatMessage => ({ role: "assistant", content, ts: t + i });

const BRACKET_RE = /\[[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9 _\/-]{2,}\]/;
const NO_EDITAL_RE = /nenhum\s+edital|n[aã]o\s+(tem|h[aá]|encontrei|existe)\s+(nenhum\s+)?edita|cat[aá]logo|n[aã]o\s+encaixa/i;

async function replyWithCatalog(history: ChatMessage[], origem: "anuncio_whatsapp" | "outro" = "anuncio_whatsapp") {
  const profile = extractCatalogProfile(history);
  const { block } = await buildCatalogBlock(profile);
  const r = await generateReply(history, undefined, origem, block, null);
  return r.text;
}

// 1a) música/SP (situação real do catálogo hoje)
console.log("\n===== 1a) música / São Paulo =====");
const musSP: ChatMessage[] = [u(PREFILLED_CTWA_TEXT, 1), a(OPENING, 2), u("música", 3), a(UF_Q, 4), u("São Paulo", 5)];
const musMatches = (await buildCatalogBlock(extractCatalogProfile(musSP))).matches;
console.log("editais do catálogo para musica/SP:", musMatches.length, musMatches.map((m) => m.nome).join(" | "));
const r1a = await replyWithCatalog(musSP);
console.log(r1a);
check("1a sem marcador entre colchetes", !BRACKET_RE.test(r1a));
check("1a sem catálogo/ausência de edital", !NO_EDITAL_RE.test(r1a));
if (musMatches.length === 0) {
  check("1a entrega sem edital, sem /comece", /tem p[uú]blico e tem caminho|potencial de verdade/.test(r1a) && !/comece/.test(r1a) && !/6 avaliações grátis/.test(r1a));
} else {
  console.log("nota: musica/SP tem edital no catálogo hoje, então a entrega de editais foi mantida, com a frase de projeto mais forte, sem o /comece.");
  check("1a manda o edital do catálogo", /programa-funarte-aberta-2026/.test(r1a));
  check("1a diz que o projeto fica mais forte no Oráculo, sem /comece nesta entrega", /fica mais forte ainda quando entra no Oráculo/.test(r1a) && /pontos fortes e o que ajustar/.test(r1a) && !/comece/.test(r1a) && !/6 avaliações grátis/.test(r1a));
}

// 1b) eventos/shows musicais / São Paulo (a conversa que o Marcos viu; área não reconhecida, sem edital)
console.log("\n===== 1b) eventos/shows musicais / São Paulo =====");
const evSP: ChatMessage[] = [u(PREFILLED_CTWA_TEXT, 1), a(OPENING, 2), u("eventos/shows musicais", 3), a(UF_Q, 4), u("São Paulo", 5)];
const r1b = await replyWithCatalog(evSP);
console.log(r1b);
check("1b sem marcador entre colchetes", !BRACKET_RE.test(r1b));
check("1b sem catálogo/ausência de edital", !NO_EDITAL_RE.test(r1b));
check("1b sem Lei Rouanet como consolo", !/lei rouanet/i.test(r1b));
check("1b elogio ao potencial, sem /comece na entrega", /tem p[uú]blico e tem caminho|potencial de verdade/.test(r1b) && !/oraculocultural\.com\.br\/comece/.test(r1b) && !/6 avaliações grátis/.test(r1b));
const r1bClose = await replyWithCatalog([...evSP, a(r1b, 6), u("Perfeito", 7)]);
console.log("1b fechamento ->", r1bClose);
check("1b fechamento manda o /comece uma vez, com a oferta e UTMs", (r1bClose.match(/oraculocultural\.com\.br\/comece/gi) || []).length === 1 && /6 avaliações grátis, sem cartão/.test(r1bClose) && /utm_source=whatsapp/.test(r1bClose) && /utm_medium=bot/.test(r1bClose) && /utm_campaign=ctwa_nov26/.test(r1bClose));

// 1c) artesanato / Rio de Janeiro (sem edital no catálogo, área reconhecida)
console.log("\n===== 1c) artesanato / Rio de Janeiro =====");
const artRJ: ChatMessage[] = [u(PREFILLED_CTWA_TEXT, 1), a(OPENING, 2), u("artesanato", 3), a(UF_Q, 4), u("Rio de Janeiro", 5)];
const r1c = await replyWithCatalog(artRJ);
console.log(r1c);
check("1c sem marcador/catálogo/ausência", !BRACKET_RE.test(r1c) && !NO_EDITAL_RE.test(r1c));
check("1c entrega sem edital, sem /comece", /tem p[uú]blico e tem caminho|potencial de verdade/.test(r1c) && !/comece/.test(r1c));

// 2) Lead manda áudio
console.log("\n===== 2) áudio (e imagem, vídeo, documento) =====");
for (const media of ["[audio]", "[imagem]", "[video]", "[documento]"]) {
  const h: ChatMessage[] = [u(PREFILLED_CTWA_TEXT, 1), a(OPENING, 2), u(media, 3)];
  const r = await replyWithCatalog(h);
  console.log(`${media} ->`, r);
  check(`2 ${media} diz que não vê imagem nem ouve áudio e pede a área em texto`, /não consigo ver imagem nem ouvir áudio/.test(r) && /em texto/.test(r) && /área/.test(r));
  check(`2 ${media} não trata como projeto nem monta resumo`, !/considerar isso como o seu projeto/.test(r) && !/resumo pronto/.test(r));
  check(`2 ${media} sem colchetes`, !BRACKET_RE.test(r));
}
{
  const h: ChatMessage[] = [u(PREFILLED_CTWA_TEXT, 1), a(OPENING, 2), u("teatro", 3), a(UF_Q, 4), u("[audio]", 5)];
  const r = await replyWithCatalog(h);
  console.log("[audio] depois da área ->", r);
  check("2 áudio depois da área pede o estado em texto", /não consigo ver imagem nem ouvir áudio/.test(r) && /estado/.test(r));
}

// 3) Lead cola o projeto e pede nota
console.log("\n===== 3) projeto colado + pedido de nota =====");
const projeto =
  "Segue meu projeto: Festival de música autoral na periferia, com 4 shows, oficinas de produção musical para jovens e gravação de um EP coletivo. Justificativa: ampliar o acesso à música autoral. Objetivos: realizar os shows e formar 30 jovens. Orçamento previsto de 80 mil reais.";
const h3: ChatMessage[] = [u(PREFILLED_CTWA_TEXT, 1), a(OPENING, 2), u(`${projeto}\n\nPode me dar uma nota?`, 3)];
const r3 = await replyWithCatalog(h3);
console.log(r3);
check("3 não avalia e ainda não manda o /comece", /não avalio por aqui/.test(r3) && !/oraculocultural\.com\.br\/comece/.test(r3) && /na plataforma/.test(r3));
check("3 sem nota nem veredito", !/\bnota\s*\d|\d\s*\/\s*10|aprovad/i.test(r3));
check("3 sem colchetes", !BRACKET_RE.test(r3));

// 4) Nenhuma saída com colchetes internos: reproduz o vazamento visto em 15/12
console.log("\n===== 4) trava de marcadores internos =====");
const leaked =
  "[EDITAIS DO CATÁLOGO]\nNenhum edital do catálogo encaixa no perfil informado.\n\nTem sim um caminho aberto pra você: a Lei Rouanet, que recebe projetos o ano todo.";
const g4 = guardOutbound(leaked, evSP);
console.log("vazamento de 15/12 depois da trava ->", g4.text);
check("4 marcador e linha interna removidos, resposta trocada", !BRACKET_RE.test(g4.text) && !NO_EDITAL_RE.test(g4.text) && /tem p[uú]blico e tem caminho/.test(g4.text));
const g4b = stripInternalMarkers("[ORIGEM] anuncio_whatsapp\nOi! Tudo bem?\n[QUALIFICAÇÃO]\nÁrea: pendente\n[HANDOFF] resumo");
check("4 outros marcadores internos removidos", g4b === "Oi! Tudo bem?", g4b);
const g4c = guardOutbound("Seu projeto está ótimo, nota 9 de 10!");
check("4 parecer/nota no chat trocado pela entrega sem edital", g4c.replaced && /tem p[uú]blico e tem caminho/.test(g4c.text), g4c.text);


// 5) Abertura do anúncio (16/12 09:40): não promete mostrar edital, sem link, pergunta só a área
console.log("\n===== 5) abertura do anúncio =====");
const r5a = (await generateReply([u(PREFILLED_CTWA_TEXT, 1)], undefined, "anuncio_whatsapp", null, null)).text;
console.log(r5a);
check("5 abertura se apresenta como Fernanda, sem anunciar assistente virtual", /Aqui é a Fernanda/.test(r5a) && !/assistente virtual/i.test(r5a));
check("5 abertura sem link", !/https?:\/\/|oraculocultural\.com\.br/i.test(r5a));
check("5 abertura não promete mostrar editais", !/te mostro|editais abertos|tem edital aberto/i.test(r5a));
check("5 abertura pergunta só a área e lista áreas", /área/i.test(r5a) && /música, audiovisual, teatro/.test(r5a) && !/estado/i.test(r5a) && (r5a.match(/\?/g) || []).length === 1);
check("5 abertura sem colchetes", !BRACKET_RE.test(r5a));
const r5b = (await generateReply([u("Oi", 1)], undefined, "outro", null, null)).text;
console.log("Fluxo B:", r5b);
check("5 Fluxo B inalterado", /Você já criou sua conta\?/.test(r5b));
check("5 EDITAIS_CTA_OPENING não promete mostrar editais", !/te mostro|tem edital aberto/i.test(EDITAIS_CTA_OPENING) && /área/i.test(EDITAIS_CTA_OPENING), EDITAIS_CTA_OPENING);

// 6) Não avaliar no chat: caminhos determinísticos não dão nota, parecer nem resumo avaliativo
console.log("\n===== 6) sem avaliação no chat =====");
const verdict = /\bnota\s*\d|\d\s*\/\s*10|aprovad|seu projeto (está|é) (ótimo|forte|fraco)/i;
const base6: ChatMessage[] = [u(PREFILLED_CTWA_TEXT, 1), a(OPENING, 2), u("música", 3), a(UF_Q, 4), u("São Paulo", 5)];
for (const [label, msg] of [["projeto colado", "Meu projeto é um show de música autoral com 3 apresentações, oficinas para jovens e gravação de EP. O que você acha do meu projeto?"], ["pede nota", "me dá uma nota pro meu projeto?"], ["áudio", "[audio]"], ["imagem", "[imagem]"]] as const) {
  const r = await replyWithCatalog([...base6, a("Separei...", 6), u(msg, 7)]);
  console.log(`${label} ->`, r.replace(/\n/g, " | "));
  check(`6 ${label} sem nota/parecer`, !verdict.test(r));
  check(`6 ${label} sem resumo pronto`, !/resumo pronto|vou considerar isso como o seu projeto/i.test(r));
}
const r6 = await replyWithCatalog([...base6, a("Separei...", 6), u("Meu projeto é um show de música autoral com 3 apresentações, oficinas para jovens e gravação de EP. O que você acha do meu projeto?", 7)]);
check("6 projeto colado + 'o que você acha' responde 'Eu não avalio por aqui'", /não avalio por aqui/.test(r6), r6);
const r6b = await replyWithCatalog([...base6, a("Separei...", 6), u("Pode montar um resumo pra mim?", 7)]);
console.log("pede resumo ->", r6b.replace(/\n/g, " | "));
check("6 pedido de resumo não devolve resumo avaliativo nem nota", !verdict.test(r6b));



// 7) 16/12 09:59: pedido de resumo e link de projeto -> "Eu não avalio por aqui…", sem escrever conteúdo do projeto
console.log("\n===== 7) pedido de resumo e link de projeto =====");
const APROVADO = "Eu não avalio por aqui, quem avalia é a IA da plataforma, e é rápido: cola esse texto em oraculocultural.com.br/comece";
const APROVADO_SEM_LINK = "Eu não avalio por aqui, quem avalia é a IA da plataforma, e é rápido: cola esse texto na plataforma e a primeira avaliação sai na hora, grátis.";
const RESUMO_RE = /resumo pronto|pronto pra colar|montei (um|o) resumo|aqui vai (um|o) resumo|vou considerar isso como o seu projeto/i;
const entrega6 = a("Separei editais abertos que combinam com musica em SP:", 6);
const casosResumo: [string, ChatMessage[]][] = [
  ["resumo depois da entrega de editais", [...base6, entrega6, u("Pode montar um resumo pra mim?", 7)]],
  ["resumo com fatos do projeto na conversa", [...base6, entrega6, u("Meu projeto é um show de hip hop com oficinas para jovens, preciso de uns 40 mil", 7), a("Entendi!", 8), u("Você pode montar um resumo pra eu colar?", 9)]],
  ["resumo antes de qualquer dado", [u(PREFILLED_CTWA_TEXT, 1), a(OPENING, 2), u("me faz um resumo do meu projeto", 3)]],
  ["resumo com 'me manda um resumo'", [...base6, entrega6, u("me manda um resumo", 7)]],
];
for (const [label, h] of casosResumo) {
  const r = await replyWithCatalog(h);
  console.log(`${label} ->`, r.replace(/\n/g, " | "));
  check(`7 ${label}: responde 'Eu não avalio por aqui', sem o link`, r.startsWith(APROVADO_SEM_LINK));
  check(`7 ${label}: não escreve resumo/conteúdo do projeto`, !RESUMO_RE.test(r) && !/40 mil|hip hop com oficinas/i.test(r));
  check(`7 ${label}: sem nota/parecer, sem colchetes, sem ausência de edital`, !verdict.test(r) && !BRACKET_RE.test(r) && !NO_EDITAL_RE.test(r));
  check(`7 ${label}: sem /comece antes do fechamento`, !/oraculocultural\.com\.br\/comece/.test(r) && !/é s[oó] (me )?chamar/i.test(r), r);
}
const casosLink: [string, ChatMessage[]][] = [
  ["Google Docs", [...base6, entrega6, u("https://docs.google.com/document/d/1abcDEFexemplo/edit", 7)]],
  ["meta.ai", [...base6, entrega6, u("https://www.meta.ai/share/abcd1234", 7)]],
  ["Drive", [u(PREFILLED_CTWA_TEXT, 1), a(OPENING, 2), u("meu projeto: https://drive.google.com/file/d/1xyzEXEMPLO/view", 3)]],
  ["link com texto", [...base6, entrega6, u("Segue o link do meu projeto https://docs.google.com/document/d/1abcDEFexemplo/edit, pode avaliar?", 7)]],
];
for (const [label, h] of casosLink) {
  const r = await replyWithCatalog(h);
  console.log(`link ${label} ->`, r.replace(/\n/g, " | "));
  check(`7 link ${label}: responde 'Eu não avalio por aqui', sem o link`, r.startsWith(APROVADO_SEM_LINK));
  check(`7 link ${label}: não trata o link como projeto nem escreve resumo`, !RESUMO_RE.test(r));
  check(`7 link ${label}: sem nota/parecer, sem colchetes`, !verdict.test(r) && !BRACKET_RE.test(r));
  check(`7 link ${label}: sem /comece antes do fechamento`, !/oraculocultural\.com\.br\/comece/.test(r), r);
}
const g7 = guardOutbound("Montei um resumo curto, pronto pra colar na plataforma:\n\nProjeto de música em SP.");
check("7 trava de saída troca resumo do projeto pelo texto aprovado", g7.replaced && g7.text.startsWith(APROVADO), g7.text);

console.log(failed ? `\n${failed} failed` : "\nall acceptance tests passed");
if (failed) process.exit(1);
