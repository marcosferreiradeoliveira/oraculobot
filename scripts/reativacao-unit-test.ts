import { isEditaisCta, isOptOutText } from "../lib/optout.js";
import { hasOptOut } from "../lib/followups.js";
import {
  FALLBACK_FIRST_NAME,
  REATIVACAO_PILOT_SIZE,
  buildReativacaoQueue,
  firstNameFromBrevo,
  hasEvaluation,
  isSendWindow,
  normalizeWaPhone,
  publicReativacaoReport,
  realSendBlockedReason,
  splitPilot,
} from "../lib/reativacao.js";
import { inboundTextFromWhatsApp } from "../lib/whatsapp.js";
import type { Contact } from "../lib/store.js";
import type { BrevoContact } from "../lib/brevo.js";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`ok  ${name}`);
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? " — " + detail : ""}`);
  }
}

check("SAIR is opt-out", isOptOutText("SAIR"));
check("sair with punctuation is opt-out", isOptOutText("sair."));
check("embedded SAIR is opt-out", isOptOutText("pode sair da lista"));
check("Não tenho interesse is opt-out", isOptOutText("Não tenho interesse"));
check("nao tenho interesse is opt-out", isOptOutText("nao tenho interesse"));
check("random text is not opt-out", !isOptOutText("quero ver um edital de teatro"));
check("Quero ver editais is CTA", isEditaisCta("Quero ver editais"));
check("CTA is not opt-out", !isOptOutText("Quero ver editais"));
check(
  "button title Normalizes as CTA",
  isEditaisCta(
    inboundTextFromWhatsApp({
      type: "interactive",
      interactive: { type: "button_reply", button_reply: { title: "Quero ver editais" } },
    }) || "",
  ),
);

const opted: Contact = {
  wa_id: "5521999999999",
  messages: [{ role: "user", content: "Não tenho interesse", ts: 1 }],
  updatedAt: 1,
};
check("hasOptOut sees Não tenho interesse", hasOptOut(opted));
check("hasOptOut sees flag", hasOptOut({ wa_id: "1", messages: [], updatedAt: 1, optOut: true }));

check("normalize adds 55", normalizeWaPhone("21988887777") === "5521988887777");
check("normalize keeps 55", normalizeWaPhone("+55 21 98888-7777") === "5521988887777");
check("first name fallback", firstNameFromBrevo({ attributes: {} }) === FALLBACK_FIRST_NAME);
check("first name uses NOME", firstNameFromBrevo({ attributes: { NOME: "Ana Clara" } }) === "Ana");
check("evaluation by date", hasEvaluation({ attributes: { ORACULO_PRIMEIRA_AVALIACAO_AT: "2026-11-01" } }));
check("evaluation by count", hasEvaluation({ attributes: { ORACULO_AVALIACOES: 1 } }));
check("no evaluation on zero", !hasEvaluation({ attributes: { ORACULO_AVALIACOES: 0 } }));

const list22: BrevoContact[] = [
  { id: 1, createdAt: "2026-11-01T10:00:00.000Z", attributes: { SMS: "5521911111111", NOME: "A" } },
  { id: 2, createdAt: "2026-11-02T10:00:00.000Z", attributes: { SMS: "5521922222222", NOME: "B" }, emailBlacklisted: true },
  { id: 3, createdAt: "2026-11-03T10:00:00.000Z", attributes: { SMS: "5521933333333", NOME: "C" } },
  { id: 4, createdAt: "2026-11-04T10:00:00.000Z", attributes: { NOME: "D" } },
  { id: 5, createdAt: "2026-11-05T10:00:00.000Z", attributes: { SMS: "5521955555555", ORACULO_AVALIACOES: 2 } },
  { id: 6, createdAt: "2026-11-06T10:00:00.000Z", attributes: { SMS: "21911111111", NOME: "dup" } }, // dup of 1
  { id: 7, createdAt: "2026-11-07T10:00:00.000Z", attributes: { SMS: "5521977777777", NOME: "E" } },
];
const list23: BrevoContact[] = [{ id: 30, attributes: { SMS: "5521933333333" } }];
const botContacts: Contact[] = [
  {
    wa_id: "5521977777777",
    messages: [{ role: "user", content: "oi", ts: 1 }],
    updatedAt: 1,
  },
];

const { skipped, eligible } = buildReativacaoQueue({ list22, list23, botContacts });
check("eligible is only the clean one", eligible.length === 1 && eligible[0].phone === "5521911111111", JSON.stringify({ n: eligible.length, skipped }));
check("skipped no_phone", skipped.no_phone === 1);
check("skipped blacklisted", skipped.blacklisted === 1);
check("skipped has_account", skipped.has_account === 1);
check("skipped has_evaluation", skipped.has_evaluation === 1);
check("skipped bot_conversation", skipped.bot_conversation === 1);
check("skipped duplicate", skipped.duplicate === 1);

const many = Array.from({ length: 30 }, (_, i) => ({
  id: 100 + i,
  createdAt: `2026-11-10T10:${String(i).padStart(2, "0")}:00.000Z`,
  attributes: { SMS: `5521988000${String(i).padStart(3, "0")}`, NOME: "P" },
})) as BrevoContact[];
const q = buildReativacaoQueue({ list22: many, list23: [], botContacts: [] });
const { pilot, remaining } = splitPilot(q.eligible);
check("pilot size 25", pilot.length === REATIVACAO_PILOT_SIZE);
check("remaining 5", remaining.length === 5);

check(
  "real send blocked by default env",
  realSendBlockedReason({ enabledEnv: false, requestedDry: false, templateApproved: true, inWindow: true }) ===
    "REATIVACAO_ENABLED is not 1",
);
check(
  "real send blocked by dry request",
  realSendBlockedReason({ enabledEnv: true, requestedDry: true, templateApproved: true, inWindow: true }) ===
    "request is dry-run",
);
check(
  "real send blocked by pending template",
  realSendBlockedReason({ enabledEnv: true, requestedDry: false, templateApproved: false, inWindow: true }) ===
    "template is not APPROVED",
);
check(
  "real send blocked outside window",
  realSendBlockedReason({ enabledEnv: true, requestedDry: false, templateApproved: true, inWindow: false }) ===
    "outside 09:30–19:30 America/Sao_Paulo",
);
check(
  "real send unblocked only when every gate passes",
  realSendBlockedReason({ enabledEnv: true, requestedDry: false, templateApproved: true, inWindow: true }) === null,
);

const report = publicReativacaoReport({
  list22Count: 7,
  skipped,
  eligibleCount: 1,
  pilotCount: 1,
  remainingCount: 0,
  dry: true,
  blockReason: "REATIVACAO_ENABLED is not 1",
  template: { name: "oraculo_reativacao_avaliacao", status: "PENDING", language: "pt_BR" },
  inWindow: true,
  enabled: false,
  sent: 0,
  errors: 0,
});
const dumped = JSON.stringify(report);
check("report has no phone digits from fixtures", !dumped.includes("55219"));
check("report is dry and would not send", report.dry === true && report.wouldSendForReal === false);

// Midday BRT should be in window (test is informational if run at night; use a fixed ts)
const noonBRT = Date.UTC(2026, 10, 26, 15, 0, 0); // 12:00 BRT
const lateBRT = Date.UTC(2026, 10, 26, 23, 0, 0); // 20:00 BRT
check("noon BRT is in window", isSendWindow(noonBRT));
check("20:00 BRT is outside window", !isSendWindow(lateBRT));

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall ok");
