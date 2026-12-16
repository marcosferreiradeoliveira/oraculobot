/**
 * Human handoff copy and detectors. Live behaviour is gated by HANDOFF_ENABLED=1.
 * Number chosen by Marcos (labelled BuildAI on WhatsApp).
 */

export const HANDOFF_TEAM_E164 = "5521966225632";
export const HANDOFF_TEAM_LINK = `https://wa.me/${HANDOFF_TEAM_E164}`;

/** Exact proposed text for the lead. Used only when HANDOFF_ENABLED=1. */
export const HANDOFF_LEAD_MESSAGE =
  "Posso te passar para alguém da equipe do Oráculo Cultural. É só chamar neste WhatsApp: https://wa.me/5521966225632";

const EXPLICIT_HUMAN_RE =
  /\b(humano|atendente|pessoa de verdade|falar com (a )?equipe|falar com algu[eé]m|pessoa real|quero falar com (um |uma )?(humano|pessoa|atendente))\b/i;

/** Commercial / close intent — not a mere "o projeto já está escrito" in qualification. */
const HOT_LEAD_RE =
  /\b(consultoria|quero (uma )?consultoria|planos?( de assinatura)?|pre[cç]os?|quanto custa|valor da assinatura|quero assinar|quero contratar|como (fa[cç]o )?para (pagar|assinar|contratar)|forma de pagamento|pronto para (pagar|assinar|contratar)|fechar (o )?plano)\b/i;

export function isExplicitHumanRequest(text: string): boolean {
  return EXPLICIT_HUMAN_RE.test(text || "");
}

export function isHotLeadHandoff(text: string): boolean {
  return HOT_LEAD_RE.test(text || "");
}

export function shouldHandoffToHuman(text: string): boolean {
  return isExplicitHumanRequest(text) || isHotLeadHandoff(text);
}

export function handoffCrmNote(text: string): string {
  if (isExplicitHumanRequest(text)) {
    return "Handoff: pediu atendimento humano. Encaminhado para o WhatsApp da equipe (wa.me).";
  }
  if (isHotLeadHandoff(text)) {
    return "Handoff: lead com sinal de fechamento (planos, preço, consultoria ou pagamento). Encaminhado para o WhatsApp da equipe (wa.me).";
  }
  return "Handoff: conversa passada para a equipe. Encaminhado para o WhatsApp da equipe (wa.me).";
}

export function formatHandoffNotification(opts: {
  whenIso: string;
  reason: string;
  trigger: string;
  segmento?: string | null;
  demanda?: string | null;
  etapa?: string | null;
  nome?: string | null;
  whatsapp?: string | null;
}): { subject: string; body: string } {
  const when = new Date(opts.whenIso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const subject = "[Oráculo] Handoff no WhatsApp";
  const body = [
    "Handoff no WhatsApp do Oráculo Cultural.",
    "",
    `Nome: ${opts.nome || "sem nome"}`,
    `WhatsApp: ${opts.whatsapp || "—"}`,
    `Motivo: ${opts.reason}`,
    `Quando: ${when} (horário de Brasília)`,
    `Etapa no aicrm: ${opts.etapa || "qualificando"}`,
    `Linguagem: ${opts.segmento || "ainda não informada"}`,
    `Demanda: ${opts.demanda || "ainda não analisada"}`,
    `Última mensagem da pessoa: ${opts.trigger || "—"}`,
    "",
    "A pessoa foi encaminhada para https://wa.me/5521966225632 e os follow-ups automáticos foram pausados.",
  ].join("\n");
  return { subject, body };
}
