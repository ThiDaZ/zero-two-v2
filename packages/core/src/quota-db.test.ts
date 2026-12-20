import { beforeAll, describe, expect, it } from "vitest";
import { messages, users, type Db } from "@zt/db";
import { syncGuild } from "./guilds";
import { hourlyUsage, listQuotaHits, pruneQuotaHits, recordQuotaHit } from "./quota-db";
import { createTestDb } from "./test-db";

const now = new Date("2026-12-19T10:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60_000);

describe("quota DB", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
    await db.insert(users).values([
      { id: "u1", username: "one", displayName: "One" },
      { id: "u2", username: "two" },
    ]);
    await syncGuild(db, { id: "g1", name: "Guild One", icon: null, memberCount: 2, channels: [] });
    const row = (userId: string, guildId: string | null, min: number, role: "user" | "assistant" = "user") => ({
      userId,
      guildId,
      channelId: "c",
      role,
      content: "x",
      createdAt: ago(min),
    });
    await db.insert(messages).values([
      // u1 in g1: 3 replies within the hour (5, 20, 50 min ago) + 1 older (70) + assistant rows (ignored)
      row("u1", "g1", 5),
      row("u1", "g1", 5, "assistant"),
      row("u1", "g1", 20),
      row("u1", "g1", 50),
      row("u1", "g1", 70),
      // u2 in g1: 2 replies
      row("u2", "g1", 10),
      row("u2", "g1", 30),
      // u1 in DMs: 1 reply
      row("u1", null, 15),
    ]);
  });

  it("counts the last hour per member (this server only) and per server", async () => {
    const r = await hourlyUsage(db, { userId: "u1", guildId: "g1", limits: { member: 10, server: 10 }, now });
    expect(r).toEqual({ member: { count: 3, freesAt: null }, server: { count: 5, freesAt: null } });
    const dm = await hourlyUsage(db, { userId: "u1", guildId: null, limits: { member: 10, server: null }, now });
    expect(dm).toEqual({ member: { count: 1, freesAt: null }, server: null });
  });

  it("freesAt = when the limit-th newest reply turns an hour old", async () => {
    // Limit 2: the 2nd newest of u1's replies is 20 min ago → frees in 40 min.
    const r = await hourlyUsage(db, { userId: "u1", guildId: "g1", limits: { member: 2, server: 5 }, now });
    expect(r.member).toEqual({ count: 3, freesAt: new Date(ago(20).getTime() + 3_600_000) });
    // Server limit 5 with 5 replies: the 5th newest is 50 min ago → frees in 10 min.
    expect(r.server).toEqual({ count: 5, freesAt: new Date(ago(50).getTime() + 3_600_000) });
  });

  it("logs hits, groups them for the Usage page, and prunes old ones", async () => {
    await recordQuotaHit(db, { scope: "member", userId: "u1", guildId: "g1", limit: 2 });
    await recordQuotaHit(db, { scope: "member", userId: "u1", guildId: "g1", limit: 2 });
    await recordQuotaHit(db, { scope: "server", userId: "u2", guildId: "g1", limit: 5 });
    await recordQuotaHit(db, { scope: "server", userId: "u1", guildId: "g1", limit: 5 });
    const rows = await listQuotaHits(db, 7, new Date(Date.now() + 1000));
    expect(rows.map((r) => [r.scope, r.guildName, r.userName, r.hits]).sort()).toEqual([
      ["member", "Guild One", "One", 2],
      ["server", "Guild One", null, 2],
    ]);
    expect(await pruneQuotaHits(db, 30, new Date(Date.now() + 31 * 86_400_000))).toBe(4);
  });
});
