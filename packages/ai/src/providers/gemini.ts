import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from "@google/genai";
import type { AiCallRecord, OnAiCall, TextProvider } from "./types";

/** Busy / rate-limited / slow: worth trying the fallback model. */
const RETRYABLE = /\b(429|500|503|504)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE|timed? ?out|abort|Empty response/i;

export interface GeminiOptions {
  apiKey: string;
  /** Tried first, e.g. gemma-4-26b-a4b-it. */
  model: string;
  /** Tried in order when the previous model is overloaded or too slow. Empty = no fallback. */
  fallbackModels?: string[];
  /** Per-request timeout for the main model (ms). The free-tier Gemma queue can take 20s+. */
  timeoutMs?: number;
  /** Pause before one last retry of the fallbacks when every model was busy (ms). */
  retryDelayMs?: number;
  /** How long to skip a model after it was busy (ms). */
  cooldownMs?: number;
  /** Called after every request (usage logging). Errors thrown here are ignored. */
  onCall?: OnAiCall;
}

/** "503", "429", "timeout", "empty"… from an SDK error, for usage stats. */
export function errorCode(err: unknown): string {
  const s = String(err);
  const http = s.match(/\b(400|401|403|404|429|500|503|504)\b/)?.[1];
  if (http) return http;
  if (/abort|timed? ?out|DEADLINE/i.test(s)) return "timeout";
  if (/Empty response/i.test(s)) return "empty";
  return "error";
}

/** Token counts from a response; thinking tokens are billed as output. */
export function usageOf(res: GenerateContentResponse): { inputTokens: number; outputTokens: number } {
  const u = res.usageMetadata;
  return {
    inputTokens: u?.promptTokenCount ?? 0,
    outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
  };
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

  const report = (rec: AiCallRecord) => {
    try {
      opts.onCall?.(rec);
    } catch {
      /* logging must never break a reply */
    }
  };

  /** One request, reported to onCall either way. */
  async function call(model: string, prompt: string, timeout: number): Promise<string> {
    const started = Date.now();
    const fallback = model !== opts.model;
    let usage = { inputTokens: 0, outputTokens: 0 };
    try {
      const text = await request(model, prompt, timeout, (u) => (usage = u));
      report({ model, ok: true, fallback, ...usage, latencyMs: Date.now() - started, error: null });
      return text;
    } catch (err) {
      report({ model, ok: false, fallback, ...usage, latencyMs: Date.now() - started, error: errorCode(err) });
      throw err;
    }
  }

  async function request(
    model: string,
    prompt: string,
    timeout: number,
    onUsage: (u: { inputTokens: number; outputTokens: number }) => void,
  ): Promise<string> {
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
    onUsage(usageOf(res)); // empty answers still used (and bill) tokens
    const text = answerText(res);
    if (!text) throw new Error(`Empty response from ${model} (finish: ${res.candidates?.[0]?.finishReason ?? "unknown"})`);
    return text;
  }

  const fallbacks = (opts.fallbackModels ?? []).filter((m) => m && m !== opts.model);
  const retryDelayMs = opts.retryDelayMs ?? 2000;
  const cooldownMs = opts.cooldownMs ?? 60_000;
  /** Models that were just busy are skipped for a while instead of costing a timeout on every message. */
  const busyUntil = new Map<string, number>();
  const available = (models: string[]) => {
    const now = Date.now();
    const free = models.filter((m) => (busyUntil.get(m) ?? 0) <= now);
    return free.length ? free : models; // all cooling down → try them anyway
  };

  /** Try each model once; skip to the next only on busy/slow/empty errors. */
  async function tryChain(models: string[], prompt: string, firstTimeout: number): Promise<string> {
    let lastErr: unknown;
    for (const [i, model] of models.entries()) {
      try {
        const text = await call(model, prompt, model === opts.model ? firstTimeout : 30_000);
        busyUntil.delete(model);
        return text;
      } catch (err) {
        if (!RETRYABLE.test(String(err))) throw err;
        lastErr = err;
        busyUntil.set(model, Date.now() + cooldownMs);
        const next = models[i + 1];
        console.warn(`[ai] ${model} busy (${String(err).match(/\b(429|500|503|504)\b|abort\w*|Empty response/i)?.[0] ?? "error"})${next ? `, trying ${next}` : ""}`);
      }
    }
    throw lastErr;
  }

  return {
    name: [opts.model, ...fallbacks].map((m, i) => (i ? m : `gemini:${m}`)).join(" → "),
    async generate(prompt) {
      try {
        return await tryChain(available([opts.model, ...fallbacks]), prompt, timeoutMs);
      } catch (err) {
        // Everything was busy at once: wait a moment and give the fallbacks one more go.
        if (!fallbacks.length || !RETRYABLE.test(String(err))) throw err;
        await new Promise((r) => setTimeout(r, retryDelayMs));
        console.warn("[ai] all models busy, retrying fallbacks once");
        return tryChain(fallbacks, prompt, 30_000);
      }
    },
  };
}
