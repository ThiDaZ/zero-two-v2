/**
 * Integration test for the DB-backed memory service, run against an in-memory
 * Postgres (PGlite) with the real Drizzle migrations. No Neon needed.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./test-db";
import * as schema from "@zt/db/schema";
import { eq, type Db } from "@zt/db";
import { FACT_LIMIT, deleteMemories, forgetUser, getChatContext, getOwnMemories, recordExchange, setAffection } from "./memory";

let db: Db;
const who = { id: "111", username: "hiro", displayName: "Hiro" };

beforeAll(async () => {
  db = await createTestDb();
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

describe("own memories (/memories)", () => {
  const mika = { id: "222", username: "mika" };
  const kenji = { id: "333", username: "kenji" };

  beforeAll(async () => {
    await getChatContext(db, mika);
    await getChatContext(db, kenji);
    await exchange({ userId: mika.id, newFact: "Has a dog named Taro", newImpression: "Kind. Asked how I was." });
    await exchange({ userId: mika.id, newFact: "Lives in Osaka" });
    await exchange({ userId: kenji.id, newFact: "Plays the drums" });
  });

  it("lists only that member's memories: facts first, then feelings", async () => {
    const own = await getOwnMemories(db, mika.id);
    expect(own.memories.map((m) => [m.kind, m.content])).toEqual([
      ["fact", "Has a dog named Taro"],
      ["fact", "Lives in Osaka"],
      ["impression", "Kind. Asked how I was."],
    ]);
  });

  it("returns an empty list for a stranger without creating them", async () => {
    expect(await getOwnMemories(db, "999")).toEqual({ affection: 0, memories: [] });
    expect(await db.select().from(schema.users).where(eq(schema.users.id, "999"))).toEqual([]);
  });

  it("never deletes someone else's memory", async () => {
    const [theirs] = (await getOwnMemories(db, kenji.id)).memories;
    expect(await deleteMemories(db, mika.id, [theirs!.id])).toBe(0);
    expect((await getOwnMemories(db, kenji.id)).memories).toHaveLength(1);
  });

  it("deletes one memory, which is gone from the next prompt's context", async () => {
    const dog = (await getOwnMemories(db, mika.id)).memories[0]!;
    expect(await deleteMemories(db, mika.id, [dog.id])).toBe(1);
    expect((await getChatContext(db, mika)).facts).toEqual(["Lives in Osaka"]);
    expect(await deleteMemories(db, mika.id, [dog.id])).toBe(0); // already gone
    expect(await deleteMemories(db, mika.id, [])).toBe(0);
  });

  it("deletes a feeling too", async () => {
    const feeling = (await getOwnMemories(db, mika.id)).memories.find((m) => m.kind === "impression")!;
    expect(await deleteMemories(db, mika.id, [feeling.id])).toBe(1);
    expect((await getChatContext(db, mika)).impressions).toEqual([]);
  });
});
