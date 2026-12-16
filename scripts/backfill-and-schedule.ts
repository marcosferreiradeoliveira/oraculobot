// Backfill 26/11 aicrm conversations into the contact store and print a PII-free follow-up schedule.
import { readFileSync } from "node:fs";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getContact, saveContact, type ChatMessage, type Contact } from "../lib/store.js";
import {
  comeceSentTs,
  dueFollowups,
  followupWindowEnd,
  lastBotTs,
  lastInboundTs,
  plannedFollowups,
} from "../lib/followups.js";
import { hasAnuncio, type AdReferral } from "../lib/referral.js";

const TENANT = "bQvulZJke2E9PUECLTDL"; // Oráculo only; never the BuildAI tenant

const write = process.argv.includes("--write");
const nowArg = process.argv.find((a) => a.startsWith("--now="));
const now = nowArg ? Date.parse(nowArg.slice(6)) : Date.now();

const BRT = "America/Sao_Paulo";
function fmt(ts: number | null | undefined): string | null {
  if (ts == null || !Number.isFinite(ts)) return null;
  return new Date(ts).toLocaleString("pt-BR", { timeZone: BRT, hour12: false });
}

function tsOf(v: any): number | null {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate().getTime();
  if (typeof v._seconds === "number") return v._seconds * 1000;
  if (typeof v === "string" || typeof v === "number") {
    const n = new Date(v).getTime();
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

const sa = JSON.parse(readFileSync("/home/box/secrets/oraculo-firebase-service-account.json", "utf8"));
if (sa.project_id !== "aicrm-7246d") throw new Error("unexpected CRM project");
if (!getApps().length) initializeApp({ credential: cert(sa) });
const db = getFirestore();

const start = new Date("2026-11-26T00:00:00-03:00");
const end = new Date("2026-11-27T00:00:00-03:00");

const leadsSnap = await db.collection("leads").where("empresa_id", "==", TENANT).get();
const leadById = new Map<string, { telefone: string; name?: string; anuncio?: AdReferral | null }>();
for (const doc of leadsSnap.docs) {
  const d = doc.data();
  if (d.empresa_id !== TENANT) continue;
  const telefone = String(d.telefone || "").replace(/\D/g, "");
  if (!telefone) continue;
  leadById.set(doc.id, {
    telefone,
    name: undefined, // do not copy personal name into logs; store may keep it but we won't print
    anuncio: hasAnuncio(d.anuncio) ? (d.anuncio as AdReferral) : null,
  });
}

const interSnap = await db.collection("interacoes").where("empresa_id", "==", TENANT).get();
type Row = { lead_id: string; tipo: string; conteudo: string; created_at: number; anuncio?: AdReferral | null };
const rows: Row[] = [];
for (const doc of interSnap.docs) {
  const d = doc.data();
  if (d.empresa_id !== TENANT) continue;
  const created = tsOf(d.created_at);
  if (created == null || created < start.getTime() || created >= end.getTime()) continue;
  rows.push({
    lead_id: String(d.lead_id || ""),
    tipo: String(d.tipo || ""),
    conteudo: String(d.conteudo || ""),
    created_at: created,
    anuncio: hasAnuncio(d.anuncio) ? (d.anuncio as AdReferral) : null,
  });
}
rows.sort((a, b) => a.created_at - b.created_at);

const byLead = new Map<string, Row[]>();
for (const r of rows) {
  if (!r.lead_id) continue;
  const list = byLead.get(r.lead_id) || [];
  list.push(r);
  byLead.set(r.lead_id, list);
}

const convs = [...byLead.entries()].sort((a, b) => a[1][0].created_at - b[1][0].created_at);

console.log(
  JSON.stringify(
    {
      tenant: TENANT,
      write,
      now: fmt(now),
      conversations: convs.length,
      interactions: rows.length,
    },
    null,
    2,
  ),
);

const schedule: any[] = [];
let idx = 0;
for (const [leadId, msgs] of convs) {
  idx += 1;
  const label = `C${idx}`;
  const lead = leadById.get(leadId);
  if (!lead?.telefone) {
    console.log(`SKIP ${label}: lead without phone`);
    continue;
  }
  const wa_id = lead.telefone;
  const messages: ChatMessage[] = msgs.map((m) => ({
    role: m.tipo === "whatsapp_entrada" ? "user" : "assistant",
    content: m.conteudo,
    ts: m.created_at,
  }));
  const firstRef = msgs.find((m) => m.anuncio)?.anuncio || lead.anuncio || undefined;
  let contact: Contact = {
    wa_id,
    messages,
    updatedAt: messages[messages.length - 1]?.ts || Date.now(),
    referral: firstRef,
  };

  if (write) {
    const existing = await getContact(wa_id);
    if (existing.followUp24SentAt) contact.followUp24SentAt = existing.followUp24SentAt;
    if (existing.followUp48SentAt) contact.followUp48SentAt = existing.followUp48SentAt;
    if (existing.optOut) contact.optOut = existing.optOut;
    if (existing.humanUntil) contact.humanUntil = existing.humanUntil;
    if (existing.referral && !contact.referral) contact.referral = existing.referral;
    // Do not shrink history if the live store already has newer messages
    if (existing.messages?.length) {
      const lastExisting = existing.messages[existing.messages.length - 1]?.ts || 0;
      const lastNew = contact.messages[contact.messages.length - 1]?.ts || 0;
      if (lastExisting > lastNew) contact.messages = existing.messages;
    }
    await saveContact(contact);
  }

  const inbound = lastInboundTs(contact);
  const bot = lastBotTs(contact);
  const comece = comeceSentTs(contact);
  const windowEnd = followupWindowEnd(contact);
  const dueNow = dueFollowups(contact, now);
  const future = plannedFollowups(contact).map((p) => ({ kind: p.kind, at: p.dueAt }));

  const row = {
    conv: label,
    start: fmt(msgs[0].created_at),
    lastInbound: fmt(inbound),
    lastBot: fmt(bot),
    comeceSent: fmt(comece),
    windowEnd: fmt(windowEnd),
    dueNow: dueNow.map((p) => p.kind),
    scheduled: future.map((f) => ({ kind: f.kind, at: fmt(f.at) })),
    nMessages: messages.length,
    wrote: write,
  };
  schedule.push(row);
  console.log(JSON.stringify(row));
}

console.log("\n=== schedule (America/Sao_Paulo) ===");
for (const r of schedule) {
  console.log(
    `${r.conv}: last inbound ${r.lastInbound}; last bot ${r.lastBot}; comece ${r.comeceSent ?? "—"}; window ends ${r.windowEnd}; due now: ${r.dueNow.join(",") || "none"}; upcoming: ${
      r.scheduled.map((s: any) => `${s.kind} at ${s.at}`).join("; ") || "none"
    }`,
  );
}
