import { isAdmin } from "../../lib/auth.js";
import { purgeTestRecords, recentContacts, recentHandoffs, storeKind } from "../../lib/store.js";

export async function GET(request: Request) {
  if (!isAdmin(request)) return new Response("Unauthorized", { status: 401 });
  const url = new URL(request.url);
  const includeTest = url.searchParams.get("include_test") === "1";
  const notTest = (x: { wa_id: string }) => includeTest || !x.wa_id.startsWith("test");
  const withConversations = url.searchParams.get("conversations") === "1";
  return Response.json({
    store: storeKind(),
    handoffs: (await recentHandoffs(50)).filter(notTest),
    ...(withConversations ? { conversations: (await recentContacts(20)).filter(notTest) } : {}),
  });
}

/** Admin: DELETE /api/handoffs?purge_test=1 removes records of fake "test*" contacts. */
export async function DELETE(request: Request) {
  if (!isAdmin(request)) return new Response("Unauthorized", { status: 401 });
  if (new URL(request.url).searchParams.get("purge_test") !== "1") return Response.json({ error: "purge_test=1 required" }, { status: 400 });
  const result = await purgeTestRecords();
  return Response.json({ store: storeKind(), deleted: result });
}
