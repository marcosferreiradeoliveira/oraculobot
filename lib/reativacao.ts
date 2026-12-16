import { isQuietHours } from "./followups.js";
import { hasOptOut } from "./followups.js";
import type { BrevoContact } from "./brevo.js";
import type { Contact } from "./store.js";

export const REATIVACAO_TEMPLATE_NAME = "oraculo_reativacao_avaliacao";
export const REATIVACAO_TEMPLATE_LANG = "pt_BR";
export const REATIVACAO_LIST_ID = 22;
export const REATIVACAO_ACCOUNT_LIST_ID = 23;
export const REATIVACAO_PILOT_SIZE = 25;
export const REATIVACAO_CAMPAIGN = "reativ_nov26";

export const FALLBACK_FIRST_NAME = "tudo bem";

export type SkipReason =
  | "no_phone"
  | "blacklisted"
  | "has_account"
  | "has_evaluation"
  | "bot_conversation"
  | "opt_out"
  | "already_sent";

export type ReativacaoCandidate = {
  /** Normalized digits with country code, never logged in HTTP responses. */
  phone: string;
  firstName: string;
  createdAt: string;
  brevoId?: number;
  skip?: SkipReason;
};

export function normalizeWaPhone(raw: string): string {
  const d = (raw || "").replace(/\D/g, "").replace(/^0+/, "");
  if (!d) return "";
  if (d.startsWith("55") && d.length >= 12) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d;
}

export function firstNameFromBrevo(c: BrevoContact): string {
  const nome = String(c.attributes?.NOME || c.attributes?.FIRSTNAME || "").trim();
  if (!nome) return FALLBACK_FIRST_NAME;
  const first = nome.split(/\s+/)[0] || "";
  const cleaned = first.replace(/[^\p{L}\p{M}'-]/gu, "");
  return cleaned || FALLBACK_FIRST_NAME;
}

export function hasEvaluation(c: BrevoContact): boolean {
  const attrs = c.attributes || {};
  if (attrs.ORACULO_PRIMEIRA_AVALIACAO_AT) return true;
  const n = attrs.ORACULO_AVALIACOES;
  if (n == null || n === "" || n === 0 || n === "0") return false;
  const num = Number(n);
  return Number.isFinite(num) ? num > 0 : true;
}

export function phoneFromBrevo(c: BrevoContact): string {
  const attrs = c.attributes || {};
  return normalizeWaPhone(String(attrs.SMS || attrs.WHATSAPP || ""));
}

export function isBlacklisted(c: BrevoContact): boolean {
  return Boolean(c.emailBlacklisted || c.smsBlacklisted || c.whatsappBlacklisted);
}

export function isSendWindow(ts: number = Date.now()): boolean {
  return !isQuietHours(ts);
}

function last8(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return d.length >= 8 ? d.slice(-8) : d;
}

/**
 * Build the sendable universe from list 22, applying exclusions.
 * Dedupe by normalized phone (first occurrence after sort by createdAt, then id).
 */
export function buildReativacaoQueue(opts: {
  list22: BrevoContact[];
  list23: BrevoContact[];
  botContacts: Contact[];
}): { skipped: Record<SkipReason | "duplicate", number>; eligible: ReativacaoCandidate[] } {
  const accountPhones = new Set<string>();
  const accountLast8 = new Set<string>();
  for (const c of opts.list23) {
    const p = phoneFromBrevo(c);
    if (p) {
      accountPhones.add(p);
      accountLast8.add(last8(p));
    }
  }

  const botPhones = new Set<string>();
  const botLast8 = new Set<string>();
  const optOutPhones = new Set<string>();
  const sentPhones = new Set<string>();
  for (const c of opts.botContacts) {
    const p = normalizeWaPhone(c.wa_id);
    const chatted = (c.messages || []).length > 0;
    if (!p) continue;
    if (chatted) {
      botPhones.add(p);
      botLast8.add(last8(p));
    }
    if (c.optOut || hasOptOut(c)) optOutPhones.add(p);
    if (c.reativacaoSentAt) sentPhones.add(p);
  }

  const skipped: Record<SkipReason | "duplicate", number> = {
    no_phone: 0,
    blacklisted: 0,
    has_account: 0,
    has_evaluation: 0,
    bot_conversation: 0,
    opt_out: 0,
    already_sent: 0,
    duplicate: 0,
  };

  const seen = new Set<string>();
  const eligible: ReativacaoCandidate[] = [];

  const rows = [...opts.list22].sort((a, b) => {
    const ca = a.createdAt || "";
    const cb = b.createdAt || "";
    if (ca !== cb) return ca < cb ? -1 : 1;
    return (a.id || 0) - (b.id || 0);
  });

  for (const c of rows) {
    const phone = phoneFromBrevo(c);
    if (!phone) {
      skipped.no_phone += 1;
      continue;
    }
    if (seen.has(phone) || seen.has(last8(phone))) {
      skipped.duplicate += 1;
      continue;
    }
    seen.add(phone);
    seen.add(last8(phone));

    let skip: SkipReason | undefined;
    if (isBlacklisted(c)) skip = "blacklisted";
    else if (accountPhones.has(phone) || accountLast8.has(last8(phone))) skip = "has_account";
    else if (hasEvaluation(c)) skip = "has_evaluation";
    else if (botPhones.has(phone) || botLast8.has(last8(phone))) skip = "bot_conversation";
    else if (optOutPhones.has(phone)) skip = "opt_out";
    else if (sentPhones.has(phone)) skip = "already_sent";

    if (skip) {
      skipped[skip] += 1;
      continue;
    }

    eligible.push({
      phone,
      firstName: firstNameFromBrevo(c),
      createdAt: c.createdAt || "",
      brevoId: c.id,
    });
  }

  return { skipped, eligible };
}

export function splitPilot(eligible: ReativacaoCandidate[], size = REATIVACAO_PILOT_SIZE) {
  return { pilot: eligible.slice(0, size), remaining: eligible.slice(size) };
}

/** Real sends require every one of these. The default path is dry-run. */
export function realSendBlockedReason(opts: {
  enabledEnv: boolean;
  requestedDry: boolean;
  templateApproved: boolean;
  inWindow: boolean;
}): string | null {
  if (!opts.enabledEnv) return "REATIVACAO_ENABLED is not 1";
  if (opts.requestedDry) return "request is dry-run";
  if (!opts.templateApproved) return "template is not APPROVED";
  if (!opts.inWindow) return "outside 09:30–19:30 America/Sao_Paulo";
  return null;
}

/** Aggregates only — never include phones, names or emails. */
export function publicReativacaoReport(opts: {
  list22Count: number;
  skipped: Record<SkipReason | "duplicate", number>;
  eligibleCount: number;
  pilotCount: number;
  remainingCount: number;
  dry: boolean;
  blockReason: string | null;
  template: { id?: string; name: string; status: string; category?: string; language: string } | null;
  inWindow: boolean;
  enabled: boolean;
  sent: number;
  errors: number;
}) {
  return {
    ok: true,
    dry: opts.dry,
    campaign: REATIVACAO_CAMPAIGN,
    template: opts.template,
    window: { tz: "America/Sao_Paulo", start: "09:30", end: "19:30", inWindow: opts.inWindow },
    enabled: opts.enabled,
    wouldSendForReal: !opts.dry && !opts.blockReason,
    blockReason: opts.blockReason,
    list22: opts.list22Count,
    skipped: opts.skipped,
    eligible: opts.eligibleCount,
    pilot: opts.pilotCount,
    remaining: opts.remainingCount,
    sent: opts.sent,
    errors: opts.errors,
  };
}
