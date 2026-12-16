import { timingSafeEqual } from "node:crypto";

export function isAdmin(request: Request) {
  const key = process.env.ADMIN_KEY;
  const got = request.headers.get("x-admin-key");
  if (!key || !got) return false;
  const a = Buffer.from(key), b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Shared secret for /api/followups and /api/reativacao (header x-followup-secret or Bearer). */
export function isFollowupSecret(request: Request): boolean {
  const secret = (process.env.FOLLOWUP_SECRET || "").trim();
  if (!secret) return false;
  const header =
    request.headers.get("x-followup-secret") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    "";
  if (!header) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}
