import { randomUUID } from "node:crypto";
import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from "@google/genai";
import { NoAllowedModelError, type AiCallRecord, type GenerateOptions, type ImageInput, type OnAiCall, type TextProvider } from "./types";

/** Busy / rate-limited / slow / no connection: worth trying the fallback model. */
const RETRYABLE = /\b(429|500|502|503|504)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE|timed? ?out|abort|Empty response|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket hang up/i;
/** The model was retired or misspelled. The others still work, so move on and leave this one alone for a while. */
const GONE = /\b404\b|NOT_FOUND/;
const GONE_COOLDOWN_MS = 3_600_000;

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
  /** Sampling temperature (default 0.9 for lively chat; use ~0 for judging/grading). */
  temperature?: number;
  /** Which models accept images (default: Gemini and Gemma 3/4, except the text-only 1B). */
  supportsImages?: (model: string) => boolean;
}

/** Gemini models and Gemma 3/4 understand images; Gemma 3 1B is text only. */
export function defaultSupportsImages(model: string): boolean {
  return /^gemini-/i.test(model) || (/^gemma-[34]/i.test(model) && !/-1b\b/i.test(model));
}

/** "503", "429", "timeout", "empty"… from an SDK error, for usage stats. */
export function errorCode(err: unknown): string {
  const s = String(err);
  const http = s.match(/\b(400|401|403|404|429|500|502|503|504)\b/)?.[1];
  if (http) return http;
  if (/abort|timed? ?out|DEADLINE/i.test(s)) return "timeout";
  if (/Empty response/i.test(s)) return "empty";
  return "error";
}

const MAX_ERROR_MESSAGE = 300;

/**
 * How long the API asked us to wait, from a 429: Gemini sends RetryInfo
 * (`"retryDelay": "37s"`) and/or "Please retry in 37.6s". Clamped to 5 s – 1 h.
 * Null when the error says nothing (then the default cooldown applies).
 */
export function retryAfterMs(err: unknown): number | null {
  const s = err instanceof Error ? err.message : String(err);
  const m = s.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/) ?? s.match(/retry in (\d+(?:\.\d+)?)\s*s/i);
  if (!m) return null;
  return Math.min(3_600_000, Math.max(5_000, Math.ceil(Number(m[1]) * 1000)));
}

/**
 * Human-readable error for the admin's error log. Prefers the API's own
 * `error.message`; strips anything that looks like an API key. Our SDK errors
 * never include the prompt, so no user text ends up here.
 */
export function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  let msg = raw;
  const json = raw.indexOf("{");
  if (json >= 0) {
    try {
      const e = (JSON.parse(raw.slice(json)) as { error?: { code?: number; message?: string; status?: string } }).error;
      if (e?.message) msg = [e.status, e.message].filter(Boolean).join(": ");
      else if (e?.status || e?.code) msg = [e.code, e.status].filter(Boolean).join(" ");
    } catch {
      /* not JSON: keep the raw text */
    }
  }
  msg = msg
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[key]")
    .replace(/([?&](?:key|api_key|apiKey)=)[^&\s"]+/gi, "$1[key]")
    .replace(/\s+/g, " ")
    .trim();
  return msg.length > MAX_ERROR_MESSAGE ? `${msg.slice(0, MAX_ERROR_MESSAGE - 1)}…` : msg;
}

/** A failed request plus its usage record; tryChain adds `gaveUp` and reports it. */
class CallFailure extends Error {
  constructor(
    readonly cause: unknown,
    readonly record: Omit<AiCallRecord, "gaveUp">,
  ) {
    super(String(cause));
  }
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

  type Meta = { guildId: string | null; userId: string | null };

  /** One request, reported to onCall either way. */
  async function call(model: string, prompt: string, images: ImageInput[], timeout: number, requestId: string, meta: Meta): Promise<string> {
    const started = Date.now();
    const fallback = model !== opts.model;
    let usage = { inputTokens: 0, outputTokens: 0 };
    try {
      const text = await request(model, prompt, images, timeout, (u) => (usage = u));
      report({ model, ok: true, fallback, ...usage, latencyMs: Date.now() - started, error: null, errorMessage: null, requestId, gaveUp: false, ...meta, images: images.length });
      return text;
    } catch (err) {
      // Reported by tryChain, which knows whether another attempt follows.
      throw new CallFailure(err, {
        model,
        ok: false,
        fallback,
        ...usage,
        latencyMs: Date.now() - started,
        error: errorCode(err),
        errorMessage: errorMessage(err),
        requestId,
        ...meta,
        images: images.length,
      });
    }
  }

  async function request(
    model: string,
    prompt: string,
    images: ImageInput[],
    timeout: number,
    onUsage: (u: { inputTokens: number; outputTokens: number }) => void,
  ): Promise<string> {
    // Images go after the text, which tells the model they're attached.
    const contents = images.length
      ? [{ role: "user", parts: [{ text: prompt }, ...images.map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.data } }))] }]
      : prompt;
    const res = await client.models.generateContent({
      model,
      contents,
      config: {
        temperature: opts.temperature ?? 0.9,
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

  /**
   * Try each model once; skip to the next only on busy/slow/empty/retired errors.
   * `lastPass`: no retry round follows, so failing the last model means giving up.
   */
  async function tryChain(models: string[], prompt: string, images: ImageInput[], firstTimeout: number, requestId: string, lastPass: boolean, meta: Meta): Promise<string> {
    let lastErr: unknown;
    for (const [i, model] of models.entries()) {
      try {
        const text = await call(model, prompt, images, model === opts.model ? firstTimeout : 30_000, requestId, meta);
        busyUntil.delete(model);
        return text;
      } catch (failure) {
        const { cause: err, record } = failure as CallFailure;
        const gone = GONE.test(String(err));
        const retryable = gone || RETRYABLE.test(String(err));
        report({ ...record, gaveUp: !retryable || (!models[i + 1] && lastPass) });
        if (!retryable) throw err;
        lastErr = err;
        // Rate-limited: skip this model for as long as the API asked (each model has its own quota).
        busyUntil.set(model, Date.now() + (gone ? GONE_COOLDOWN_MS : (retryAfterMs(err) ?? cooldownMs)));
        const next = models[i + 1];
        const what = gone ? "doesn't exist any more, check AI_MODEL and AI_FALLBACK_MODEL (404)" : `busy (${errorCode(err)})`;
        console.warn(`[ai] ${model} ${what}${next ? `, trying ${next}` : ""}`);
      }
    }
    throw lastErr;
  }

  const supportsImages = opts.supportsImages ?? defaultSupportsImages;
  /** Models allowed for this request: the budget filter, plus image support when images are sent. */
  const allowedFor = (gen: GenerateOptions, images: boolean) => (models: string[]) =>
    models.filter((m) => (!gen.allowModel || gen.allowModel(m)) && (!images || supportsImages(m)));

  return {
    name: [opts.model, ...fallbacks].map((m, i) => (i ? m : `gemini:${m}`)).join(" → "),
    canSeeImages(gen: GenerateOptions = {}) {
      return allowedFor(gen, true)([opts.model, ...fallbacks]).length > 0;
    },
    async generate(prompt: string, gen: GenerateOptions = {}) {
      const requestId = randomUUID().slice(0, 8);
      const meta: Meta = gen.meta ?? { guildId: null, userId: null };
      const images = gen.images ?? [];
      const allowed = allowedFor(gen, images.length > 0);
      const chain = allowed([opts.model, ...fallbacks]);
      const retry = allowed(fallbacks);
      if (!chain.length) throw new NoAllowedModelError();
      try {
        return await tryChain(available(chain), prompt, images, timeoutMs, requestId, retry.length === 0, meta);
      } catch (err) {
        // Everything was busy at once: wait a moment and give the fallbacks one more go.
        if (!retry.length || !(GONE.test(String(err)) || RETRYABLE.test(String(err)))) throw err;
        await new Promise((r) => setTimeout(r, retryDelayMs));
        console.warn("[ai] all models busy, retrying fallbacks once");
        return tryChain(retry, prompt, images, 30_000, requestId, true, meta);
      }
    },
  };
}
