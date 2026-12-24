import { describe, expect, it } from "vitest";
import { deviceLabel, hashSessionToken, looksLikeSessionToken, newSessionToken } from "./admin-session";

describe("session tokens", () => {
  it("are random, well-formed and stored as a hash", () => {
    const a = newSessionToken();
    expect(newSessionToken()).not.toBe(a);
    expect(looksLikeSessionToken(a)).toBe(true);
    expect(hashSessionToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSessionToken(a)).toBe(hashSessionToken(a));
  });
  it("rejects junk before it reaches the database", () => {
    for (const junk of [undefined, "", "abc", "a".repeat(42), "a".repeat(44), `${"a".repeat(42)}'`, "a".repeat(5000)]) {
      expect(looksLikeSessionToken(junk)).toBe(false);
    }
  });
});

describe("deviceLabel", () => {
  const chrome = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
  it.each([
    [`Mozilla/5.0 (X11; Linux x86_64) ${chrome}`, "Chrome on Linux"],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Edg/140.0.0.0`, "Edge on Windows"],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} OPR/120.0.0.0`, "Opera on Windows"],
    [`Mozilla/5.0 (Linux; Android 10; K) ${chrome}`, "Chrome on Android"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox on Linux"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", "Safari on Mac"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "Safari on iPhone"],
    ["curl/8.0", "Unknown device"],
    [null, "Unknown device"],
  ])("%s", (ua, label) => expect(deviceLabel(ua)).toBe(label));
});
