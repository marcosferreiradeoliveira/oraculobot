import { blacklistWhatsApp } from "./brevo.js";
import { generateReply } from "./bot.js";
import { leadHasAccount } from "./cta.js";
import { digits, findLeadRef, recordHandoffNotified, syncCrmSafe, type LeadProfile } from "./crm.js";
import { isEditaisCta, isOptOutText, OPT_OUT_CONFIRMATION } from "./optout.js";
import { notifyHandoff, safeLeadText } from "./notify.js";
import { isDemoOfferEnabled, isHandoffEnabled } from "./flags.js";
import { handoffCrmNote } from "./handoff.js";
import { buildCatalogBlock, extractCatalogProfile, extractQualification, formatQualificationHint } from "./catalog.js";
import { detectOrigem, parseReferral, type AdReferral } from "./referral.js";
import { addHandoff, getContact, isHumanMode, markSeen, saveContact, setHumanMode } from "./store.js";
import { inboundTextFromWhatsApp, markRead, sendText } from "./whatsapp.js";

const NON_TEXT_REPLY =
  "Por aqui eu só consigo ler mensagens de texto 🙂 Pode me mandar por escrito o que você precisa?";

const LLM_FALLBACK =
  "Oi! Recebi sua mensagem 🙂 Alguém da equipe do Oráculo Cultural vai te responder por aqui em breve.";

type WaMessage = {
  from: string;
  id: string;
  type: string;
  text?: { body: string };
  referral?: unknown;
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
  button?: { text?: string; payload?: string };
  image?: { caption?: string };
  document?: { caption?: string };
  video?: { caption?: string };
};

export async function processWebhook(payload: any) {
  const results: any[] = [];
  for (const entry of payload?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value;
      if (change?.field !== "messages" || !value?.messages) continue; // ignore statuses etc.
      const names = new Map<string, string>(
        (value.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]),
      );
      for (const msg of value.messages as WaMessage[]) {
        try {
          results.push(await handleMessage(msg, names.get(msg.from)));
        } catch (e) {
          console.error("handleMessage failed", msg.id, e);
          results.push({ id: msg.id, error: String(e) });
        }
      }
    }
  }
  return results;
}

// WhatsApp reply is sent first; we then await CRM so the serverless waitUntil stays alive.
async function runCrm(job: Promise<unknown>) {
  try {
    await job;
  } catch (e) {
    console.error("crm background failed", e);
  }
}

async function afterReply(opts: {
  wa_id: string;
  name?: string;
  history: { role: "user" | "assistant"; content: string; ts: number }[];
  inbound?: string;
  outbound?: string;
  handoff?: boolean;
  trigger?: string;
  summary?: string;
  referral?: AdReferral | null;
  firstTouch?: AdReferral | null;
  skipExtract?: boolean;
  etapa?: "perdido" | "qualificando";
  notaTexto?: string;
  jaTemConta?: boolean;
  lastNotifiedAt?: number;
  motivo?: string;
}): Promise<{ profile: LeadProfile | null; teamNotifiedAt?: number }> {
  const profile: LeadProfile | null = await syncCrmSafe({
    wa_id: opts.wa_id,
    name: opts.name,
    history: opts.history,
    inbound: opts.inbound,
    outbound: opts.outbound,
    handoff: opts.handoff,
    referral: opts.referral,
    skipExtract: opts.skipExtract,
    etapa: opts.etapa,
    notaTexto: opts.notaTexto,
    jaTemConta: opts.jaTemConta,
  });
  let teamNotifiedAt: number | undefined;
  if (opts.handoff) {
    try {
      const notice = await notifyHandoff(
        {
          wa_id: opts.wa_id,
          name: opts.name,
          timestamp: new Date().toISOString(),
          summary: safeLeadText(opts.summary) ?? safeLeadText(profile?.resumo) ?? "",
          trigger: opts.trigger ?? "",
          referral: opts.firstTouch || profile?.anuncio || opts.referral || undefined,
        },
        profile,
        { lastNotifiedAt: opts.lastNotifiedAt, leadId: profile?.id, motivo: opts.motivo },
      );
      teamNotifiedAt = notice.notifiedAt;
    } catch (e) {
      console.error("notifyHandoff failed", e);
    }
  }
  return { profile, teamNotifiedAt };
}

async function handleMessage(msg: WaMessage, name?: string) {
  if (!(await markSeen(msg.id))) return { id: msg.id, skipped: "duplicate" };
  await markRead(msg.id, msg.from).catch(() => {});

  const contact = await getContact(msg.from);
  if (name) contact.name = name;
  const referral = parseReferral(msg.referral);
  // First-touch only on the Blob contact record.
  if (referral && !contact.referral) {
    contact.referral = referral;
    await saveContact(contact);
  }

  const inboundText = inboundTextFromWhatsApp(msg);
  if (!inboundText) {
    if (isHumanMode(contact)) {
      await runCrm(
        afterReply({
          wa_id: contact.wa_id,
          name: contact.name,
          history: contact.messages,
          inbound: `[mensagem ${msg.type}]`,
          referral,
          firstTouch: contact.referral,
        }),
      );
      return { id: msg.id, skipped: "human-mode" };
    }
    await sendText(msg.from, NON_TEXT_REPLY);
    await runCrm(
      afterReply({
        wa_id: contact.wa_id,
        name: contact.name,
        history: contact.messages,
        inbound: `[mensagem ${msg.type}]`,
        outbound: NON_TEXT_REPLY,
        referral,
        firstTouch: contact.referral,
      }),
    );
    return { id: msg.id, reply: NON_TEXT_REPLY };
  }

  contact.messages.push({ role: "user", content: inboundText, ts: Date.now() });

  if (isOptOutText(inboundText)) {
    contact.optOut = true;
    contact.messages.push({ role: "assistant", content: OPT_OUT_CONFIRMATION, ts: Date.now() });
    await saveContact(contact);
    await sendText(msg.from, OPT_OUT_CONFIRMATION);
    await runCrm(
      afterReply({
        wa_id: contact.wa_id,
        name: contact.name,
        history: contact.messages,
        inbound: inboundText,
        outbound: OPT_OUT_CONFIRMATION,
        referral,
        firstTouch: contact.referral,
        skipExtract: true,
        etapa: "perdido",
        notaTexto: "Opt-out WhatsApp (SAIR ou Não tenho interesse). Sem mensagens de campanha.",
      }),
    );
    try {
      await blacklistWhatsApp({ phone: contact.wa_id });
    } catch (e) {
      console.error("brevo opt-out failed", e);
    }
    return { id: msg.id, reply: OPT_OUT_CONFIRMATION, optOut: true };
  }

  const editaisCta = isEditaisCta(inboundText);

  if (isHumanMode(contact)) {
    await saveContact(contact);
    await runCrm(
      afterReply({
        wa_id: contact.wa_id,
        name: contact.name,
        history: contact.messages,
        inbound: inboundText,
        referral,
        firstTouch: contact.referral,
        etapa: editaisCta ? "qualificando" : undefined,
      }),
    );
    return { id: msg.id, skipped: "human-mode" };
  }

  if (leadHasAccount(contact.messages)) contact.jaTemConta = true;
  if (!contact.crmLeadId) {
    try {
      const found = await findLeadRef(digits(contact.wa_id));
      if (found?.id) contact.crmLeadId = found.id;
    } catch (e) {
      console.error("lead lookup failed", e);
    }
  }

  const firstInbound = contact.messages.find((m) => m.role === "user")?.content;
  const origem = detectOrigem({ referral: contact.referral, firstInboundText: firstInbound });
  const profile = extractCatalogProfile(contact.messages);
  const { block: catalogBlock } = await buildCatalogBlock(profile);
  const qualifyHint = formatQualificationHint(extractQualification(contact.messages));

  let reply: { text: string; handoff: boolean; summary?: string; demoOffered?: boolean };
  try {
    reply = await generateReply(contact.messages, contact.name, origem, catalogBlock, qualifyHint, {
      jaTemConta: contact.jaTemConta,
      leadId: contact.crmLeadId,
    });
  } catch (e) {
    console.error("LLM failed, falling back to handoff", e);
    reply = { text: LLM_FALLBACK, handoff: true };
  }
  contact.messages.push({ role: "assistant", content: reply.text, ts: Date.now() });

  if (reply.handoff) {
    if (isHandoffEnabled()) contact.handoffAt = Date.now();
    await setHumanMode(contact, true); // also saves
    await addHandoff({
      wa_id: contact.wa_id,
      name: contact.name,
      timestamp: new Date().toISOString(),
      summary: safeLeadText(reply.summary) ?? "",
      trigger: inboundText.slice(0, 300),
      referral: contact.referral,
    });
  } else {
    if (reply.demoOffered && isDemoOfferEnabled()) contact.demoOfferedAt = Date.now();
    await saveContact(contact);
  }

  await sendText(msg.from, reply.text);
  const { profile: crmProfile, teamNotifiedAt } = await afterReply({
    wa_id: contact.wa_id,
    name: contact.name,
    history: contact.messages,
    inbound: inboundText,
    outbound: reply.text,
    handoff: reply.handoff,
    trigger: inboundText.slice(0, 300),
    summary: reply.summary,
    referral,
    firstTouch: contact.referral,
    etapa: editaisCta || (reply.handoff && isHandoffEnabled()) ? "qualificando" : undefined,
    notaTexto: reply.handoff && isHandoffEnabled() ? handoffCrmNote(inboundText) : undefined,
    jaTemConta: contact.jaTemConta,
    lastNotifiedAt: contact.handoffNotifiedAt,
    motivo: reply.summary,
  });
  let persistContact = false;
  if (crmProfile?.id && contact.crmLeadId !== crmProfile.id) {
    contact.crmLeadId = crmProfile.id;
    persistContact = true;
  }
  if (teamNotifiedAt) {
    contact.handoffNotifiedAt = teamNotifiedAt;
    persistContact = true;
    if (crmProfile?.id) {
      try {
        await recordHandoffNotified(crmProfile.id, teamNotifiedAt);
      } catch (e) {
        console.error("crm handoff notify stamp failed", e);
      }
    }
  }
  if (persistContact) await saveContact(contact);
  return { id: msg.id, reply: reply.text, handoff: reply.handoff, editaisCta };
}
