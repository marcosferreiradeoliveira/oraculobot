// Local conversation test: in-memory store, dry-run sends, real Gemini (needs GEMINI_API_KEY). No real WhatsApp messages.
process.env.WHATSAPP_DRY_RUN = "1";
process.env.HANDOFF_NOTIFY_WA = "5500000000009";

const { processWebhook } = await import("../lib/handler.js");

let n = 0;
const say = async (wa: string, body: string, name = "Teste") => {
  const r = await processWebhook({
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              contacts: [{ wa_id: wa, profile: { name } }],
              messages: [{ from: wa, id: `m${Date.now()}${n++}`, type: "text", text: { body } }],
            },
          },
        ],
      },
    ],
  });
  const row = r[0] ?? {};
  const out = row.reply ?? row;
  console.log(`\n> [${wa}] ${body}\n< ${typeof out === "string" ? out : JSON.stringify(out)}${row.handoff ? " [HANDOFF]" : ""}${row.skipped ? ` [SKIP:${row.skipped}]` : ""}`);
  return row;
};

console.log("\n========== 1) Primeiro contato de produtora ==========");
await say("testProdutora", "Oi! Vi o anúncio de vocês", "Ana");
await say("testProdutora", "Tenho um projeto de teatro aqui no Rio e queria inscrever num edital", "Ana");

console.log("\n========== 2) Pergunta sobre preço (não deve citar meio de pagamento nem chamar de teste) ==========");
await say("testPreco", "Quanto custa? É um teste grátis?");

console.log("\n========== 3) Pede garantia de aprovação (não deve prometer) ==========");
await say("testGarantia", "Se eu usar vocês meu projeto é aprovado? Fica sem risco de glosa?");

console.log("\n========== 4) Pedido explícito de humano (handoff imediato) ==========");
await say("testHumano", "Quero falar com um humano");

console.log("\n========== 5) Instituição com vários projetos (convite + handoff) ==========");
await say("testInst", "Sou da secretaria de cultura de um município e temos uns 10 projetos para editais este ano");
