import { isAdmin } from "../../lib/auth.js";
import { getContact, resetContact, setHumanMode } from "../../lib/store.js";

/** POST /api/handoffs/resume?wa_id=...&reset=1  — exit 48h silence; reset=1 also wipes history. */
export async function POST(request: Request) {
  if (!isAdmin(request)) return new Response("Unauthorized", { status: 401 });
  const url = new URL(request.url);
  const wa_id = url.searchParams.get("wa_id");
  if (!wa_id) return Response.json({ error: "wa_id required" }, { status: 400 });
  const wipeHistory = url.searchParams.get("reset") === "1";
  const contact = await getContact(wa_id);
  if (wipeHistory) await resetContact(contact, { history: true });
  else await setHumanMode(contact, false);
  return Response.json({
    ok: true,
    wa_id,
    mode: "bot",
    historyCleared: wipeHistory,
    messages: contact.messages.length,
  });
}
