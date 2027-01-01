import { beforeEach, describe, expect, it, vi } from "vitest";

// Per-model scripted behaviour for the mocked Gemini client.
type Step = "ok" | "busy" | "bad" | "empty" | "gone" | "offline";
let script: Record<string, Step[]> = {};
const calls: string[] = [];
const contents: unknown[] = [];

vi.mock("@google/genai", () => ({
  ThinkingLevel: { MINIMAL: "MINIMAL" },
  GoogleGenAI: class {
    models = {
      generateContent: async ({ model, contents: c }: { model: string; contents: unknown }) => {
        calls.push(model);
        contents.push(c);
        const step = script[model]?.shift() ?? "ok";
        if (step === "busy") throw new Error('ApiError: {"error":{"code":503,"status":"UNAVAILABLE"}}');
        if (step === "bad") throw new Error('ApiError: {"error":{"code":400,"status":"INVALID_ARGUMENT"}}');
        if (step === "gone") throw new Error('ApiError: {"error":{"code":404,"message":"This model is no longer available.","status":"NOT_FOUND"}}');
        if (step === "offline") throw new TypeError("fetch failed");
        const text = step === "empty" ? "" : `{"reply":"from ${model}"}`;
        return {
          candidates: [{ content: { parts: [{ text: "thinking...", thought: true }, { text }] } }],
          usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: step === "empty" ? 0 : 50, thoughtsTokenCount: 5 },
        };
      },
    };
  },
}));

const { createGeminiProvider, defaultSupportsImages, errorCode, errorMessage } = await import("./gemini");
const { NoAllowedModelError } = await import("./types");
const make = () =>
  createGeminiProvider({ apiKey: "test", model: "gemma", fallbackModels: ["lite-a", "lite-b"], retryDelayMs: 1 });

beforeEach(() => {
  script = {};
  calls.length = 0;
  contents.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("gemini provider fallback chain", () => {
  it("uses the main model when it works, ignoring thought parts", async () => {
    expect(await make().generate("hi")).toBe('{"reply":"from gemma"}');
    expect(calls).toEqual(["gemma"]);
  });

  it("walks the chain in order on busy / empty responses", async () => {
    script = { gemma: ["busy"], "lite-a": ["empty"] };
    expect(await make().generate("hi")).toBe('{"reply":"from lite-b"}');
    expect(calls).toEqual(["gemma", "lite-a", "lite-b"]);
  });

  it("retries the fallbacks once when everything was busy", async () => {
    script = { gemma: ["busy"], "lite-a": ["busy", "ok"], "lite-b": ["busy"] };
    expect(await make().generate("hi")).toBe('{"reply":"from lite-a"}');
    expect(calls).toEqual(["gemma", "lite-a", "lite-b", "lite-a"]);
  });

  it("gives up after the retry if still busy", async () => {
    script = { gemma: ["busy"], "lite-a": ["busy", "busy"], "lite-b": ["busy", "busy"] };
    await expect(make().generate("hi")).rejects.toThrow(/503/);
  });

  it("does not hide real errors (e.g. 400) behind fallbacks", async () => {
    script = { gemma: ["bad"] };
    await expect(make().generate("hi")).rejects.toThrow(/400/);
    expect(calls).toEqual(["gemma"]);
  });

  it("moves on from a retired model, and doesn't ask it again on every message", async () => {
    script = { gemma: ["gone", "gone"] };
    const p = make();
    expect(await p.generate("1")).toBe('{"reply":"from lite-a"}');
    expect(await p.generate("2")).toBe('{"reply":"from lite-a"}');
    expect(calls).toEqual(["gemma", "lite-a", "lite-a"]);
  });

  it("moves on when the connection drops", async () => {
    script = { gemma: ["offline"], "lite-a": ["offline"] };
    expect(await make().generate("hi")).toBe('{"reply":"from lite-b"}');
  });

  it("gives up with a clear error when every model is gone", async () => {
    script = { gemma: ["gone"], "lite-a": ["gone", "gone"], "lite-b": ["gone", "gone"] };
    await expect(make().generate("hi")).rejects.toThrow(/404/);
  });

  it("has no fallback when none are configured", async () => {
    script = { gemma: ["busy"] };
    const p = createGeminiProvider({ apiKey: "test", model: "gemma", fallbackModels: [] });
    await expect(p.generate("hi")).rejects.toThrow(/503/);
    expect(calls).toEqual(["gemma"]);
  });

  it("reports every attempt to onCall with tokens, fallback flag and error code", async () => {
    const seen: unknown[] = [];
    const p = createGeminiProvider({
      apiKey: "test",
      model: "gemma",
      fallbackModels: ["lite-a", "lite-b"],
      onCall: (c) => seen.push({ ...c, latencyMs: typeof c.latencyMs }),
    });
    script = { gemma: ["busy"], "lite-a": ["empty"] };
    await p.generate("hi");
    const rid = (seen[0] as { requestId: string }).requestId;
    expect(rid).toMatch(/^[0-9a-f]{8}$/);
    expect(seen).toEqual([
      { model: "gemma", ok: false, fallback: false, inputTokens: 0, outputTokens: 0, latencyMs: "number", error: "503", errorMessage: "503 UNAVAILABLE", requestId: rid, gaveUp: false, guildId: null, userId: null, images: 0 },
      { model: "lite-a", ok: false, fallback: true, inputTokens: 1000, outputTokens: 5, latencyMs: "number", error: "empty", errorMessage: "Empty response from lite-a (finish: unknown)", requestId: rid, gaveUp: false, guildId: null, userId: null, images: 0 },
      { model: "lite-b", ok: true, fallback: true, inputTokens: 1000, outputTokens: 55, latencyMs: "number", error: null, errorMessage: null, requestId: rid, gaveUp: false, guildId: null, userId: null, images: 0 },
    ]);
    seen.length = 0;
    await p.generate("again");
    expect((seen[0] as { requestId: string }).requestId).not.toBe(rid); // new reply, new id
  });

  it("marks gaveUp only on the attempt after which no model was tried", async () => {
    const seen: { model: string; gaveUp: boolean }[] = [];
    const onCall = (c: { model: string; gaveUp: boolean }) => seen.push({ model: c.model, gaveUp: c.gaveUp });
    // Busy everywhere, twice: the retry round's last model is where she gives up.
    script = { gemma: ["busy"], "lite-a": ["busy", "busy"], "lite-b": ["busy", "busy"] };
    await createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: ["lite-a", "lite-b"], retryDelayMs: 1, onCall }).generate("x").catch(() => {});
    expect(seen).toEqual([
      { model: "gemma", gaveUp: false },
      { model: "lite-a", gaveUp: false },
      { model: "lite-b", gaveUp: false }, // a retry round still follows
      { model: "lite-a", gaveUp: false },
      { model: "lite-b", gaveUp: true },
    ]);
    // A non-retryable error (e.g. 400) gives up immediately, fallbacks or not.
    seen.length = 0;
    script = { gemma: ["bad"] };
    await createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: ["lite-a"], onCall }).generate("x").catch(() => {});
    expect(seen).toEqual([{ model: "gemma", gaveUp: true }]);
    // No fallbacks: the only model failing is final.
    seen.length = 0;
    script = { gemma: ["busy"] };
    await createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: [], onCall }).generate("x").catch(() => {});
    expect(seen).toEqual([{ model: "gemma", gaveUp: true }]);
  });

  it("tags every attempt with the server and member", async () => {
    const seen: { model: string; guildId: string | null; userId: string | null }[] = [];
    script = { gemma: ["busy"] };
    await createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: ["lite-a"], onCall: (c) => seen.push(c) }).generate("x", {
      meta: { guildId: "g1", userId: "u1" },
    });
    expect(seen.map((c) => [c.model, c.guildId, c.userId])).toEqual([
      ["gemma", "g1", "u1"],
      ["lite-a", "g1", "u1"],
    ]);
  });

  it("allowModel restricts the chain (budget → free models only)", async () => {
    const seen: string[] = [];
    const p = createGeminiProvider({ apiKey: "t", model: "lite-a", fallbackModels: ["gemma", "lite-b"], retryDelayMs: 1, onCall: (c) => seen.push(c.model) });
    const freeOnly = { allowModel: (m: string) => m.startsWith("gemma") };
    expect(await p.generate("x", freeOnly)).toBe('{"reply":"from gemma"}');
    expect(seen).toEqual(["gemma"]); // lite-a (main) and lite-b skipped
    // Nothing allowed: a clear error, no calls.
    seen.length = 0;
    await expect(p.generate("x", { allowModel: () => false })).rejects.toThrow(NoAllowedModelError);
    expect(seen).toEqual([]);
  });

  it("free-only retry round: only allowed fallbacks, in order", async () => {
    const seen: string[] = [];
    script = { gemma: ["busy"], "gemma-b": ["busy"] };
    const p = createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: ["lite-a", "gemma-b"], retryDelayMs: 1, onCall: (c) => seen.push(c.model) });
    expect(await p.generate("x", { allowModel: (m) => m.startsWith("gemma") })).toBe('{"reply":"from gemma-b"}');
    expect(seen).toEqual(["gemma", "gemma-b", "gemma-b"]);
  });

  it("a throwing onCall never breaks the reply", async () => {
    const p = createGeminiProvider({ apiKey: "test", model: "gemma", onCall: () => { throw new Error("db down"); } });
    expect(await p.generate("hi")).toBe('{"reply":"from gemma"}');
  });

  it("errorMessage prefers the API message and redacts keys", () => {
    expect(errorMessage(new Error('ApiError: {"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'))).toBe(
      "UNAVAILABLE: This model is currently experiencing high demand.",
    );
    expect(errorMessage(new Error("fetch failed https://x.googleapis.com/v1?key=AIzaSyA1234567890abcdefghijkl&alt=sse"))).toBe(
      "fetch failed https://x.googleapis.com/v1?key=[key]&alt=sse",
    );
    expect(errorMessage(new Error("x".repeat(500)))).toHaveLength(300);
  });

  it("errorCode maps SDK errors to short codes", () => {
    expect(errorCode(new Error('{"error":{"code":429}}'))).toBe("429");
    expect(errorCode(new Error("This operation was aborted"))).toBe("timeout");
    expect(errorCode(new Error("Empty response from x"))).toBe("empty");
    expect(errorCode(new Error("socket hang up"))).toBe("error");
  });

  it("skips a busy model for the cooldown, then tries it again", async () => {
    const p = createGeminiProvider({ apiKey: "test", model: "gemma", fallbackModels: ["lite-a"], cooldownMs: 50 });
    script = { gemma: ["busy"] };
    await p.generate("1");
    await p.generate("2"); // gemma still cooling down → straight to lite-a
    expect(calls).toEqual(["gemma", "lite-a", "lite-a"]);
    await new Promise((r) => setTimeout(r, 60));
    await p.generate("3"); // cooldown over → gemma again
    expect(calls.at(-1)).toBe("gemma");
  });
});

describe("retryAfterMs", () => {
  it("reads Gemini's RetryInfo or 'retry in' text, clamped to 5 s – 1 h", async () => {
    const { retryAfterMs } = await import("./gemini");
    const body = (delay: string) =>
      `got status: 429 . {"error":{"code":429,"message":"Quota exceeded","status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"${delay}"}]}}`;
    expect(retryAfterMs(new Error(body("37s")))).toBe(37_000);
    expect(retryAfterMs(new Error("429 Too Many Requests. Please retry in 12.4s."))).toBe(12_400);
    expect(retryAfterMs(new Error(body("1s")))).toBe(5_000);
    expect(retryAfterMs(new Error(body("86400s")))).toBe(3_600_000);
    expect(retryAfterMs(new Error("503 UNAVAILABLE"))).toBeNull();
  });
});

describe("images", () => {
  const img = { mimeType: "image/png" as const, data: "aGk=" };
  const vision = (m: string) => m !== "gemma";

  it("sends images after the text, as inline data, only to image-capable models", async () => {
    const p = createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: ["lite-a"], supportsImages: vision });
    expect(await p.generate("look", { images: [img, img] })).toBe('{"reply":"from lite-a"}');
    expect(calls).toEqual(["lite-a"]); // gemma can't see images: skipped
    expect(contents[0]).toEqual([
      { role: "user", parts: [{ text: "look" }, { inlineData: { mimeType: "image/png", data: "aGk=" } }, { inlineData: { mimeType: "image/png", data: "aGk=" } }] },
    ]);
  });

  it("logs how many images each attempt carried (failed attempts too)", async () => {
    script = { "lite-a": ["busy"] };
    const seen: [string, boolean, number][] = [];
    const p = createGeminiProvider({ apiKey: "t", model: "lite-a", fallbackModels: ["lite-b"], supportsImages: () => true, onCall: (c) => seen.push([c.model, c.ok, c.images]) });
    await p.generate("look", { images: [img, img] });
    await p.generate("hi");
    expect(seen).toEqual([
      ["lite-a", false, 2],
      ["lite-b", true, 2],
      ["lite-b", true, 0], // lite-a is resting after its 503
    ]);
  });

  it("text-only requests are unchanged and use the whole chain", async () => {
    const p = createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: ["lite-a"], supportsImages: vision });
    await p.generate("hi", { images: [] });
    expect(calls).toEqual(["gemma"]);
    expect(contents[0]).toBe("hi");
  });

  it("canSeeImages combines image support with the budget filter", () => {
    const p = createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: ["lite-a"], supportsImages: vision });
    expect(p.canSeeImages?.()).toBe(true);
    expect(p.canSeeImages?.({ allowModel: (m) => m === "gemma" })).toBe(false);
    expect(createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: [], supportsImages: vision }).canSeeImages?.()).toBe(false);
  });

  it("no image-capable model allowed → NoAllowedModelError, no calls", async () => {
    const p = createGeminiProvider({ apiKey: "t", model: "gemma", fallbackModels: [], supportsImages: vision });
    await expect(p.generate("x", { images: [img] })).rejects.toThrow(NoAllowedModelError);
    expect(calls).toEqual([]);
  });

  it("defaultSupportsImages: Gemini and Gemma 3/4, not Gemma 3 1B or unknown models", () => {
    for (const m of ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemma-4-26b-a4b-it", "gemma-4-31b-it", "gemma-3-27b-it"]) expect(defaultSupportsImages(m)).toBe(true);
    for (const m of ["gemma-3-1b-it", "gemma-2-9b-it", "llama-3"]) expect(defaultSupportsImages(m)).toBe(false);
  });
});