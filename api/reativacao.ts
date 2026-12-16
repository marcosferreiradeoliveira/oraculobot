import { isFollowupSecret } from "../lib/auth.js";
import { brevoConfigured, listContactsInList } from "../lib/brevo.js";
import { syncCrmSafe } from "../lib/crm.js";
import {
  REATIVACAO_ACCOUNT_LIST_ID,
  REATIVACAO_CAMPAIGN,
  REATIVACAO_LIST_ID,
  REATIVACAO_TEMPLATE_LANG,
  REATIVACAO_TEMPLATE_NAME,
  buildReativacaoQueue,
  FALLBACK_FIRST_NAME,
  isSendWindow,
  publicReativacaoReport,
  realSendBlockedReason,
  splitPilot,
  type ReativacaoCandidate,
} from "../lib/reativacao.js";
import { getContact, listAllContacts, saveContact } from "../lib/store.js";
import { getMessageTemplate, sendTemplate } from "../lib/whatsapp.js";

export const maxDuration = 60;

function requestedDry(request: Request): boolean {
  const url = new URL(request.url);
  const dry = url.searchParams.get("dry");
  if (dry === "0" || dry === "false") return false;
  return true;
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}

async function run(request: Request) {
  if (!isFollowupSecret(request)) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const enabled = process.env.REATIVACAO_ENABLED === "1";
  const inWindow = isSendWindow();
  const wantDry = requestedDry(request);

  if (!brevoConfigured()) {
    return Response.json(
      {
        ok: false,
        dry: true,
        error: "BREVO_API_KEY not configured",
        enabled,
        inWindow,
      },
      { status: 503 },
    );
  }

  const [list22, list23, botContacts, template] = await Promise.all([
    listContactsInList(REATIVACAO_LIST_ID),
    listContactsInList(REATIVACAO_ACCOUNT_LIST_ID),
    listAllContacts(),
    getMessageTemplate(REATIVACAO_TEMPLATE_NAME, REATIVACAO_TEMPLATE_LANG),
  ]);

  const approved = template?.status === "APPROVED";
  const blockReason = realSendBlockedReason({
    enabledEnv: enabled,
    requestedDry: wantDry,
    templateApproved: Boolean(approved),
    inWindow,
  });
  const dry = Boolean(blockReason);

  const { skipped, eligible } = buildReativacaoQueue({ list22, list23, botContacts });
  const { pilot, remaining } = splitPilot(eligible);

  const HARD_CAP = 25;
  const toSend = pilot.slice(0, HARD_CAP);
  let sent = 0;
  let graphAccepted = 0;
  let crmLogged = 0;
  const errorCodes: Record<string, number> = {};
  if (!dry) {
    // Live path — only reached when env + dry=0 + APPROVED + window all pass.
    // Hard cap: never more than 25, even if the pilot array grows.
    for (const row of toSend) {
      const result = await sendOne(row, template?.name || REATIVACAO_TEMPLATE_NAME);
      if (result.graphAccepted) graphAccepted += 1;
      if (result.ok) sent += 1;
      if (result.crmOk) crmLogged += 1;
      if (result.errorCode) errorCodes[result.errorCode] = (errorCodes[result.errorCode] || 0) + 1;
    }
  }

  return Response.json({
    ...publicReativacaoReport({
      list22Count: list22.length,
      skipped,
      eligibleCount: eligible.length,
      pilotCount: toSend.length,
      remainingCount: remaining.length,
      dry,
      blockReason,
      template: template
        ? {
            id: template.id,
            name: template.name,
            status: template.status,
            category: template.category,
            language: template.language,
          }
        : { name: REATIVACAO_TEMPLATE_NAME, status: "UNKNOWN", language: REATIVACAO_TEMPLATE_LANG },
      inWindow,
      enabled,
      sent,
      errors: Object.values(errorCodes).reduce((a, b) => a + b, 0),
    }),
    graphAccepted,
    crmLogged,
    errorCodes,
    attempted: dry ? 0 : toSend.length,
  });
}

type SendAttempt = { ok: boolean; graphAccepted: boolean; crmOk: boolean; errorCode?: string };

async function sendOne(row: ReativacaoCandidate, templateName: string): Promise<SendAttempt> {
  try {
    const result: any = await sendTemplate(row.phone, templateName, REATIVACAO_TEMPLATE_LANG, [row.firstName]);
    if (result && result.error) {
      const code = String(result.error.code ?? result.error.error_subcode ?? result.error.type ?? "graph-error");
      console.info(JSON.stringify({ event: "reativacao", campaign: REATIVACAO_CAMPAIGN, result: "graph-error", code }));
      return { ok: false, graphAccepted: false, crmOk: false, errorCode: code };
    }
    if (result?.dryRun) {
      console.info(JSON.stringify({ event: "reativacao", campaign: REATIVACAO_CAMPAIGN, result: "unexpected-dry-run" }));
      return { ok: false, graphAccepted: false, crmOk: false, errorCode: "unexpected-dry-run" };
    }
    const accepted = Array.isArray(result?.messages) && result.messages.length > 0;
    if (!accepted) {
      console.info(JSON.stringify({ event: "reativacao", campaign: REATIVACAO_CAMPAIGN, result: "no-message-id" }));
      return { ok: false, graphAccepted: false, crmOk: false, errorCode: "no-message-id" };
    }
    const contact = await getContact(row.phone);
    contact.reativacaoSentAt = Date.now();
    await saveContact(contact);
    let crmOk = false;
    try {
      const profile = await syncCrmSafe({
        wa_id: row.phone,
        name: row.firstName === FALLBACK_FIRST_NAME ? undefined : row.firstName,
        history: contact.messages,
        outbound: `[template ${templateName} ${REATIVACAO_CAMPAIGN}]`,
        skipExtract: true,
      });
      crmOk = Boolean(profile);
    } catch (e) {
      console.error("reativacao crm failed", e);
    }
    console.info(JSON.stringify({ event: "reativacao", campaign: REATIVACAO_CAMPAIGN, result: "sent", crmOk }));
    return { ok: true, graphAccepted: accepted, crmOk };
  } catch (e) {
    console.error("reativacao send failed", e);
    return { ok: false, graphAccepted: false, crmOk: false, errorCode: "exception" };
  }
}
