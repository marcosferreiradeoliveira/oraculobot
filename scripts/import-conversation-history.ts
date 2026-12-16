// Rebuild Fernanda contacts in botStores/oraculo-whatsapp from CRM interacoes
// (Oráculo tenant only, read-only on leads/interacoes). Optional paste files are
// reference only. Default is dry-run; pass --write to persist (do not use until
// production deploy is verified and Marcos confirms). Logs counts only — no PII.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { crmEmpresaId, FORBIDDEN_EMPRESA_IDS, getDb } from "../lib/firebase.js";
import { nextFollowup } from "../lib/followups.js";
import {
  buildContactFromMessages,
  normalizePhoneKey,
  parseTimelinePaste,
  reconcilePhoneSets,
  type ParsedPasteGroup,
} from "../lib/importHistory.js";
import { fsSaveContact, firestoreDb } from "../lib/storeFirestore.js";
import type { ChatMessage, Contact } from "../lib/storeTypes.js";

const write = process.argv.includes("--write");
const allowFollowups = process.argv.includes("--allow-followups");
const pastesDir = process.argv.find((a) => a.startsWith("--pastes="))?.slice(8) || "/workspace/oraculo-whatsapp-bot-history";

const ORACULO_TENANT = "bQvulZJke2E9PUECLTDL";

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

const eid = crmEmpresaId();
if (!eid) fail("CRM_EMPRESA_ID missing or forbidden; aborting.");
if (eid !== ORACULO_TENANT) fail("CRM_EMPRESA_ID is not the Oráculo tenant; aborting.");
if (FORBIDDEN_EMPRESA_IDS.has(eid)) fail("forbidden tenant");

const db = getDb();
if (!db) fail("Firebase is not configured.");

type LeadRow = { id: string; telefone: string; name?: string; handoff?: boolean; etapa?: string };
const leadsSnap = await db.collection("leads").where("empresa_id", "==", eid).get();
const leadsById = new Map<string, LeadRow>();
const crmPhones = new Set<string>();
let leadsNoPhone = 0;
for (const doc of leadsSnap.docs) {
  const d = doc.data() || {};
  const phone = normalizePhoneKey(String(d.telefone || ""));
  if (!phone) {
    leadsNoPhone += 1;
    continue;
  }
  leadsById.set(doc.id, {
    id: doc.id,
    telefone: phone,
    name: typeof d.nome === "string" ? d.nome : undefined,
    handoff: Boolean(d.handoff),
    etapa: typeof d.etapa === "string" ? d.etapa : undefined,
  });
}

const interacoesSnap = await db.collection("interacoes").where("empresa_id", "==", eid).get();
let waIn = 0;
let waOut = 0;
let otherTipo = 0;
let interacaoOrphan = 0; // whatsapp row whose lead is missing or has no phone
const messagesByPhone = new Map<string, ChatMessage[]>();
const leadMetaByPhone = new Map<string, LeadRow>();
const waLeadIds = new Set<string>();

for (const doc of interacoesSnap.docs) {
  const d = doc.data() || {};
  // Belt and suspenders: never accept another tenant even if the query were wrong.
  if (d.empresa_id && d.empresa_id !== eid) continue;
  const tipo = String(d.tipo || "");
  if (tipo !== "whatsapp_entrada" && tipo !== "whatsapp_saida") {
    otherTipo += 1;
    continue;
  }
  if (tipo === "whatsapp_entrada") waIn += 1;
  else waOut += 1;
  const lead = leadsById.get(String(d.lead_id || ""));
  if (!lead) {
    interacaoOrphan += 1;
    continue;
  }
  waLeadIds.add(lead.id);
  crmPhones.add(lead.telefone);
  leadMetaByPhone.set(lead.telefone, lead);
  let ts = Date.now();
  const created = d.created_at;
  if (created && typeof created.toMillis === "function") ts = created.toMillis();
  else if (created && typeof created.seconds === "number") ts = created.seconds * 1000;
  const list = messagesByPhone.get(lead.telefone) || [];
  list.push({
    role: tipo === "whatsapp_entrada" ? "user" : "assistant",
    content: String(d.conteudo || ""),
    ts,
  });
  messagesByPhone.set(lead.telefone, list);
}

for (const phone of crmPhones) {
  // already added
}

const contacts: Contact[] = [];
let wouldBeDue = 0;
const now = Date.now();
for (const [phone, messages] of messagesByPhone) {
  const meta = leadMetaByPhone.get(phone);
  const c = buildContactFromMessages({
    wa_id: phone,
    messages,
    allowFollowups,
    handoffAt: meta?.handoff ? messages[messages.length - 1]?.ts : undefined,
    name: meta?.name,
  });
  contacts.push(c);
  // Diagnostic only: how many would be due if we had not stamped flags (clone without flags).
  const raw = buildContactFromMessages({
    wa_id: phone,
    messages,
    allowFollowups: true,
    handoffAt: meta?.handoff ? messages[messages.length - 1]?.ts : undefined,
  });
  if (nextFollowup(raw, now)) wouldBeDue += 1;
}

// Pastes: structure + overlap counts, no identity.
let pasteGroups = 0;
let pasteLines = 0;
let pasteMatchedByText = 0;
let pasteUnmatchedGroups = 0;
if (existsSync(pastesDir)) {
  const files = readdirSync(pastesDir).filter((f) => f.endsWith(".txt") || f.endsWith(".json"));
  const groups: ParsedPasteGroup[] = [];
  for (const f of files) {
    const raw = readFileSync(join(pastesDir, f), "utf8");
    if (f.endsWith(".json")) continue; // JSON dumps handled only if we add a parser later
    groups.push(...parseTimelinePaste(raw));
  }
  pasteGroups = groups.length;
  const crmTextIndex = new Map<string, number>(); // hash -> count of contacts containing it
  const hash = (s: string) => {
    let h = 0;
    const t = s.trim().toLowerCase();
    for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
    return String(h);
  };
  for (const msgs of messagesByPhone.values()) {
    const seen = new Set<string>();
    for (const m of msgs) {
      const k = hash(m.content);
      if (seen.has(k)) continue;
      seen.add(k);
      crmTextIndex.set(k, (crmTextIndex.get(k) || 0) + 1);
    }
  }
  for (const g of groups) {
    pasteLines += g.lines.length;
    const hits = g.lines.filter((l) => crmTextIndex.has(hash(l.text))).length;
    if (hits >= Math.min(2, g.lines.length)) pasteMatchedByText += 1;
    else pasteUnmatchedGroups += 1;
  }
}

// Other bot-known sources (optional; failures are counted, never dumped).
const sourceCounts: Record<string, number> = {
  crm_whatsapp_leads: crmPhones.size,
  paste_groups: pasteGroups,
};
const botKnown = new Set<string>(crmPhones);

// Blob: try a prefix list only; ignore contents. Likely suspended.
try {
  const { list } = await import("@vercel/blob");
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) {
    const { blobs } = await list({ prefix: "contacts/", limit: 1000 });
    const n = blobs.filter((b) => b.pathname.endsWith(".json") && !b.pathname.endsWith("/_index.json")).length;
    sourceCounts.blob_contact_files = n;
  } else {
    sourceCounts.blob_contact_files = 0;
    sourceCounts.blob_error = 0;
  }
} catch {
  sourceCounts.blob_unreachable = 1;
}

const reconcile = reconcilePhoneSets(botKnown, crmPhones, sourceCounts);

const report = {
  dry: !write,
  allowFollowups,
  tenantOk: eid === ORACULO_TENANT,
  crm: {
    leadsWithPhone: leadsById.size,
    leadsNoPhone,
    interacoes: interacoesSnap.size,
    whatsappEntrada: waIn,
    whatsappSaida: waOut,
    otherInteracaoTipos: otherTipo,
    whatsappOrphanInteracoes: interacaoOrphan,
    contactsWithWhatsapp: contacts.length,
  },
  import: {
    contacts: contacts.length,
    emptyHistory: contacts.filter((c) => c.messages.length === 0).length,
    stampedFollowupFlags: !allowFollowups,
    wouldBeDueIfFlagsNotStamped: wouldBeDue,
    dueNowWithStampedFlags: contacts.filter((c) => nextFollowup(c, now)).length,
  },
  pastes: {
    groups: pasteGroups,
    lines: pasteLines,
    matchedToCrmByText: pasteMatchedByText,
    unmatchedGroups: pasteUnmatchedGroups,
  },
  reconcile,
};

console.log(JSON.stringify(report, null, 2));

if (!write) {
  console.log("dry-run only; not writing to botStores/oraculo-whatsapp. Re-run with --write after deploy verification and Marcos's OK.");
  process.exit(0);
}

firestoreDb();
let saved = 0;
for (const c of contacts) {
  // Strip name before write? The bot Contact type has optional name already in CRM.
  // Keep it in the store (same as live bot) but never log it.
  await fsSaveContact(c);
  saved += 1;
}
console.log(JSON.stringify({ wrote: true, contacts: saved, collection: "botStores/oraculo-whatsapp/contacts" }));
