// Local smoke test: in-memory store, dry-run WhatsApp sends, no LLM for guardrail paths.
process.env.WHATSAPP_DRY_RUN = "1";
const { processWebhook } = await import("../lib/handler.js");
const mk = (id: string, type: string, body?: string) => ({
  entry: [{ changes: [{ field: "messages", value: {
    contacts: [{ wa_id: "test5521999999999", profile: { name: "Teste" } }],
    messages: [{ from: "test5521999999999", id, type, ...(body ? { text: { body } } : {}) }],
  } }] }],
});
console.log("statuses", await processWebhook({ entry: [{ changes: [{ field: "messages", value: { statuses: [{ id: "s1" }] } }] }] }));
console.log("audio1", await processWebhook(mk("m1", "audio")));
console.log("audio-dup", await processWebhook(mk("m1", "audio")));
console.log("human", await processWebhook(mk("m2", "text", "quero falar com um humano")));
console.log("after-handoff", await processWebhook(mk("m3", "text", "oi?")));
const { recentHandoffs } = await import("../lib/store.js");
console.log("handoffs", await recentHandoffs());
