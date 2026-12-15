/**
 * Integration test for the DB-backed memory service, run against an in-memory
 * Postgres (PGlite) with the real Drizzle migrations. No Neon needed.
 */
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@zt/db/schema";
import { eq, type Db } from "@zt/db";
import { FACT_LIMIT, forgetUser, getChatContext, recordExchange, setAffection } from "./memory";

let db: Db;
const who = { id: "111", username: "hiro", displayName: "Hiro" };

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: fileURLToPath(new URL("../../db/drizzle", import.meta.url)) });
  db = pg as unknown as Db; // same query API; only the driver differs
});

const exchange = (over: Partial<Parameters<typeof recordExchange>[1]> = {}) =>
  recordExchange(db, {
    userId: who.id,
    guildId: "g1",
    channelId: "c1",
    userText: "hi",
    replyText: "Hmm?",
    rawDelta: 0,
    ...over,
  });

describe("memory service", () => {
  it("creates the user on first contact", async () => {
    const ctx = await getChatContext(db, who);
    expect(ctx.user.affection).toBe(0);
    expect(ctx.history).toEqual([]);
    expect(ctx.facts).toEqual([]);
  });

  it("records an exchange, clamps delta, logs an event", async () => {
    const change = await exchange({ userText: "I brought honey toast", replyText: "Darling?!", rawDelta: 99 });
    expect(change.delta).toBe(5);
    const ctx = await getChatContext(db, who);
    expect(ctx.user.affection).toBe(5);
    expect(ctx.user.messageCount).toBe(1);
    expect(ctx.history.map((m) => m.role)).toEqual(["user", "assistant"]);
    const events = await db.select().from(schema.relationshipEvents).where(eq(schema.relationshipEvents.userId, who.id));
    expect(events).toHaveLength(1);
    expect(events[0]!.scoreAfter).toBe(5);
  });

  it("does not log an event for a zero delta", async () => {
    await exchange({ rawDelta: 0 });
    const events = await db.select().from(schema.relationshipEvents);
    expect(events).toHaveLength(1);
  });

  it("stores facts once (case-insensitive) and caps them", async () => {
    await exchange({ newFact: "Has a cat named Mochi" });
    await exchange({ newFact: "has a cat named mochi" });
    expect((await getChatContext(db, who)).facts).toEqual(["Has a cat named Mochi"]);

    for (let i = 0; i < FACT_LIMIT + 5; i++) await exchange({ newFact: `Fact number ${i}` });
    const facts = (await getChatContext(db, who)).facts;
    expect(facts).toHaveLength(FACT_LIMIT);
    expect(facts.at(-1)).toBe(`Fact number ${FACT_LIMIT + 4}`);
    expect(facts).not.toContain("Has a cat named Mochi"); // oldest dropped
  });

  it("returns only the most recent 15 messages, oldest first", async () => {
    const { history } = await getChatContext(db, who);
    expect(history).toHaveLength(15);
    for (let i = 1; i < history.length; i++) {
      expect(history[i]!.createdAt.getTime()).toBeGreaterThanOrEqual(history[i - 1]!.createdAt.getTime());
    }
  });

  it("admin setAffection clamps and audits", async () => {
    expect(await setAffection(db, who.id, 500)).toBe(100);
    const ctx = await getChatContext(db, who);
    expect(ctx.user.affection).toBe(100);
  });

  it("forget keeps affection by default, resets on request", async () => {
    await forgetUser(db, who.id);
    let ctx = await getChatContext(db, who);
    expect(ctx.history).toHaveLength(0);
    expect(ctx.facts).toHaveLength(0);
    expect(ctx.user.affection).toBe(100);

    await forgetUser(db, who.id, { resetAffection: true });
    ctx = await getChatContext(db, who);
    expect(ctx.user.affection).toBe(0);
    const last = await db.select().from(schema.relationshipEvents);
    expect(last.at(-1)!.reason).toBe("reset");
  });
});
