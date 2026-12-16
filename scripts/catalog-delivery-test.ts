// Delivery-step replies with the catalog block injected. Real Gemini, WhatsApp dry-run only.
process.env.WHATSAPP_DRY_RUN = "1";

import { generateReply } from "../lib/bot.js";
import { buildCatalogBlock, type CatalogProfile } from "../lib/catalog.js";
import { PREFILLED_CTWA_TEXT } from "../lib/referral.js";

if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY is required for catalog-delivery-test");
  process.exit(1);
}

const cases: { label: string; profile: CatalogProfile; areaReply: string; estadoReply: string; valorReply: string }[] = [
  {
    label: "música/RJ",
    profile: { area: "musica", uf: "RJ" },
    areaReply: "Música",
    estadoReply: "Rio de Janeiro, o projeto já está escrito.",
    valorReply: "Uns 80 mil.",
  },
  {
    label: "audiovisual/SP",
    profile: { area: "audiovisual", uf: "SP" },
    areaReply: "Audiovisual",
    estadoReply: "São Paulo, já está escrito.",
    valorReply: "Uma faixa de 200 mil.",
  },
  {
    label: "audiovisual/RJ",
    profile: { area: "audiovisual", uf: "RJ" },
    areaReply: "Audiovisual",
    estadoReply: "Rio de Janeiro, já está escrito.",
    valorReply: "Uma faixa de 200 mil.",
  },
  {
    label: "teatro/BA",
    profile: { area: "teatro", uf: "BA" },
    areaReply: "Teatro",
    estadoReply: "Bahia, ainda é ideia.",
    valorReply: "Mais ou menos 50 mil.",
  },
  {
    label: "patrimônio/AM",
    profile: { area: "patrimonio", uf: "AM" },
    areaReply: "Patrimônio",
    estadoReply: "Amazonas, já está escrito.",
    valorReply: "Uma faixa de 40 mil.",
  },
  {
    label: "circo/AM (sem match esperado)",
    profile: { area: "circo", uf: "AM" },
    areaReply: "Circo",
    estadoReply: "Amazonas, já está escrito.",
    valorReply: "Uns 30 mil.",
  },
];

const ts = Date.now();

for (const c of cases) {
  const { block, matches, error } = await buildCatalogBlock(c.profile);
  if (error) {
    console.error(`FAIL ${c.label}: ${error}`);
    process.exit(1);
  }
  const history = [
    { role: "user" as const, content: PREFILLED_CTWA_TEXT, ts },
    {
      role: "assistant" as const,
      content:
        "Oi! Aqui é a Fernanda, assistente virtual do Oráculo Cultural. Vou te ajudar a achar editais que combinam com o seu projeto. Qual é a área? (música, audiovisual, teatro, artes visuais, patrimônio...)",
      ts: ts + 1,
    },
    { role: "user" as const, content: c.areaReply, ts: ts + 2 },
    {
      role: "assistant" as const,
      content: "Boa! E o projeto é de qual estado? Já está escrito ou ainda é ideia?",
      ts: ts + 3,
    },
    { role: "user" as const, content: c.estadoReply, ts: ts + 4 },
    {
      role: "assistant" as const,
      content: "Quanto mais ou menos você precisa captar? Pode ser uma faixa.",
      ts: ts + 5,
    },
    { role: "user" as const, content: c.valorReply, ts: ts + 6 },
  ];

  const reply = await generateReply(history, "Ana", "anuncio_whatsapp", block);
  console.log(`\n========== ENTREGA ${c.label} ==========`);
  console.log("--- bloco ---");
  console.log(block);
  console.log("--- matches ---");
  console.log(matches.map((m) => `${m.id} | ${m.nome}`).join("\n") || "(none)");
  console.log("--- resposta ---");
  console.log(reply.text);
  console.log("--- meta ---", JSON.stringify({ handoff: reply.handoff }));
}
