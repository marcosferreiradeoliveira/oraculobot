# Deploy: oraculo-whatsapp-bot (Oráculo Cultural)

Status: NOT deployed. Webhook NOT connected. Templates NOT submitted.

## How the original BuildAI bot is deployed (reference only, do not touch it)
- Separate Vercel project, team "marcos-projects" (Hobby/Pro team), Node 24.x, region gru1.
- Framework preset: Other (`framework: null`). No build step: plain Vercel Functions in `api/*.ts`
  (Web-standard `GET`/`POST` exports). Root directory: repo root. No output directory.
- Deployed by uploading files (Vercel MCP / CLI), not from Git.
- Deployment Protection: Vercel Authentication on preview + deployment URLs; the production
  domain `<project>.vercel.app` is public, so Meta's webhook uses the production domain.
- Storage: a private Vercel Blob store (gru1) connected to the project (gives `BLOB_READ_WRITE_TOKEN`).
- Original env names: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_VERIFY_TOKEN,
  WHATSAPP_APP_SECRET (optional there), GEMINI_API_KEY (+ GEMINI_MODEL / GEMINI_FALLBACK_MODEL),
  ADMIN_KEY, HANDOFF_NOTIFY_WA, FIREBASE_SERVICE_ACCOUNT, CRM_EMPRESA_ID, BLOB_READ_WRITE_TOKEN.
  Original webhook path: `/api/whatsapp`.

## Differences in this copy
- Webhook path is `/api/webhook` (file `api/webhook.ts`).
- App secret env is `META_APP_SECRET`, and it is REQUIRED in production (unsigned requests get 401).
- No hardcoded phone number ID: `WHATSAPP_PHONE_NUMBER_ID` is required.
- `CRM_EMPRESA_ID` is required for CRM writes; the Build AI tenant is refused in code
  (`lib/firebase.ts`, `FORBIDDEN_EMPRESA_IDS`). Without a valid tenant the CRM is simply off.
- Scheduling link comes from `SCHEDULING_LINK` (no Calendly hardcoded).
- Attendant prompt lives in `prompts/atendente-oraculo.md`; `vercel.json` ships it with
  `includeFiles: "prompts/**"`.

## Steps for the new project (after Marcos approves prompt + templates)
1. Create a NEW Vercel project named `oraculo-whatsapp-bot` in the same team
   (Framework: Other, Root: `./`, Node 24.x). Do NOT reuse or link `buildai-whatsapp-bot`.
   CLI option, from this folder: `npx vercel link --project oraculo-whatsapp-bot` (choose "create new").
2. Storage > create a NEW private Blob store (region gru1) and connect it to this project only.
3. Environment variables (Production + Preview; mark secrets as Sensitive):
   - WHATSAPP_TOKEN (system user token of the NEW Oráculo WABA)
   - WHATSAPP_PHONE_NUMBER_ID (phone number ID of +55 21 98514-5348 in the new WABA)
   - WHATSAPP_VERIFY_TOKEN (new random string)
   - META_APP_SECRET (secret of the Meta app used for this WABA)
   - GEMINI_API_KEY (optional: GEMINI_MODEL, GEMINI_FALLBACK_MODEL)
   - SCHEDULING_LINK (Oráculo scheduling link, or leave empty)
   - CRM_EMPRESA_ID = bQvulZJke2E9PUECLTDL (Oráculo tenant)
   - FIREBASE_SERVICE_ACCOUNT (Marcos pastes it manually in Vercel)
   - ADMIN_KEY (new random string, not the BuildAI one)
   - HANDOFF_NOTIFY_WA (optional)
4. Deploy to production: `npx vercel deploy --prod` (from this folder).
5. Check `GET https://oraculo-whatsapp-bot.vercel.app/api/health`: expect
   `llmKey`, `crm`, `crmEmpresa`, `phoneNumberId`, `appSecret` all `true` and `store: "vercel-blob"`.
6. Meta app > WhatsApp > Configuration > Webhook:
   - Callback URL: `https://oraculo-whatsapp-bot.vercel.app/api/webhook`
   - Verify token: the WHATSAPP_VERIFY_TOKEN value
   - Subscribe the field `messages`.
   Then subscribe the app to the WABA: `POST /{waba-id}/subscribed_apps` with the system user token.
7. Test from another phone; check replies, Vercel logs and that the lead appears in the Oráculo
   tenant of aicrm (never in the Build AI tenant).

## Local checks
- `npm install && npm run typecheck`
- `npx tsx scripts/local-test.ts` (dry-run, memory store, no LLM needed)
- `npx tsx scripts/guard-test.ts` (tenant guard, prompt load, production signature rule)
- `GEMINI_API_KEY=... npx tsx scripts/convo-test.ts` (real Gemini, dry-run WhatsApp)
