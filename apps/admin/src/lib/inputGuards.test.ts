import { describe, expect, it } from "vitest";
import { digitsUpTo, moneyUpTo } from "./inputGuards";

/** Simulate a keystroke on an input with `value` and the caret at the end. */
function type(g: ReturnType<typeof digitsUpTo>, value: string, key: string): boolean {
  let blocked = false;
  const el = { value, selectionStart: value.length, selectionEnd: value.length } as HTMLInputElement;
  g.onKeyDown({ key, ctrlKey: false, metaKey: false, currentTarget: el, preventDefault: () => (blocked = true) } as never);
  return !blocked;
}
function paste(g: ReturnType<typeof digitsUpTo>, value: string, text: string): boolean {
  let blocked = false;
  const el = { value, selectionStart: value.length, selectionEnd: value.length } as HTMLInputElement;
  g.onPaste({ clipboardData: { getData: () => text }, currentTarget: el, preventDefault: () => (blocked = true) } as never);
  return !blocked;
}

describe("digitsUpTo", () => {
  const g = digitsUpTo(300);
  it("allows digits up to the max and navigation keys", () => {
    expect(type(g, "", "3")).toBe(true);
    expect(type(g, "30", "0")).toBe(true);
    expect(type(g, "99", "9")).toBe(false); // 999 > 300
    expect(type(g, "1", "a")).toBe(false);
    expect(type(g, "1", ".")).toBe(false);
    expect(type(g, "1", "Backspace")).toBe(true);
  });
  it("checks pastes", () => {
    expect(paste(g, "", "250")).toBe(true);
    expect(paste(g, "", "2.5")).toBe(false);
    expect(paste(g, "", "4000")).toBe(false);
  });
});

describe("moneyUpTo", () => {
  const g = moneyUpTo(100);
  it("one dot, two decimals, max 100", () => {
    expect(type(g, "", ".")).toBe(true);
    expect(type(g, "0", ".")).toBe(true);
    expect(type(g, "0.", "2")).toBe(true);
    expect(type(g, "0.25", "1")).toBe(false); // 3 decimals
    expect(type(g, "0.2", ".")).toBe(false); // second dot
    expect(type(g, "10", "1")).toBe(false); // 101 > 100
    expect(type(g, "9", "9")).toBe(true); // 99
  });
  it("blocks values over the max and letters", () => {
    expect(type(g, "100", "0")).toBe(false);
    expect(type(g, "1", "e")).toBe(false);
    expect(type(g, "1", "-")).toBe(false);
    expect(paste(g, "", "0.10")).toBe(true);
    expect(paste(g, "", "1e3")).toBe(false);
  });
});
