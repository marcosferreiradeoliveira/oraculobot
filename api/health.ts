import { isAdmin } from "../lib/auth.js";
import { crmConfigured, crmEmpresaId } from "../lib/firebase.js";
import { FALLBACK_MODEL, MODEL } from "../lib/llm.js";
import { SCHEDULING_LINK } from "../lib/prompt.js";
import { pingStore, pingStoreWrite, storeKind } from "../lib/store.js";

function flags() {
  return {
    store: storeKind(),
    model: MODEL,
    fallbackModel: FALLBACK_MODEL,
    llmKey: Boolean(process.env.GEMINI_API_KEY),
    crm: crmConfigured(),
    crmEmpresa: Boolean(crmEmpresaId()),
    phoneNumberId: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID),
    appSecret: Boolean(process.env.META_APP_SECRET),
    schedulingLink: Boolean(SCHEDULING_LINK),
    followupsEnabled: process.env.FOLLOWUPS_ENABLED === "1",
    reativacaoEnabled: process.env.REATIVACAO_ENABLED === "1",
    handoffEnabled: process.env.HANDOFF_ENABLED === "1",
    demoOfferEnabled: process.env.DEMO_OFFER_ENABLED === "1",
    demoBookingUrl: Boolean((process.env.DEMO_BOOKING_URL || process.env.SCHEDULING_LINK || "").trim()),
  };
}

export async function GET() {
  const ping = await pingStore();
  const body = { ok: ping.ok, storeOk: ping.ok, ...flags(), store: ping.store, ...(ping.error ? { storeError: ping.error } : {}) };
  return Response.json(body, { status: ping.ok ? 200 : 503 });
}

/** Admin write/read/delete of a throwaway test contact, to verify the active store. No WhatsApp send. */
export async function POST(request: Request) {
  if (!isAdmin(request)) return new Response("Unauthorized", { status: 401 });
  const ping = await pingStoreWrite();
  const body = { ok: ping.ok, storeOk: ping.ok, ...flags(), store: ping.store, wrote: ping.wrote, readBack: ping.readBack, deleted: ping.deleted, ...(ping.error ? { storeError: ping.error } : {}) };
  return Response.json(body, { status: ping.ok ? 200 : 503 });
}
