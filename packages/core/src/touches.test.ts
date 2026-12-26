import { describe, expect, it } from "vitest";
import { DEFAULT_REPLY_SETTINGS, birthdayChannel } from "./reply-rules";
import { REACTIONS, birthdayWish, birthdaysOn, formatBirthday, isValidBirthday, localDay, parseReaction, welcomeBackDays } from "./touches";

describe("parseReaction", () => {
  it("accepts only emoji from the list", () => {
    for (const r of REACTIONS) expect(parseReaction(` ${r}\uFE0F `)).toBe(r);
    for (const bad of ["💋", "🍯🍯", "honey", "", "null", null, undefined, 5, "<:custom:123>"]) expect(parseReaction(bad)).toBeNull();
  });
});

describe("welcomeBackDays", () => {
  const now = new Date("2026-12-24T12:00:00Z");
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
  it("only for close members after 14 days", () => {
    expect(welcomeBackDays({ affection: 51, lastInteractionAt: daysAgo(14) }, now)).toBe(14);
    expect(welcomeBackDays({ affection: 100, lastInteractionAt: daysAgo(40.5) }, now)).toBe(40);
    expect(welcomeBackDays({ affection: 51, lastInteractionAt: daysAgo(13.9) }, now)).toBeNull();
    expect(welcomeBackDays({ affection: 50, lastInteractionAt: daysAgo(40) }, now)).toBeNull();
    expect(welcomeBackDays({ affection: 90, lastInteractionAt: null }, now)).toBeNull();
  });
});

describe("birthdays", () => {
  it("accepts real dates only, including 29 February", () => {
    for (const [m, d] of [[1, 31], [2, 29], [4, 30], [12, 31]] as const) expect(isValidBirthday(m, d)).toBe(true);
    for (const [m, d] of [[2, 30], [4, 31], [0, 1], [13, 1], [1, 0], [1, 32], [1.5, 1], [1, 1.5], [NaN, 1]] as const) expect(isValidBirthday(m, d)).toBe(false);
    expect(formatBirthday({ month: 5, day: 4 })).toBe("4 May");
  });
  it("uses the day in the given time zone", () => {
    const now = new Date("2026-12-31T19:00:00Z");
    expect(localDay(now, "Asia/Colombo")).toEqual({ year: 2027, month: 1, day: 1, hour: 0 });
    expect(localDay(now, "UTC")).toEqual({ year: 2026, month: 12, day: 31, hour: 19 });
  });
  it("moves 29 February to the 28th outside leap years", () => {
    expect(birthdaysOn({ year: 2027, month: 2, day: 28 })).toEqual([{ month: 2, day: 28 }, { month: 2, day: 29 }]);
    expect(birthdaysOn({ year: 2028, month: 2, day: 28 })).toEqual([{ month: 2, day: 28 }]);
    expect(birthdaysOn({ year: 2028, month: 2, day: 29 })).toEqual([{ month: 2, day: 29 }]);
  });
  it("names everyone in one wish", () => {
    expect(birthdayWish(["1"], 0)).toContain("<@1>!");
    expect(birthdayWish(["1", "2", "3"], 0.999)).toContain("<@1>, <@2> and <@3>");
    for (const pick of [0, 0.3, 0.5, 0.7, 1]) expect(birthdayWish(["1"], pick)).not.toContain("{who}");
  });
  it("posts in the first chat channel, only in modes that use them", () => {
    const s = { ...DEFAULT_REPLY_SETTINGS, chatChannelIds: ["11111", "22222"] };
    expect(birthdayChannel({ ...s, replyMode: "channels_only" })).toBe("11111");
    expect(birthdayChannel({ ...s, replyMode: "mentions" })).toBeNull();
    expect(birthdayChannel({ ...s, replyMode: "off" })).toBeNull();
    expect(birthdayChannel({ replyMode: "channels_only", chatChannelIds: [] })).toBeNull();
  });
});
