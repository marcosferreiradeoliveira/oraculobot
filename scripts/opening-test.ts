// Opening-reply test for both origins. Real Gemini, dry-run WhatsApp (no real send).
process.env.WHATSAPP_DRY_RUN = "1";

import { generateReply } from "../lib/bot.js";
import { PREFILLED_CTWA_TEXT } from "../lib/referral.js";

if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY is required for opening-test");
  process.exit(1);
}

const ts = Date.now();

console.log("========== Fluxo A (anuncio_whatsapp) ==========");
const a = await generateReply(
  [{ role: "user", content: PREFILLED_CTWA_TEXT, ts }],
  "Ana",
  "anuncio_whatsapp",
);
console.log(a.text);
console.log("--- meta ---", JSON.stringify({ handoff: a.handoff }));

console.log("\n========== Fluxo B (outro) ==========");
const b = await generateReply(
  [{ role: "user", content: "Oi", ts }],
  "Ana",
  "outro",
);
console.log(b.text);
console.log("--- meta ---", JSON.stringify({ handoff: b.handoff }));
