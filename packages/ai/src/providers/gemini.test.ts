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
        return { candidates: [{ content: { parts: [{ text: "thinking...", thought: true }, { text }] } }] };
      },
    };
  },
}));

const { createGeminiProvider } = await import("./gemini");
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
