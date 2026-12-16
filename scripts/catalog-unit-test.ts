// Catalog matcher tests (live read-only fetch of editais, no WhatsApp send, no usuarios/projetos).
import { sanitizeReply, shouldOfferSignupHelp } from "../lib/bot.js";
import { isShortAck, pickActiveCtaPath } from "../lib/cta.js";
import {
  buildCatalogBlock,
  extractCatalogProfile,
  extractQualification,
  fetchCatalog,
  formatQualificationHint,
  formatEditaisDelivery,
  isEditalOpen,
  isFallbackIncentive,
  matchesGeo,
  nextQualificationSlot,
  parseUfs,
  alreadyDeliveredEditais,
  editalHref,
  parseEdital,
} from "../lib/catalog.js";
import { PREFILLED_CTWA_TEXT } from "../lib/referral.js";
import { applyOraculoUtms, withOraculoUtms } from "../lib/utm.js";

const cases: { label: string; area: string; uf: string }[] = [
  { label: "música/RJ", area: "musica", uf: "RJ" },
  { label: "audiovisual/SP", area: "audiovisual", uf: "SP" },
  { label: "audiovisual/RJ", area: "audiovisual", uf: "RJ" },
  { label: "teatro/BA", area: "teatro", uf: "BA" },
  { label: "patrimônio/AM", area: "patrimonio", uf: "AM" },
  { label: "circo/AM (sem match esperado)", area: "circo", uf: "AM" },
];

const items = await fetchCatalog();
const open = items.filter((e) => isEditalOpen(e.deadline));
const openWithPage = open.filter((e) => Boolean(e.id));
console.log(
  JSON.stringify(
    {
      total: items.length,
      open: open.length,
      openWithOraculoPage: openWithPage.length,
      excludedFallbackOpen: open.filter(isFallbackIncentive).map((e) => e.nome),
    },
    null,
    2,
  ),
);

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failed++;
}

const extracted = extractCatalogProfile([
  { role: "user", content: "Oi! Trabalho com teatro na Bahia, o projeto já está escrito.", ts: Date.now() },
]);
check("extract teatro/BA", extracted.area === "teatro" && extracted.uf === "BA", JSON.stringify(extracted));

const extracted2 = extractCatalogProfile([
  { role: "user", content: "Música", ts: 1 },
  { role: "user", content: "Rio de Janeiro, ainda é ideia", ts: 2 },
]);
check("extract música/RJ", extracted2.area === "musica" && extracted2.uf === "RJ", JSON.stringify(extracted2));

for (const c of cases) {
  const { block, matches, error } = await buildCatalogBlock({ area: c.area, uf: c.uf });
  console.log(`\n===== bloco ${c.label} =====`);
  if (error) {
    console.log("ERROR", error);
    failed++;
    continue;
  }
  console.log(block);
  console.log(
    "matches:",
    matches.map((m) => `${m.id} | ${m.nome}`).join(" ; ") || "(none)",
  );
}

const sp = await buildCatalogBlock({ area: "audiovisual", uf: "SP" });
const rj = await buildCatalogBlock({ area: "audiovisual", uf: "RJ" });
const pat = await buildCatalogBlock({ area: "patrimonio", uf: "AM" });
const isRioFilme = (nome: string) => /riofilme/i.test(nome);
const isPhotoBolsa = (nome: string) => /solange|conserva[cç][aã]o fotogr/i.test(nome);
check("RioFilme excluded for audiovisual/SP", !sp.matches.some((m) => isRioFilme(m.nome)), sp.matches.map((m) => m.nome).join(" | "));
check("RioFilme included for audiovisual/RJ", rj.matches.some((m) => isRioFilme(m.nome)), rj.matches.map((m) => m.nome).join(" | "));
check(
  "Funarte photo conservation bolsa not forced for patrimônio/AM",
  !pat.matches.some((m) => isPhotoBolsa(m.nome)),
  pat.matches.map((m) => m.nome).join(" | "),
);
check(
  "catalog block includes inscription instruction",
  Boolean(sp.block && sp.block.includes("nunca diga que a inscrição") && sp.block.includes("analisar o projeto")),
);
check("strip trailing emoji", sanitizeReply("sem cartão: oraculocultural.com.br/comece 🎵") === "sem cartão: oraculocultural.com.br/comece");
check("keep one mid emoji and drop trailing", sanitizeReply("Oi 👋 tudo bem? 🎬") === "Oi 👋 tudo bem?");

const ctwaPara = extractCatalogProfile([{ role: "user", content: PREFILLED_CTWA_TEXT, ts: 1 }]);
check("CTWA prefill is ignored and 'para' is not Pará", !ctwaPara.uf && !ctwaPara.area, JSON.stringify(ctwaPara));

const musicaNatal = extractCatalogProfile([
  { role: "user", content: PREFILLED_CTWA_TEXT, ts: 1 },
  { role: "user", content: "Música canto Bossa Nova , Jazz Blues", ts: 2 },
  { role: "user", content: "Natal estou na 17 apresentacoes em espacos culturais, bares", ts: 3 },
  { role: "user", content: "5.000,00", ts: 4 },
]);
check("música/Natal extracts musica + RN (not PA)", musicaNatal.area === "musica" && musicaNatal.uf === "RN", JSON.stringify(musicaNatal));

const artesanatoItaguai = extractCatalogProfile([
  { role: "user", content: "Queria ajuda pra montar um projeto de artesanato", ts: 1 },
  { role: "assistant", content: "De qual estado é o seu projeto de artesanato, e ele já está escrito ou ainda é uma ideia?", ts: 2 },
  { role: "user", content: "Itaguai", ts: 3 },
]);
check("artesanato/Itaguaí extracts artesanato + RJ", artesanatoItaguai.area === "artesanato" && artesanatoItaguai.uf === "RJ", JSON.stringify(artesanatoItaguai));

const botConfirmed = extractCatalogProfile([
  { role: "user", content: "Queria ajuda pra montar um projeto de artesanato", ts: 1 },
  { role: "assistant", content: "Legal, do Rio de Janeiro! E me conta: esse projeto de artesanato já está escrito ou ainda é uma ideia?", ts: 2 },
  { role: "user", content: "Uma ideia", ts: 3 },
]);
check("uses UF the bot confirmed when user didn't contest", botConfirmed.area === "artesanato" && botConfirmed.uf === "RJ", JSON.stringify(botConfirmed));

const paraAccent = extractCatalogProfile([{ role: "user", content: "Música no Pará", ts: 1 }]);
check("accented Pará still maps to PA", paraAccent.uf === "PA" && paraAccent.area === "musica", JSON.stringify(paraAccent));

const djalma = await buildCatalogBlock({ area: "musica", uf: "RN" });
check(
  "música/RN matches Djalma Maranhão",
  djalma.matches.some((m) => m.id === "bx3D7XpZxJTDRtYfzJdj"),
  djalma.matches.map((m) => `${m.id} | ${m.nome}`).join(" ; "),
);
check("no-match block uses neutral no-edital delivery instruction", Boolean(sp.block && sp.block.includes("Use a entrega sem edital") && sp.block.includes("Nunca diga que não tem edital aberto")));

const c5q = extractQualification([
  { role: "user", content: PREFILLED_CTWA_TEXT, ts: 1 },
  { role: "assistant", content: "Qual é a área?", ts: 2 },
  { role: "user", content: "Musica", ts: 3 },
  { role: "assistant", content: "Legal, música! De qual estado é o seu projeto, e ele já está escrito ou ainda é uma ideia?", ts: 4 },
  { role: "user", content: "A principio uma ideia ,\nMais ja estamos colocando no papel", ts: 5 },
]);
check("C5-like: área música, fase preenchida, estado pendente, valor pendente", c5q.area === "musica" && !c5q.uf && Boolean(c5q.phase) && !c5q.valor, JSON.stringify(c5q));
check("qualification hint tells the model not to skip estado", formatQualificationHint(c5q).includes("Não pule o estado") && formatQualificationHint(c5q).includes("Estado: pendente"));

const once = withOraculoUtms("https://oraculocultural.com.br/comece", "anuncio_whatsapp");
const twice = withOraculoUtms(once, "anuncio_whatsapp");
check("UTM idempotent on /comece", once === twice && once.includes("utm_source=whatsapp") && once.includes("utm_medium=bot") && once.includes("utm_campaign=ctwa_nov26"), once);
const org = withOraculoUtms("oraculocultural.com.br/edital/abc", "outro");
check("UTM organico without scheme", org.includes("utm_campaign=organico") && !org.startsWith("https://") && org.startsWith("oraculocultural.com.br/edital/abc?"), org);
const applied = applyOraculoUtms("veja oraculocultural.com.br/comece e depois oraculocultural.com.br/edital/xyz.", "anuncio_whatsapp");
check("applyOraculoUtms rewrites every link and keeps trailing punct", applied.includes("utm_campaign=ctwa_nov26") && applied.includes("xyz?") && applied.endsWith("."), applied);

const thanksHist = [
  { role: "user" as const, content: "5.000,00", ts: 1 },
  { role: "assistant" as const, content: "São 30 créditos grátis, sem cartão: oraculocultural.com.br/comece", ts: 2 },
  { role: "user" as const, content: "Ok grato", ts: 3 },
];
check("thanks after /comece is a short ack with CTA path", shouldOfferSignupHelp(thanksHist) && isShortAck("Ok grato") && pickActiveCtaPath(thanksHist) === "ack");
check(
  "second thanks after a CTA is still an ack (never a goodbye path)",
  isShortAck("Ok grato") &&
    pickActiveCtaPath([
      ...thanksHist,
      { role: "assistant", content: "Pra avaliar o projeto, cadastra neste link. São 30 créditos grátis = 6 avaliações, sem cartão: oraculocultural.com.br/comece", ts: 4 },
      { role: "user", content: "Ok grato", ts: 5 },
    ]) === "ack",
);


check("hip hop extracts as musica", extractCatalogProfile([{ role: "user", content: "Hip hop", ts: 1 }]).area === "musica");
check("Sp extracts as SP", extractCatalogProfile([{ role: "user", content: "Sp", ts: 1 }]).uf === "SP");

const midQ = extractQualification([
  { role: "user", content: "Quero ver editais", ts: 1 },
  { role: "assistant", content: "Qual é a área?", ts: 2 },
  { role: "user", content: "Hip hop", ts: 3 },
  { role: "assistant", content: "De qual estado é o projeto?", ts: 4 },
  { role: "user", content: "Sp", ts: 5 },
  { role: "assistant", content: "O projeto já está escrito ou ainda é uma ideia?", ts: 6 },
  { role: "user", content: "escrito e ja contemplado por um edital PROAC Hip Hop em 2024", ts: 7 },
  { role: "assistant", content: "Legal! E quanto mais ou menos você precisa captar ou qual é a faixa de valor para o próximo passo?", ts: 8 },
]);
check("mid-flow hip hop/SP is ready after area+estado only", midQ.area === "musica" && midQ.uf === "SP" && nextQualificationSlot(midQ) === null, JSON.stringify(midQ));
check("complete hint does not require valor or fase", !formatQualificationHint(midQ).includes("Próxima pergunta obrigatória") && formatQualificationHint(midQ).includes("Qualificação completa"));

check("parseUfs splits uf_estado lists", parseUfs("MG, RJ, SP, ES, PR").join(",") === "MG,RJ,SP,ES,PR");
const energisaLike = {
  id: "test-energisa",
  nome: "Programa teste",
  categorias: ["música"],
  escopo: "",
  orgao: "",
  uf: null,
  ufs: parseUfs("MG, RJ, SP, ES, PR"),
  abrangencia: "estadual",
  valor: null,
  destaque: false,
  deadline: new Date("2027-01-15T00:00:00Z"),
  continuo: false,
  open: true,
  landingSlug: null,
  landingAtiva: false,
};
check("uf_estado list matches SP", matchesGeo(energisaLike, "SP") && !matchesGeo(energisaLike, "BA"));
const nacionalTerritorial = { ...energisaLike, id: "test-nac", ufs: [], uf: null, abrangencia: "nacional", orgao: "Funarte / Ministério da Cultura" };
check("abrangencia_territorial/nacional matches any UF", matchesGeo(nacionalTerritorial, "SP") && matchesGeo(nacionalTerritorial, "AM"));

const delivery = formatEditaisDelivery({
  matches: [{ ...energisaLike, id: "abc123", deadline: new Date("2027-01-15T00:00:00Z") }],
  rouanet: { ...energisaLike, id: "rouanet1", nome: "Lei Rouanet (PRONAC)", abrangencia: "nacional", ufs: [], continuo: true, deadline: null },
  areaLabel: "hip hop",
  uf: "SP",
});
check("delivery lists the catalog match, without a Rouanet pad or /comece", delivery.includes("oraculocultural.com.br/edital/abc123") && !/lei rouanet/i.test(delivery) && !delivery.includes("oraculocultural.com.br/comece"));
check("delivery does not ask phase or value", !/escrito|ideia|captar|faixa de valor/i.test(delivery));
check("alreadyDelivered detects prior edital links", alreadyDeliveredEditais([{ role: "assistant", content: "veja oraculocultural.com.br/edital/abc", ts: 1 }]) && !alreadyDeliveredEditais([{ role: "assistant", content: "De qual estado é o projeto?", ts: 1 }]));

const funarte = parseEdital("8cfWX7eKKnwdpeu88ceJ", {
  nome: "XVIII Seleção Funarte Marc Ferrez de Fotografia",
  landing_slug: "xviii-selecao-funarte-marc-ferrez-de-fotografia",
  landing_ativa: true,
});
check("Funarte example uses landing slug", editalHref(funarte) === "oraculocultural.com.br/xviii-selecao-funarte-marc-ferrez-de-fotografia");
check("inactive or missing landing falls back to /edital/{id}", editalHref({ id: "abc123", landingSlug: null, landingAtiva: false }) === "oraculocultural.com.br/edital/abc123" && editalHref({ id: "abc123", landingSlug: "some-slug", landingAtiva: false }) === "oraculocultural.com.br/edital/abc123");
check("alreadyDelivered detects landing links, not /comece", alreadyDeliveredEditais([{ role: "assistant", content: "veja oraculocultural.com.br/xviii-selecao-funarte-marc-ferrez-de-fotografia", ts: 1 }]) && !alreadyDeliveredEditais([{ role: "assistant", content: "cadastre em oraculocultural.com.br/comece", ts: 1 }]));

const deliveryLand = formatEditaisDelivery({
  matches: [{ ...energisaLike, id: "8cfWX7eKKnwdpeu88ceJ", landingSlug: "xviii-selecao-funarte-marc-ferrez-de-fotografia", landingAtiva: true }],
  areaLabel: "fotografia",
  uf: "RJ",
});
check("delivery emits landing URL not /edital/id when landing is active", deliveryLand.includes("oraculocultural.com.br/xviii-selecao-funarte-marc-ferrez-de-fotografia") && !deliveryLand.includes("oraculocultural.com.br/edital/8cfWX7eKKnwdpeu88ceJ"));

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\ncatalog unit tests passed");
