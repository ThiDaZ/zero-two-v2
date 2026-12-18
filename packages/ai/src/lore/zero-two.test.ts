import { describe, expect, it } from "vitest";
import { LORE_LIMITS, matchLore, validateLoreInput, type Matchable } from "@zt/core/lore";
import { ZERO_TWO_LORE } from "./zero-two";

const entries: Matchable[] = ZERO_TWO_LORE.map((e) => ({
  title: e.title,
  content: e.content,
  keywords: e.keywords,
  spoiler: e.spoiler ?? false,
  alwaysOn: e.alwaysOn ?? false,
  enabled: true,
  priority: e.priority ?? 0,
}));
const titles = (message: string, history?: string[]) => matchLore(entries, { message, history }).matched.map((m) => m.title);
const spoilers = (message: string) => matchLore(entries, { message }).matched.filter((m) => m.spoiler).map((m) => m.title);

describe("Zero Two lore seed", () => {
  it("every entry is valid, titles are unique", () => {
    for (const e of ZERO_TWO_LORE) expect(validateLoreInput(e), e.title).toMatchObject({ ok: true });
    const lower = ZERO_TWO_LORE.map((e) => e.title.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
  });

  it("keeps the always-on core small", () => {
    const core = ZERO_TWO_LORE.filter((e) => e.alwaysOn);
    expect(core).toHaveLength(1);
    expect(core[0]!.content.length).toBeLessThan(700);
  });

  it.each([
    ["do you love hiro?", "Hiro (016)"],
    ["who is 016", "Hiro (016)"],
    ["what do you think of Ichigo", "Ichigo (015)"],
    ["tell me about squad 13", "Squad 13"],
    ["what's a klaxosaur?", "Klaxosaurs"],
    ["how does a franxx work", "FranXX"],
    ["what is strelizia", "Strelizia"],
    ["do you like honey?", "Honey and sweets"],
    ["why do they call you partner killer", "Partner Killer"],
    ["where do you live? mistilteinn?", "Mistilteinn"],
    ["what's your favourite food", "Honey and sweets"],
    ["how did you first meet hiro as kids?", "Your childhood with Hiro"],
  ])("%s → %s", (message, title) => {
    expect(titles(message)).toContain(title);
  });

  it("picks up the topic from recent history for short follow-ups", () => {
    expect(titles("why does she hate you?", ["user: what do you think of ichigo"])).toContain("Ichigo (015)");
  });

  it.each([
    "i'm dead tired lol",
    "in the end i just went home",
    "are you a robot?",
    "my partner made dinner",
    "i read a book today",
    "what did you do in the past week",
    "i'm going to space camp",
    "who made you dinner?",
    "pending task, brb",
  ])("everyday chat doesn't pull spoilers: %s", (message) => {
    expect(spoilers(message)).toEqual([]);
  });

  it("clear questions about the late story do reach the spoiler entries", () => {
    expect(spoilers("how does the story end?")).toContain("The ending");
    expect(spoilers("what is VIRM")).toContain("VIRM");
    expect(spoilers("who created you? where do you come from?")).toContain("Where you came from");
    expect(spoilers("how did you first meet hiro as kids? your childhood?")).toContain("Your childhood with Hiro");
  });

  it("a busy message stays within the prompt budget", () => {
    const r = matchLore(entries, { message: "hiro ichigo goro mitsuru kokoro futoshi zorome miku ikuno strelizia klaxosaur franxx" });
    expect(r.matched.length).toBeLessThanOrEqual(LORE_LIMITS.maxEntries);
    expect(r.matched.reduce((n, m) => n + m.content.length, 0)).toBeLessThanOrEqual(LORE_LIMITS.maxChars);
    expect(r.matched[0]!.title).toBe("Hiro (016)"); // highest priority wins ties
  });
});
