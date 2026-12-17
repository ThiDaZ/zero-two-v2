import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from "@google/genai";
import type { TextProvider } from "./types";

/** Busy / rate-limited / slow: worth trying the fallback model. */
const RETRYABLE = /\b(429|500|503|504)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE|timed? ?out|abort|Empty response/i;

export interface GeminiOptions {
  apiKey: string;
  /** Tried first, e.g. gemma-4-26b-a4b-it. */
  model: string;
  /** Used when the main model is overloaded or too slow, e.g. gemini-3.1-flash-lite. Undefined = no fallback. */
  fallbackModel?: string;
  /** Per-request timeout for the main model (ms). The free-tier Gemma queue can take 20s+. */
  timeoutMs?: number;
}

/** Join only the answer parts; Gemma 4 / Gemini 3 can also return "thought" parts. */
function answerText(res: GenerateContentResponse): string {
  const parts = res.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("")
    .trim();
}

export function createGeminiProvider(opts: GeminiOptions): TextProvider {
  const client = new GoogleGenAI({ apiKey: opts.apiKey });
  const timeoutMs = opts.timeoutMs ?? 20_000;

  async function call(model: string, prompt: string, timeout: number): Promise<string> {
    const res = await client.models.generateContent({
      model,
      contents: prompt,
      config: {
        temperature: 0.9,
        topP: 0.95,
        // Thinking tokens count against this limit; keep headroom so the answer isn't cut off.
        maxOutputTokens: 1024,
        // Chat replies don't need reasoning; MINIMAL keeps latency and quota use down.
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        httpOptions: { timeout },
      },
    });
    const text = answerText(res);
    if (!text) throw new Error(`Empty response from ${model} (finish: ${res.candidates?.[0]?.finishReason ?? "unknown"})`);
    return text;
  }

  return {
    name: opts.fallbackModel ? `gemini:${opts.model} → ${opts.fallbackModel}` : `gemini:${opts.model}`,
    async generate(prompt) {
      try {
        return await call(opts.model, prompt, timeoutMs);
      } catch (err) {
        if (!opts.fallbackModel || !RETRYABLE.test(String(err))) throw err;
        console.warn(`[ai] ${opts.model} failed (${String(err).slice(0, 120)}), using ${opts.fallbackModel}`);
        return call(opts.fallbackModel, prompt, 30_000);
      }
    },
  };
}
