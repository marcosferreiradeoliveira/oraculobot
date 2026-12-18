import type { AdReferral } from "./referral.js";

export type ChatMessage = { role: "user" | "assistant"; content: string; ts: number };
export type Contact = {
  wa_id: string;
  name?: string;
  messages: ChatMessage[];
  humanUntil?: number; // epoch ms; bot silent until then
  updatedAt: number;
  /** First-touch Click-to-WhatsApp referral, never overwritten. */
  referral?: AdReferral;
  /** Epoch ms when the 24h silence follow-up was sent. */
  followUp24SentAt?: number;
  /** Epoch ms when the 48h /comece follow-up was sent. */
  followUp48SentAt?: number;
  /** User asked to stop (e.g. SAIR / Não tenho interesse). */
  optOut?: boolean;
  /** Epoch ms when the reactivation marketing template was sent. */
  reativacaoSentAt?: number;
  /** Epoch ms when the conversation was handed off to a human. Follow-ups stay off. */
  handoffAt?: number;
  /** Epoch ms of the last team WhatsApp notice. Blocks another notice for 6 hours. */
  handoffNotifiedAt?: number;
  /** Epoch ms when the demo/booking offer was sent. */
  demoOfferedAt?: number;
  /** The person said they already created an account, registered, or evaluated. Never cleared. */
  jaTemConta?: boolean;
  /** Firestore lead id. Never a phone number. */
  crmLeadId?: string;
};
export type Handoff = {
  wa_id: string;
  name?: string;
  timestamp: string;
  summary: string;
  trigger: string;
  referral?: AdReferral;
};

export const MAX_MESSAGES = 20;
export const HUMAN_MODE_MS = 48 * 60 * 60 * 1000;

/** Firestore doc tree in the existing aicrm project. Not the CRM leads/interacoes collections. */
export const FS_STORE_ROOT = "botStores";
export const FS_STORE_ID = "oraculo-whatsapp";
