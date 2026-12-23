import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loginAttempts, type Db } from "@zt/db";
import { LOGIN_WINDOW_MS, MAX_LOGIN_ATTEMPTS, clearLoginAttempts, takeLoginAttempt } from "./login-throttle";
import { createTestDb } from "./test-db";

const start = new Date(Date.UTC(2026, 11, 23, 10));
const after = (ms: number) => new Date(start.getTime() + ms);

describe("login throttle", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
  });
  beforeEach(async () => {
    await db.delete(loginAttempts);
  });

  const useUp = async (key: string) => {
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) expect(await takeLoginAttempt(db, key, after(i))).toBe(0);
  };

  it(`allows ${MAX_LOGIN_ATTEMPTS} tries, then locks that IP only`, async () => {
    await useUp("203.0.113.1");
    expect(await takeLoginAttempt(db, "203.0.113.1", after(60_000))).toBe(LOGIN_WINDOW_MS - 60_000);
    expect(await takeLoginAttempt(db, "203.0.113.2", after(60_000))).toBe(0);
  });

  it("trying while locked doesn't extend the lock, and a new window starts fresh", async () => {
    await useUp("203.0.113.1");
    for (let i = 0; i < 10; i++) await takeLoginAttempt(db, "203.0.113.1", after(LOGIN_WINDOW_MS - 1000));
    expect(await takeLoginAttempt(db, "203.0.113.1", after(LOGIN_WINDOW_MS - 1))).toBe(1);
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) expect(await takeLoginAttempt(db, "203.0.113.1", after(LOGIN_WINDOW_MS))).toBe(0);
    expect(await takeLoginAttempt(db, "203.0.113.1", after(LOGIN_WINDOW_MS))).toBe(LOGIN_WINDOW_MS);
  });

  it("parallel guesses can't get past the limit", async () => {
    const waits = await Promise.all(Array.from({ length: 20 }, () => takeLoginAttempt(db, "203.0.113.1", start)));
    expect(waits.filter((ms) => ms === 0)).toHaveLength(MAX_LOGIN_ATTEMPTS);
  });

  it("a successful login resets the count", async () => {
    await useUp("203.0.113.1");
    await clearLoginAttempts(db, "203.0.113.1");
    await useUp("203.0.113.1");
  });

  it("deletes finished windows of other IPs, not running ones", async () => {
    await takeLoginAttempt(db, "old", start);
    await takeLoginAttempt(db, "running", after(60_000));
    await takeLoginAttempt(db, "new", after(LOGIN_WINDOW_MS));
    expect((await db.select().from(loginAttempts)).map((r) => r.key).sort()).toEqual(["new", "running"]);
  });
});
