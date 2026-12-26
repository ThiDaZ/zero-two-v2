import { beforeEach, describe, expect, it, vi } from "vitest";

const embedContent = vi.fn();
vi.mock("@google/genai", () => ({
  ThinkingLevel: { MINIMAL: "MINIMAL" },
  GoogleGenAI: class {
    models = { embedContent };
  },
}));
const { createLoreEmbedder } = await import("./embedder");

const ok = (n = 768) => ({ embeddings: [{ values: Array(n).fill(0.1) }] });
const make = () => createLoreEmbedder({ apiKey: "test", cooldownMs: 60_000 });

beforeEach(() => {
  vi.useRealTimers();
  embedContent.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("createLoreEmbedder", () => {
  it("returns the vector", async () => {
    embedContent.mockResolvedValueOnce(ok());
    expect(await make().query("hi")).toHaveLength(768);
  });

  it("a failed search returns null, pauses, then tries again", async () => {
    vi.useFakeTimers();
    const e = make();
    embedContent.mockRejectedValueOnce(new Error("503")).mockResolvedValue(ok());
    expect(await e.query("a")).toBeNull();
    expect(await e.query("b")).toBeNull();
    expect(embedContent).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_001);
    expect(await e.query("c")).toHaveLength(768);
  });

  it("waits as long as the API asks when rate-limited", async () => {
    vi.useFakeTimers();
    const e = make();
    embedContent.mockRejectedValueOnce(new Error('{"error":{"code":429,"details":[{"retryDelay":"20s"}]}}')).mockResolvedValue(ok());
    await e.query("a");
    vi.advanceTimersByTime(20_001);
    expect(await e.query("b")).toHaveLength(768);
  });

  it("rejects a vector of the wrong size; indexing throws instead of hiding errors", async () => {
    embedContent.mockResolvedValue(ok(10));
    expect(await make().query("a")).toBeNull();
    await expect(make().document({ title: "t", content: "c" })).rejects.toThrow("Unexpected embedding size: 10");
  });
});
