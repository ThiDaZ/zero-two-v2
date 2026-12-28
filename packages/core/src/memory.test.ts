/**
 * Integration test for the DB-backed memory service, run against an in-memory
 * Postgres (PGlite) with the real Drizzle migrations. No Neon needed.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./test-db";
import * as schema from "@zt/db/schema";
import { eq, type Db } from "@zt/db";
import { FACT_LIMIT, deleteMemories, forgetUser, getChatContext, getOwnMemories, noteAge, recordExchange, setAffection, setMinor } from "./memory";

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
    const ctx = await getChatContext(db, who, "g1");
    expect(ctx.user.affection).toBe(0);
    expect(ctx.history).toEqual([]);
    expect(ctx.facts).toEqual([]);
  });

  it("records an exchange, clamps delta, logs an event", async () => {
    const change = await exchange({ userText: "I brought honey toast", replyText: "Darling?!", rawDelta: 99 });
    expect(change.delta).toBe(5);
    const ctx = await getChatContext(db, who, "g1");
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
    expect((await getChatContext(db, who, "g1")).facts).toEqual(["Has a cat named Mochi"]);

    for (let i = 0; i < FACT_LIMIT + 5; i++) await exchange({ newFact: `Fact number ${i}` });
    const facts = (await getChatContext(db, who, "g1")).facts;
    expect(facts).toHaveLength(FACT_LIMIT);
    expect(facts.at(-1)).toBe(`Fact number ${FACT_LIMIT + 4}`);
    expect(facts).not.toContain("Has a cat named Mochi"); // oldest dropped
  });

  it("returns only the most recent 15 messages, oldest first", async () => {
    const { history } = await getChatContext(db, who, "g1");
    expect(history).toHaveLength(15);
    for (let i = 1; i < history.length; i++) {
      expect(history[i]!.createdAt.getTime()).toBeGreaterThanOrEqual(history[i - 1]!.createdAt.getTime());
    }
  });

  it("admin setAffection clamps and audits", async () => {
    expect(await setAffection(db, who.id, 500)).toBe(100);
    const ctx = await getChatContext(db, who, "g1");
    expect(ctx.user.affection).toBe(100);
  });

  it("forget keeps affection by default, resets on request", async () => {
    await forgetUser(db, who.id);
    let ctx = await getChatContext(db, who, "g1");
    expect(ctx.history).toHaveLength(0);
    expect(ctx.facts).toHaveLength(0);
    expect(ctx.user.affection).toBe(100);

    await forgetUser(db, who.id, { resetAffection: true });
    ctx = await getChatContext(db, who, "g1");
    expect(ctx.user.affection).toBe(0);
    const last = await db.select().from(schema.relationshipEvents);
    expect(last.at(-1)!.reason).toBe("reset");
  });
});

describe("own memories (/memories)", () => {
  const mika = { id: "222", username: "mika" };
  const kenji = { id: "333", username: "kenji" };

  beforeAll(async () => {
    await getChatContext(db, mika, "g1");
    await getChatContext(db, kenji, "g1");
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
    expect(await getOwnMemories(db, "999")).toEqual({ affection: 0, messageCount: 0, minor: false, memories: [] });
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
    expect((await getChatContext(db, mika, "g1")).facts).toEqual(["Lives in Osaka"]);
    expect(await deleteMemories(db, mika.id, [dog.id])).toBe(0); // already gone
    expect(await deleteMemories(db, mika.id, [])).toBe(0);
  });

  it("deletes a feeling too", async () => {
    const feeling = (await getOwnMemories(db, mika.id)).memories.find((m) => m.kind === "impression")!;
    expect(await deleteMemories(db, mika.id, [feeling.id])).toBe(1);
    expect((await getChatContext(db, mika, "g1")).impressions).toEqual([]);
  });
});

describe("what's said in one place stays there", () => {
  const rin = { id: "444", username: "rin" };
  const say = (guildId: string | null, userText: string, over: Partial<Parameters<typeof recordExchange>[1]> = {}) =>
    exchange({ userId: rin.id, guildId, userText, ...over });

  beforeAll(async () => {
    await getChatContext(db, rin, null);
    await db.insert(schema.guilds).values({ id: "a", name: "Honeycomb" });
    await say(null, "between us, i got fired", { newFact: "Got fired", newImpression: "Trusted me with a secret.", rawDelta: 5 });
    await say("a", "i love karaoke", { newFact: "Loves karaoke", newImpression: "Loud, but fun." });
    await say("b", "hello", { newFact: "Has a parrot" });
  });

  it("chat, facts and feelings are per server and per DM; the score is shared", async () => {
    const [dm, a, b, fresh] = await Promise.all([null, "a", "b", "new"].map((g) => getChatContext(db, rin, g)));
    expect(dm).toMatchObject({ facts: ["Got fired"], impressions: ["Trusted me with a secret."] });
    expect(dm!.history[0]!.content).toBe("between us, i got fired");
    expect(a).toMatchObject({ facts: ["Loves karaoke"], impressions: ["Loud, but fun."] });
    expect(a!.history.map((m) => m.content)).toEqual(["i love karaoke", "Hmm?"]);
    expect(b).toMatchObject({ facts: ["Has a parrot"], impressions: [] });
    expect(fresh).toMatchObject({ facts: [], impressions: [], history: [] });
    expect([dm, a, b, fresh].map((c) => c!.user.affection)).toEqual([5, 5, 5, 5]);
  });

  it("the limit is per place, so one server can't push out another's facts", async () => {
    for (let i = 0; i < FACT_LIMIT + 2; i++) await say("b", "x", { newFact: `Fact ${i}` });
    expect((await getChatContext(db, rin, "b")).facts).toHaveLength(FACT_LIMIT);
    expect((await getChatContext(db, rin, null)).facts).toEqual(["Got fired"]);
    await say("a", "x", { newFact: "got fired" }); // the same fact, now also said in a server
    expect((await getChatContext(db, rin, "a")).facts).toContain("got fired");
  });

  it("they themselves see everything, with where it was said", async () => {
    const places = new Map((await getOwnMemories(db, rin.id)).memories.map((m) => [m.content, m.place]));
    expect([places.get("Got fired"), places.get("Loves karaoke"), places.get("Fact 9")]).toEqual(["DMs", "Honeycomb", "another server"]);
  });
});

describe("under 18", () => {
  const mei = { id: "555", username: "mei" };
  const isMinor = async () => !!(await getChatContext(db, mei, "g1")).user.minorAt;

  it("is remembered from one message, everywhere, through later chats and /forget", async () => {
    const context = await getChatContext(db, mei, null);
    await noteAge(db, context, "my sister is 13 years old");
    expect(context.user.minorAt).toBeNull();
    await noteAge(db, context, "im 13 btw");
    expect(context.user.minorAt).not.toBeNull(); // this reply already follows it
    for (let i = 0; i < 12; i++) await exchange({ userId: mei.id, userText: `chat ${i}` });
    expect(await isMinor()).toBe(true);
    await noteAge(db, await getChatContext(db, mei, "g1"), "jk i'm 25");
    await forgetUser(db, mei.id, { resetAffection: true });
    expect(await isMinor()).toBe(true);
  });

  it("the admin can clear it, and a saved fact sets it", async () => {
    await setMinor(db, mei.id, false);
    expect(await isMinor()).toBe(false);
    await exchange({ userId: mei.id, newFact: "Has a 5 year old dog" });
    expect(await isMinor()).toBe(false);
    await exchange({ userId: mei.id, newFact: "Is 13" });
    expect(await isMinor()).toBe(true);
  });

  it("never reaches a Darling stage", async () => {
    await setAffection(db, mei.id, 84);
    const change = await exchange({ userId: mei.id, rawDelta: 5 });
    expect(change).toMatchObject({ stageChanged: true, stageAfter: { id: "darling", label: "Best friend" } });
  });
});
