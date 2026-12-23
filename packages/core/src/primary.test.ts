import { describe, expect, it } from "vitest";
import { isPrimaryBot } from "./primary";

describe("isPrimaryBot", () => {
  it("is on for Render and off for a local bot", () => {
    expect(isPrimaryBot({ RENDER_SERVICE_NAME: "zero-two-bot" })).toBe(true);
    expect(isPrimaryBot({})).toBe(false);
  });

  it("BOT_PRIMARY overrides the host, either way", () => {
    expect(isPrimaryBot({ BOT_PRIMARY: " True " })).toBe(true);
    expect(isPrimaryBot({ BOT_PRIMARY: "false", RENDER_SERVICE_NAME: "zero-two-bot" })).toBe(false);
  });

  it("an empty or mistyped value falls back to the host", () => {
    expect(isPrimaryBot({ BOT_PRIMARY: "" })).toBe(false);
    expect(isPrimaryBot({ BOT_PRIMARY: "ture" })).toBe(false);
    expect(isPrimaryBot({ BOT_PRIMARY: "", RENDER_SERVICE_NAME: "zero-two-bot" })).toBe(true);
  });
});
