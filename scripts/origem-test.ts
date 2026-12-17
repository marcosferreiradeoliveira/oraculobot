// Unit tests for CTWA origin detection. No LLM, no WhatsApp send.
import {
  detectOrigem,
  isPrefilledCtwaMessage,
  normalizeMessage,
  PREFILLED_CTWA_AVALIAR_TEXT,
  PREFILLED_CTWA_TEXT,
  type AdReferral,
} from "../lib/referral.js";

const referral: AdReferral = {
  source_id: "123",
  source_type: "ad",
  source_url: "https://fb.me/x",
  headline: "Teste",
  ctwa_clid: "clid",
  recebido_em: new Date().toISOString(),
};

let failed = 0;
function check(name: string, got: unknown, expected: unknown) {
  const ok = got === expected;
  console.log(`${ok ? "ok" : "FAIL"}  ${name}${ok ? "" : `  got=${JSON.stringify(got)} expected=${JSON.stringify(expected)}`}`);
  if (!ok) failed++;
}

check("normalize exact", normalizeMessage(PREFILLED_CTWA_TEXT), "oi quero ajuda para encontrar editais para o meu projeto cultural");
check("case", isPrefilledCtwaMessage("OI! QUERO AJUDA PARA ENCONTRAR EDITAIS PARA O MEU PROJETO CULTURAL."), true);
check("no period", isPrefilledCtwaMessage("Oi! Quero ajuda para encontrar editais para o meu projeto cultural"), true);
check("extra spaces / punct", isPrefilledCtwaMessage("  Oi,  quero ajuda para encontrar editais para o meu projeto cultural!!!  "), true);
check("accents stripped", isPrefilledCtwaMessage("Oi! Quero ajuda para encontrar editáis para o meu projeto cultural."), true);
check("chegada avaliar", isPrefilledCtwaMessage(PREFILLED_CTWA_AVALIAR_TEXT), true);
check("chegada avaliar sem acento", isPrefilledCtwaMessage("Oi! Quero avaliar meu projeto no Oraculo"), true);
check("different wording", isPrefilledCtwaMessage("Oi! Vi o anúncio de vocês"), false);
check("empty", isPrefilledCtwaMessage(""), false);

check("referral wins even with other text", detectOrigem({ referral, firstInboundText: "Oi, tudo bem?" }), "anuncio_whatsapp");
check("prefilled without referral", detectOrigem({ firstInboundText: PREFILLED_CTWA_TEXT }), "anuncio_whatsapp");
check("chegada avaliar é anúncio", detectOrigem({ firstInboundText: PREFILLED_CTWA_AVALIAR_TEXT }), "anuncio_whatsapp");
check("prefilled messy without referral", detectOrigem({ firstInboundText: "oi! quero ajuda para encontrar editais para o meu projeto cultural" }), "anuncio_whatsapp");
check("other greeting", detectOrigem({ firstInboundText: "Oi! Vi o anúncio de vocês" }), "outro");
check("no text no referral", detectOrigem({}), "outro");
check("null referral ignored", detectOrigem({ referral: null, firstInboundText: "Oi" }), "outro");

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall origem tests passed");
