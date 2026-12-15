import { describe, expect, it } from "vitest";
import { affectionBar, applyDelta, clampDelta, stageFor } from "./relationship";

describe("clampDelta", () => {
  it("limits to ±5 and rounds", () => {
    expect(clampDelta(50)).toBe(5);
    expect(clampDelta(-50)).toBe(-5);
    expect(clampDelta(2.6)).toBe(3);
    expect(clampDelta("4")).toBe(4);
  });
  it("treats garbage as 0", () => {
    expect(clampDelta("lots")).toBe(0);
    expect(clampDelta(undefined)).toBe(0);
    expect(clampDelta(Number.NaN)).toBe(0);
  });
});

describe("stageFor", () => {
  it.each([
    [-100, "hate"],
    [-50, "hate"],
    [-49, "stranger"],
    [0, "stranger"],
    [10, "stranger"],
    [11, "friendly"],
    [50, "friendly"],
    [51, "close"],
    [85, "close"],
    [86, "darling"],
    [100, "darling"],
    [999, "darling"],
    [-999, "hate"],
  ])("score %i → %s", (score, id) => {
    expect(stageFor(score).id).toBe(id);
  });
});

describe("applyDelta", () => {
  it("never exceeds the bounds", () => {
    expect(applyDelta(98, 5).after).toBe(100);
    expect(applyDelta(98, 5).delta).toBe(2);
    expect(applyDelta(-99, -5).after).toBe(-100);
  });
  it("reports stage changes", () => {
    const c = applyDelta(9, 5);
    expect(c.after).toBe(14);
    expect(c.stageChanged).toBe(true);
    expect(c.stageAfter.id).toBe("friendly");
  });
  it("clamps model over-reach", () => {
    expect(applyDelta(0, 100).after).toBe(5);
  });
});

describe("affectionBar", () => {
  it("renders empty, middle and full", () => {
    expect(affectionBar(-100)).toBe("[□□□□□□□□□□]");
    expect(affectionBar(0)).toBe("[■■■■■□□□□□]");
    expect(affectionBar(100)).toBe("[■■■■■■■■■■]");
  });
});
