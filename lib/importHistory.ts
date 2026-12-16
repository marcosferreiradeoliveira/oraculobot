import { brtToUtcMs } from "./followups.js";
import { FOLLOWUP_24_TEXT, FOLLOWUP_48_TEXT, hasOptOut } from "./followups.js";
import { digits } from "./crm.js";
import { normalizeWaPhone } from "./reativacao.js";
import { MAX_MESSAGES, type ChatMessage, type Contact } from "./storeTypes.js";

export type ParsedTimelineLine = {
  direction: "in" | "out";
  ts: number;
  text: string;
};

export type ParsedPasteGroup = {
  /** Present only when the header or a line includes a phone; often missing in CRM UI pastes. */
  wa_id?: string;
  lines: ParsedTimelineLine[];
};

const LINE_RE =
  /^(?:WhatsApp\s+)?\((Entrada|Sa[ií]da)\)\s+(\d{1,2})\/(\d{1,2})\/(\d{4}),\s+(\d{1,2}):(\d{2})(?:\:(\d{2}))?\s*\|\s*(.*)$/i;

/** Parse a CRM "Linha do tempo" paste (WhatsApp Entrada/Saída with BRT timestamps). */
export function parseTimelinePaste(text: string): ParsedPasteGroup[] {
  const groups: ParsedPasteGroup[] = [];
  let current: ParsedPasteGroup = { lines: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      if (current.lines.length) {
        groups.push(current);
        current = { lines: [] };
      }
      continue;
    }
    const m = line.match(LINE_RE);
    if (m) {
      const dir = /entrada/i.test(m[1]!) ? "in" : "out";
      const day = Number(m[2]);
      const month = Number(m[3]);
      const year = Number(m[4]);
      const hour = Number(m[5]);
      const minute = Number(m[6]);
      const second = Number(m[7] || "0");
      const body = (m[8] || "").trim();
      current.lines.push({ direction: dir, ts: brtToUtcMs(year, month, day, hour, minute, second), text: body });
      continue;
    }
    // Header line (usually a first name) starts a new group if we already have lines.
    if (current.lines.length) {
      groups.push(current);
      current = { lines: [] };
    }
  }
  if (current.lines.length) groups.push(current);
  return groups;
}

export function linesToMessages(lines: ParsedTimelineLine[]): ChatMessage[] {
  return lines.map((l) => ({
    role: l.direction === "in" ? "user" : "assistant",
    content: l.text,
    ts: l.ts,
  }));
}

function looksLikeFu24(text: string): boolean {
  const t = text || "";
  if (/(30 cr[eé]ditos gr[aá]tis|6 avalia[cç][oõ]es gr[aá]tis)/i.test(t) && /oraculocultural\.com\.br\/comece/i.test(t)) return true;
  if (FOLLOWUP_24_TEXT && t.includes(FOLLOWUP_24_TEXT.slice(0, 40))) return true;
  return false;
}

function looksLikeFu48(text: string): boolean {
  const t = text || "";
  if (FOLLOWUP_48_TEXT && t.includes(FOLLOWUP_48_TEXT.slice(0, 40))) return true;
  if (/oraculo_retomada_cadastro/i.test(t)) return true;
  return false;
}

function looksLikeDemo(text: string): boolean {
  return /buildaicrm\.web\.app\/agendar\//i.test(text) || /ecossistema todo do Or[aá]culo/i.test(text) || /ver o Or[aá]culo na pr[aá]tica/i.test(text);
}

export type BuildContactOpts = {
  wa_id: string;
  messages: ChatMessage[];
  /** If false (default), stamp fu24/fu48 as already sent so import does not retrigger them. */
  allowFollowups?: boolean;
  optOut?: boolean;
  handoffAt?: number;
  referral?: Contact["referral"];
  name?: string;
};

export function buildContactFromMessages(opts: BuildContactOpts): Contact {
  const messages = opts.messages
    .slice()
    .sort((a, b) => a.ts - b.ts);
  let followUp24SentAt: number | undefined;
  let followUp48SentAt: number | undefined;
  let demoOfferedAt: number | undefined;
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    if (!followUp24SentAt && looksLikeFu24(m.content)) followUp24SentAt = m.ts;
    if (!followUp48SentAt && looksLikeFu48(m.content)) followUp48SentAt = m.ts;
    if (!demoOfferedAt && looksLikeDemo(m.content)) demoOfferedAt = m.ts;
  }
  const lastTs = messages.length ? messages[messages.length - 1]!.ts : Date.now();
  if (!opts.allowFollowups) {
    // Conservative: do not schedule fu24/fu48 for imported history.
    if (!followUp24SentAt) followUp24SentAt = lastTs;
    if (!followUp48SentAt) followUp48SentAt = lastTs;
  }
  const c: Contact = {
    wa_id: opts.wa_id,
    name: opts.name,
    messages: messages.slice(-MAX_MESSAGES),
    updatedAt: lastTs,
    referral: opts.referral,
    followUp24SentAt,
    followUp48SentAt,
    optOut: opts.optOut || (hasOptOut({ wa_id: opts.wa_id, messages, updatedAt: lastTs } as Contact) ? true : undefined),
    handoffAt: opts.handoffAt,
    demoOfferedAt,
  };
  return c;
}

export function normalizePhoneKey(raw: string): string {
  return normalizeWaPhone(digits(raw));
}

export type ReconcileCounts = {
  botKnown: number;
  crmWhatsapp: number;
  inBoth: number;
  botOnly: number;
  crmOnly: number;
  sources: Record<string, number>;
};

/** Set-compare normalized phone keys. Values are never returned. */
export function reconcilePhoneSets(botKnown: Iterable<string>, crmWhatsapp: Iterable<string>, sources: Record<string, number>): ReconcileCounts {
  const bot = new Set([...botKnown].filter(Boolean));
  const crm = new Set([...crmWhatsapp].filter(Boolean));
  let inBoth = 0;
  let botOnly = 0;
  for (const k of bot) {
    if (crm.has(k)) inBoth += 1;
    else botOnly += 1;
  }
  return {
    botKnown: bot.size,
    crmWhatsapp: crm.size,
    inBoth,
    botOnly,
    crmOnly: [...crm].filter((k) => !bot.has(k)).length,
    sources,
  };
}
