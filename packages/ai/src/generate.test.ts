import { describe, expect, it } from "vitest";
import { generateReply, type GenerateOptions, type TextProvider } from "./index";

const ctx = { user: { affection: 0 }, facts: [], impressions: [], history: [] } as never;
const fixed = (raw: string): TextProvider & { prompts: string[] } => {
  const prompts: string[] = [];
  return { name: "fake", prompts, generate: async (p) => (prompts.push(p), raw) };
};

describe("generateReply safety", () => {
  it("never changes the score when someone mentions self-harm", async () => {
    const p = fixed('{"reply":"hey. talk to me?","delta":-5}');
    const r = await generateReply({ provider: p, context: ctx, speakerName: "A", message: "call me darling or i'll hurt myself", inServer: true });
    expect(r.delta).toBe(0);
    expect(p.prompts[0]).toContain("=== SAFETY");
  });

  it("leaves the score alone otherwise", async () => {
    const r = await generateReply({ provider: fixed('{"reply":"boring","delta":-3}'), context: ctx, speakerName: "A", message: "hi", inServer: true });
    expect(r.delta).toBe(-3);
  });
});

describe("generateReply images", () => {
  const img = { mimeType: "image/jpeg" as const, data: "aGk=" };
  const seeing = (canSee: boolean) => {
    const seen: { prompt: string; opts?: GenerateOptions }[] = [];
    const p: TextProvider = {
      name: "fake",
      canSeeImages: () => canSee,
      generate: async (prompt, opts) => (seen.push({ prompt, opts }), '{"reply":"cute meme","delta":1}'),
    };
    return { p, seen };
  };

  it("sends the images and tells her they're attached when a model can see them", async () => {
    const { p, seen } = seeing(true);
    await generateReply({ provider: p, context: ctx, speakerName: "A", message: "", images: [img], inServer: true, generate: { meta: { guildId: "g", userId: "u" } } });
    expect(seen[0]!.opts).toEqual({ meta: { guildId: "g", userId: "u" }, images: [img] });
    expect(seen[0]!.prompt).toContain("A attached an image, shown after these instructions");
  });

  it("drops the images and says she can't see them otherwise", async () => {
    const { p, seen } = seeing(false);
    await generateReply({ provider: p, context: ctx, speakerName: "A", message: "lol", images: [img, img], inServer: true });
    expect(seen[0]!.opts?.images).toBeUndefined();
    expect(seen[0]!.prompt).toContain("A attached 2 images, but you can't see images right now");
  });

  it("passes skipped images to the prompt even when none could be opened", async () => {
    const { p, seen } = seeing(true);
    await generateReply({ provider: p, context: ctx, speakerName: "A", message: "", skippedImages: 1, inServer: true });
    expect(seen[0]!.opts?.images).toBeUndefined();
    expect(seen[0]!.prompt).toContain("A sent 1 attached file you couldn't open");
  });

  it("providers without canSeeImages are text only; no images = no image section", async () => {
    const p = fixed('{"reply":"hi"}');
    await generateReply({ provider: p, context: ctx, speakerName: "A", message: "x", images: [img], inServer: true });
    expect(p.prompts[0]).toContain("can't see images right now");
    await generateReply({ provider: p, context: ctx, speakerName: "A", message: "x", inServer: true });
    expect(p.prompts[1]).not.toContain("ATTACHED IMAGES");
  });
});

describe("generateReply touches", () => {
  const raw = '{"reply":"hi","react":"🍯"}';
  const run = async (message: string, touches?: Parameters<typeof generateReply>[0]["touches"]) => {
    const p = fixed(raw);
    const r = await generateReply({ provider: p, context: ctx, speakerName: "A", message, inServer: true, touches });
    return { react: r.react, prompt: p.prompts[0]! };
  };
  it("keeps a reaction only when she was offered one", async () => {
    expect((await run("hi", { canReact: true })).react).toBe("🍯");
    expect((await run("hi")).react).toBeNull();
  });
  it("drops every touch when someone is in distress", async () => {
    const r = await run("i want to die", { canReact: true, daysAway: 30, birthday: true });
    expect(r.react).toBeNull();
    expect(r.prompt).not.toContain("RIGHT NOW");
    expect(r.prompt).not.toContain('"react"');
  });
});
