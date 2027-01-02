import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@zt/db";
import { claimWelcome, getServerSettings, releaseWelcome, setManagerRole, syncGuild } from "./guilds";
import { WELCOME_WINDOW_MS, canSetUp, managerRoleError, welcomeIsFresh } from "./server-setup";
import { createTestDb } from "./test-db";

const MOD = "55555";

describe("canSetUp", () => {
  it("Manage Server always, the mod role only when it's the picked one", () => {
    expect(canSetUp({ manageServer: true, roleIds: [] }, null)).toBe(true);
    expect(canSetUp({ manageServer: false, roleIds: [MOD] }, MOD)).toBe(true);
    expect(canSetUp({ manageServer: false, roleIds: [MOD] }, "66666")).toBe(false);
    expect(canSetUp({ manageServer: false, roleIds: [MOD] }, null)).toBe(false);
    expect(canSetUp({ manageServer: false, roleIds: [] }, MOD)).toBe(false);
  });
});

describe("managerRoleError", () => {
  it("refuses @everyone and junk", () => {
    expect(managerRoleError("11111", "11111")).toContain("@everyone");
    expect(managerRoleError("11111", "abc")).toBeTruthy();
    expect(managerRoleError("11111", MOD)).toBeNull();
    expect(managerRoleError("11111", null)).toBeNull();
  });
});

describe("welcomeIsFresh", () => {
  it("only shortly after joining", () => {
    const now = Date.UTC(2026, 0, 10);
    expect(welcomeIsFresh(new Date(now - 60_000), now)).toBe(true);
    expect(welcomeIsFresh(new Date(now - WELCOME_WINDOW_MS), now)).toBe(false);
    expect(welcomeIsFresh(null, now)).toBe(false);
  });
});

describe("server setup DB", () => {
  let db: Db;
  const join = (id: string) => syncGuild(db, { id, name: "Test", icon: null, memberCount: 1, channels: [] });
  beforeAll(async () => {
    db = await createTestDb();
    await join("11111");
    await join("22222");
  });

  it("saves and clears the mod role, for that server only", async () => {
    expect(await setManagerRole(db, "11111", MOD)).toEqual({ ok: true });
    expect((await getServerSettings(db, "11111"))?.managerRoleId).toBe(MOD);
    expect((await getServerSettings(db, "22222"))?.managerRoleId).toBeNull();
    expect((await setManagerRole(db, "11111", "11111")).ok).toBe(false);
    expect((await getServerSettings(db, "11111"))?.managerRoleId).toBe(MOD);
    expect(await setManagerRole(db, "11111", null)).toEqual({ ok: true });
    expect((await getServerSettings(db, "11111"))?.managerRoleId).toBeNull();
    expect((await setManagerRole(db, "99999", MOD)).ok).toBe(false);
  });

  it("welcomes once, also after a re-sync, unless posting failed", async () => {
    expect(await claimWelcome(db, "11111")).toBe(true);
    await join("11111");
    expect(await claimWelcome(db, "11111")).toBe(false);
    await releaseWelcome(db, "11111");
    expect(await claimWelcome(db, "11111")).toBe(true);
    expect(await claimWelcome(db, "99999")).toBe(false);
  });
});
