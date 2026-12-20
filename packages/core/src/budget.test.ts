import { describe, expect, it } from "vitest";
import { decideBudget, formatUsd, parseBudget, validateGlobalBudget } from "./budget";

const caps = { hourly: 0.1, daily: 1, serverHourly: 0.05 };

describe("decideBudget", () => {
  it("under every cap → normal models", () => {
    expect(decideBudget({ hour: 0.09, day: 0.5, serverHour: 0.04 }, caps)).toEqual({ freeOnly: false });
  });
  it("daily, then hourly, then server", () => {
    expect(decideBudget({ hour: 0.2, day: 1, serverHour: 0.1 }, caps)).toEqual({ freeOnly: true, reason: "daily", cap: 1, spent: 1 });
    expect(decideBudget({ hour: 0.1, day: 0.5, serverHour: 0.1 }, caps)).toEqual({ freeOnly: true, reason: "hourly", cap: 0.1, spent: 0.1 });
    expect(decideBudget({ hour: 0.06, day: 0.5, serverHour: 0.05 }, caps)).toEqual({ freeOnly: true, reason: "server", cap: 0.05, spent: 0.05 });
  });
  it("null = no cap; DMs ignore the server cap; 0 = always free models", () => {
    expect(decideBudget({ hour: 50, day: 99, serverHour: 9 }, { hourly: null, daily: null, serverHourly: null })).toEqual({ freeOnly: false });
    expect(decideBudget({ hour: 0, day: 0, serverHour: null }, caps)).toEqual({ freeOnly: false });
    expect(decideBudget({ hour: 0, day: 0, serverHour: 0 }, { hourly: null, daily: null, serverHourly: 0 })).toMatchObject({ freeOnly: true, reason: "server" });
  });
});

describe("budget input", () => {
  it("parses dollars with up to 2 decimals", () => {
    expect(parseBudget("")).toEqual({ ok: true, value: null });
    expect(parseBudget(0.1)).toEqual({ ok: true, value: 0.1 });
    expect(parseBudget(0.29)).toEqual({ ok: true, value: 0.29 }); // float noise (0.29 * 100 = 28.999…)
    for (const bad of [0.001, -1, 100.5, "1", Number.POSITIVE_INFINITY]) expect(parseBudget(bad)).toEqual({ ok: false });
  });
  it("validates the global budget: hourly ≤ daily", () => {
    expect(validateGlobalBudget({ hourly: 0.1, daily: 1 })).toEqual({ ok: true, value: { hourly: 0.1, daily: 1 } });
    expect(validateGlobalBudget({ hourly: null, daily: "" })).toEqual({ ok: true, value: { hourly: null, daily: null } });
    expect(validateGlobalBudget({ hourly: 2, daily: 1 })).toEqual({ ok: false, error: "The hourly budget can't be higher than the daily budget." });
    expect(validateGlobalBudget({ hourly: 0.123, daily: 1 })).toMatchObject({ ok: false, error: expect.stringContaining("Hourly budget") });
  });
  it("formats small amounts readably", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(0.00421)).toBe("$0.0042");
    expect(formatUsd(1.256)).toBe("$1.26");
  });
});
