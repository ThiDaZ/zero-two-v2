import { beforeEach, describe, expect, it, vi } from "vitest";

// Per-model scripted behaviour for the mocked Gemini client.
type Step = "ok" | "busy" | "bad" | "empty";
let script: Record<string, Step[]> = {};
const calls: string[] = [];

vi.mock("@google/genai", () => ({
  ThinkingLevel: { MINIMAL: "MINIMAL" },
  GoogleGenAI: class {
    models = {
      generateContent: async ({ model }: { model: string }) => {
        calls.push(model);
        const step = script[model]?.shift() ?? "ok";
        if (step === "busy") throw new Error('ApiError: {"error":{"code":503,"status":"UNAVAILABLE"}}');
        if (step === "bad") throw new Error('ApiError: {"error":{"code":400,"status":"INVALID_ARGUMENT"}}');
        const text = step === "empty" ? "" : `{"reply":"from ${model}"}`;
        return {
          candidates: [{ content: { parts: [{ text: "thinking...", thought: true }, { text }] } }],
          usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: step === "empty" ? 0 : 50, thoughtsTokenCount: 5 },
        };
      },
    };
  },
}));

const { createGeminiProvider, errorCode } = await import("./gemini");
const make = () =>
  createGeminiProvider({ apiKey: "test", model: "gemma", fallbackModels: ["lite-a", "lite-b"], retryDelayMs: 1 });

beforeEach(() => {
  script = {};
  calls.length = 0;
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
    expect(seen).toEqual([
      { model: "gemma", ok: false, fallback: false, inputTokens: 0, outputTokens: 0, latencyMs: "number", error: "503" },
      { model: "lite-a", ok: false, fallback: true, inputTokens: 1000, outputTokens: 5, latencyMs: "number", error: "empty" },
      { model: "lite-b", ok: true, fallback: true, inputTokens: 1000, outputTokens: 55, latencyMs: "number", error: null },
    ]);
  });

  it("a throwing onCall never breaks the reply", async () => {
    const p = createGeminiProvider({ apiKey: "test", model: "gemma", onCall: () => { throw new Error("db down"); } });
    expect(await p.generate("hi")).toBe('{"reply":"from gemma"}');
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
