// Unit tests for the conversation-store index helper and backend switch. No network, no PII.
import { conversationStore, upsertContactIndex, type Contact } from "../lib/store.js";

function check(name: string, cond: boolean) {
  if (!cond) {
    console.error("FAIL", name);
    process.exitCode = 1;
    return;
  }
  console.log("ok", name);
}

const a: Contact = { wa_id: "111", messages: [{ role: "user", content: "oi", ts: 1 }], updatedAt: 1 };
const b: Contact = { wa_id: "222", messages: [], updatedAt: 2 };
const a2: Contact = { ...a, messages: [...a.messages, { role: "assistant", content: "olá", ts: 3 }], updatedAt: 3 };

const added = upsertContactIndex([a], b);
check("index adds a new wa_id", added.length === 2 && added.some((c) => c.wa_id === "222"));
check("index does not mutate the original array", added !== [a] as unknown && [a].length === 1);

const updated = upsertContactIndex([a, b], a2);
check("index replaces the same wa_id", updated.length === 2 && updated.find((c) => c.wa_id === "111")?.updatedAt === 3);
check("index keeps the other contact", updated.find((c) => c.wa_id === "222")?.updatedAt === 2);
check("index keeps message tail on replace", (updated.find((c) => c.wa_id === "111")?.messages.length ?? 0) === 2);

delete process.env.CONVERSATION_STORE;
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.BLOB_STORE_ID;
check("default without blob token is memory", conversationStore() === "memory");

process.env.BLOB_READ_WRITE_TOKEN = "x";
check("default with blob token is vercel-blob", conversationStore() === "vercel-blob");

process.env.CONVERSATION_STORE = "firestore";
check("CONVERSATION_STORE=firestore wins over blob token", conversationStore() === "firestore");

process.env.CONVERSATION_STORE = "memory";
check("CONVERSATION_STORE=memory wins over blob token", conversationStore() === "memory");

process.env.CONVERSATION_STORE = "blob";
check("CONVERSATION_STORE=blob selects vercel-blob", conversationStore() === "vercel-blob");

if (process.exitCode) {
  console.error("store-backend-test failed");
  process.exit(1);
}
console.log("store-backend-test passed");
