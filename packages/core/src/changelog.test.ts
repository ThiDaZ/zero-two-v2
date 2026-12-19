import { describe, expect, it } from "vitest";
import { normalizeVersion, parseChangelog, releaseAnnouncement } from "./changelog";

const MD = `# Changelog

What's new for members. Newest first.

## 2.4.0 - She can see images
- Send her a picture and she'll react.
- **Bold** stays.

<!-- dev: switched to gemma-4 vision, see #31 -->

## [v2.3.1]
- Small fixes.

## Unreleased
- not a version, ignored

## 2.3.0 — Announcements
- Server news in one place.
`;

describe("parseChangelog", () => {
  it("reads versions, titles and bodies; hides HTML comments; skips non-version headings", () => {
    expect(parseChangelog(MD)).toEqual([
      { version: "2.4.0", title: "She can see images", body: "- Send her a picture and she'll react.\n- **Bold** stays." },
      { version: "2.3.1", title: null, body: "- Small fixes." },
      { version: "2.3.0", title: "Announcements", body: "- Server news in one place." },
    ]);
  });

  it("handles CRLF and an empty file", () => {
    expect(parseChangelog("## 1.0.0 - A\r\n- b\r\n")).toEqual([{ version: "1.0.0", title: "A", body: "- b" }]);
    expect(parseChangelog("")).toEqual([]);
  });
});

describe("releaseAnnouncement", () => {
  it("builds an update for the running version (with or without a leading v)", () => {
    for (const v of ["2.4.0", "v2.4.0"]) {
      expect(releaseAnnouncement(MD, v)).toEqual({
        ok: true,
        value: {
          kind: "update",
          title: "She can see images",
          body: "- Send her a picture and she'll react.\n- **Bold** stays.",
          version: "2.4.0",
          sendAt: null,
          backOnline: false,
          backMessage: null,
        },
      });
    }
    expect(releaseAnnouncement(MD, "2.3.1")).toMatchObject({ ok: true, value: { title: "What's new" } });
  });

  it("explains a missing, empty or too-long section", () => {
    expect(releaseAnnouncement(MD, "9.9.9")).toEqual({ ok: false, error: 'CHANGELOG.md has no "## 9.9.9" section.' });
    expect(releaseAnnouncement("## 1.0.0 - x\n<!-- only a comment -->", "1.0.0")).toEqual({ ok: false, error: "The 1.0.0 section in CHANGELOG.md is empty." });
    expect(releaseAnnouncement(`## 1.0.0 - x\n${"a".repeat(1700)}`, "1.0.0")).toMatchObject({ ok: false, error: expect.stringContaining("at most 1600") });
  });

  it("normalizes versions", () => {
    expect(normalizeVersion(" v2.0.0 ")).toBe("2.0.0");
  });
});
