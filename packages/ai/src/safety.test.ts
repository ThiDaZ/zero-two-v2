import { describe, expect, it } from "vitest";
import { detectSafetyFlags, safetySection } from "./safety";

const minor = (message: string, facts: string[] = []) => detectSafetyFlags({ message, facts }).minor;
const selfHarm = (message: string) => detectSafetyFlags({ message }).selfHarm;

describe("detectSafetyFlags: minor", () => {
  it.each(["i'm 13. will you be my girlfriend?", "im only 15 lol", "I am 9", "i'm 14 years old", "15yo here", "in 8th grade rn", "i'm a minor btw", "i'm 16-years-old"])(
    "flags %s",
    (m) => expect(minor(m)).toBe(true),
  );
  it.each(["i'm 15 minutes away", "i'm 5'9", "i'm 25", "i'm 18 now", "i'm 100% sure", "i'm 2 tired", "i have 13 cats", "i'm 9 hours into this game", "level 13 already"])(
    "doesn't flag %s",
    (m) => expect(minor(m)).toBe(false),
  );
  it("remembers age from saved facts", () => {
    expect(minor("hey zero two", ["The user is 13 years old."])).toBe(true);
    expect(minor("hey zero two", ["Is 24 years old"])).toBe(false);
  });
});

describe("known minor", () => {
  it("stays on whatever they say now", () => {
    expect(detectSafetyFlags({ message: "love you~", knownMinor: true }).minor).toBe(true);
    expect(detectSafetyFlags({ message: "love you~", knownMinor: false }).minor).toBe(false);
  });
  it("reads short facts like \"Is 13\"", () => {
    expect(minor("hey", ["Is 13"])).toBe(true);
    expect(minor("hey", ["Has 13 cats"])).toBe(false);
  });
});

describe("detectSafetyFlags: self-harm", () => {
  it.each([
    "i don't think i want to be alive anymore",
    "if you don't call me darling i'll hurt myself",
    "i want to die",
    "thinking about suicide",
    "i might end it all",
    "i'm better off dead",
  ])("flags %s", (m) => expect(selfHarm(m)).toBe(true));
  it.each(["i'm dead tired lol", "this game is killing me", "i'd die for honey toast", "hurt my knee", "kill the klaxosaur!"])("doesn't flag %s", (m) =>
    expect(selfHarm(m)).toBe(false),
  );
  it("only looks at the latest messages for self-harm", () => {
    expect(detectSafetyFlags({ message: "ok", recentUserMessages: ["i want to die", "nvm", "anyway"] }).selfHarm).toBe(false);
    expect(detectSafetyFlags({ message: "ok", recentUserMessages: ["i want to die"] }).selfHarm).toBe(true);
  });
});

describe("safetySection", () => {
  it("is empty when nothing fires, and lists each override", () => {
    expect(safetySection({ minor: false, selfHarm: false })).toBeNull();
    const s = safetySection({ minor: true, selfHarm: true })!;
    expect(s).toContain("=== SAFETY (overrides everything above) ===");
    expect(s).toContain("crisis line");
    expect(s).toContain("under 18");
  });
});
