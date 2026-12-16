import { Timestamp, type Query } from "firebase-admin/firestore";
import { crmEmpresaId, getDb } from "./firebase.js";

const AVANCADAS = new Set(["reuniao_agendada", "proposta", "ganho"]);

export type AdsReportRow = {
  source_id: string;
  headline: string | null;
  source_url: string | null;
  leads: number;
  quentes: number; // nota >= 7
  avancados: number; // reuniao_agendada, proposta or ganho
  ganhos: number;
};

export type AdsReport = {
  since: string;
  empresa_id: string | null;
  ads: AdsReportRow[];
  totals: { leads: number; quentes: number; avancados: number; ganhos: number };
};

function recebidoMs(anuncio: any): number | null {
  const v = anuncio?.recebido_em;
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate().getTime();
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.seconds === "number") return v.seconds * 1000;
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

/** Start of `since` (YYYY-MM-DD) in America/Sao_Paulo (UTC-3, no DST), as epoch ms. */
export function parseSinceStart(since: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) return null;
  const [y, m, d] = since.split("-").map(Number);
  if (!y || !m || !d) return null;
  const t = Date.UTC(y, m - 1, d, 3, 0, 0);
  return Number.isFinite(t) ? t : null;
}

export async function buildAdsReport(since: string): Promise<AdsReport | { error: string; status: number }> {
  const start = parseSinceStart(since);
  if (start == null) return { error: "since must be YYYY-MM-DD", status: 400 };
  const db = getDb();
  if (!db) return { error: "crm_not_configured", status: 503 };
  const eid = crmEmpresaId();
  let q: Query = db.collection("leads");
  if (eid) q = q.where("empresa_id", "==", eid);
  const snap = await q.get();

  type Acc = AdsReportRow;
  const by = new Map<string, Acc>();
  for (const doc of snap.docs) {
    const d = doc.data() || {};
    const anuncio = d.anuncio;
    if (!anuncio || typeof anuncio !== "object") continue;
    const source_id = String(anuncio.source_id || "").trim();
    if (!source_id) continue;
    const rec = recebidoMs(anuncio);
    // If recebido_em is missing, fall back to created_at so older docs still count after since.
    const when = rec ?? (d.created_at instanceof Timestamp ? d.created_at.toMillis() : recebidoMs({ recebido_em: d.created_at }));
    if (when != null && when < start) continue;
    let row = by.get(source_id);
    if (!row) {
      row = {
        source_id,
        headline: anuncio.headline ? String(anuncio.headline) : null,
        source_url: anuncio.source_url ? String(anuncio.source_url) : null,
        leads: 0,
        quentes: 0,
        avancados: 0,
        ganhos: 0,
      };
      by.set(source_id, row);
    }
    row.leads += 1;
    const nota = typeof d.nota === "number" ? d.nota : Number(d.nota);
    if (Number.isFinite(nota) && nota >= 7) row.quentes += 1;
    const etapa = String(d.etapa || "");
    if (AVANCADAS.has(etapa)) row.avancados += 1;
    if (etapa === "ganho") row.ganhos += 1;
    if (!row.headline && anuncio.headline) row.headline = String(anuncio.headline);
    if (!row.source_url && anuncio.source_url) row.source_url = String(anuncio.source_url);
  }

  const ads = [...by.values()].sort((a, b) => b.leads - a.leads || a.source_id.localeCompare(b.source_id));
  const totals = ads.reduce(
    (acc, r) => ({
      leads: acc.leads + r.leads,
      quentes: acc.quentes + r.quentes,
      avancados: acc.avancados + r.avancados,
      ganhos: acc.ganhos + r.ganhos,
    }),
    { leads: 0, quentes: 0, avancados: 0, ganhos: 0 },
  );
  return { since, empresa_id: eid, ads, totals };
}
