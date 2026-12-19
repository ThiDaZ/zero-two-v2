import { describe, expect, it } from "vitest";
import { DEFAULT_BACK_MESSAGE, formatAnnouncement, formatBackOnline, validateAnnouncement } from "./announcements";

const now = new Date("2026-12-18T10:00:00Z");
const base = { kind: "notice", title: "Hello", body: "Something new.", version: "", sendAt: null, backOnline: false, backMessage: "" };

describe("validateAnnouncement", () => {
  it("accepts a notice and trims", () => {
    expect(validateAnnouncement({ ...base, title: "  Hello  ", body: " hi\r\nthere " }, now)).toEqual({
      ok: true,
      value: { kind: "notice", title: "Hello", body: "hi\nthere", version: null, sendAt: null, backOnline: false, backMessage: null },
    });
  });

  it("updates need a version like 2.3.0", () => {
    expect(validateAnnouncement({ ...base, kind: "update" }, now)).toEqual({ ok: false, error: "Add the version, e.g. 2.3.0." });
    for (const v of ["2.3.0", "v2.3", "3", "2.3.0-beta.1"]) expect(validateAnnouncement({ ...base, kind: "update", version: v }, now).ok).toBe(true);
    for (const v of ["latest", "2..3", "<b>"]) expect(validateAnnouncement({ ...base, kind: "update", version: v }, now).ok).toBe(false);
  });

  it("back online only for maintenance, with a default message", () => {
    const m = validateAnnouncement({ ...base, kind: "maintenance", backOnline: true }, now);
    expect(m).toMatchObject({ ok: true, value: { backOnline: true, backMessage: DEFAULT_BACK_MESSAGE } });
    expect(validateAnnouncement({ ...base, backOnline: true }, now)).toMatchObject({ ok: true, value: { backOnline: false, backMessage: null } });
  });

  it("rejects empty, too long and multi-line titles", () => {
    expect(validateAnnouncement({ ...base, title: "" }, now)).toEqual({ ok: false, error: "Add a title." });
    expect(validateAnnouncement({ ...base, title: "a\nb" }, now).ok).toBe(false);
    expect(validateAnnouncement({ ...base, title: "x".repeat(101) }, now).ok).toBe(false);
    expect(validateAnnouncement({ ...base, body: "x".repeat(1601) }, now).ok).toBe(false);
    expect(validateAnnouncement({ ...base, kind: "spam" }, now)).toEqual({ ok: false, error: "Pick a type." });
  });

  it("schedules: future up to 30 days; not the past", () => {
    expect(validateAnnouncement({ ...base, sendAt: "2026-12-18T12:00:00Z" }, now)).toMatchObject({ ok: true, value: { sendAt: new Date("2026-12-18T12:00:00Z") } });
    expect(validateAnnouncement({ ...base, sendAt: "2026-12-18T09:00:00Z" }, now).ok).toBe(false);
    expect(validateAnnouncement({ ...base, sendAt: "2027-02-01T00:00:00Z" }, now).ok).toBe(false);
    expect(validateAnnouncement({ ...base, sendAt: "nope" }, now).ok).toBe(false);
  });
});

describe("formatAnnouncement", () => {
  it("formats each kind and stays under Discord's 2000 characters", () => {
    expect(formatAnnouncement({ kind: "update", title: "Images!", body: "She can see pictures.", version: "2.3.0", backOnline: false })).toBe(
      "✨ **Update v2.3.0: Images!**\nShe can see pictures.",
    );
    expect(formatAnnouncement({ kind: "update", title: "x", body: "y", version: "v2.3.0", backOnline: false })).toContain("Update v2.3.0:");
    expect(formatAnnouncement({ kind: "maintenance", title: "Tonight 10 PM", body: "About 10 minutes.", version: null, backOnline: true })).toBe(
      "🛠️ **Maintenance: Tonight 10 PM**\nAbout 10 minutes.\n\n-# I'll post here when I'm back.",
    );
    expect(formatAnnouncement({ kind: "notice", title: "t", body: "x".repeat(1600), version: null, backOnline: false }).length).toBeLessThanOrEqual(2000);
    expect(formatBackOnline(null)).toBe(`✅ **Back online**\n${DEFAULT_BACK_MESSAGE}`);
  });
});
