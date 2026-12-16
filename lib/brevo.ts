/** Brevo helpers for the Oráculo account. Requires BREVO_API_KEY. Never log the key. */

const API = "https://api.brevo.com/v3";

export function brevoConfigured(): boolean {
  return Boolean((process.env.BREVO_API_KEY || "").trim());
}

function headers(): HeadersInit {
  const key = (process.env.BREVO_API_KEY || "").trim();
  if (!key) throw new Error("BREVO_API_KEY not configured");
  return { "api-key": key, accept: "application/json", "content-type": "application/json" };
}

async function brevo(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...headers(), ...(init.headers || {}) } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof json === "object" ? JSON.stringify(json).slice(0, 300) : String(json).slice(0, 300);
    throw new Error(`Brevo ${res.status} ${msg}`);
  }
  return json;
}

export type BrevoContact = {
  id?: number;
  email?: string | null;
  emailBlacklisted?: boolean;
  smsBlacklisted?: boolean;
  whatsappBlacklisted?: boolean;
  createdAt?: string;
  attributes?: Record<string, unknown>;
};

export async function listContactsInList(listId: number): Promise<BrevoContact[]> {
  const out: BrevoContact[] = [];
  let offset = 0;
  const limit = 500;
  for (;;) {
    const q = new URLSearchParams({ limit: String(limit), offset: String(offset), sort: "asc" });
    const data = await brevo(`/contacts/lists/${listId}/contacts?${q}`);
    const rows: BrevoContact[] = data.contacts || [];
    out.push(...rows);
    if (rows.length < limit) break;
    offset += rows.length;
    if (offset > 20_000) break;
  }
  return out;
}

/**
 * Mark the contact as WhatsApp-blacklisted in Brevo.
 * Tries SMS/phone first, then email. Failures are logged, not thrown.
 */
export async function blacklistWhatsApp(opts: { phone?: string; email?: string }): Promise<boolean> {
  if (!brevoConfigured()) {
    console.warn("Brevo not configured; skip whatsappBlacklisted");
    return false;
  }
  const body = JSON.stringify({ whatsappBlacklisted: true });
  const phone = (opts.phone || "").replace(/\D/g, "");
  const email = (opts.email || "").trim();
  const attempts: { id: string; type: string }[] = [];
  if (phone) {
    const e164 = phone.startsWith("55") ? `+${phone}` : `+55${phone}`;
    attempts.push({ id: e164, type: "phone_id" });
    attempts.push({ id: phone, type: "phone_id" });
  }
  if (email) attempts.push({ id: email, type: "email_id" });

  for (const a of attempts) {
    try {
      const q = `?identifierType=${a.type}`;
      await brevo(`/contacts/${encodeURIComponent(a.id)}${q}`, { method: "PUT", body });
      return true;
    } catch (e) {
      console.warn("Brevo whatsappBlacklisted attempt failed", a.type, String(e).slice(0, 180));
    }
  }
  // Some contacts only have the WHATSAPP attribute (not SMS), so phone_id 404s.
  if (phone) {
    const found = await findBrevoContactByPhone(phone);
    const fallbacks: { id: string; type?: string }[] = [];
    if (found?.email) fallbacks.push({ id: found.email, type: "email_id" });
    if (found?.id != null) fallbacks.push({ id: String(found.id) });
    for (const a of fallbacks) {
      try {
        const q = a.type ? `?identifierType=${a.type}` : "";
        await brevo(`/contacts/${encodeURIComponent(a.id)}${q}`, { method: "PUT", body });
        return true;
      } catch (e) {
        console.warn("Brevo whatsappBlacklisted fallback failed", String(e).slice(0, 180));
      }
    }
  }
  return false;
}

function attrDigits(raw: unknown): string {
  return String(raw ?? "").replace(/\D/g, "");
}

/** Match SMS or WHATSAPP attributes, including last-8 when formats differ. */
export function brevoContactMatchesPhone(contact: BrevoContact, phoneRaw: string): boolean {
  const phone = attrDigits(phoneRaw);
  if (!phone) return false;
  const last8 = phone.length >= 8 ? phone.slice(-8) : phone;
  const attrs = contact.attributes || {};
  const candidates = [attrs.SMS, attrs.WHATSAPP, attrs.PHONE, attrs.TELEFONE];
  return candidates.some((v) => {
    const d = attrDigits(v);
    if (!d) return false;
    return d === phone || d.endsWith(last8) || (d.length >= 8 && phone.endsWith(d.slice(-8)));
  });
}

/** Look up a contact in lists 22/23 when phone_id (SMS) is missing. Never logs the phone. */
export async function findBrevoContactByPhone(phoneRaw: string): Promise<BrevoContact | null> {
  const phone = attrDigits(phoneRaw);
  if (!phone || !brevoConfigured()) return null;
  for (const listId of [22, 23]) {
    try {
      const rows = await listContactsInList(listId);
      const hit = rows.find((c) => brevoContactMatchesPhone(c, phone));
      if (hit) return hit;
    } catch (e) {
      console.warn("Brevo list lookup failed", listId, String(e).slice(0, 120));
    }
  }
  return null;
}
