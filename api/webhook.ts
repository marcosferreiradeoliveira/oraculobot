import { waitUntil } from "@vercel/functions";
import { processWebhook } from "../lib/handler.js";
import { verifySignature } from "../lib/whatsapp.js";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && token && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new Response(challenge ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid signature", { status: 401 });
  }
  let payload: any;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  // Admin-only synchronous mode for testing (returns the bot's replies).
  const sync = request.headers.get("x-admin-key") && request.headers.get("x-admin-key") === process.env.ADMIN_KEY;
  if (sync) return Response.json({ results: await processWebhook(payload) });

  // Ack Meta immediately; process in the background.
  waitUntil(processWebhook(payload).catch((e) => console.error("webhook processing failed", e)));
  return new Response("EVENT_RECEIVED", { status: 200 });
}
