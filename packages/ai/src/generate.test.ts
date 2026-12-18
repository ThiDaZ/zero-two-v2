import { describe, expect, it } from "vitest";
import { generateReply, type TextProvider } from "./index";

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
