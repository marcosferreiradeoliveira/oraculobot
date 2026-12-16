import { createHmac, timingSafeEqual } from "node:crypto";

const GRAPH = "https://graph.facebook.com/v21.0";
/** Oráculo Cultural WABA only (not BuildAI / Mobcontent). Override with WHATSAPP_WABA_ID if needed. */
export const ORACULO_WABA_ID = "3134434643615257";

const phoneId = () => {
  const id = (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  if (!id) throw new Error("WHATSAPP_PHONE_NUMBER_ID not configured");
  return id;
};

export const wabaId = () => (process.env.WHATSAPP_WABA_ID || "").trim() || ORACULO_WABA_ID;

/** Never call the Graph API for local tests, wa_id starting with "test", or reserved fake numbers (550000000…). */
const isDry = (to?: string) => {
  if (process.env.WHATSAPP_DRY_RUN === "1") return true;
  const raw = to ?? "";
  if (raw.startsWith("test")) return true;
  return raw.replace(/\D/g, "").startsWith("550000000");
};

async function graph(body: unknown, to?: string) {
  if (isDry(to)) {
    console.log("[dry-run] would POST /messages", JSON.stringify(body).slice(0, 300));
    return { dryRun: true };
  }
  const res = await fetch(`${GRAPH}/${phoneId()}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) console.error("Graph API error", res.status, JSON.stringify(json).slice(0, 500));
  return json;
}

export const markRead = (messageId: string, to: string) =>
  graph({ messaging_product: "whatsapp", status: "read", message_id: messageId }, to);

export const sendText = (to: string, text: string, replyTo?: string) =>
  graph(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: true, body: text.slice(0, 4096) },
      ...(replyTo ? { context: { message_id: replyTo } } : {}),
    },
    to,
  );

export const sendTemplate = (to: string, name: string, language: string, bodyParams?: string[]) =>
  graph(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template: {
        name,
        language: { code: language },
        ...(bodyParams && bodyParams.length
          ? {
              components: [
                {
                  type: "body",
                  parameters: bodyParams.map((text) => ({ type: "text", text: String(text).slice(0, 60) })),
                },
              ],
            }
          : {}),
      },
    },
    to,
  );

export type TemplateStatus = {
  id?: string;
  name: string;
  language: string;
  status: string;
  category?: string;
};

export async function getMessageTemplate(name: string, language: string): Promise<TemplateStatus | null> {
  if (process.env.WHATSAPP_DRY_RUN === "1") return null;
  const token = process.env.WHATSAPP_TOKEN;
  if (!token) return null;
  const params = new URLSearchParams({
    name,
    fields: "id,name,status,category,language",
  });
  const res = await fetch(`${GRAPH}/${wabaId()}/message_templates?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("Graph API error (templates)", res.status, JSON.stringify(json).slice(0, 300));
    return null;
  }
  const rows: any[] = json.data || [];
  const lang = language.toLowerCase();
  const hit =
    rows.find((t) => String(t.language || "").toLowerCase() === lang) ||
    rows[0];
  if (!hit) return null;
  return {
    id: hit.id,
    name: hit.name,
    language: hit.language,
    status: String(hit.status || "").toUpperCase(),
    category: hit.category,
  };
}

export async function isTemplateApproved(name: string, language: string): Promise<boolean> {
  const t = await getMessageTemplate(name, language);
  return t?.status === "APPROVED";
}

/** Normalize a WhatsApp inbound message to text. Quick-reply buttons become their title. */
export function inboundTextFromWhatsApp(msg: {
  type?: string;
  text?: { body?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
  button?: { text?: string; payload?: string };
  image?: { caption?: string };
  document?: { caption?: string };
  video?: { caption?: string };
}): string | null {
  const type = msg.type || "";
  if (type === "text") {
    const body = msg.text?.body?.trim();
    return body || null;
  }
  if (type === "interactive") {
    const title = msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title;
    const trimmed = title?.trim();
    return trimmed || null;
  }
  if (type === "button") {
    const title = msg.button?.text?.trim();
    return title || null;
  }
  if (type === "sticker" || type === "reaction") return "[figurinha]";
  const caption =
    (type === "image" && msg.image?.caption?.trim()) ||
    (type === "document" && msg.document?.caption?.trim()) ||
    (type === "video" && msg.video?.caption?.trim()) ||
    "";
  if (caption) return caption;
  if (type === "image") return "[imagem]";
  if (type === "document") return "[documento]";
  if (type === "audio" || type === "voice") return "[audio]";
  if (type === "video") return "[video]";
  return null;
}

/**
 * Validates X-Hub-Signature-256 with META_APP_SECRET.
 * In Vercel production the secret is mandatory (requests are rejected without it);
 * elsewhere (local/preview) a missing secret skips the check.
 */
export function verifySignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.META_APP_SECRET;
  if (!secret) {
    if (process.env.VERCEL_ENV === "production") {
      console.error("META_APP_SECRET not configured; rejecting webhook");
      return false;
    }
    return true;
  }
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(header.slice(7), "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
