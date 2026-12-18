process.env.WHATSAPP_DRY_RUN = "1";
delete process.env.HANDOFF_NOTIFY_WHATSAPP;
delete process.env.HANDOFF_NOTIFY_WA;
delete process.env.HANDOFF_ENABLED;
delete process.env.HANDOFF_NOTIFY_EMAIL;
delete process.env.BREVO_API_KEY;

import { TEAM_NOTICE_GAP_MS, formatTeamWhatsAppNotice } from "../lib/handoff.js";
import { HANDOFF_LEAD_MESSAGE } from "../lib/handoff.js";
import { notifyHandoff } from "../lib/notify.js";
import type { Handoff } from "../lib/store.js";

function check(name: string, cond: boolean, extra?: string) {
  if (!cond) throw new Error(`FAIL: ${name}${extra ? " — " + extra : ""}`);
  console.log("ok", name);
}

const leadPhone = "5521988887777";
const longMessage = `Quero falar com alguém da equipe sobre o edital de teatro em Brasília. ${"detalhe ".repeat(40)}`;
const handoff: Handoff = {
  wa_id: leadPhone,
  name: "Wallace Veiga",
  timestamp: "2026-12-17T20:09:00.000Z",
  summary: "Pediu atendimento humano",
  trigger: longMessage,
};

const sent: { to: string; text: string }[] = [];
const emails: string[] = [];
const send = async (to: string, text: string) => {
  sent.push({ to, text });
};
const sendEmail = async (subject: string, body: string) => {
  emails.push(`${subject}\n${body}`);
  return true;
};

const quiet = await notifyHandoff(handoff, { id: "bQvulZJke2E9PUECLTDL", etapa: "qualificando" }, {
  send,
  sendEmail,
  now: 1_000,
  motivo: "Pediu atendimento humano",
});
check("sem a variável não manda WhatsApp", sent.length === 0 && quiet.channel !== "whatsapp" && quiet.notifiedAt == null);

process.env.HANDOFF_ENABLED = "1";
const emailOnly = await notifyHandoff(handoff, { id: "bQvulZJke2E9PUECLTDL", etapa: "qualificando" }, {
  send,
  sendEmail,
  now: 1_000,
  motivo: "Pediu atendimento humano",
});
check("sem a variável o e-mail segue e o canal não é WhatsApp", emailOnly.emailed === true && emails.length === 1 && sent.length === 0 && emailOnly.channel === "email");

process.env.HANDOFF_NOTIFY_WHATSAPP = "5521966225632";
const now = 10_000;
const first = await notifyHandoff(handoff, { id: "bQvulZJke2E9PUECLTDL", etapa: "qualificando" }, {
  send,
  sendEmail,
  now,
  motivo: "Pediu atendimento humano",
});
const notice = sent[0]?.text || "";
check("handoff novo gera 1 WhatsApp para a equipe", sent.length === 1 && sent[0].to === "5521966225632" && first.notifiedAt === now);
check("aviso traz nome e telefone", notice.startsWith("Handoff Oráculo: Wallace Veiga (5521988887777)"), notice);
check("aviso traz motivo, última mensagem e wa.me do lead", /Motivo: Pediu atendimento humano/.test(notice) && /Última mensagem:/.test(notice) && notice.includes("https://wa.me/5521988887777"), notice);
check("última mensagem cabe em ~200", (notice.split("Última mensagem: ")[1] || "").split("\n")[0].length <= 200);
check("aviso traz lead_id e não o wa.me da equipe", notice.includes("lead_id: bQvulZJke2E9PUECLTDL") && !notice.includes("wa.me/5521966225632"), notice);
const phoneId = formatTeamWhatsAppNotice({ nome: "Wallace Veiga", telefone: leadPhone, motivo: "Pediu atendimento humano", ultimaMensagem: "oi", leadId: "5521966225632" });
check("telefone não vira lead_id", !phoneId.includes("lead_id"));

const again = await notifyHandoff(handoff, { id: "bQvulZJke2E9PUECLTDL" }, {
  send,
  now: now + 60 * 60 * 1000,
  lastNotifiedAt: first.notifiedAt,
  motivo: "Pediu atendimento humano",
});
check("segunda mensagem dentro de 6h não gera aviso", sent.length === 1 && again.skippedRecent === true && again.notifiedAt == null);

const later = await notifyHandoff(handoff, { id: "bQvulZJke2E9PUECLTDL" }, {
  send,
  now: now + TEAM_NOTICE_GAP_MS,
  lastNotifiedAt: first.notifiedAt,
  motivo: "Pediu atendimento humano",
});
check("depois de 6h o aviso pode sair de novo", sent.length === 2 && later.notifiedAt === now + TEAM_NOTICE_GAP_MS);

const boom = async () => {
  throw new Error("graph down");
};
let continued = false;
const failed = await notifyHandoff(handoff, { id: "bQvulZJke2E9PUECLTDL" }, {
  send: boom,
  sendEmail,
  now: now + TEAM_NOTICE_GAP_MS + 1,
  motivo: "Pediu atendimento humano",
});
continued = true;
check("erro no provider não derruba o fluxo e o e-mail fica", continued && failed.error === "notify_failed" && failed.emailed === true && failed.notifiedAt == null);

check("a mensagem do lead não mudou", HANDOFF_LEAD_MESSAGE.includes("equipe do Oráculo Cultural") && !HANDOFF_LEAD_MESSAGE.startsWith("Handoff Oráculo:"));

console.log("all handoff notify tests passed");
