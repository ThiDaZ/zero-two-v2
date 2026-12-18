import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@zt/db";
import { botIdFromToken, claimLease, getLease, releaseLease } from "./lease";
import { createTestDb } from "./test-db";

const t0 = new Date("2026-12-18T10:00:00Z");
const at = (s: number) => new Date(t0.getTime() + s * 1000);

describe("bot lease", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
  });

  it("first claim wins; a second process waits while it's held", async () => {
    expect(await claimLease(db, { key: "app1", holder: "old", host: "render", now: at(0) })).toBe(true);
    expect(await claimLease(db, { key: "app1", holder: "new", now: at(10) })).toBe(false);
    expect((await getLease(db, "app1"))?.holder).toBe("old");
  });

  it("the holder renews and keeps its acquired time", async () => {
    expect(await claimLease(db, { key: "app1", holder: "old", now: at(30) })).toBe(true);
    const l = await getLease(db, "app1");
    expect(l?.acquiredAt.toISOString()).toBe(at(0).toISOString());
    expect(l?.expiresAt.toISOString()).toBe(at(75).toISOString()); // 30s + 45s TTL
  });

  it("an expired lease (crashed holder) is taken over", async () => {
    expect(await claimLease(db, { key: "app1", holder: "new", now: at(74) })).toBe(false);
    expect(await claimLease(db, { key: "app1", holder: "new", now: at(76) })).toBe(true);
    const l = await getLease(db, "app1");
    expect(l).toMatchObject({ holder: "new", host: null });
    expect(l?.acquiredAt.toISOString()).toBe(at(76).toISOString());
    // The old one finds out on its next renewal.
    expect(await claimLease(db, { key: "app1", holder: "old", now: at(80) })).toBe(false);
  });

  it("release hands over immediately; only the holder can release", async () => {
    await releaseLease(db, "app1", "old"); // not the holder: no effect
    expect((await getLease(db, "app1"))?.holder).toBe("new");
    await releaseLease(db, "app1", "new");
    expect(await getLease(db, "app1")).toBeNull();
    expect(await claimLease(db, { key: "app1", holder: "next", now: at(81) })).toBe(true);
  });

  it("different Discord apps (prod vs dev bot) don't block each other", async () => {
    expect(await claimLease(db, { key: "app2", holder: "dev", now: at(81) })).toBe(true);
  });

  it("racing claims: exactly one wins", async () => {
    const wins = await Promise.all(["a", "b", "c", "d"].map((h) => claimLease(db, { key: "race", holder: h, now: at(0) })));
    expect(wins.filter(Boolean)).toHaveLength(1);
  });
});

describe("botIdFromToken", () => {
  it("reads the id from the token's first segment", () => {
    const id = "876460705027608616";
    const fake = `${Buffer.from(id).toString("base64").replace(/=+$/, "")}.XXXXXX.not-a-real-secret`;
    expect(botIdFromToken(fake)).toBe(id);
  });

  it("returns null for anything that isn't a bot token", () => {
    for (const t of ["", "abc", "a.b.c", `${Buffer.from("hello").toString("base64")}.x.y`]) expect(botIdFromToken(t)).toBeNull();
  });
});
