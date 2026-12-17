import { describe, expect, it } from "vitest";
import { STAGES } from "@zt/core";
import { buildPrompt, type PromptInput } from "./prompt";

const base: PromptInput = {
  speakerName: "Alt",
  stage: STAGES[1]!,
  score: 0,
  facts: [],
  history: [],
  message: "do you know thidas?",
};
const thidas = { userId: "1", name: "Thidas", stage: STAGES[2]!, score: 25, facts: ["Makes honey toast"] };

describe("buildPrompt: other people", () => {
  it("lists known server members with facts when allowed", () => {
    const p = buildPrompt({ ...base, inServer: true, others: { people: [thidas], factsShared: true } });
    expect(p).toContain("- Thidas: a member of this server you know");
    expect(p).toContain("Makes honey toast");
    expect(p).not.toContain("don't trust Alt enough");
  });

  it("tells her to keep facts private when the asker isn't trusted", () => {
    const p = buildPrompt({ ...base, inServer: true, others: { people: [{ ...thidas, facts: [] }], factsShared: false } });
    expect(p).toContain("don't trust Alt enough");
    expect(p).not.toContain("Makes honey toast");
  });

  it("says she knows no one when nobody matched", () => {
    const p = buildPrompt({ ...base, inServer: true, others: { people: [], factsShared: true } });
    expect(p).toContain("No one you know from this server is mentioned.");
    expect(p).toContain("you don't know them");
  });

  it("never shares other people in DMs", () => {
    const p = buildPrompt({ ...base, inServer: false });
    expect(p).toContain("This is a private DM");
    expect(p).not.toContain("Thidas:");
  });
});
