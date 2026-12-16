import { get, put, list } from "@vercel/blob";
import {
  fsAddHandoff,
  fsDeleteContact,
  fsGetContact,
  fsListAllContacts,
  fsMarkSeen,
  fsPing,
  fsPurgeTestRecords,
  fsRecentContacts,
  fsRecentHandoffs,
  fsSaveContact,
} from "./storeFirestore.js";
import { HUMAN_MODE_MS, MAX_MESSAGES, type Contact, type Handoff } from "./storeTypes.js";

export type { ChatMessage, Contact, Handoff } from "./storeTypes.js";
export { MAX_MESSAGES } from "./storeTypes.js";

const hasBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

export type StoreKind = "vercel-blob" | "firestore" | "memory";

/** blob (default, if a Blob token is present), firestore, or memory. */
export function conversationStore(): StoreKind {
  const raw = (process.env.CONVERSATION_STORE || "").trim().toLowerCase();
  if (raw === "firestore") return "firestore";
  if (raw === "memory") return "memory";
  if (raw === "blob" || raw === "vercel-blob") return "vercel-blob";
  return hasBlob() ? "vercel-blob" : "memory";
}

export const storeKind = () => conversationStore();

export type StorePing = { ok: boolean; store: StoreKind; error?: string };

/** Actually talks to the active backend (Firestore read, or Blob list). */
export async function pingStore(): Promise<StorePing> {
  const store = conversationStore();
  try {
    if (store === "firestore") {
      await fsPing();
      return { ok: true, store };
    }
    if (store === "vercel-blob") {
      await list({ prefix: "contacts/", limit: 1 });
      return { ok: true, store };
    }
    return { ok: true, store };
  } catch (e: any) {
    const name = String(e?.name || "Error");
    const msg = String(e?.message || e).replace(/token[=:][^\s]+/gi, "token=[redacted]").slice(0, 180);
    return { ok: false, store, error: `${name}: ${msg}` };
  }
}

const TEST_PING_WA = "test-store-ping";

/** Admin-only write/read/delete of a throwaway test contact. No WhatsApp send. */
export async function pingStoreWrite(): Promise<StorePing & { wrote?: boolean; readBack?: boolean; deleted?: boolean }> {
  const ping = await pingStore();
  if (!ping.ok) return ping;
  const store = conversationStore();
  if (store === "memory") return { ...ping, wrote: true, readBack: true, deleted: true };
  const c = { wa_id: TEST_PING_WA, messages: [], updatedAt: Date.now() };
  try {
    await saveContact(c);
    const read = await getContact(TEST_PING_WA);
    const readBack = read.wa_id === TEST_PING_WA;
    if (store === "firestore") await fsDeleteContact(TEST_PING_WA);
    return { ok: readBack, store, wrote: true, readBack, deleted: store === "firestore" };
  } catch (e: any) {
    const name = String(e?.name || "Error");
    const msg = String(e?.message || e).replace(/token[=:][^\s]+/gi, "token=[redacted]").slice(0, 180);
    return { ok: false, store, error: `${name}: ${msg}` };
  }
}

export async function purgeTestRecords(): Promise<{ contacts: number; handoffs: number; seen: number } | { error: string }> {
  if (conversationStore() === "firestore") return fsPurgeTestRecords();
  if (conversationStore() !== "vercel-blob") return { contacts: 0, handoffs: 0, seen: 0 };
  const { list, del } = await import("@vercel/blob");
  const targets: string[] = [];
  for (const prefix of ["contacts/test", "handoffs/"]) {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, cursor, limit: 1000 });
      for (const b of page.blobs) if (prefix !== "handoffs/" || /-test[^/]*\.json$/.test(b.pathname)) targets.push(b.url);
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  if (targets.length) await del(targets);
  return { contacts: targets.length, handoffs: 0, seen: 0 };
}

const INDEX_PATH = "contacts/_index.json";
type ContactIndex = { version: 1; contacts: Contact[] };

// In-memory fallback (per warm instance only).
const mem = {
  contacts: new Map<string, Contact>(),
  seen: new Map<string, number>(),
  handoffs: [] as Handoff[],
};

async function readJson<T>(pathname: string): Promise<T | null> {
  const res = await get(pathname, { access: "private", useCache: false }).catch((e) => {
    if (String(e?.message || e).match(/not.?found|404/i)) return null;
    throw e;
  });
  if (!res || res.statusCode !== 200) return null;
  return JSON.parse(await new Response(res.stream).text()) as T;
}

async function writeJson(pathname: string, data: unknown, opts: { overwrite: boolean } = { overwrite: true }) {
  await put(pathname, JSON.stringify(data), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: opts.overwrite,
    cacheControlMaxAge: 60,
  });
}

const contactPath = (wa_id: string) => `contacts/${wa_id.replace(/[^0-9a-zA-Z_-]/g, "")}.json`;

function isIndexPath(pathname: string): boolean {
  return pathname === INDEX_PATH || pathname.endsWith("/_index.json");
}

/** Merge one contact into an index snapshot (pure; used by tests). */
export function upsertContactIndex(contacts: Contact[], next: Contact): Contact[] {
  const i = contacts.findIndex((c) => c.wa_id === next.wa_id);
  if (i >= 0) {
    const copy = contacts.slice();
    copy[i] = next;
    return copy;
  }
  return [...contacts, next];
}

async function readContactIndex(): Promise<Contact[] | null> {
  const idx = await readJson<ContactIndex>(INDEX_PATH);
  if (!idx || idx.version !== 1 || !Array.isArray(idx.contacts)) return null;
  return idx.contacts.filter((c): c is Contact => Boolean(c && c.wa_id));
}

async function writeContactIndex(contacts: Contact[]): Promise<void> {
  await writeJson(INDEX_PATH, { version: 1, contacts } satisfies ContactIndex);
}

async function listContactsFromBlobs(): Promise<Contact[]> {
  const { blobs } = await list({ prefix: "contacts/", limit: 1000 });
  const files = blobs.filter((b) => !isIndexPath(b.pathname));
  const out = await Promise.all(files.map((b) => readJson<Contact>(b.pathname)));
  return out.filter((c): c is Contact => Boolean(c && c.wa_id));
}

async function blobListAllContacts(): Promise<Contact[]> {
  const cached = await readContactIndex();
  if (cached) return cached;
  const all = await listContactsFromBlobs();
  try {
    await writeContactIndex(all);
  } catch (e) {
    console.error("contact index write failed", e);
  }
  return all;
}

async function blobSaveContact(c: Contact): Promise<void> {
  await writeJson(contactPath(c.wa_id), c);
  try {
    const existing = await readContactIndex();
    if (existing) await writeContactIndex(upsertContactIndex(existing, c));
  } catch (e) {
    console.error("contact index update failed", e);
  }
}

/** Returns true if this message id was not seen before (and marks it seen). */
export async function markSeen(messageId: string): Promise<boolean> {
  const kind = conversationStore();
  if (kind === "firestore") return fsMarkSeen(messageId);
  if (kind === "memory") {
    if (mem.seen.has(messageId)) return false;
    mem.seen.set(messageId, Date.now());
    return true;
  }
  try {
    await writeJson(`seen/${messageId.replace(/[^0-9a-zA-Z_.=-]/g, "_")}.json`, { ts: Date.now() }, { overwrite: false });
    return true;
  } catch (e: any) {
    if (String(e?.message || e).match(/already exists|exist/i)) return false;
    throw e;
  }
}

export async function getContact(wa_id: string): Promise<Contact> {
  const kind = conversationStore();
  let existing: Contact | null = null;
  if (kind === "firestore") existing = await fsGetContact(wa_id);
  else if (kind === "vercel-blob") existing = await readJson<Contact>(contactPath(wa_id));
  else existing = mem.contacts.get(wa_id) ?? null;
  return existing ?? { wa_id, messages: [], updatedAt: Date.now() };
}

export async function saveContact(c: Contact) {
  c.messages = c.messages.slice(-MAX_MESSAGES);
  c.updatedAt = Date.now();
  const kind = conversationStore();
  if (kind === "firestore") await fsSaveContact(c);
  else if (kind === "vercel-blob") await blobSaveContact(c);
  else mem.contacts.set(c.wa_id, c);
}

export const isHumanMode = (c: Contact) => Boolean(c.humanUntil && c.humanUntil > Date.now());

export async function setHumanMode(c: Contact, on: boolean) {
  c.humanUntil = on ? Date.now() + HUMAN_MODE_MS : undefined;
  await saveContact(c);
}

/** Clear 48h silence, and optionally wipe message history (for test resets). */
export async function resetContact(c: Contact, opts: { history?: boolean } = {}) {
  c.humanUntil = undefined;
  if (opts.history) {
    c.messages = [];
    c.referral = undefined;
    c.followUp24SentAt = undefined;
    c.followUp48SentAt = undefined;
    c.optOut = undefined;
  }
  await saveContact(c);
  return c;
}

export async function addHandoff(h: Handoff) {
  const kind = conversationStore();
  if (kind === "firestore") {
    await fsAddHandoff(h);
    return;
  }
  if (kind === "vercel-blob") {
    await writeJson(`handoffs/${Date.now()}-${h.wa_id}.json`, h, { overwrite: false });
    return;
  }
  mem.handoffs.push(h);
}

async function listJson<T>(prefix: string, limit: number): Promise<T[]> {
  if (conversationStore() !== "vercel-blob") return [];
  const { blobs } = await list({ prefix, limit: 1000 });
  const recent = blobs
    .filter((b) => !isIndexPath(b.pathname))
    .sort((a, b) => +new Date(b.uploadedAt) - +new Date(a.uploadedAt))
    .slice(0, limit);
  const out = await Promise.all(recent.map((b) => readJson<T>(b.pathname)));
  return out.filter(Boolean) as T[];
}

export async function recentHandoffs(limit = 50): Promise<Handoff[]> {
  const kind = conversationStore();
  if (kind === "firestore") return fsRecentHandoffs(limit);
  if (kind === "memory") return [...mem.handoffs].reverse().slice(0, limit);
  return listJson<Handoff>("handoffs/", limit);
}

export async function recentContacts(limit = 20): Promise<Contact[]> {
  const kind = conversationStore();
  if (kind === "firestore") return fsRecentContacts(limit);
  if (kind === "memory") return [...mem.contacts.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
  const indexed = await readContactIndex();
  if (indexed) return indexed.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
  return listJson<Contact>("contacts/", limit);
}

/** All contacts in the store (blob index or list, Firestore, or in-memory). */
export async function listAllContacts(): Promise<Contact[]> {
  const kind = conversationStore();
  if (kind === "firestore") return fsListAllContacts();
  if (kind === "memory") return [...mem.contacts.values()];
  return blobListAllContacts();
}
