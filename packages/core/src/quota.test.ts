import { describe, expect, it } from "vitest";
import {
  DEFAULT_MEMBER_HOURLY_LIMIT,
  DEFAULT_SERVER_HOURLY_LIMIT,
  checkQuota,
  effectiveLimits,
  quotaNotice,
  waitText,
} from "./quota";

const now = new Date("2026-12-19T10:00:00Z");
const at = (min: number) => new Date(now.getTime() + min * 60_000);
const u = (count: number, freesAt: Date | null = null) => ({ count, freesAt });

describe("effectiveLimits", () => {
  it("uses defaults, server overrides, and no server limit in DMs", () => {
    expect(effectiveLimits(null, true)).toEqual({ member: DEFAULT_MEMBER_HOURLY_LIMIT, server: DEFAULT_SERVER_HOURLY_LIMIT });
    expect(effectiveLimits({ memberHourlyLimit: 5, serverHourlyLimit: null }, true)).toEqual({ member: 5, server: DEFAULT_SERVER_HOURLY_LIMIT });
    expect(effectiveLimits({ memberHourlyLimit: 5, serverHourlyLimit: 50 }, false)).toEqual({ member: 5, server: null });
  });
});

describe("checkQuota", () => {
  const limits = { member: 3, server: 10 };
  it("allows under the limits", () => {
    expect(checkQuota({ member: u(2), server: u(9) }, limits, now)).toEqual({ ok: true });
    expect(checkQuota({ member: u(2), server: null }, { member: 3, server: null }, now)).toEqual({ ok: true });
  });
  it("member limit first, then server; retryAt from freesAt", () => {
    expect(checkQuota({ member: u(3, at(12)), server: u(10, at(5)) }, limits, now)).toEqual({ ok: false, scope: "member", limit: 3, retryAt: at(12) });
    expect(checkQuota({ member: u(1), server: u(10, at(5)) }, limits, now)).toEqual({ ok: false, scope: "server", limit: 10, retryAt: at(5) });
    // No freesAt (shouldn't happen): assume a full hour.
    expect(checkQuota({ member: u(4), server: null }, limits, now)).toMatchObject({ ok: false, retryAt: at(60) });
  });
});

describe("notice wording", () => {
  it("rounds the wait up to whole minutes", () => {
    expect(waitText(new Date(now.getTime() + 5_000), now)).toBe("a minute");
    expect(waitText(at(11.2), now)).toBe("12 minutes");
    expect(waitText(at(60), now)).toBe("an hour");
    expect(waitText(at(-3), now)).toBe("a minute");
  });
  it("is in character, includes the wait, and is stable per seed", () => {
    const a = quotaNotice("member", at(7), "123", now);
    expect(a).toContain("7 minutes");
    expect(quotaNotice("member", at(7), "123", now)).toBe(a);
    expect(quotaNotice("server", at(7), "123", now)).toContain("7 minutes");
    expect(new Set(["1", "2", "3", "4", "5", "6"].map((s) => quotaNotice("server", at(7), s, now))).size).toBeGreaterThan(1);
    expect(a).not.toMatch(/@everyone|@here|quota|rate limit|API/i);
  });
});
