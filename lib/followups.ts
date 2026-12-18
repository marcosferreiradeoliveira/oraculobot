import { extractQualification, alreadyDeliveredEditais } from "./catalog.js";
import { leadHasAccount, pathAlreadyExplained } from "./cta.js";
import { isOptOutText } from "./optout.js";
import { isPrefilledCtwaMessage } from "./referral.js";
import type { Contact } from "./store.js";

export const FOLLOWUP_24_TEXT =
  "O próximo passo é cadastrar o projeto no Oráculo pra IA avaliar. São 6 avaliações grátis, sem cartão: oraculocultural.com.br/comece\n\nSe quiser, me conta a área do projeto que eu também te mostro os editais abertos.";

export const FOLLOWUP_48_TEXT =
  "Sigo daqui no que você me contou. Quando puder, responde que a gente continua.";

export const FU48_TEMPLATE_NAME = "oraculo_retomada_cadastro";
export const FU48_TEMPLATE_LANG = "pt_BR";
export const FU48_QUICK_REPLY = "Preciso de ajuda";

export const TZ_BRT = "America/Sao_Paulo";
export const H12_MS = 12 * 60 * 60 * 1000;
export const H23_MS = 23 * 60 * 60 * 1000;
export const H24_MS = 24 * 60 * 60 * 1000;
export const H48_MS = 48 * 60 * 60 * 1000;
export const H72_MS = 72 * 60 * 60 * 1000;

/** Latest due time in the evening so a 20-min scheduler still sends before 19:30. */
export const LATEST_EVENING_HOUR = 19;
export const LATEST_EVENING_MINUTE = 10;
export const QUIET_START_HOUR = 19;
export const QUIET_START_MINUTE = 30;
export const QUIET_END_HOUR = 9;
export const QUIET_END_MINUTE = 30;

export type FollowupKind = "fu24" | "fu48";

export type FollowupChannel = "text" | "template";

export type FollowupPlan = {
  kind: FollowupKind;
  text: string;
  dueAt: number;
  /** How to deliver at `now`. fu48 uses a template when outside the 24h session window. */
  channel: FollowupChannel;
};

const COMECE_RE = /oraculocultural\.com\.br\/comece/i;
const SIGNED_UP_RE =
  /\b(criei (minha |a )?conta|ja (me )?cadastrei|ja fiz o cadastro|me cadastrei|ja estou cadastrad[oa]|ja entrei na (conta|plataforma)|ja me inscrevi na plataforma)\b/i;
type BrtParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

export function brtParts(ts: number): BrtParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ_BRT,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ts));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: n("year"), month: n("month"), day: n("day"), hour: n("hour"), minute: n("minute"), second: n("second") };
}

/** BRT is UTC−3 year-round (no DST). */
export function brtToUtcMs(year: number, month: number, day: number, hour: number, minute = 0, second = 0): number {
  return Date.UTC(year, month - 1, day, hour + 3, minute, second);
}

function atOrAfter(p: BrtParts, hour: number, minute: number): boolean {
  return p.hour > hour || (p.hour === hour && p.minute >= minute);
}

export function isQuietHours(ts: number): boolean {
  const p = brtParts(ts);
  return atOrAfter(p, QUIET_START_HOUR, QUIET_START_MINUTE) || !atOrAfter(p, QUIET_END_HOUR, QUIET_END_MINUTE);
}

/** True when a 20-min scheduler firing at or after `ts` could land at or after 19:30. */
export function isAfterLatestEveningSlot(ts: number): boolean {
  return atOrAfter(brtParts(ts), LATEST_EVENING_HOUR, LATEST_EVENING_MINUTE + 1);
}

function startOfQuietContaining(ts: number): number {
  const p = brtParts(ts);
  if (atOrAfter(p, QUIET_START_HOUR, QUIET_START_MINUTE)) {
    return brtToUtcMs(p.year, p.month, p.day, QUIET_START_HOUR, QUIET_START_MINUTE);
  }
  // 00:00–09:29 belongs to the quiet period that started at 19:30 the previous day.
  const prev = brtParts(brtToUtcMs(p.year, p.month, p.day, 0) - 1);
  return brtToUtcMs(prev.year, prev.month, prev.day, QUIET_START_HOUR, QUIET_START_MINUTE);
}

function latestEveningSlotBefore(ts: number): number {
  const quietStart = startOfQuietContaining(ts);
  const evening = brtParts(quietStart);
  return brtToUtcMs(evening.year, evening.month, evening.day, LATEST_EVENING_HOUR, LATEST_EVENING_MINUTE);
}

function nextAllowedMorning(ts: number): number {
  const p = brtParts(ts);
  if (atOrAfter(p, QUIET_START_HOUR, QUIET_START_MINUTE)) {
    const next = brtParts(brtToUtcMs(p.year, p.month, p.day, 23, 59, 59) + 1000);
    return brtToUtcMs(next.year, next.month, next.day, QUIET_END_HOUR, QUIET_END_MINUTE);
  }
  return brtToUtcMs(p.year, p.month, p.day, QUIET_END_HOUR, QUIET_END_MINUTE);
}

/**
 * fu24 due time: 23h after the lead's last inbound, pulled earlier to 19:10
 * if that instant falls in quiet hours (or would only be picked up after 19:30).
 * Returns null when the earlier slot would be less than 12h after the last inbound,
 * or would fall after the 24h session window closes.
 */
export function fu24DueAt(inbound: number): number | null {
  const base = inbound + H23_MS;
  const windowClose = inbound + H24_MS;
  const minTime = inbound + H12_MS;
  let due = base;
  if (isQuietHours(due)) {
    due = latestEveningSlotBefore(due);
  } else if (isAfterLatestEveningSlot(due)) {
    // 19:11–19:29: pull to 19:10 the same evening so a 20-min run still sends before 19:30.
    const p = brtParts(due);
    due = brtToUtcMs(p.year, p.month, p.day, LATEST_EVENING_HOUR, LATEST_EVENING_MINUTE);
  }
  if (due < minTime) return null;
  if (due >= windowClose) return null;
  return due;
}

/** fu48 due time: 48h after /comece, postponed to 09:30 BRT if that instant is in quiet hours. */
export function fu48DueAt(comece: number, inbound: number): number | null {
  let due = comece + H48_MS;
  if (isQuietHours(due)) due = nextAllowedMorning(due);
  if (due > inbound + H72_MS) return null;
  return due;
}

export function lastInboundTs(c: Contact): number | null {
  let ts: number | null = null;
  for (const m of c.messages) {
    if (m.role === "user") ts = m.ts;
  }
  return ts;
}

export function lastBotTs(c: Contact): number | null {
  let ts: number | null = null;
  for (const m of c.messages) {
    if (m.role === "assistant") ts = m.ts;
  }
  return ts;
}

export function comeceSentTs(c: Contact): number | null {
  for (const m of c.messages) {
    if (m.role === "assistant" && COMECE_RE.test(m.content)) return m.ts;
  }
  return null;
}

export function hasSignupMention(c: Contact): boolean {
  return Boolean(c.jaTemConta) || leadHasAccount(c.messages) || c.messages.some((m) => m.role === "user" && SIGNED_UP_RE.test(m.content));
}

/** Área e estado, editais, caminho explicado, link já enviado ou conta criada. */
export function conversationDeveloped(c: Contact): boolean {
  if (c.jaTemConta || hasSignupMention(c) || comeceSentTs(c)) return true;
  if (alreadyDeliveredEditais(c.messages) || pathAlreadyExplained(c.messages)) return true;
  const q = extractQualification(c.messages);
  return Boolean(q.area && q.uf);
}

const AREA_LABEL: Record<string, string> = {
  musica: "música",
  audiovisual: "audiovisual",
  teatro: "teatro",
  danca: "dança",
  "artes visuais": "artes visuais",
  patrimonio: "patrimônio",
  circo: "circo",
  literatura: "literatura",
  artesanato: "artesanato",
};

/** Follow-up depois que o papo andou, ou depois que o link já saiu. Sem /comece e sem oferta. */
export function followupContinueText(c: Contact): string {
  const q = extractQualification(c.messages);
  const area = q.area ? AREA_LABEL[q.area] || q.area : "";
  if (area && q.uf) return `Sigo no seu projeto de ${area} em ${q.uf}. Quando puder, a gente continua daqui.`;
  if (area) return `Sigo na área de ${area}. Quando puder, me diz o estado do projeto.`;
  const last = [...c.messages].reverse().find((m) => m.role === "user" && !isPrefilledCtwaMessage(m.content));
  if (last && last.content.trim()) return FOLLOWUP_48_TEXT;
  return FOLLOWUP_48_TEXT;
}

export function hasOptOut(c: Contact): boolean {
  if (c.optOut) return true;
  return c.messages.some((m) => m.role === "user" && isOptOutText(m.content));
}

export function isWithinInboundWindow(c: Contact, now: number): boolean {
  const inbound = lastInboundTs(c);
  if (inbound == null) return false;
  return now - inbound <= H72_MS && now >= inbound;
}

/** Meta customer-care window: freeform messages are allowed until 24h after last inbound. */
export function isWithinSessionWindow(c: Contact, now: number): boolean {
  const inbound = lastInboundTs(c);
  if (inbound == null) return false;
  return now >= inbound && now < inbound + H24_MS;
}

/** fu24 is always freeform (only scheduled inside the 24h window). fu48 uses the template outside it. */
export function followupChannel(kind: FollowupKind, c: Contact, now: number): FollowupChannel {
  if (kind === "fu48" && !isWithinSessionWindow(c, now)) return "template";
  return "text";
}

/** User has not sent anything after the bot's last message. */
export function awaitingUserReply(c: Contact): boolean {
  const last = c.messages[c.messages.length - 1];
  return Boolean(last && last.role === "assistant");
}

export function plannedFollowups(c: Contact): FollowupPlan[] {
  if (hasOptOut(c)) return [];
  if (c.handoffAt) return [];
  const inbound = lastInboundTs(c);
  if (inbound == null) return [];
  const out: FollowupPlan[] = [];
  if (!c.followUp24SentAt && awaitingUserReply(c)) {
    const dueAt = fu24DueAt(inbound);
    if (dueAt != null) {
      out.push({
        kind: "fu24",
        text: conversationDeveloped(c) ? followupContinueText(c) : FOLLOWUP_24_TEXT,
        dueAt,
        channel: "text",
      });
    }
  }
  const comece = comeceSentTs(c);
  if (!c.followUp48SentAt && comece != null && !hasSignupMention(c)) {
    const dueAt = fu48DueAt(comece, inbound);
    if (dueAt != null) {
      out.push({
        kind: "fu48",
        text: followupContinueText(c),
        dueAt,
        channel: followupChannel("fu48", c, dueAt),
      });
    }
  }
  return out;
}

export function dueFollowups(c: Contact, now: number): FollowupPlan[] {
  if (hasOptOut(c)) return [];
  if (c.handoffAt) return [];
  if (c.humanUntil && c.humanUntil > now) return [];
  if (!isWithinInboundWindow(c, now)) return [];
  if (isQuietHours(now)) return [];

  const inbound = lastInboundTs(c);
  if (inbound == null) return [];

  return plannedFollowups(c)
    .filter((plan) => {
      if (now < plan.dueAt) return false;
      if (plan.kind === "fu24" && now >= inbound + H24_MS) return false;
      return true;
    })
    .map((plan) => ({ ...plan, channel: followupChannel(plan.kind, c, now) }));
}

/** At most one follow-up per contact per run; fu24 has priority if both are due. */
export function nextFollowup(c: Contact, now: number): FollowupPlan | null {
  const due = dueFollowups(c, now);
  return due[0] ?? null;
}

export function markFollowupSent(c: Contact, kind: FollowupKind, at: number, text: string): Contact {
  c.messages.push({ role: "assistant", content: text, ts: at });
  if (kind === "fu24") c.followUp24SentAt = at;
  if (kind === "fu48") c.followUp48SentAt = at;
  return c;
}

export function followupWindowEnd(c: Contact): number | null {
  const inbound = lastInboundTs(c);
  return inbound == null ? null : inbound + H72_MS;
}
