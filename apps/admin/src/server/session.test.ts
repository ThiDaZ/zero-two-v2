import { describe, expect, it } from "vitest";
import { checkCredentials, credentialVersion, readAuthConfig, safeNextPath, type PasswordConfig } from "./session";

const cfg: PasswordConfig = { user: "admin", password: "honey-and-bread", secret: "s".repeat(32) };

describe("readAuthConfig", () => {
  const password = { ADMIN_PASSWORD: "x", ADMIN_SESSION_SECRET: "s".repeat(32) };
  const discord = {
    DISCORD_CLIENT_ID: "000000000000000001",
    DISCORD_CLIENT_SECRET: "shh",
    ADMIN_OWNER_DISCORD_ID: "000000000000000042",
  };

  it("password login stays on until Discord login is fully set up", () => {
    expect(readAuthConfig(password)).toMatchObject({ discord: null, password: { user: "admin" } });
    for (const missing of Object.keys(discord)) {
      const cfg = readAuthConfig({ ...password, ...discord, [missing]: "" });
      expect(cfg.discord, missing).toBeNull();
      expect(cfg.password, missing).not.toBeNull();
    }
  });
  it("with Discord login set up, the password works only when switched on", () => {
    expect(readAuthConfig({ ...password, ...discord })).toMatchObject({ discord: { ownerId: "000000000000000042" }, password: null });
    for (const off of ["", "off", "false"]) expect(readAuthConfig({ ...password, ...discord, ADMIN_PASSWORD_LOGIN: off }).password).toBeNull();
    expect(readAuthConfig({ ...password, ...discord, ADMIN_PASSWORD_LOGIN: " On " }).password).not.toBeNull();
  });
  it("needs a password and a long secret, and real Discord IDs", () => {
    expect(readAuthConfig({})).toEqual({ discord: null, password: null });
    expect(readAuthConfig({ ADMIN_SESSION_SECRET: "s".repeat(32) }).password).toBeNull();
    expect(readAuthConfig({ ADMIN_PASSWORD: "x", ADMIN_SESSION_SECRET: "short" }).password).toBeNull();
    expect(readAuthConfig({ ...discord, ADMIN_OWNER_DISCORD_ID: "daniel" }).discord).toBeNull();
  });
});

describe("credentials", () => {
  it("needs both username and password to match", () => {
    expect(checkCredentials(cfg, "admin", "honey-and-bread")).toBe(true);
    expect(checkCredentials(cfg, "admin", "wrong")).toBe(false);
    expect(checkCredentials(cfg, "Admin", "honey-and-bread")).toBe(false);
    expect(checkCredentials(cfg, "", "")).toBe(false);
  });
  it("the fingerprint changes with the username, password or secret", () => {
    const v = credentialVersion(cfg);
    expect(credentialVersion({ ...cfg })).toBe(v);
    for (const change of [{ user: "daniel" }, { password: "new-password" }, { secret: "t".repeat(32) }]) {
      expect(credentialVersion({ ...cfg, ...change })).not.toBe(v);
    }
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
