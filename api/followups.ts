import { isFollowupSecret } from "../lib/auth.js";
import { syncCrmSafe } from "../lib/crm.js";
import { FU48_TEMPLATE_LANG, FU48_TEMPLATE_NAME, comeceSentTs, hasSignupMention, markFollowupSent, nextFollowup, type FollowupPlan } from "../lib/followups.js";
import { listAllContacts, saveContact, storeKind, type Contact } from "../lib/store.js";
import { detectOrigem } from "../lib/referral.js";
import { applyOraculoUtms } from "../lib/utm.js";
import { isTemplateApproved, sendTemplate, sendText } from "../lib/whatsapp.js";

export const maxDuration = 60;

function isDry(request: Request): boolean {
  if (process.env.FOLLOWUPS_ENABLED !== "1") return true;
  const url = new URL(request.url);
  if (url.searchParams.get("dry") === "1") return true;
  return false;
}

function publicPlan(c: Contact, plan: FollowupPlan, extra: Record<string, unknown> = {}) {
  return {
    kind: plan.kind,
    channel: plan.channel,
    dueAt: new Date(plan.dueAt).toISOString(),
    lastInboundAt: c.messages.filter((m) => m.role === "user").slice(-1)[0]
      ? new Date(c.messages.filter((m) => m.role === "user").slice(-1)[0].ts).toISOString()
      : null,
    ...extra,
  };
}


function followupOutboundText(c: Contact, plan: FollowupPlan): string {
  if (plan.channel !== "text") return plan.text;
  const firstInbound = c.messages.find((m) => m.role === "user")?.content;
  const origem = detectOrigem({ referral: c.referral, firstInboundText: firstInbound });
  return applyOraculoUtms(plan.text, origem, c.crmLeadId);
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}

async function run(request: Request) {
  if (!isFollowupSecret(request)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const dry = isDry(request);
  const now = Date.now();
  const contacts = await listAllContacts();
  const due: { contact: Contact; plan: FollowupPlan }[] = [];
  for (const c of contacts) {
    const plan = nextFollowup(c, now);
    if (plan) due.push({ contact: c, plan });
  }

  const sent: ReturnType<typeof publicPlan>[] = [];
  const errors: { kind: string; error: string }[] = [];

  // Resolve fu48 template status once per run (skip, don't send, if not APPROVED).
  const templatePlans = due.filter((d) => d.plan.channel === "template");
  let templateApproved: boolean | null = null;
  if (templatePlans.length) {
    templateApproved = await isTemplateApproved(FU48_TEMPLATE_NAME, FU48_TEMPLATE_LANG);
  }

  if (!dry) {
    for (const { contact, plan } of due) {
      try {
        if (plan.channel === "template" && (comeceSentTs(contact) || hasSignupMention(contact))) {
          console.info(JSON.stringify({ event: "followup", kind: plan.kind, channel: plan.channel, dry: false, result: "skipped-link-already-sent" }));
          continue;
        }
        if (plan.channel === "template" && templateApproved !== true) {
          console.info(JSON.stringify({ event: "followup", kind: plan.kind, channel: plan.channel, dry: false, result: "skipped-unapproved-template" }));
          continue;
        }
        const result: any =
          plan.channel === "template"
            ? await sendTemplate(contact.wa_id, FU48_TEMPLATE_NAME, FU48_TEMPLATE_LANG)
            : await sendText(contact.wa_id, followupOutboundText(contact, plan));
        if (result && result.error) {
          errors.push({ kind: plan.kind, error: String(result.error?.message || result.error).slice(0, 180) });
          console.info(JSON.stringify({ event: "followup", kind: plan.kind, channel: plan.channel, dry: false, result: "graph-error" }));
          continue;
        }
        const outbound = followupOutboundText(contact, plan);
        markFollowupSent(contact, plan.kind, now, outbound);
        await saveContact(contact);
        await syncCrmSafe({
          wa_id: contact.wa_id,
          name: contact.name,
          history: contact.messages,
          outbound: plan.text,
          referral: contact.referral,
          skipExtract: true,
        });
        sent.push(publicPlan(contact, plan));
        console.info(JSON.stringify({ event: "followup", kind: plan.kind, channel: plan.channel, dry: false, result: "sent" }));
      } catch (e) {
        errors.push({ kind: plan.kind, error: String(e).slice(0, 180) });
        console.info(JSON.stringify({ event: "followup", kind: plan.kind, channel: plan.channel, dry: false, result: "error" }));
      }
    }
  } else {
    for (const { contact, plan } of due) {
      const skipped = plan.channel === "template" && templateApproved !== true;
      sent.push(publicPlan(contact, plan, skipped ? { skipped: "template-not-approved" } : {}));
      console.info(JSON.stringify({
        event: "followup",
        kind: plan.kind,
        channel: plan.channel,
        dry: true,
        result: skipped ? "skipped-unapproved-template" : "planned",
      }));
    }
  }

  return Response.json({
    ok: true,
    dry,
    enabled: process.env.FOLLOWUPS_ENABLED === "1",
    store: storeKind(),
    checked: contacts.length,
    due: due.length,
    sent,
    errors,
  });
}
