/**
 * Read-only Oráculo editais catalog (Firestore collection `editais` in culturalapp-fb9b0).
 * Does not touch usuarios or projetos. Public list/get is already allowed by security rules.
 */

import { isPrefilledCtwaMessage } from "./referral.js";
import { EDITAL_STRONGER_TEXT, formatNoEditalDelivery, NO_EDITAL_DELIVERY_MARK_RE, NO_EDITAL_TOLD_TEXT } from "./noEdital.js";
import type { ChatMessage } from "./store.js";

export const CATALOG_PROJECT_ID =
  (process.env.ORACULO_CATALOG_PROJECT_ID || "culturalapp-fb9b0").trim() || "culturalapp-fb9b0";

const CATALOG_TTL_MS = 45 * 60 * 1000;
const PLACEHOLDER_YEAR_MIN = 2090;
const FIRESTORE_PAGE_SIZE = 100;
const FIELD_MASK = [
  "nome",
  "proponente",
  "orgao",
  "categorias",
  "escopo",
  "data_encerramento",
  "dataEncerramento",
  "deadline",
  "valor_maximo_premiacao",
  "destaque",
  "uf",
  "uf_estado",
  "abrangencia",
  "abrangencia_territorial",
  "esfera",
  "landing_slug",
  "landing_ativa",
] as const;

export type CatalogEdital = {
  id: string;
  nome: string;
  categorias: string[];
  escopo: string;
  orgao: string;
  uf: string | null;
  /** All UFs from `uf` and `uf_estado` (may be a list, e.g. "MG, RJ, SP"). */
  ufs: string[];
  abrangencia: string | null;
  valor: string | null;
  destaque: boolean;
  deadline: Date | null;
  continuo: boolean;
  open: boolean;
  landingSlug: string | null;
  landingAtiva: boolean;
};

export type CatalogProfile = {
  area: string;
  uf: string;
};

type Cache = { at: number; items: CatalogEdital[] };
let cache: Cache | null = null;

const VALOR_VAZIO = /^n[aã]o\s*(especificado|informado|h[aá]\s+limite)?$/i;

/** Year-round incentive laws already handled by the prompt's Rouanet fallback (or not cultural calls). */
const FALLBACK_NAME_RE =
  /\b(lei\s+rouanet|pronac|lei\s+de\s+incentivo\s+ao\s+esporte|fumcad)\b/i;

const AREA_SYNONYMS: Record<string, string[]> = {
  musica: ["musica", "musical", "hip hop", "hip-hop", "rap", "funk", "cultura urbana"],
  audiovisual: [
    "audiovisual",
    "cinema",
    "filme",
    "filmes",
    "video",
    "longa-metragem",
    "curta-metragem",
    "curta e media",
    "documentario",
    "animacao",
    "telefilme",
    "serie - ficcao",
    "jogos eletronicos",
  ],
  teatro: ["teatro", "artes cenicas"],
  "artes visuais": ["artes visuais", "fotografia", "fotografica", "fotojornalismo", "conservacao fotografica"],
  patrimonio: ["patrimonio", "patrimonio cultural", "patrimonio historico"],
  literatura: ["literatura", "humanidades"],
  danca: ["danca"],
  circo: ["circo"],
  "artes cenicas": ["artes cenicas", "teatro", "danca", "circo"],
  artesanato: ["artesanato", "artes manuais", "cultura popular", "culturas populares"],
};

const AREA_FROM_TEXT: { canonical: string; patterns: RegExp }[] = [
  { canonical: "audiovisual", patterns: /\b(audiovisual|cinema|filme|v[ií]deo)\b/i },
  { canonical: "artes visuais", patterns: /\bartes\s+visuais\b/i },
  { canonical: "artesanato", patterns: /\b(artesanato|artes\s+manuais|culturas?\s+populares?)\b/i },
  { canonical: "patrimonio", patterns: /\bpatrim[oô]nio\b/i },
  { canonical: "literatura", patterns: /\b(literatura|liter[aá]ri[oa])\b/i },
  { canonical: "danca", patterns: /\bdan[cç]a\b/i },
  { canonical: "circo", patterns: /\bcirco\b/i },
  { canonical: "teatro", patterns: /\b(teatro|artes\s+c[eê]nicas)\b/i },
  { canonical: "musica", patterns: /\b(hip[\s-]?hop|rap|funk)\b/i },
  { canonical: "musica", patterns: /\bm[uú]sica(l)?\b/i },
];

const UF_NAMES: Record<string, string> = {
  AC: "acre",
  AL: "alagoas",
  AP: "amapa",
  AM: "amazonas",
  BA: "bahia",
  CE: "ceara",
  DF: "distrito federal",
  ES: "espirito santo",
  GO: "goias",
  MA: "maranhao",
  MT: "mato grosso",
  MS: "mato grosso do sul",
  MG: "minas gerais",
  PA: "para",
  PB: "paraiba",
  PR: "parana",
  PE: "pernambuco",
  PI: "piaui",
  RJ: "rio de janeiro",
  RN: "rio grande do norte",
  RS: "rio grande do sul",
  RO: "rondonia",
  RR: "roraima",
  SC: "santa catarina",
  SP: "sao paulo",
  SE: "sergipe",
  TO: "tocantins",
};

export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseDeadline(value: unknown): Date | null {
  if (!value) return null;
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "object" && value !== null) {
    const rec = value as { timestampValue?: string; seconds?: number };
    if (rec.timestampValue) {
      const d = new Date(rec.timestampValue);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof rec.seconds === "number") return new Date(rec.seconds * 1000);
  }
  return null;
}

export function isPlaceholderDeadline(d: Date): boolean {
  return d.getFullYear() >= PLACEHOLDER_YEAR_MIN;
}

/** Same rule as the Oráculo app (`isEditalVisivelComoAberto`). */
export function isEditalOpen(deadline: Date | null, now = new Date()): boolean {
  if (!deadline) return true;
  if (isPlaceholderDeadline(deadline)) return true;
  return deadline > now;
}

export function formatPrazo(deadline: Date | null, continuo: boolean): string | null {
  if (continuo) return "fluxo contínuo";
  if (!deadline) return null;
  const label = deadline.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  });
  return `inscrições até ${label}`;
}

export function formatValor(raw: unknown): string | null {
  if (raw == null) return null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw <= 0) return null;
    return raw.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  }
  const s = String(raw).trim();
  if (!s || VALOR_VAZIO.test(s) || /^n[aã]o especificado$/i.test(s)) return null;
  return s;
}

function firestoreValue(v: any): unknown {
  if (v == null) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("arrayValue" in v) {
    return (v.arrayValue?.values || []).map((x: any) => firestoreValue(x)).filter((x: unknown) => x != null);
  }
  if ("mapValue" in v) return v.mapValue?.fields ?? {};
  return null;
}

function fieldsOf(doc: { name?: string; fields?: Record<string, unknown> }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) out[k] = firestoreValue(v);
  return out;
}

function hasParaState(original: string, folded: string): boolean {
  if (/\bpará\b/i.test(original)) return true;
  if (/\b(estado do para|do para|no para|paraense|belem do para)\b/.test(folded)) return true;
  // Standalone sigla "PA", not the letters inside the preposition "para".
  return /(?:^|[^a-z])pa(?:[^a-z]|$)/.test(folded);
}

/** State name or sigla. Does not treat the Portuguese preposition "para" as Pará. */
function inferUfFromStateNames(original: string, folded: string): string | null {
  const entries = Object.entries(UF_NAMES).sort((a, b) => b[1].length - a[1].length);
  for (const [uf, name] of entries) {
    if (uf === "PA") {
      if (hasParaState(original, folded)) return "PA";
      continue;
    }
    const nameRe = new RegExp(`(?:^|[^a-z])${name}(?:[^a-z]|$)`);
    const siglaRe = new RegExp(`(?:^|[^a-z])${uf.toLowerCase()}(?:[^a-z]|$)`);
    if (nameRe.test(folded) || siglaRe.test(folded)) return uf;
  }
  return null;
}

function inferUfFromText(text: string): string | null {
  return inferUfFromStateNames(text, fold(text));
}

export function parseUfs(raw: unknown): string[] {
  const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(/[,;/|]+/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const token = String(part || "").trim().toUpperCase();
    const uf = /^[A-Z]{2}$/.test(token) ? token : null;
    if (uf && !seen.has(uf)) {
      seen.add(uf);
      out.push(uf);
    }
  }
  return out;
}

export function parseEdital(id: string, fields: Record<string, unknown>): CatalogEdital {
  const deadline =
    parseDeadline(fields.data_encerramento) ||
    parseDeadline(fields.dataEncerramento) ||
    parseDeadline(fields.deadline);
  const continuo = Boolean(deadline && isPlaceholderDeadline(deadline));
  const categorias = Array.isArray(fields.categorias)
    ? fields.categorias.map((c) => String(c).trim()).filter(Boolean)
    : typeof fields.categorias === "string"
      ? fields.categorias.split(",").map((c) => c.trim()).filter(Boolean)
      : [];
  const ufs = parseUfs(fields.uf).concat(parseUfs(fields.uf_estado)).filter((uf, i, all) => all.indexOf(uf) === i);
  let uf = ufs[0] || null;
  const abrangenciaRaw = fields.abrangencia ?? fields.abrangencia_territorial ?? fields.esfera;
  const abrangencia = abrangenciaRaw != null && String(abrangenciaRaw).trim() ? fold(String(abrangenciaRaw)) : null;
  if (!uf) {
    const inferred = inferUfFromText(`${fields.nome || ""} ${fields.orgao || ""} ${fields.proponente || ""} ${fields.uf_estado || ""}`);
    if (inferred) uf = inferred;
  }
  if (uf && !ufs.includes(uf)) ufs.push(uf);
  const nome = String(fields.nome || fields.titulo || "").trim() || "Edital cultural";
  return {
    id,
    nome,
    categorias,
    escopo: String(fields.escopo || "").trim(),
    orgao: String(fields.orgao || fields.proponente || "").trim(),
    uf,
    ufs,
    abrangencia: abrangencia || null,
    valor: formatValor(fields.valor_maximo_premiacao),
    destaque: fields.destaque === true,
    deadline,
    continuo,
    open: isEditalOpen(deadline),
    landingSlug: parseLandingSlug(fields.landing_slug),
    landingAtiva: fields.landing_ativa === true,
  };
}


const LANDING_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

export function parseLandingSlug(raw: unknown): string | null {
  const s = String(raw || "").trim().replace(/^\/+/, "");
  if (!s || s.includes("/") || s.toLowerCase() === "comece") return null;
  return LANDING_SLUG_RE.test(s) ? s.toLowerCase() : null;
}

/** Public path on oraculocultural.com.br. Landing slug when active; otherwise /edital/{id}. */
export function editalPublicPath(e: Pick<CatalogEdital, "id" | "landingSlug" | "landingAtiva">): string {
  if (e.landingAtiva && e.landingSlug) return `/${e.landingSlug}`;
  return `/edital/${e.id}`;
}

export function editalHref(e: Pick<CatalogEdital, "id" | "landingSlug" | "landingAtiva">): string {
  return `oraculocultural.com.br${editalPublicPath(e)}`;
}

export function isFallbackIncentive(edital: CatalogEdital): boolean {
  return FALLBACK_NAME_RE.test(fold(edital.nome));
}

export function isNacional(edital: CatalogEdital): boolean {
  const a = edital.abrangencia || "";
  return a === "nacional" || a === "federal";
}

const FEDERAL_ISSUER_RE =
  /\b(funarte|minc|ministerio da cultura|ministerio da educacao|petrobras|governo federal|governo da uniao|iphan|ibram|ancine|banco nacional de desenvolvimento|bndes|embratur)\b/;

const LOCAL_ISSUER_RE =
  /\b(riofilme|spcine|funcarte|fundarpe|prefeitura|camara municipal|secretaria municipal|secretaria estadual|secretaria de estado|secretaria de cultura|secult|governo do estado|governo estadual|assembleia legislativa|fundacao municipal|fundacao estadual|fundo estadual|fundo municipal|mapa cultural|distribuidora de filmes)\b/;

const KNOWN_ISSUER_UF: { re: RegExp; uf: string }[] = [
  { re: /\briofilme\b/, uf: "RJ" },
  { re: /\bspcine\b/, uf: "SP" },
  { re: /\bfuncarte\b/, uf: "RN" },
  { re: /\bfundarpe\b|\bsecult-?pe\b/, uf: "PE" },
  { re: /\bsecult\s+ceara\b|\bmis\s+ce\b/, uf: "CE" },
];

function issuerBlob(edital: CatalogEdital): string {
  return fold(`${edital.nome} ${edital.orgao}`);
}

export function isFederalIssuer(edital: CatalogEdital): boolean {
  return FEDERAL_ISSUER_RE.test(issuerBlob(edital));
}

export function isLocalIssuer(edital: CatalogEdital): boolean {
  return LOCAL_ISSUER_RE.test(issuerBlob(edital));
}

/** UF from the document, a known local issuer (e.g. RioFilme → RJ), or the name/orgão text. */
export function issuerUf(edital: CatalogEdital): string | null {
  if (edital.uf) return edital.uf;
  if (edital.ufs?.length === 1) return edital.ufs[0];
  const blob = issuerBlob(edital);
  for (const row of KNOWN_ISSUER_UF) {
    if (row.re.test(blob)) return row.uf;
  }
  return inferUfFromText(`${edital.nome} ${edital.orgao}`);
}

export function matchesGeo(edital: CatalogEdital, uf: string): boolean {
  const target = uf.trim().toUpperCase();
  const origin = issuerUf(edital);
  const local = isLocalIssuer(edital);
  const federal = isFederalIssuer(edital);
  const ufs = edital.ufs?.length ? edital.ufs : edital.uf ? [edital.uf] : [];

  if (ufs.includes(target)) return true;
  if (edital.uf === target) return true;
  if (local && origin === target) return true;

  if (isNacional(edital)) {
    // A municipal/state issuer tagged nacional is only valid for its own UF.
    // If both local and federal signals appear (e.g. RioFilme/FSA), the local issuer wins.
    if (local) return origin === target || ufs.includes(target);
    if (federal) return true;
    if (origin && origin !== target && !ufs.includes(target)) return false;
    return true;
  }
  return false;
}

function areaNeedles(area: string): string[] {
  const f = fold(area);
  const extra = AREA_SYNONYMS[f] || [];
  const all = new Set<string>([f, ...extra]);
  return [...all].filter((s) => s.length >= 4 || s === "circo");
}

const TITLE_AREA_HINTS: { area: string; re: RegExp }[] = [
  { area: "audiovisual", re: /\b(audiovisual|cinema|filme|filmes|riofilme|telefilme|documentario|animacao)\b/ },
  { area: "artes visuais", re: /\b(fotografia|fotografica|fotojornalismo|artes visuais|conservacao fotografica)\b/ },
  { area: "musica", re: /\b(musica|musical|hip[\s-]?hop|rap)\b/ },
  { area: "teatro", re: /\b(teatro)\b/ },
  { area: "danca", re: /\b(danca)\b/ },
  { area: "circo", re: /\b(circo)\b/ },
  { area: "literatura", re: /\b(literatura|literario)\b/ },
  { area: "patrimonio", re: /\b(patrimonio cultural|patrimonio historico|iphan)\b/ },
  { area: "artesanato", re: /\b(artesanato|artes manuais|cultura popular|culturas populares)\b/ },
];

const AREA_COMPAT: Record<string, string[]> = {
  teatro: ["teatro", "artes cenicas"],
  "artes cenicas": ["teatro", "artes cenicas", "danca", "circo"],
  danca: ["danca", "artes cenicas"],
  circo: ["circo", "artes cenicas"],
  patrimonio: ["patrimonio"],
  "artes visuais": ["artes visuais"],
  audiovisual: ["audiovisual"],
  musica: ["musica"],
  literatura: ["literatura"],
  artesanato: ["artesanato"],
};

function containsNeedle(haystack: string, needle: string): boolean {
  if (needle.includes(" ")) return haystack.includes(needle);
  const re = new RegExp(`(?:^|[^a-z0-9])${needle}(?:[^a-z0-9]|$)`);
  return re.test(haystack);
}

function dominantTitleAreas(edital: CatalogEdital): string[] {
  const nome = fold(edital.nome);
  return TITLE_AREA_HINTS.filter((h) => h.re.test(nome)).map((h) => h.area);
}

function areasCompatible(requested: string, titleArea: string): boolean {
  const req = fold(requested);
  const compat = AREA_COMPAT[req] || [req];
  return compat.includes(titleArea);
}

export function areaMatchScore(edital: CatalogEdital, area: string): number {
  const needles = areaNeedles(area);
  if (needles.length === 0) return 0;
  const titleAreas = dominantTitleAreas(edital);
  if (titleAreas.length > 0 && !titleAreas.some((a) => areasCompatible(area, a))) {
    // Title is clearly another language (e.g. fotografia vs patrimônio).
    return 0;
  }
  const cats = fold(edital.categorias.join(" | "));
  const nome = fold(edital.nome);
  if (needles.some((n) => containsNeedle(cats, n))) return 50;
  if (needles.some((n) => containsNeedle(nome, n))) return 20;
  return 0;
}

export function matchesProfile(edital: CatalogEdital, profile: CatalogProfile, now = new Date()): boolean {
  if (!edital.id || !edital.open || !isEditalOpen(edital.deadline, now)) return false;
  if (isFallbackIncentive(edital)) return false;
  if (!matchesGeo(edital, profile.uf)) return false;
  // Prefer no suggestion over a loose/forced match.
  return areaMatchScore(edital, profile.area) >= 20;
}

export function rankEditais(items: CatalogEdital[], profile: CatalogProfile): CatalogEdital[] {
  const scored = items.map((e) => {
    const area = areaMatchScore(e, profile.area);
    const target = profile.uf.toUpperCase();
    const local = e.uf === target || (e.ufs || []).includes(target) ? 15 : 0;
    const dest = e.destaque ? 100 : 0;
    return { e, score: dest + area + local, area, deadline: e.continuo || !e.deadline ? Number.POSITIVE_INFINITY : e.deadline.getTime() };
  });
  scored.sort((a, b) => b.score - a.score || a.deadline - b.deadline);
  return scored.map((s) => s.e);
}

export const MAX_EDITAIS_SUGGESTIONS = 3;

export function pickMatches(items: CatalogEdital[], profile: CatalogProfile, now = new Date()): CatalogEdital[] {
  const matched = items.filter((e) => matchesProfile(e, profile, now));
  return rankEditais(matched, profile).slice(0, MAX_EDITAIS_SUGGESTIONS);
}

function abrangenciaLabel(e: CatalogEdital): string | null {
  if (isNacional(e)) return "abrangência nacional";
  if (e.uf && e.abrangencia === "estadual") return `abrangência estadual (${e.uf})`;
  if (e.uf && e.abrangencia === "municipal") return `abrangência municipal (${e.uf})`;
  if (e.uf) return e.uf;
  return null;
}

const CATALOG_LINK_INSTRUCTION =
  "Use o link do Oráculo para a pessoa ver os detalhes e analisar o projeto; nunca diga que a inscrição ou envio da proposta é feito pelo Oráculo.";

export function formatCatalogBlock(matches: CatalogEdital[], ready: boolean): string | null {
  if (!ready) return null;
  const header = "[EDITAIS DO CATÁLOGO]";
  const instruction = `Instrução: ${CATALOG_LINK_INSTRUCTION}`;
  if (matches.length === 0) {
    return `${header}\nNenhum edital do catálogo encaixa: não indique edital, não cite o catálogo e não diga que não tem edital. Use a entrega sem edital: valorize o potencial do projeto e convide para as 6 avaliações grátis, sem cartão, em oraculocultural.com.br/comece.\n${instruction}\nInstrução: Nunca diga que não tem edital aberto. Nunca copie este bloco nem qualquer marcador entre colchetes para a pessoa.`;
  }
  const lines = matches.map((e, i) => {
    const bits = [formatPrazo(e.deadline, e.continuo), e.valor ? `valor ${e.valor}` : null, abrangenciaLabel(e)].filter(
      Boolean,
    );
    const info = bits.length ? ` — ${bits.join("; ")}` : "";
    return `${i + 1}. ${e.nome}${info}. Link: ${editalHref(e)}`;
  });
  return `${header}\n${lines.join("\n")}\n${instruction}`;
}

function listUrl(pageToken?: string): string {
  const u = new URL(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(CATALOG_PROJECT_ID)}/databases/(default)/documents/editais`,
  );
  u.searchParams.set("pageSize", String(FIRESTORE_PAGE_SIZE));
  for (const field of FIELD_MASK) u.searchParams.append("mask.fieldPaths", field);
  const key = (process.env.ORACULO_CATALOG_API_KEY || "").trim();
  if (key) u.searchParams.set("key", key);
  if (pageToken) u.searchParams.set("pageToken", pageToken);
  return u.toString();
}

export async function fetchCatalog(force = false, now = Date.now()): Promise<CatalogEdital[]> {
  if (!force && cache && now - cache.at < CATALOG_TTL_MS) return cache.items;
  const items: CatalogEdital[] = [];
  let pageToken: string | undefined;
  do {
    const res = await fetch(listUrl(pageToken));
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`catalog fetch failed: ${res.status} ${body.slice(0, 200)}`);
    }
    const data = (await res.json()) as { documents?: { name: string; fields?: Record<string, unknown> }[]; nextPageToken?: string };
    for (const doc of data.documents || []) {
      const id = doc.name.split("/").pop();
      if (!id) continue;
      items.push(parseEdital(id, fieldsOf(doc)));
    }
    pageToken = data.nextPageToken;
  } while (pageToken);
  cache = { at: now, items };
  return items;
}


/** Capitals and common cities → UF. Longer names are matched first. */
const CITY_TO_UF: Record<string, string> = {
  // Capitals
  "rio branco": "AC",
  maceio: "AL",
  macapa: "AP",
  manaus: "AM",
  salvador: "BA",
  fortaleza: "CE",
  brasilia: "DF",
  vitoria: "ES",
  goiania: "GO",
  "sao luis": "MA",
  cuiaba: "MT",
  "campo grande": "MS",
  "belo horizonte": "MG",
  belem: "PA",
  "joao pessoa": "PB",
  curitiba: "PR",
  recife: "PE",
  teresina: "PI",
  natal: "RN",
  "porto alegre": "RS",
  "porto velho": "RO",
  "boa vista": "RR",
  florianopolis: "SC",
  aracaju: "SE",
  palmas: "TO",
  // RJ
  itaguai: "RJ",
  itaguahy: "RJ",
  niteroi: "RJ",
  "duque de caxias": "RJ",
  "sao goncalo": "RJ",
  "nova iguacu": "RJ",
  "campos dos goytacazes": "RJ",
  petropolis: "RJ",
  "volta redonda": "RJ",
  macae: "RJ",
  "cabo frio": "RJ",
  "angra dos reis": "RJ",
  marica: "RJ",
  mage: "RJ",
  nilopolis: "RJ",
  "belford roxo": "RJ",
  queimados: "RJ",
  itaborai: "RJ",
  "nova friburgo": "RJ",
  "barra mansa": "RJ",
  resende: "RJ",
  // SP
  campinas: "SP",
  guarulhos: "SP",
  santos: "SP",
  osasco: "SP",
  "sao bernardo do campo": "SP",
  "santo andre": "SP",
  "ribeirao preto": "SP",
  sorocaba: "SP",
  "sao jose dos campos": "SP",
  jundiai: "SP",
  piracicaba: "SP",
  // RN metro + other common
  parnamirim: "RN",
  mossoro: "RN",
  olinda: "PE",
  "jaboatao dos guararapes": "PE",
  caruaru: "PE",
  "feira de santana": "BA",
  camacari: "BA",
  uberlandia: "MG",
  "juiz de fora": "MG",
  contagem: "MG",
  londrina: "PR",
  maringa: "PR",
  joinville: "SC",
  blumenau: "SC",
  "caxias do sul": "RS",
  pelotas: "RS",
  "vila velha": "ES",
  "campina grande": "PB",
  ananindeua: "PA",
  "aparecida de goiania": "GO",
};

function inferUfFromCity(folded: string): string | null {
  const cities = Object.keys(CITY_TO_UF).sort((a, b) => b.length - a.length);
  for (const city of cities) {
    const re = new RegExp(`(?:^|[^a-z])${city}(?:[^a-z]|$)`);
    if (re.test(folded)) return CITY_TO_UF[city];
  }
  return null;
}

function inferUfFromSpokenText(text: string): string | null {
  const folded = fold(text);
  return inferUfFromStateNames(text, folded) || inferUfFromCity(folded);
}

const MEDIA_PLACEHOLDER_FOR_EXTRACTION_RE = /^\[(imagem|documento|audio|v[ií]deo|arquivo|figurinha)\]$/i;

function userMessagesForExtraction(messages: ChatMessage[]): ChatMessage[] {
  // Marcadores de mídia ([video], [audio]...) não são texto da pessoa e não podem virar área.
  return messages.filter(
    (m) => m.role === "user" && !isPrefilledCtwaMessage(m.content) && !MEDIA_PLACEHOLDER_FOR_EXTRACTION_RE.test(m.content.trim()),
  );
}

function inferConfirmedUfFromAssistant(messages: ChatMessage[]): string | null {
  let found: string | null = null;
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    const uf = inferUfFromSpokenText(m.content);
    if (uf) found = uf;
  }
  return found;
}

export type Qualification = {
  area?: string;
  uf?: string;
  phase?: "ideia" | "escrito";
  valor?: boolean;
};

const ESCRITO_RE =
  /\b(ja esta escrito|ja escrito|projeto (ja )?escrito|esta escrito|ja (esta|ta) no papel|colocando no papel|no papel|finalizado)\b/;
const IDEIA_RE = /\b((uma |so uma |ainda (e|eh) (uma )?)ideia|ainda e ideia|\bideia\b)\b/;
const VALOR_RE =
  /(?:r\$\s*)?(?:\d{1,3}(?:\.\d{3})+(?:,\d{2})?|\d{3,6}(?:,\d{2})?|\d{1,3}\s*mil)\b/i;

function extractPhase(foldedUser: string): "ideia" | "escrito" | undefined {
  const escrito = ESCRITO_RE.test(foldedUser);
  const ideia = IDEIA_RE.test(foldedUser);
  if (escrito) return "escrito";
  if (ideia) return "ideia";
  return undefined;
}

function extractValorGiven(userText: string): boolean {
  const cleaned = userText.replace(/[^\n]*cr[eé]ditos?[^\n]*/gi, "");
  return VALOR_RE.test(cleaned) || /\b(nao sei o valor|sem previsao de valor)\b/.test(fold(cleaned));
}

export function extractQualification(messages: ChatMessage[]): Qualification {
  const profile = extractCatalogProfile(messages);
  const userText = userMessagesForExtraction(messages)
    .map((m) => m.content)
    .join("\n");
  return {
    area: profile.area,
    uf: profile.uf,
    phase: extractPhase(fold(userText)),
    valor: extractValorGiven(userText) || undefined,
  };
}

/** Mandatory path is only area and state. Phase and value are optional after delivery. */
export function nextQualificationSlot(q: Qualification): "area" | "estado" | null {
  if (!q.area) return "area";
  if (!q.uf) return "estado";
  return null;
}

export function isEditaisQualificationReady(q: Qualification): boolean {
  return Boolean(q.area && q.uf);
}

export function formatQualificationHint(q: Qualification): string {
  const cell = (v: string | boolean | undefined) => {
    if (v === true) return "preenchido";
    if (v === false || v == null || v === "") return "pendente";
    return String(v);
  };
  const next = nextQualificationSlot(q);
  const nextLine =
    next === "area"
      ? "Próxima pergunta obrigatória (só esta, nada além): a área do projeto. Não pergunte estado, fase ou valor."
      : next === "estado"
        ? "Próxima pergunta obrigatória (só esta, nada além): o estado do projeto. Não pergunte fase nem valor. Não pule o estado."
        : "Qualificação completa (área e estado). Faça logo a entrega de 2 ou 3 editais abertos do catálogo, ou a entrega sem edital (valorize o potencial do projeto e convide para as 6 avaliações grátis, sem cartão) se o bloco disser que nenhum encaixa. Não pergunte se o projeto está escrito nem o valor a captar agora. Depois da entrega, se fizer sentido, você pode perguntar isso opcionalmente. Inclua o convite para avaliar o projeto em oraculocultural.com.br/comece.";
  return [
    "[QUALIFICAÇÃO]",
    `Área: ${cell(q.area)}`,
    `Estado: ${cell(q.uf)}`,
    nextLine,
    "Instrução: O caminho obrigatório tem só duas perguntas, nesta ordem: área, estado. Não pergunte de novo um item já preenchido. Não pule o estado. Não pergunte fase (escrito ou ideia) nem valor a captar antes de entregar os editais.",
  ].join("\n");
}

function logCatalogDecision(
  profile: Partial<CatalogProfile>,
  fetch: "ok" | "fail" | "skipped",
  matchIds: string[],
  error?: string,
) {
  const payload: Record<string, unknown> = {
    event: "catalog",
    area: profile.area ?? null,
    uf: profile.uf ?? null,
    fetch,
    matchIds,
  };
  if (error) payload.error = error.slice(0, 120);
  console.info(JSON.stringify(payload));
}

export function extractCatalogProfile(messages: ChatMessage[]): Partial<CatalogProfile> {
  const userMsgs = userMessagesForExtraction(messages);
  const userText = userMsgs.map((m) => m.content).join("\n");
  const folded = fold(userText);
  let uf = inferUfFromStateNames(userText, folded) || inferUfFromCity(folded) || undefined;
  if (!uf) {
    const confirmed = inferConfirmedUfFromAssistant(messages);
    if (confirmed) uf = confirmed;
  }
  let area: string | undefined;
  for (const { canonical, patterns } of AREA_FROM_TEXT) {
    if (patterns.test(userText) || patterns.test(folded)) {
      area = canonical;
      break;
    }
  }
  return { area, uf };
}

export function alreadyDeliveredEditais(messages: ChatMessage[]): boolean {
  return messages.some(
    (m) =>
      m.role === "assistant" &&
      (/oraculocultural\.com\.br\/(?:edital\/|(?!comece(?:[/?#]|$))[a-z0-9]+(?:-[a-z0-9]+)*)/i.test(m.content || "") ||
        // A entrega sem edital (16/12) também conta como entrega feita.
        NO_EDITAL_DELIVERY_MARK_RE.test(m.content || "")),
  );
}

export function findRouanetEdital(items: CatalogEdital[]): CatalogEdital | null {
  return items.find((e) => isFallbackIncentive(e) && /\b(lei\s+rouanet|pronac)\b/.test(fold(e.nome))) ?? null;
}

const ROUANET_FALLBACK_TEXT =
  "Tem sim um caminho aberto pra você: a Lei Rouanet, que recebe projetos o ano todo. Você inscreve o projeto e, depois de aprovado, pode captar com empresas que patrocinam usando o imposto de renda. No Oráculo a IA te ajuda a estruturar a proposta, e você ainda recebe um aviso quando abrir um edital do seu perfil.";

const COMECE_CTA =
  "São 6 avaliações grátis, sem cartão: oraculocultural.com.br/comece";

/** User-facing delivery after area + UF. Links are bare Oráculo URLs; UTMs are applied later. */
export function formatEditaisDelivery(opts: {
  matches: CatalogEdital[];
  rouanet?: CatalogEdital | null;
  areaLabel?: string;
  uf?: string;
  /** A pessoa já contou algo do projeto: usa a variação "Pelo que você contou...". */
  toldAboutProject?: boolean;
}): string {
  const matches = opts.matches.slice(0, MAX_EDITAIS_SUGGESTIONS);
  const where = [opts.areaLabel, opts.uf ? opts.uf.toUpperCase() : ""].filter(Boolean).join(" em ");
  const intro = where
    ? `Separei editais abertos que combinam com ${where}:`
    : "Separei editais abertos que combinam com o seu projeto:";
  const lines: string[] = [];
  for (const e of matches) {
    const prazo = formatPrazo(e.deadline, e.continuo);
    const bits = [prazo, abrangenciaLabel(e)].filter(Boolean);
    const info = bits.length ? ` — ${bits.join("; ")}` : "";
    lines.push(`${e.nome}${info}: ${editalHref(e)}`);
  }
  if (matches.length === 0) {
    // 16/12/2026: catálogo sem correspondência não usa mais a Lei Rouanet como resposta padrão.
    return opts.toldAboutProject
      ? NO_EDITAL_TOLD_TEXT
      : formatNoEditalDelivery({ areaLabel: opts.areaLabel, uf: opts.uf });
  }
  const alreadyHasRouanet = matches.some((e) => isFallbackIncentive(e) && /\b(lei\s+rouanet|pronac)\b/.test(fold(e.nome)));
  if (matches.length < 2 && opts.rouanet && !alreadyHasRouanet) {
    lines.push(
      `Lei Rouanet, que recebe projetos o ano todo: ${editalHref(opts.rouanet)}`,
    );
  }
  if (lines.length === 0) {
    // 16/12/2026: catálogo sem correspondência não usa mais a Lei Rouanet como resposta padrão.
    return opts.toldAboutProject
      ? NO_EDITAL_TOLD_TEXT
      : formatNoEditalDelivery({ areaLabel: opts.areaLabel, uf: opts.uf });
  }
  return `${intro}\n\n${lines.join("\n\n")}\n\n${EDITAL_STRONGER_TEXT}`;
}

export async function buildCatalogBlock(
  profile: Partial<CatalogProfile>,
): Promise<{ block: string | null; matches: CatalogEdital[]; error?: string }> {
  if (!profile.area || !profile.uf) {
    logCatalogDecision(profile, "skipped", []);
    return { block: null, matches: [] };
  }
  try {
    const items = await fetchCatalog();
    const matches = pickMatches(items, { area: profile.area, uf: profile.uf });
    logCatalogDecision(profile, "ok", matches.map((m) => m.id));
    return { block: formatCatalogBlock(matches, true), matches };
  } catch (e) {
    console.error("catalog block failed", e);
    logCatalogDecision(profile, "fail", [], String(e));
    return { block: null, matches: [], error: String(e) };
  }
}

