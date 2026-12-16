// Parser + follow-up stamping tests. Synthetic fixtures only; no real PII.
import { brtToUtcMs, nextFollowup } from "../lib/followups.js";
import { buildContactFromMessages, parseTimelinePaste, reconcilePhoneSets, linesToMessages } from "../lib/importHistory.js";

function check(name: string, cond: boolean) {
  if (!cond) {
    console.error("FAIL", name);
    process.exitCode = 1;
    return;
  }
  console.log("ok", name);
}

const paste = [
  "Fulano",
  "WhatsApp (Entrada) 26/11/2026, 12:24 | ola quero editais",
  "WhatsApp (Saída) 26/11/2026, 12:24 | Oi! Me conta a area e o estado.",
  "",
  "Ciclano",
  "WhatsApp (Entrada) 27/11/2026, 11:49 | hip hop em SP",
].join("\n");

const groups = parseTimelinePaste(paste);
check("two groups split by blank + header", groups.length === 2);
check("group 0 has in+out", groups[0]!.lines.length === 2 && groups[0]!.lines[0]!.direction === "in" && groups[0]!.lines[1]!.direction === "out");
check("BRT timestamp", groups[0]!.lines[0]!.ts === brtToUtcMs(2026, 11, 26, 12, 24));
check("group 1 single inbound", groups[1]!.lines.length === 1 && groups[1]!.lines[0]!.direction === "in");

const old = Date.now() - 40 * 60 * 60 * 1000;
const msgs = [
  { role: "user" as const, content: "oi", ts: old },
  { role: "assistant" as const, content: "Oie, me conta a area", ts: old + 1000 },
];
const stamped = buildContactFromMessages({ wa_id: "5511999999999", messages: msgs, allowFollowups: false });
check("default stamp fu flags", Boolean(stamped.followUp24SentAt && stamped.followUp48SentAt));
check("stamped contact is not due", nextFollowup(stamped, Date.now()) == null);

const raw = buildContactFromMessages({ wa_id: "5511999999999", messages: msgs, allowFollowups: true });
check("allow-followups leaves flags unset when text is not a fu", !raw.followUp24SentAt && !raw.followUp48SentAt);

const withFu = buildContactFromMessages({
  wa_id: "5511999999999",
  messages: [
    ...msgs,
    { role: "assistant" as const, content: "O próximo passo é ver como o seu projeto está pontuando em editais, e isso dá pra fazer no Oráculo Cultural. Pra isso a gente te dá 30 créditos grátis, sem cartão: oraculocultural.com.br/comece", ts: old + 2 * 60 * 60 * 1000 },
  ],
  allowFollowups: true,
});
check("detects fu24 text", Boolean(withFu.followUp24SentAt));

const rec = reconcilePhoneSets(["5511999999999", "5521988888888"], ["5511999999999"], { crm_whatsapp_leads: 1 });
check("reconcile bot-only", rec.botKnown === 2 && rec.crmWhatsapp === 1 && rec.inBoth === 1 && rec.botOnly === 1 && rec.crmOnly === 0);
check("linesToMessages roles", linesToMessages(groups[0]!.lines)[0]!.role === "user");

if (process.exitCode) {
  console.error("import-history-test failed");
  process.exit(1);
}
console.log("import-history-test passed");
