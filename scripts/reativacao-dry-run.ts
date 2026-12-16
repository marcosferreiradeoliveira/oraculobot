/**
 * Local dry-run of the list 22 reactivation queue.
 * Reads Brevo JSON exports (no API required) + the Blob contact store.
 * Never sends WhatsApp messages. Prints aggregates only.
 *
 * Usage:
 *   BLOB_READ_WRITE_TOKEN=... npx tsx scripts/reativacao-dry-run.ts /tmp/brevo-l22.json /tmp/brevo-l23.json
 */
import { readFileSync } from "node:fs";
import { listAllContacts } from "../lib/store.js";
import {
  REATIVACAO_TEMPLATE_LANG,
  REATIVACAO_TEMPLATE_NAME,
  buildReativacaoQueue,
  isSendWindow,
  publicReativacaoReport,
  realSendBlockedReason,
  splitPilot,
} from "../lib/reativacao.js";
import type { BrevoContact } from "../lib/brevo.js";

function loadList(path: string): BrevoContact[] {
  const raw = readFileSync(path, "utf8");
  const start = raw.indexOf("{") >= 0 && raw.trim().startsWith("{") ? 0 : raw.indexOf("{");
  const json = JSON.parse(start > 0 ? raw.slice(start) : raw);
  return json.contacts || json || [];
}

function stripPii(text: string): string {
  // belt and suspenders: never print phones/emails if a field slips in
  return text.replace(/[\w.+-]+@[\w.-]+/g, "[email]").replace(/\+?\d[\d\s()-]{8,}\d/g, "[phone]");
}

const list22Path = process.argv[2];
const list23Path = process.argv[3];
if (!list22Path || !list23Path) {
  console.error("usage: npx tsx scripts/reativacao-dry-run.ts <list22.json> <list23.json>");
  process.exit(2);
}

const list22 = loadList(list22Path);
const list23 = loadList(list23Path);
const botContacts = await listAllContacts();
const { skipped, eligible } = buildReativacaoQueue({ list22, list23, botContacts });
const { pilot, remaining } = splitPilot(eligible);
const inWindow = isSendWindow();
const enabled = process.env.REATIVACAO_ENABLED === "1";
const blockReason = realSendBlockedReason({
  enabledEnv: enabled,
  requestedDry: true,
  templateApproved: false, // this script never sends; status is reported separately
  inWindow,
});

const report = publicReativacaoReport({
  list22Count: list22.length,
  skipped,
  eligibleCount: eligible.length,
  pilotCount: pilot.length,
  remainingCount: remaining.length,
  dry: true,
  blockReason,
  template: { name: REATIVACAO_TEMPLATE_NAME, status: "LOCAL_DRY_RUN", language: REATIVACAO_TEMPLATE_LANG },
  inWindow,
  enabled,
  sent: 0,
  errors: 0,
});

console.log(stripPii(JSON.stringify(report, null, 2)));
console.log(
  stripPii(
    JSON.stringify(
      {
        botContactsSeen: botContacts.length,
        list23: list23.length,
        note: "No WhatsApp messages were sent. No names or phones are printed.",
      },
      null,
      2,
    ),
  ),
);
