// Guard check: forbidden tenant refused, prompt loads, production rejects unsigned webhooks.
const f = await import("../lib/firebase.js");
process.env.CRM_EMPRESA_ID = "7lIWxE2MOyEQGDwZZq6z"; console.log("forbidden tenant ->", f.crmEmpresaId(), f.getDb());
process.env.CRM_EMPRESA_ID = ""; console.log("unset ->", f.crmEmpresaId());
process.env.CRM_EMPRESA_ID = "bQvulZJke2E9PUECLTDL"; console.log("oraculo ->", f.crmEmpresaId());
const p = await import("../lib/prompt.js");
console.log("prompt chars", p.SYSTEM_PROMPT.length, "has link placeholder left:", p.SYSTEM_PROMPT.includes("{{"));
const w = await import("../lib/whatsapp.js");
process.env.VERCEL_ENV="production"; delete process.env.META_APP_SECRET; console.log("prod no secret ->", w.verifySignature("{}", null));
