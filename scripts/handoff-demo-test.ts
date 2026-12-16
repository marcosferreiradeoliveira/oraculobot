process.env.WHATSAPP_DRY_RUN = "1";
delete process.env.HANDOFF_ENABLED;
delete process.env.DEMO_OFFER_ENABLED;
delete process.env.DEMO_BOOKING_URL;
delete process.env.SCHEDULING_LINK;

import { generateReply, HANDOFF_MESSAGE } from "../lib/bot.js";
import { alreadyDeliveredEditais, extractQualification } from "../lib/catalog.js";
import { formatDemoOfferMessage, isMatureLead, shouldOfferDemo } from "../lib/demoOffer.js";
import { dueFollowups, plannedFollowups } from "../lib/followups.js";
import {
  HANDOFF_LEAD_MESSAGE,
  HANDOFF_TEAM_LINK,
  formatHandoffNotification,
  isExplicitHumanRequest,
  isHotLeadHandoff,
} from "../lib/handoff.js";
import type { Contact } from "../lib/store.js";
import type { ChatMessage } from "../lib/store.js";

function check(name: string, cond: boolean, extra?: string) {
  if (!cond) throw new Error(`FAIL: ${name}${extra ? " " + extra : ""}`);
  console.log("ok", name);
}

const human = "Quero falar com um atendente";
check("explicit human is detected", isExplicitHumanRequest(human));
check("escrito alone is not a hot handoff", !isHotLeadHandoff("escrito e ja contemplado por um edital PROAC Hip Hop em 2024"));
check("price/consultoria is hot", isHotLeadHandoff("quanto custa o plano?") && isHotLeadHandoff("quero uma consultoria"));

const offHuman = await generateReply(
  [{ role: "user", content: human, ts: Date.now() }],
  undefined,
  "outro",
);
check("flag off keeps the current handoff text (no wa.me)", offHuman.handoff === true && offHuman.text === HANDOFF_MESSAGE && !offHuman.text.includes("wa.me"));

process.env.HANDOFF_ENABLED = "1";
const onHuman = await generateReply(
  [{ role: "user", content: human, ts: Date.now() }],
  undefined,
  "outro",
);
check("flag on uses approved wa.me text", onHuman.handoff === true && onHuman.text === HANDOFF_LEAD_MESSAGE && onHuman.text.includes(HANDOFF_TEAM_LINK));

const onHot = await generateReply(
  [{ role: "user", content: "Quanto custa o plano?", ts: Date.now() }],
  undefined,
  "outro",
);
check("flag on hands off a pricing ask", onHot.handoff === true && onHot.text === HANDOFF_LEAD_MESSAGE);

delete process.env.HANDOFF_ENABLED;
const mid: ChatMessage[] = [
  { role: "user", content: "Quero ver editais", ts: 1 },
  { role: "assistant", content: "Qual é a área?", ts: 2 },
  { role: "user", content: "Hip hop", ts: 3 },
  { role: "assistant", content: "De qual estado é o projeto?", ts: 4 },
  { role: "user", content: "Sp", ts: 5 },
  { role: "assistant", content: "O projeto já está escrito ou ainda é uma ideia?", ts: 6 },
  { role: "user", content: "escrito e ja contemplado por um edital PROAC Hip Hop em 2024", ts: 7 },
];
const midQ = extractQualification(mid);
check("escrito in qualification is mature once área+UF exist", isMatureLead(mid, midQ) === true);
const onlyAreaUf: ChatMessage[] = mid.slice(0, 5);
check("área+UF alone is not mature", isMatureLead(onlyAreaUf, extractQualification(onlyAreaUf)) === false);

check("no demo URL means no offer", shouldOfferDemo({ history: mid, qualification: midQ, deliveredEditais: true }) === false);

process.env.DEMO_OFFER_ENABLED = "1";
process.env.DEMO_BOOKING_URL = "https://buildaicrm.web.app/agendar/oraculo-cultural";
const offer = formatDemoOfferMessage();
check("demo text uses the configured Oráculo URL", Boolean(offer && offer.includes("https://buildaicrm.web.app/agendar/oraculo-cultural") && offer.includes("ver o Oráculo na prática")));
check("demo is offered when mature + URL + flag-side helper", shouldOfferDemo({ history: mid, qualification: midQ, deliveredEditais: true, bookingUrl: process.env.DEMO_BOOKING_URL }));

const midPlus: ChatMessage[] = [
  ...mid,
  { role: "assistant", content: "Legal! E quanto mais ou menos você precisa captar?", ts: 8 },
  { role: "user", content: "pode ser uns 40 mil", ts: 9 },
];
const withDemo = await generateReply(midPlus, undefined, "outro");
check("flag on appends demo after delivery and does not handoff", withDemo.handoff === false && Boolean(withDemo.demoOffered) && withDemo.text.includes("oraculocultural.com.br") && withDemo.text.includes("/agendar/oraculo-cultural"));
check("delivery still has no phase/value question", !/precisa captar|faixa de valor|já está escrito ou ainda é uma ideia/i.test(withDemo.text));

delete process.env.DEMO_OFFER_ENABLED;
delete process.env.DEMO_BOOKING_URL;
const without = await generateReply(midPlus, undefined, "outro");
check("flag off delivery has no demo booking link", !without.text.includes("buildaicrm.web.app") && !without.demoOffered);

const notice = formatHandoffNotification({
  whenIso: "2026-11-26T18:00:00.000Z",
  reason: "Pediu atendimento humano",
  trigger: "Quero falar com um atendente",
  nome: "Nome",
  whatsapp: "55...",
  etapa: "qualificando",
});
check("notification subject and wa.me", notice.subject === "[Oráculo] Handoff no WhatsApp" && notice.body.includes("https://wa.me/5521966225632") && notice.body.includes("Motivo:"));

const contact: Contact = {
  wa_id: "test-handoff",
  messages: [
    { role: "user", content: "oi", ts: 1 },
    { role: "assistant", content: "olá", ts: 2 },
  ],
  updatedAt: 3,
  handoffAt: 4,
};
check("handoffAt blocks auto follow-ups", plannedFollowups(contact).length === 0 && dueFollowups(contact, Date.now()).length === 0);

console.log("all handoff/demo tests passed");
