import { beforeAll, describe, expect, it } from "vitest";
import { aiCalls, messages, users, type Db } from "@zt/db";
import { budgetDecision, currentSpend, getBudgetStatus, getGlobalBudget, getServerLimitDetails, setGlobalBudget, spendByServer, spendSince } from "./budget-db";
import { syncGuild } from "./guilds";
import { createTestDb } from "./test-db";
import { estimateCost } from "./usage";

const now = new Date("2026-12-19T10:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60_000);
const LITE = "gemini-3.1-flash-lite";
const call = (over: Partial<typeof aiCalls.$inferInsert>) => ({
  model: LITE,
  ok: true,
  inputTokens: 1_000_000,
  outputTokens: 0,
  latencyMs: 1,
  requestId: "r",
  ...over,
});

describe("budget DB", () => {
  let db: Db;
  const lite1M = estimateCost(LITE, 1_000_000, 0)!; // $0.25 at today's prices
  beforeAll(async () => {
    db = await createTestDb();
    await db.insert(users).values([
      { id: "u1", username: "one", displayName: "One" },
      { id: "u2", username: "two" },
    ]);
    await syncGuild(db, { id: "g1", name: "Guild One", icon: null, memberCount: 2, channels: [] });
    await db.insert(aiCalls).values([
      call({ guildId: "g1", userId: "u1", createdAt: ago(10) }), // g1, last hour
      call({ guildId: null, userId: "u2", createdAt: ago(30) }), // DM, last hour
      call({ guildId: "g1", userId: "u1", createdAt: ago(300) }), // g1, today only
      call({ model: "gemma-4-26b-a4b-it", guildId: "g1", createdAt: ago(5) }), // free
      call({ model: "mystery-model", guildId: "g1", createdAt: ago(5) }), // unknown price
      call({ guildId: "g1", createdAt: ago(60 * 30) }), // older than a day
      call({ model: "gemma-4-26b-a4b-it", createdAt: ago(20) }), // before migration 0013: no server, no member
    ]);
    const msg = (userId: string, min: number) => ({ userId, guildId: "g1", channelId: "c", role: "user" as const, content: "x", createdAt: ago(min) });
    await db.insert(messages).values([msg("u1", 5), msg("u1", 15), msg("u1", 25), msg("u2", 35)]);
  });

  it("sums estimated spend per window, per server, and flags unknown prices", async () => {
    expect(await spendSince(db, ago(60))).toEqual({ usd: 2 * lite1M, unpriced: ["mystery-model"] });
    expect((await spendSince(db, ago(60), "g1")).usd).toBeCloseTo(lite1M);
    expect(await currentSpend(db, "g1", now)).toEqual({ hour: 2 * lite1M, day: 3 * lite1M, serverHour: lite1M });
    expect((await currentSpend(db, null, now)).serverHour).toBeNull();
  });

  it("global budget: column defaults, then saved values; decides free-only", async () => {
    expect(await getGlobalBudget(db)).toEqual({ hourly: 0.1, daily: 1 });
    // $0.50 spent this hour > $0.10 cap
    expect(await budgetDecision(db, { guildId: "g1", serverHourlyBudgetUsd: null, now })).toMatchObject({ freeOnly: true, reason: "hourly" });
    await setGlobalBudget(db, { hourly: null, daily: null });
    expect(await budgetDecision(db, { guildId: "g1", serverHourlyBudgetUsd: null, now })).toEqual({ freeOnly: false });
    expect(await budgetDecision(db, { guildId: "g1", serverHourlyBudgetUsd: 0.2, now })).toMatchObject({ freeOnly: true, reason: "server" });
    expect(await budgetDecision(db, { guildId: null, serverHourlyBudgetUsd: 0.2, now })).toEqual({ freeOnly: false });
    await setGlobalBudget(db, { hourly: 5, daily: 10 });
    expect(await getBudgetStatus(db, now)).toMatchObject({ caps: { hourly: 5, daily: 10 }, spend: { hour: 2 * lite1M, day: 3 * lite1M }, decision: { freeOnly: false } });
  });

  it("server details: replies vs limit, top members, cost; per-server spend", async () => {
    const d = await getServerLimitDetails(db, "g1", { memberHourlyLimit: null, serverHourlyLimit: 4, serverHourlyBudgetUsd: 0.3 }, now);
    expect(d.replies).toEqual({ count: 4, freesAt: new Date(ago(35).getTime() + 3_600_000), limit: 4, isDefault: false });
    expect(d.memberLimit).toEqual({ limit: 30, isDefault: true });
    expect(d.topMembers).toEqual([
      { userId: "u1", name: "One", count: 3 },
      { userId: "u2", name: "two", count: 1 },
    ]);
    expect(d.cost.hour).toBeCloseTo(lite1M);
    expect(d.cost.day).toBeCloseTo(2 * lite1M);
    expect(d.budget).toBe(0.3);
    const by = await spendByServer(db, now);
    expect(by.map((r) => [r.kind, r.guildName, Number(r.usd.toFixed(4))])).toEqual([
      ["server", "Guild One", Number((2 * lite1M).toFixed(4))],
      ["dm", null, Number(lite1M.toFixed(4))],
      ["untagged", null, 0],
    ]);
  });
});
