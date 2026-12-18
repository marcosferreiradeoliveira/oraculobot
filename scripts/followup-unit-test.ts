import {
  FOLLOWUP_24_TEXT,
  FOLLOWUP_48_TEXT,
  H12_MS,
  H23_MS,
  H24_MS,
  H48_MS,
  H72_MS,
  brtParts,
  dueFollowups,
  followupChannel,
  fu24DueAt,
  fu48DueAt,
  isQuietHours,
  isWithinSessionWindow,
  nextFollowup,
  plannedFollowups,
} from "../lib/followups.js";
import { inboundTextFromWhatsApp } from "../lib/whatsapp.js";
import type { Contact } from "../lib/store.js";

function contact(partial: Partial<Contact> & { messages: Contact["messages"] }): Contact {
  return {
    wa_id: "test-followup",
    updatedAt: 1,
    ...partial,
  };
}

function brt(iso: string): number {
  return Date.parse(iso);
}

function fmtBrt(ts: number | null): string {
  if (ts == null) return "null";
  const p = brtParts(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(p.day)}/${pad(p.month)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failed++;
}

// Daytime inbound: 26/11 12:15 BRT → fu24 at 27/11 11:15 (23h, not quiet)
const t0 = brt("2026-11-26T12:15:00-03:00");
const silent: Contact = contact({
  messages: [
    { role: "user", content: "Oi, quero ajuda com música", ts: t0 },
    { role: "assistant", content: "Qual é a área?", ts: t0 + 1000 },
  ],
});

const due23 = fu24DueAt(t0);
check(
  "fu24 due is 23h after last inbound, not 24h after last bot",
  due23 === t0 + H23_MS,
  `got ${fmtBrt(due23)} expected ${fmtBrt(t0 + H23_MS)}`,
);
check("nothing due before 23h from inbound", dueFollowups(silent, t0 + H23_MS - 1).length === 0);
check("nothing due at 24h after last bot if 23h inbound not reached", dueFollowups(silent, t0 + 1000 + H24_MS).length === 0);
const at23 = dueFollowups(silent, t0 + H23_MS);
check("fu24 becomes due at inbound+23h", at23.length === 1 && at23[0].kind === "fu24" && at23[0].text === FOLLOWUP_24_TEXT && at23[0].dueAt === t0 + H23_MS);

const replied = contact({
  messages: [
    ...silent.messages,
    { role: "user", content: "Música", ts: t0 + 2000 },
  ],
});
check("no fu24 if user already replied (not awaiting reply)", dueFollowups(replied, t0 + 2000 + H23_MS).length === 0);

// Early-morning inbound: pull earlier to 19:10 same day if 12h ok (03:00 → 12h is 15:00)
const inbound0300 = brt("2026-11-26T03:00:00-03:00");
const pulled = fu24DueAt(inbound0300);
const slot1910 = brt("2026-11-26T19:10:00-03:00");
check(
  "fu24 at 23h in quiet hours is pulled earlier to 19:10",
  pulled === slot1910,
  `got ${fmtBrt(pulled)}`,
);
check("pulled 19:10 is at least 12h after inbound 03:00", slot1910 - inbound0300 >= H12_MS);

// C1-like 04:19: 12h is 16:19, 19:10 clears the floor
const inbound0419 = brt("2026-11-26T04:19:48-03:00");
check(
  "fu24 at 04:19 inbound is pulled to 19:10 (12h floor is 16:19)",
  fu24DueAt(inbound0419) === slot1910,
  `got ${fmtBrt(fu24DueAt(inbound0419))}`,
);

// C2-like 06:17: 12h is 18:17, 19:10 still clears the floor
const inbound0617 = brt("2026-11-26T06:17:15-03:00");
check(
  "fu24 at 06:17 inbound is pulled to 19:10 (12h floor is 18:17)",
  fu24DueAt(inbound0617) === slot1910,
  `got ${fmtBrt(fu24DueAt(inbound0617))}`,
);
const inbound0757 = brt("2026-11-26T07:57:11-03:00");
check(
  "fu24 skipped for 07:57 inbound (12h is 19:57, later than 19:10)",
  fu24DueAt(inbound0757) == null,
);

// 09:15 inbound (C4-like): 23h is 08:15 next day, before 09:30 → pull to 19:10, but 12h is 21:15 → skip
const inbound0915 = brt("2026-11-26T09:15:35-03:00");
check(
  "fu24 skipped when 23h falls before 09:30 and earlier 19:10 slot is under 12h (09:15)",
  fu24DueAt(inbound0915) == null,
  `got ${fmtBrt(fu24DueAt(inbound0915))}`,
);

// 10:34 inbound (C5-like): 23h is 09:34 next day, inside 09:30–19:30
const inbound1034 = brt("2026-11-26T10:34:31-03:00");
const due0934 = fu24DueAt(inbound1034);
check(
  "fu24 at 09:34 next day is left as-is (inside the send window)",
  due0934 === inbound1034 + H23_MS && fmtBrt(due0934) === "27/11 09:34:31",
  `got ${fmtBrt(due0934)}`,
);

// 19:20 natural 23h due would only be picked up at 19:30 — pull to 19:10
const inbound1920prev = brt("2026-11-25T20:20:00-03:00");
check(
  "fu24 due 19:20 is pulled to 19:10 so the 20-min run still sends before 19:30",
  fu24DueAt(inbound1920prev) === slot1910,
  `got ${fmtBrt(fu24DueAt(inbound1920prev))}`,
);

check("19:30 is quiet hours", isQuietHours(brt("2026-11-26T19:30:00-03:00")));
check("19:29 is not quiet hours", !isQuietHours(brt("2026-11-26T19:29:00-03:00")));
check("21:00 is quiet hours", isQuietHours(brt("2026-11-26T21:00:00-03:00")));
check("07:59 is quiet hours", isQuietHours(brt("2026-11-27T07:59:00-03:00")));
check("08:00 is quiet hours", isQuietHours(brt("2026-11-27T08:00:00-03:00")));
check("09:29 is quiet hours", isQuietHours(brt("2026-11-27T09:29:00-03:00")));
check("09:30 is not quiet hours", !isQuietHours(brt("2026-11-27T09:30:00-03:00")));
check("19:10 is not quiet hours", !isQuietHours(slot1910));

const earlyLike = contact({
  messages: [
    { role: "user", content: "oi", ts: inbound0300 },
    { role: "assistant", content: "ok oraculocultural.com.br/comece", ts: inbound0300 + 1000 },
  ],
});
check("no send during quiet hours even if already past due", dueFollowups(earlyLike, brt("2026-11-26T19:30:00-03:00")).length === 0);
check("runner refuses sends at 09:29", dueFollowups(earlyLike, brt("2026-11-27T09:29:00-03:00")).length === 0);
check("fu24 due at 19:10 can send at 19:10", dueFollowups(earlyLike, slot1910).some((p) => p.kind === "fu24"));
check("fu24 not sent after 24h session window closes", dueFollowups(earlyLike, inbound0300 + H24_MS).length === 0);

const comece0419 = brt("2026-11-26T04:19:07-03:00");
const fu48raw = comece0419 + H48_MS; // 28/11 04:19:07, quiet
const fu48adj = fu48DueAt(comece0419, inbound0419);
check(
  "fu48 in quiet hours is postponed to 09:30",
  fu48adj === brt("2026-11-28T09:30:00-03:00"),
  `raw ${fmtBrt(fu48raw)} got ${fmtBrt(fu48adj)}`,
);

const comece0915 = brt("2026-11-26T09:15:35-03:00");
check(
  "fu48 at 09:15 two days later is postponed to 09:30 (still before the window opens)",
  fu48DueAt(comece0915, inbound0915) === brt("2026-11-28T09:30:00-03:00"),
  `got ${fmtBrt(fu48DueAt(comece0915, inbound0915))}`,
);
const comece1032 = brt("2026-11-26T10:32:12-03:00");
check(
  "fu48 at 10:32 two days later stays as-is",
  fu48DueAt(comece1032, inbound1034) === comece1032 + H48_MS,
);

const withComece: Contact = contact({
  messages: [
    { role: "user", content: "1.000", ts: t0 },
    {
      role: "assistant",
      content: "Tem sim um caminho aberto. oraculocultural.com.br/comece",
      ts: t0 + 1000,
    },
  ],
});
check("48h comece not due at fu24 time", !dueFollowups(withComece, t0 + H23_MS).some((p) => p.kind === "fu48"));
const at48 = dueFollowups(withComece, t0 + 1000 + H48_MS);
check(
  "48h comece follow-up becomes due after Meta 24h window (fu24 no longer eligible)",
  at48.length === 1 && at48[0].kind === "fu48" && at48[0].text === FOLLOWUP_48_TEXT && !/comece|6 avaliações|cadastrar/.test(at48[0].text),
);

const overlapInbound = t0 + 25 * 60 * 60 * 1000;
const overlap: Contact = contact({
  messages: [
    { role: "user", content: "1.000", ts: t0 },
    {
      role: "assistant",
      content: "Tem sim um caminho aberto. oraculocultural.com.br/comece",
      ts: t0 + 1000,
    },
    { role: "user", content: "ok", ts: overlapInbound },
    { role: "assistant", content: "Qualquer coisa é só chamar.", ts: overlapInbound + 1000 },
  ],
});
const bothAt = t0 + 1000 + H48_MS; // comece+48h, still inside later inbound's 24h window
const both = dueFollowups(overlap, bothAt);
check(
  "fu24 and fu48 can both be due when a later inbound keeps the 24h window open",
  both.some((p) => p.kind === "fu24") && both.some((p) => p.kind === "fu48"),
  `kinds=${both.map((p) => p.kind).join(",") || "none"} at ${fmtBrt(bothAt)}`,
);
check("priority is fu24 when both due", nextFollowup(overlap, bothAt)?.kind === "fu24");

const signed = contact({
  messages: [
    ...withComece.messages,
    { role: "user", content: "já criei a conta", ts: t0 + 2000 },
  ],
});
check("no 48h if user mentioned signup", !dueFollowups(signed, t0 + 1000 + H48_MS).some((p) => p.kind === "fu48"));
check("no fu24 if user replied after bot", !dueFollowups(signed, t0 + 2000 + H23_MS).some((p) => p.kind === "fu24"));

const opted = contact({
  messages: [
    ...withComece.messages,
    { role: "user", content: "SAIR", ts: t0 + 2000 },
  ],
});
check("opt-out SAIR skips all follow-ups", dueFollowups(opted, t0 + 1000 + H48_MS).length === 0);
check("planned also empty on opt-out", plannedFollowups(opted).length === 0);

const human = contact({
  messages: withComece.messages,
  humanUntil: t0 + H48_MS + 10_000,
});
check("human mode skips follow-ups", dueFollowups(human, t0 + 1000 + H48_MS).length === 0);

const expired: Contact = contact({
  messages: withComece.messages,
});
check("nothing after 72h from last inbound", dueFollowups(expired, t0 + H72_MS + 1).length === 0);

const already24 = contact({
  messages: withComece.messages,
  followUp24SentAt: t0 + H23_MS,
});
check("fu24 is once per contact", !dueFollowups(already24, t0 + 1000 + H48_MS).some((p) => p.kind === "fu24"));
check("fu48 still due after fu24 was sent", dueFollowups(already24, t0 + 1000 + H48_MS).some((p) => p.kind === "fu48"));

// fu48 delivery: freeform inside the 24h session window, template outside it
check(
  "fu48 channel is text inside the 24h session window",
  followupChannel("fu48", withComece, t0 + 1000 + H23_MS) === "text" && isWithinSessionWindow(withComece, t0 + 1000 + H23_MS),
);
check(
  "fu48 channel is template outside the 24h session window",
  followupChannel("fu48", withComece, t0 + 1000 + H48_MS) === "template" && !isWithinSessionWindow(withComece, t0 + 1000 + H48_MS),
);
const at48plan = dueFollowups(withComece, t0 + 1000 + H48_MS);
check("due fu48 outside 24h is flagged as template", at48plan.some((p) => p.kind === "fu48" && p.channel === "template"));
check("fu24 channel is always text", followupChannel("fu24", silent, t0 + H23_MS) === "text");

check(
  "plain text inbound is unchanged",
  inboundTextFromWhatsApp({ type: "text", text: { body: "  oi  " } }) === "oi",
);
check(
  "quick-reply Preciso de ajuda is treated as normal inbound text",
  inboundTextFromWhatsApp({
    type: "interactive",
    interactive: { type: "button_reply", button_reply: { id: "0", title: "Preciso de ajuda" } },
  }) === "Preciso de ajuda",
);
check(
  "legacy button inbound uses the button title",
  inboundTextFromWhatsApp({ type: "button", button: { text: "Preciso de ajuda" } }) === "Preciso de ajuda",
);
check("audio inbound is a placeholder", inboundTextFromWhatsApp({ type: "audio" }) === "[audio]");
check("sticker inbound is a figurinha placeholder", inboundTextFromWhatsApp({ type: "sticker" }) === "[figurinha]");

const developed: Contact = contact({
  messages: [
    { role: "user", content: "música", ts: t0 },
    { role: "assistant", content: "E em qual estado o projeto acontece?", ts: t0 + 500 },
    { role: "user", content: "Recife", ts: t0 + 1000 },
    { role: "assistant", content: "Que projeto bonito, música em Pernambuco tem público e tem caminho.", ts: t0 + 1500 },
  ],
});
const devDue = dueFollowups(developed, t0 + 1000 + H23_MS);
check(
  "fu24 de conversa desenvolvida não leva link nem oferta",
  devDue.length === 1 &&
    devDue[0].kind === "fu24" &&
    devDue[0].text === "Sigo no seu projeto de música em PE. Quando puder, a gente continua daqui." &&
    !/comece|6 avaliações|cadastrar/.test(devDue[0].text),
  devDue[0]?.text === "Sigo no seu projeto de música em PE. Quando puder, a gente continua daqui." ? "" : devDue[0]?.text,
);

const alreadyAccount: Contact = contact({
  jaTemConta: true,
  messages: [
    { role: "user", content: "já criei a conta", ts: t0 },
    { role: "assistant", content: "Você já está com a conta. Me conta onde travou.", ts: t0 + 1000 },
  ],
});
const accountDue = dueFollowups(alreadyAccount, t0 + H23_MS);
check(
  "follow-up com ja_tem_conta não leva link nem oferta",
  accountDue.length === 1 && !/comece|6 avaliações/.test(accountDue[0].text) && dueFollowups(alreadyAccount, t0 + 1000 + H48_MS).every((p) => !/comece/.test(p.text)),
  accountDue.map((p) => p.text).join(" | "),
);

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nfollowup unit tests passed");
