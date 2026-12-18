// Aceitação 16/12: /comece uma vez, no fechamento. Sem Gemini. Sem WhatsApp.
process.env.WHATSAPP_DRY_RUN = "1";

import { ANUNCIO_OPENING, BOT_IDENTITY_TEXT, generateReply, shapeOutbound } from "../lib/bot.js";
import { PREFILLED_CTWA_AVALIAR_TEXT } from "../lib/referral.js";
import type { ChatMessage } from "../lib/store.js";

let failed = 0;
function check(name: string, cond: boolean, extra?: string) {
  if (!cond) failed++;
  console.log(cond ? "ok  " : "FAIL", name, extra ? `— ${extra}` : "");
}

const t0 = Date.now();
const u = (content: string, i: number): ChatMessage => ({ role: "user", content, ts: t0 + i });
const a = (content: string, i: number): ChatMessage => ({ role: "assistant", content, ts: t0 + i });

function offers(text: string): number {
  return (text.match(/6 avaliações grátis/gi) || []).length;
}
const BRACKET_RE = /\[[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9 _\/-]{2,}\]/;
const NO_EDITAL_RE = /nenhum\s+edital|n[aã]o\s+(tem|h[aá]|encontrei|existe)\s+(nenhum\s+)?edita|cat[aá]logo|n[aã]o\s+encaixa/i;
const CREDITOS_RE = /30\s+cr[eé]ditos/i;
const ROUANET_RE = /lei rouanet/i;

const BAD =
  "[EDITAIS DO CATÁLOGO]\nNenhum edital do catálogo encaixa.\n\n" +
  "Tem sim um caminho aberto pra você: a Lei Rouanet, que recebe projetos o ano todo. " +
  "São 30 créditos grátis, sem cartão: oraculocultural.com.br/comece " +
  "São 6 avaliações grátis, sem cartão: https://oraculocultural.com.br/comece";

function links(text: string): number {
  return (text.match(/oraculocultural\.com\.br\/comece/gi) || []).length;
}

type Turn = { user: string; model: string };

function walk(label: string, prior: ChatMessage[], turns: Turn[]) {
  console.log(`\n===== ${label} =====`);
  const history = [...prior];
  const replies: string[] = [];
  turns.forEach((turn, idx) => {
    history.push(u(turn.user, history.length + 1));
    const text = shapeOutbound(turn.model, history, "anuncio_whatsapp");
    console.log(`-- ${idx + 1} ${turn.user}`);
    console.log(text);
    replies.push(text);
    history.push(a(text, history.length + 1));
  });
  return replies;
}

const opening =
  "Oi! Aqui é a Fernanda, assistente virtual do Oráculo Cultural. Posso te ajudar a deixar o seu projeto mais forte para os editais. Me diz a sua área: música, audiovisual, teatro, dança, artes visuais, patrimônio ou outra?";

// Conversa 1: cidade, "preciso", ONG com menos de um ano, conta criada + corrigem o projeto.
const c1 = walk("conversa 1", [u("Oi! Quero ajuda para encontrar editais para o meu projeto cultural.", 1), a(opening, 2), u("música", 3), a("E em qual estado o projeto acontece? É para eu filtrar os editais daí.", 4)], [
  { user: "Recife", model: BAD },
  { user: "preciso", model: "Beleza, vamos em frente.\n\n" + BAD },
  {
    user: "a ONG tem menos de um ano",
    model: "Uma ONG com menos de um ano ainda consegue inscrever, desde que o projeto esteja bem escrito.\n\n" + BAD,
  },
  {
    user: "já criei a conta, vocês corrigem o projeto?",
    model: "Eu não avalio por aqui, quem avalia é a IA da plataforma. " + BAD,
  },
]);

check("c1 cidade sem link", links(c1[0]) === 0, c1[0]);
check("c1 cidade sem oferta", !/6 avaliações grátis/.test(c1[0]));
check("c1 cidade sem 30 créditos, sem marcador, sem 'não há edital'", !CREDITOS_RE.test(c1[0]) && !BRACKET_RE.test(c1[0]) && !NO_EDITAL_RE.test(c1[0]));
check("c1 preciso é o fechamento: um link e uma oferta, sem Rouanet", links(c1[1]) === 1 && offers(c1[1]) === 1 && !ROUANET_RE.test(c1[1]), c1[1]);
check("c1 depois do fechamento não repete a Lei Rouanet", !ROUANET_RE.test(c1[2]) && !ROUANET_RE.test(c1[3]));
check("c1 ONG sem link e sem oferta", links(c1[2]) === 0 && !/6 avaliações grátis/.test(c1[2]), c1[2]);
check("c1 ONG não repete a explicação da entrega", !/tem p[uú]blico e tem caminho|fica mais forte ainda quando entra no Oráculo/i.test(c1[2]), c1[2]);
check("c1 conta criada sem link, sem 30 créditos, sem marcador", links(c1[3]) === 0 && !CREDITOS_RE.test(c1[3]) && !BRACKET_RE.test(c1[3]) && !NO_EDITAL_RE.test(c1[3]), c1[3]);
check("c1 conta criada ajuda a usar a conta", /não avalio por aqui|onde travou|já está com a conta/i.test(c1[3]), c1[3]);
check("c1 link uma única vez na conversa", c1.reduce((n, r) => n + links(r), 0) === 1);
check("c1 oferta uma única vez", c1.reduce((n, r) => n + offers(r), 0) === 1);

// Conversa 2: lei de reciclagem, Porto Alegre, projeto nacional.
const ROUANET_ONCE =
  "Tem sim um caminho aberto pra você: a Lei Rouanet, que recebe projetos o ano todo. Você inscreve o projeto e, depois de aprovado, pode captar com empresas que patrocinam usando o imposto de renda. " +
  "São 30 créditos grátis: oraculocultural.com.br/comece São 6 avaliações grátis, sem cartão: https://oraculocultural.com.br/comece";

const c2 = walk("conversa 2", [u("Oi", 1), a(opening, 2)], [
  { user: "quero saber da lei de reciclagem", model: ROUANET_ONCE },
  { user: "Porto Alegre", model: "A Lei Rouanet também vale em Porto Alegre. " + BAD },
  {
    user: "o projeto é nível Brasil e não é só Porto Alegre",
    model: "Entendi, o projeto é nacional, não fica preso a Porto Alegre.\n\nA Lei Rouanet recebe projetos o ano todo. " + BAD,
  },
]);

check("c2 lei de reciclagem não recebe Rouanet e não leva link", links(c2[0]) === 0 && !ROUANET_RE.test(c2[0]) && !CREDITOS_RE.test(c2[0]) && /tem p[uú]blico e tem caminho/i.test(c2[0]), c2[0]);
check("c2 Porto Alegre sem link e sem repetir a Lei Rouanet", links(c2[1]) === 0 && !ROUANET_RE.test(c2[1]), c2[1]);
check("c2 correção nacional é o fechamento: um link", links(c2[2]) === 1, c2[2]);
check("c2 correção não repete a Lei Rouanet nem a entrega", !ROUANET_RE.test(c2[2]) && !/tem p[uú]blico e tem caminho/i.test(c2[2]), c2[2]);
check("c2 sem marcador, sem 30 créditos, sem 'não há edital'", c2.every((r) => !BRACKET_RE.test(r) && !CREDITOS_RE.test(r) && !NO_EDITAL_RE.test(r)));
check("c2 link uma única vez", c2.reduce((n, r) => n + links(r), 0) === 1);
check("c2 oferta uma única vez", c2.reduce((n, r) => n + offers(r), 0) === 1);

// Pediu o link de novo depois do fechamento: o link volta, a oferta não.
const againHist: ChatMessage[] = [
  u("música", 1),
  a("E em qual estado o projeto acontece?", 2),
  u("Recife", 3),
  a(c1[0], 4),
  u("preciso", 5),
  a(c1[1], 6),
  u("perdi o link", 7),
];
const again = shapeOutbound("Claro, segue de novo: oraculocultural.com.br/comece e também https://oraculocultural.com.br/comece. São 6 avaliações grátis, sem cartão: oraculocultural.com.br/comece", againHist, "outro");
console.log("\n-- pediu de novo\n" + again);
check("pedido de novo: um link, oferta não repete", links(again) === 1 && !/6 avaliações grátis/.test(again), again);

// Conta criada antes de qualquer /comece: não empurra cadastro.
const accountFirst = shapeOutbound(
  "Cria a conta aqui: oraculocultural.com.br/comece. São 6 avaliações grátis, sem cartão: oraculocultural.com.br/comece",
  [u("música", 1), a("E em qual estado o projeto acontece?", 2), u("Recife", 3), a(c1[0], 4), u("já criei a conta e já avaliei", 5)],
  "anuncio_whatsapp",
);
console.log("\n-- conta antes do link\n" + accountFirst);
check("conta antes do link: sem /comece, pergunta onde travou", links(accountFirst) === 0 && /onde travou/i.test(accountFirst), accountFirst);

const arrival = await generateReply([u(PREFILLED_CTWA_AVALIAR_TEXT, 1)], undefined, "anuncio_whatsapp");
console.log("\n-- chegada avaliar\n" + arrival.text);
check("chegada abre a conversa, sem 'não avalio' e sem link", arrival.text === ANUNCIO_OPENING && !/não avalio por aqui/i.test(arrival.text) && !/assistente virtual/i.test(arrival.text) && links(arrival.text) === 0, arrival.text);
check("abertura fala de final de ano e pede a área", /final de ano/i.test(arrival.text) && /avaliação é grátis/i.test(arrival.text) && /música, audiovisual, teatro/.test(arrival.text), arrival.text);

const later = await generateReply(
  [u(PREFILLED_CTWA_AVALIAR_TEXT, 1), a(ANUNCIO_OPENING, 2), u("Pode avaliar o texto do meu projeto aqui?", 3)],
  undefined,
  "anuncio_whatsapp",
);
console.log("\n-- depois da abertura\n" + later.text);
check("depois da abertura, pedido de nota não avalia no chat", /não avalio por aqui/i.test(later.text) && links(later.text) === 0, later.text);

const who = await generateReply(
  [u(PREFILLED_CTWA_AVALIAR_TEXT, 1), a(ANUNCIO_OPENING, 2), u("você é um robô?", 3)],
  undefined,
  "anuncio_whatsapp",
);
check("pergunta se é robô responde honesto e sem link", who.text === BOT_IDENTITY_TEXT && links(who.text) === 0, who.text);

const image = await generateReply([u("[imagem]", 1)], undefined, "anuncio_whatsapp");
check("imagem não vê e pede texto, sem link", /não consigo ver imagem nem ouvir áudio/.test(image.text) && links(image.text) === 0, image.text);

const closeHist: ChatMessage[] = [u("música", 1), a("E em qual estado?", 2), u("Recife", 3), a(c1[0], 4), u("preciso", 5)];
const withLead = shapeOutbound("Beleza, vamos em frente.", closeHist, "anuncio_whatsapp", { leadId: "bQvulZJke2E9PUECLTDL" });
check("link final leva lead_id e não leva telefone", links(withLead) === 1 && /lead_id=bQvulZJke2E9PUECLTDL/.test(withLead) && !/5521/.test(withLead), withLead);
const withPhone = shapeOutbound("Beleza, vamos em frente.", closeHist, "anuncio_whatsapp", { leadId: "5521985145348" });
check("telefone não entra na URL", links(withPhone) === 1 && !/lead_id=/.test(withPhone), withPhone);
const flagged = shapeOutbound(
  "Cria a conta aqui: oraculocultural.com.br/comece. São 6 avaliações grátis, sem cartão: oraculocultural.com.br/comece",
  closeHist,
  "anuncio_whatsapp",
  { jaTemConta: true, leadId: "bQvulZJke2E9PUECLTDL" },
);
check("flag ja_tem_conta bloqueia link e oferta", links(flagged) === 0 && !/6 avaliações grátis/.test(flagged), flagged);

console.log(failed ? `\n${failed} failed` : "\nall link-once tests passed");
if (failed) process.exit(1);
