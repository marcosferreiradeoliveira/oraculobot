import { generateText } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";

/** Primary: current Flash-Lite. Fallback: Flash, if Lite is quota-exhausted. */
export const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
export const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash";

export function isQuotaError(err: unknown): boolean {
  const s = String(err);
  const status = (err as { statusCode?: number; status?: number })?.statusCode ?? (err as { status?: number })?.status;
  return (
    status === 429 ||
    /RESOURCE_EXHAUSTED|exceeded your current quota|quota exceeded|rate-limits?|generativelanguage\.googleapis\.com\/generate_content_free_tier/i.test(s)
  );
}

function modelIds(): string[] {
  return [MODEL, FALLBACK_MODEL].filter((m, i, a) => Boolean(m) && a.indexOf(m) === i);
}

function googleModel(id: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not configured");
  return createGoogleGenerativeAI({ apiKey })(id);
}

export async function generateWithFallback(opts: {
  system?: string;
  messages: { role: "user" | "assistant"; content: string }[];
  maxOutputTokens?: number;
  temperature?: number;
  maxRetries?: number;
  abortSignal?: AbortSignal;
  providerOptions?: Record<string, unknown>;
}): Promise<{ text: string; model: string }> {
  const ids = modelIds();
  let lastErr: unknown;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    try {
      const { text } = await generateText({
        ...opts,
        model: googleModel(id),
      } as Parameters<typeof generateText>[0]);
      return { text, model: id };
    } catch (e) {
      lastErr = e;
      if (i < ids.length - 1 && isQuotaError(e)) {
        console.error(`[llm] quota exhausted on ${id}, falling back to ${ids[i + 1]}`);
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}
