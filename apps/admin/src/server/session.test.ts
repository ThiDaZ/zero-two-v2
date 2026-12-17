import { describe, expect, it } from "vitest";
import { LoginThrottle, MAX_FAILURES, WINDOW_MS } from "./rateLimit";
import {
  SESSION_MAX_AGE_S,
  checkCredentials,
  createSessionToken,
  readAdminConfig,
  safeNextPath,
  verifySessionToken,
  type AdminConfig,
} from "./session";

const cfg: AdminConfig = { user: "admin", password: "honey-and-bread", secret: "s".repeat(32) };

describe("readAdminConfig", () => {
  it("locks the admin without a password or with a short secret", () => {
    expect(readAdminConfig({ ADMIN_SESSION_SECRET: "s".repeat(32) })).toBeNull();
    expect(readAdminConfig({ ADMIN_PASSWORD: "x", ADMIN_SESSION_SECRET: "short" })).toBeNull();
  });
  it("defaults the username to admin", () => {
    expect(readAdminConfig({ ADMIN_PASSWORD: "x", ADMIN_SESSION_SECRET: "s".repeat(32) })?.user).toBe("admin");
  });
});

describe("credentials", () => {
  it("needs both username and password to match", () => {
    expect(checkCredentials(cfg, "admin", "honey-and-bread")).toBe(true);
    expect(checkCredentials(cfg, "admin", "wrong")).toBe(false);
    expect(checkCredentials(cfg, "Admin", "honey-and-bread")).toBe(false);
    expect(checkCredentials(cfg, "", "")).toBe(false);
  });
});

describe("session token", () => {
  const now = Date.UTC(2026, 11, 17);

  it("verifies a fresh token", () => {
    expect(verifySessionToken(cfg, createSessionToken(cfg, now), now)).toBe(true);
  });

  it("expires after 7 days", () => {
    const t = createSessionToken(cfg, now);
    expect(verifySessionToken(cfg, t, now + (SESSION_MAX_AGE_S - 1) * 1000)).toBe(true);
    expect(verifySessionToken(cfg, t, now + SESSION_MAX_AGE_S * 1000)).toBe(false);
  });

  it("rejects tampered payloads, wrong secrets and junk", () => {
    const t = createSessionToken(cfg, now);
    const [, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "admin", exp: 9_999_999_999, v: "x" })).toString("base64url");
    expect(verifySessionToken(cfg, `${forged}.${sig}`, now)).toBe(false);
    expect(verifySessionToken({ ...cfg, secret: "t".repeat(32) }, t, now)).toBe(false);
    for (const junk of [undefined, "", "abc", "a.b.c", ".sig", `${t}x`]) expect(verifySessionToken(cfg, junk, now)).toBe(false);
  });

  it("is invalidated by changing the password or username", () => {
    const t = createSessionToken(cfg, now);
    expect(verifySessionToken({ ...cfg, password: "new-password" }, t, now)).toBe(false);
    expect(verifySessionToken({ ...cfg, user: "thidas" }, t, now)).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("keeps same-site paths", () => {
    expect(safeNextPath("/users/123?tab=memories")).toBe("/users/123?tab=memories");
  });
  it("blocks open redirects and login loops", () => {
    for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "users", "/login", "/login?next=/x", undefined, 42]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });
});

describe("LoginThrottle", () => {
  it(`blocks after ${MAX_FAILURES} failures until the window ends`, () => {
    const t = new LoginThrottle();
    const now = 1_000_000;
    for (let i = 0; i < MAX_FAILURES - 1; i++) t.recordFailure("ip", now);
    expect(t.retryAfterMs("ip", now)).toBe(0);
    t.recordFailure("ip", now);
    expect(t.retryAfterMs("ip", now)).toBe(WINDOW_MS);
    expect(t.retryAfterMs("other-ip", now)).toBe(0);
    expect(t.retryAfterMs("ip", now + WINDOW_MS)).toBe(0);
  });
  it("resets on successful login", () => {
    const t = new LoginThrottle();
    for (let i = 0; i < MAX_FAILURES; i++) t.recordFailure("ip");
    t.reset("ip");
    expect(t.retryAfterMs("ip")).toBe(0);
  });
});
