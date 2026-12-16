import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HANDOFF_MESSAGE =
  "Vou chamar alguém da equipe do Oráculo Cultural pra falar com você por aqui, a gente te responde em breve.";

/** Scheduling link for a conversation with the team. Empty string when not configured. */
export const SCHEDULING_LINK = (process.env.SCHEDULING_LINK || "").trim();

export const SIGNUP_URL = "https://oraculocultural.com.br/comece";

const PROMPT_FILE = "prompts/atendente-oraculo.md";

function loadPromptFile(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [join(process.cwd(), PROMPT_FILE), join(here, "..", PROMPT_FILE)];
  for (const p of candidates) {
    try {
      return readFileSync(p, "utf8");
    } catch {
      /* try next */
    }
  }
  throw new Error(`Prompt file not found: ${PROMPT_FILE}`);
}

/** Fills {{SCHEDULING_LINK}}. When empty, drops the "envie o link" clause so no placeholder is left. */
export function buildSystemPrompt(raw: string, schedulingLink: string): string {
  const link = schedulingLink.trim();
  if (!link) {
    return raw
      .replaceAll(" e envie o link: {{SCHEDULING_LINK}}", "")
      .replaceAll("{{SCHEDULING_LINK}}", "")
      .trim();
  }
  return raw.replaceAll("{{SCHEDULING_LINK}}", link).trim();
}

export const SYSTEM_PROMPT = buildSystemPrompt(loadPromptFile(), SCHEDULING_LINK);
