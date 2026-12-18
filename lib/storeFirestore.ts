import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { crmEmpresaId, getDb } from "./firebase.js";
import { FS_STORE_ID, FS_STORE_ROOT, type Contact, type Handoff } from "./storeTypes.js";

function omitUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function root(db: Firestore) {
  return db.collection(FS_STORE_ROOT).doc(FS_STORE_ID);
}

export function firestoreDb(): Firestore {
  const db = getDb();
  if (!db || !crmEmpresaId()) {
    throw new Error("CONVERSATION_STORE=firestore requires CRM Firebase (service account + allowed CRM_EMPRESA_ID)");
  }
  return db;
}

export async function fsGetContact(wa_id: string): Promise<Contact | null> {
  const snap = await root(firestoreDb()).collection("contacts").doc(safeId(wa_id)).get();
  if (!snap.exists) return null;
  return asContact(snap.data());
}

export async function fsSaveContact(c: Contact): Promise<void> {
  await root(firestoreDb()).collection("contacts").doc(safeId(c.wa_id)).set(
    omitUndefined({
      ...c,
      storeId: FS_STORE_ID,
      empresaId: crmEmpresaId(),
      updatedAt: c.updatedAt,
    }),
  );
}

/** Returns true if this message id was not seen before (and marks it seen). */
export async function fsMarkSeen(messageId: string): Promise<boolean> {
  const ref = root(firestoreDb()).collection("seen").doc(safeSeenId(messageId));
  try {
    await ref.create({ ts: Date.now(), storeId: FS_STORE_ID });
    return true;
  } catch (e: any) {
    const code = e?.code;
    if (code === 6 || code === "already-exists" || String(e?.message || e).match(/already exists/i)) return false;
    throw e;
  }
}

export async function fsAddHandoff(h: Handoff): Promise<void> {
  await root(firestoreDb()).collection("handoffs").add(
    omitUndefined({
      ...h,
      storeId: FS_STORE_ID,
      createdAt: FieldValue.serverTimestamp(),
    }),
  );
}

export async function fsRecentHandoffs(limit: number): Promise<Handoff[]> {
  const snap = await root(firestoreDb())
    .collection("handoffs")
    .orderBy("timestamp", "desc")
    .limit(limit)
    .get();
  return snap.docs.map((d) => asHandoff(d.data())).filter((h): h is Handoff => Boolean(h));
}

export async function fsListAllContacts(): Promise<Contact[]> {
  const snap = await root(firestoreDb()).collection("contacts").get();
  return snap.docs.map((d) => asContact(d.data())).filter((c): c is Contact => Boolean(c && c.wa_id));
}

export async function fsRecentContacts(limit: number): Promise<Contact[]> {
  const all = await fsListAllContacts();
  return all.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
}

function safeId(wa_id: string): string {
  return wa_id.replace(/[^0-9a-zA-Z_-]/g, "");
}

function safeSeenId(messageId: string): string {
  return messageId.replace(/[^0-9a-zA-Z_.=-]/g, "_");
}

function asContact(raw: unknown): Contact | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.wa_id !== "string" || !o.wa_id) return null;
  return {
    wa_id: o.wa_id,
    name: typeof o.name === "string" ? o.name : undefined,
    messages: Array.isArray(o.messages) ? (o.messages as Contact["messages"]) : [],
    humanUntil: typeof o.humanUntil === "number" ? o.humanUntil : undefined,
    updatedAt: typeof o.updatedAt === "number" ? o.updatedAt : Date.now(),
    referral: o.referral as Contact["referral"],
    followUp24SentAt: typeof o.followUp24SentAt === "number" ? o.followUp24SentAt : undefined,
    followUp48SentAt: typeof o.followUp48SentAt === "number" ? o.followUp48SentAt : undefined,
    optOut: o.optOut === true ? true : undefined,
    reativacaoSentAt: typeof o.reativacaoSentAt === "number" ? o.reativacaoSentAt : undefined,
    handoffAt: typeof o.handoffAt === "number" ? o.handoffAt : undefined,
    handoffNotifiedAt: typeof o.handoffNotifiedAt === "number" ? o.handoffNotifiedAt : undefined,
    demoOfferedAt: typeof o.demoOfferedAt === "number" ? o.demoOfferedAt : undefined,
    jaTemConta: o.jaTemConta === true ? true : undefined,
    crmLeadId: typeof o.crmLeadId === "string" && o.crmLeadId ? o.crmLeadId : undefined,
  };
}

function asHandoff(raw: unknown): Handoff | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.wa_id !== "string" || typeof o.timestamp !== "string" || typeof o.summary !== "string") return null;
  return {
    wa_id: o.wa_id,
    name: typeof o.name === "string" ? o.name : undefined,
    timestamp: o.timestamp,
    summary: o.summary,
    trigger: typeof o.trigger === "string" ? o.trigger : "",
    referral: o.referral as Handoff["referral"],
  };
}

export async function fsPing(): Promise<void> {
  // Read-only connectivity check; empty collection is success.
  await root(firestoreDb()).collection("contacts").limit(1).get();
}

export async function fsDeleteContact(wa_id: string): Promise<void> {
  await root(firestoreDb()).collection("contacts").doc(safeId(wa_id)).delete();
}

export async function fsPurgeTestRecords(): Promise<{ contacts: number; handoffs: number; seen: number }> {
  const db = firestoreDb();
  const base = root(db);
  let contacts = 0;
  let handoffs = 0;
  let seen = 0;
  const cSnap = await base.collection("contacts").get();
  for (const doc of cSnap.docs) {
    const wa = String(doc.data()?.wa_id || doc.id || "");
    if (wa.toLowerCase().startsWith("test")) {
      await doc.ref.delete();
      contacts += 1;
    }
  }
  const hSnap = await base.collection("handoffs").get();
  for (const doc of hSnap.docs) {
    const wa = String(doc.data()?.wa_id || "");
    if (wa.toLowerCase().startsWith("test")) {
      await doc.ref.delete();
      handoffs += 1;
    }
  }
  const sSnap = await base.collection("seen").get();
  for (const doc of sSnap.docs) {
    if (doc.id.toLowerCase().startsWith("test")) {
      await doc.ref.delete();
      seen += 1;
    }
  }
  return { contacts, handoffs, seen };
}

