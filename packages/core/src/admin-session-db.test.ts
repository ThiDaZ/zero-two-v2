import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { adminSessions, adminUsers, eq, type Db } from "@zt/db";
import { SESSION_IDLE_MS, SESSION_MAX_MS, SESSION_TOUCH_MS } from "./admin-session";
import {
  createAdminSession,
  endAdminSession,
  endOtherAdminSessions,
  getAdminSession,
  listAdminSessions,
  signInDiscordAdmin,
  type AdminAccess,
} from "./admin-session-db";
import { createTestDb } from "./test-db";

const OWNER = "000000000000000042";
const STRANGER = "000000000000000043";
const access: AdminAccess = { ownerDiscordId: OWNER, credentialVersion: "v1" };
const start = new Date(Date.UTC(2026, 11, 23, 10));
const after = (ms: number) => new Date(start.getTime() + ms);

describe("admin sessions", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
  });
  beforeEach(async () => {
    await db.delete(adminSessions);
    await db.delete(adminUsers);
  });

  const signIn = (discordId = OWNER, name = "Daniel") => signInDiscordAdmin(db, { discordId, name, ownerDiscordId: OWNER }, start);
  const discordSession = async (now = start) =>
    createAdminSession(db, { method: "discord", adminUserId: (await signIn())!.id, device: "Firefox on Linux" }, now);
  const passwordSession = (now = start) =>
    createAdminSession(db, { method: "password", credentialVersion: "v1", device: "Chrome on Android" }, now);

  it("lets only the owner in and stores nothing for anyone else", async () => {
    expect(await signIn(STRANGER)).toBeNull();
    expect(await signInDiscordAdmin(db, { discordId: OWNER, name: "x", ownerDiscordId: null })).toBeNull();
    expect(await db.select().from(adminUsers)).toEqual([]);

    const first = await signIn();
    const again = await signIn(OWNER, "Kenji");
    expect(again).toMatchObject({ id: first!.id, name: "Kenji", role: "owner" });
  });

  it("finds a session by its token and stores only the hash", async () => {
    const token = await discordSession();
    expect(await getAdminSession(db, token, access, start)).toMatchObject({ method: "discord", role: "owner", name: "Daniel", device: "Firefox on Linux" });
    expect(JSON.stringify(await db.select().from(adminSessions))).not.toContain(token);
    for (const bad of [undefined, "", "a".repeat(43)]) expect(await getAdminSession(db, bad, access, start)).toBeNull();
  });

  it("a password session is the owner without a user row", async () => {
    expect(await getAdminSession(db, await passwordSession(), access, start)).toMatchObject({ method: "password", role: "owner", name: null });
  });

  it("ends after the idle time", async () => {
    const token = await discordSession();
    expect(await getAdminSession(db, token, access, after(SESSION_IDLE_MS))).toBeNull();
    // Being used just before that keeps it alive.
    expect(await getAdminSession(db, token, access, after(SESSION_IDLE_MS - 1))).not.toBeNull();
    expect(await getAdminSession(db, token, access, after(SESSION_IDLE_MS + 1))).not.toBeNull();
  });

  it("ends after the maximum time even when used daily", async () => {
    const token = await discordSession();
    const day = 24 * 60 * 60 * 1000;
    for (let t = day; t < SESSION_MAX_MS; t += day) expect(await getAdminSession(db, token, access, after(t))).not.toBeNull();
    expect(await getAdminSession(db, token, access, after(SESSION_MAX_MS))).toBeNull();
  });

  it("saves last active only every few minutes", async () => {
    const token = await discordSession();
    const lastSeen = async () => (await db.select().from(adminSessions))[0]!.lastSeenAt;
    await getAdminSession(db, token, access, after(SESSION_TOUCH_MS - 1));
    expect(await lastSeen()).toEqual(start);
    await getAdminSession(db, token, access, after(SESSION_TOUCH_MS));
    expect(await lastSeen()).toEqual(after(SESSION_TOUCH_MS));
  });

  it("stops working when its login is no longer allowed", async () => {
    const discord = await discordSession();
    const password = await passwordSession();
    const works = async (token: string, a: AdminAccess) => !!(await getAdminSession(db, token, a, start));

    expect(await works(discord, { ...access, ownerDiscordId: STRANGER })).toBe(false);
    expect(await works(discord, { ...access, ownerDiscordId: null })).toBe(false);
    expect(await works(password, { ...access, credentialVersion: "v2" })).toBe(false);
    expect(await works(password, { ...access, credentialVersion: null })).toBe(false);
    // Turning one method off leaves the other alone.
    expect(await works(discord, { ...access, credentialVersion: null })).toBe(true);
    expect(await works(password, { ...access, ownerDiscordId: null })).toBe(true);
  });

  it("disabling a user ends their sessions and blocks new logins", async () => {
    const token = await discordSession();
    await db.update(adminUsers).set({ disabledAt: start }).where(eq(adminUsers.discordId, OWNER));
    expect(await getAdminSession(db, token, access, start)).toBeNull();
    expect(await signIn()).toBeNull();
  });

  it("lists live sessions, ends one, and ends all others", async () => {
    const a = await discordSession();
    const b = await passwordSession(after(1000));
    const c = await discordSession(after(2000));
    const now = after(3000);
    const idOf = async (t: string) => (await getAdminSession(db, t, access, now))!.id;
    const [ida, idb, idc] = [await idOf(a), await idOf(b), await idOf(c)];

    expect((await listAdminSessions(db, access, now)).map((s) => s.id)).toEqual([idc, idb, ida]);
    expect((await listAdminSessions(db, { ...access, credentialVersion: "v2" }, now)).map((s) => s.id)).toEqual([idc, ida]);

    await endAdminSession(db, idb);
    expect(await getAdminSession(db, b, access, now)).toBeNull();
    await endOtherAdminSessions(db, ida);
    expect(await getAdminSession(db, c, access, now)).toBeNull();
    expect(await getAdminSession(db, a, access, now)).not.toBeNull();
  });

  it("a new login deletes expired sessions", async () => {
    await discordSession();
    await passwordSession(after(SESSION_IDLE_MS));
    expect((await db.select().from(adminSessions)).map((s) => s.method)).toEqual(["password"]);
  });

  it("the database refuses a session without a login behind it", async () => {
    const row = { tokenHash: "x", device: "x", expiresAt: start };
    await expect(db.insert(adminSessions).values({ ...row, method: "discord" })).rejects.toThrow();
    await expect(db.insert(adminSessions).values({ ...row, method: "password" })).rejects.toThrow();
  });
});
