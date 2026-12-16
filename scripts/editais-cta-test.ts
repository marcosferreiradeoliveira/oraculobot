import { EDITAIS_CTA_OPENING, generateReply } from "../lib/bot.js";
import { brevoContactMatchesPhone, type BrevoContact } from "../lib/brevo.js";
import { isEditaisCta } from "../lib/optout.js";

function check(name: string, cond: boolean) {
  if (!cond) throw new Error(`FAIL: ${name}`);
  console.log("ok", name);
}

const history = [{ role: "user" as const, content: "Quero ver editais", ts: Date.now() }];
check("cta detected", isEditaisCta(history[0].content));

const reply = await generateReply(history, undefined, "outro");
check("does not ask if they already have an account", !/j[aá] criou sua conta/i.test(reply.text));
check("stays in editais flow / asks area", /[aá]rea/i.test(reply.text));
check("uses the deterministic opening", reply.text.includes("editais abertos") || reply.text === EDITAIS_CTA_OPENING);
check("no handoff", reply.handoff === false);
check("only Oráculo-shaped links if any", !reply.text.includes("http") || /oraculocultural\.com\.br/.test(reply.text));
check("opening constant has no off-site links", !/https?:\/\//i.test(EDITAIS_CTA_OPENING) || /oraculocultural\.com\.br/.test(EDITAIS_CTA_OPENING));

const contact: BrevoContact = { id: 1, attributes: { WHATSAPP: "+5521999988888" } };
check("matches WHATSAPP attr", brevoContactMatchesPhone(contact, "5521999988888"));
check("does not match other phone", !brevoContactMatchesPhone(contact, "5521985145348"));

console.log("all editais-cta tests passed");
