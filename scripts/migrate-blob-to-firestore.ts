// Copy contacts + handoffs from Vercel Blob into Firestore (aicrm botStores/oraculo-whatsapp).
// Default is dry-run. Pass --write to persist. Logs counts only (no phone numbers, names, or message text).
// Requires BLOB_READ_WRITE_TOKEN (store must be readable — will fail while the Hobby store is paused)
// and FIREBASE_SERVICE_ACCOUNT + CRM_EMPRESA_ID. Does not change CONVERSATION_STORE.
import { list } from "@vercel/blob";
import { listAllContacts, recentHandoffs } from "../lib/store.js";
import { fsSaveContact, fsAddHandoff, firestoreDb } from "../lib/storeFirestore.js";

const write = process.argv.includes("--write");

if (write && process.env.CONVERSATION_STORE === "firestore") {
  console.error("Refusing --write while CONVERSATION_STORE=firestore (source would also be Firestore).");
  process.exit(1);
}

async function countSeen(): Promise<number> {
  const { blobs } = await list({ prefix: "seen/", limit: 1000 });
  return blobs.length;
}

const contacts = await listAllContacts();
const handoffs = await recentHandoffs(1000);
let seenCount = 0;
try {
  seenCount = await countSeen();
} catch (e) {
  console.error("seen/ list failed (counts only):", (e as Error).name);
}

console.log(
  JSON.stringify({
    dry: !write,
    contacts: contacts.length,
    handoffs: handoffs.length,
    seenBlobs: seenCount,
    note: "seen/ message-id docs are not copied; duplicates after cutover may be reprocessed once",
  }),
);

if (!write) {
  console.log("dry-run only; rerun with --write to persist contacts and handoffs to Firestore.");
  process.exit(0);
}

firestoreDb(); // fail fast if CRM Firebase is not configured
let saved = 0;
for (const c of contacts) {
  await fsSaveContact(c);
  saved += 1;
}
let ho = 0;
for (const h of handoffs) {
  await fsAddHandoff(h);
  ho += 1;
}
console.log(JSON.stringify({ wrote: true, contacts: saved, handoffs: ho }));
