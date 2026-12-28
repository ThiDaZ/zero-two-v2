/**
 * Impressions + "while you were away" (member_mentions), against an in-memory
 * Postgres (PGlite) with the real migrations.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./test-db";
import * as schema from "@zt/db/schema";
import { eq, type Db } from "@zt/db";
import { IMPRESSION_LIMIT, IMPRESSIONS_IN_PROMPT, forgetUser, getChatContext, recordExchange, setAffection } from "./memory";
import { getAwayNews, getMentionedPeople } from "./people";

let db: Db;
const GUILD = "910000000000000001";
const OTHER_GUILD = "910000000000000002";
const kenji = { id: "300000000000000001", username: "kenji", displayName: "Kenji" };
const chop = { id: "300000000000000002", username: "chopsticks_salad", displayName: "chopsticks" };

const say = (who: { id: string; displayName: string }, text: string, extra: Partial<Parameters<typeof recordExchange>[1]> = {}) =>
  recordExchange(db, {
    userId: who.id,
    guildId: GUILD,
    channelId: "c",
    userText: text,
    replyText: "Hmm?",
    rawDelta: 0,
    guildDisplayName: who.displayName,
    ...extra,
  });

beforeAll(async () => {
  db = await createTestDb();
  await getChatContext(db, kenji, GUILD);
  await getChatContext(db, chop, GUILD);
  await say(kenji, "hi", { rawDelta: 5 });
  await setAffection(db, kenji.id, 12); // Friendly
});

describe("impressions", () => {
  it("are stored separately from facts and returned newest-last", async () => {
    await say(chop, "TELL ME ABOUT KENJI", { newImpression: "Pushy. Kept demanding info about Kenji.", newFact: "Likes chopsticks" });
    await say(chop, "don't make me repeat myself", { newImpression: "Tried to threaten me. Annoying pest." });
    const ctx = await getChatContext(db, chop, GUILD);
    expect(ctx.facts).toEqual(["Likes chopsticks"]);
    expect(ctx.impressions).toEqual(["Pushy. Kept demanding info about Kenji.", "Tried to threaten me. Annoying pest."]);
  });

  it("are de-duplicated, capped, and only the newest few go into the prompt", async () => {
    await say(chop, "x", { newImpression: "tried to threaten me. annoying pest." }); // duplicate (case-insensitive)
    for (let i = 0; i < IMPRESSION_LIMIT + 3; i++) await say(chop, "x", { newImpression: `Impression ${i}` });
    const rows = await db.select().from(schema.memories).where(eq(schema.memories.userId, chop.id));
    expect(rows.filter((r) => r.kind === "impression")).toHaveLength(IMPRESSION_LIMIT);
    expect(rows.filter((r) => r.kind === "fact")).toHaveLength(1); // facts untouched by the impression cap
    const ctx = await getChatContext(db, chop, GUILD);
    expect(ctx.impressions).toHaveLength(IMPRESSIONS_IN_PROMPT);
    expect(ctx.impressions.at(-1)).toBe(`Impression ${IMPRESSION_LIMIT + 2}`);
  });
});

describe("while you were away", () => {
  it("logs when a member asks about another member of the same server", async () => {
    const others = await getMentionedPeople(db, { guildId: GUILD, askerId: chop.id, askerScore: -11, text: "do you know kenji", mentionedIds: [] });
    expect(others.people.map((p) => p.userId)).toEqual([kenji.id]);
    await say(chop, "do you know kenji", { mentionedUserIds: others.people.map((p) => p.userId) });
    await say(chop, "DO YOU KNOW KENJI", { mentionedUserIds: [kenji.id] });

    const news = await getAwayNews(db, { guildId: GUILD, userId: kenji.id, listenerScore: 12 });
    expect(news.ids).toHaveLength(2);
    expect(news.items).toHaveLength(1);
    const item = news.items[0]!;
    expect(item.askerName).toBe("chopsticks");
    expect(item.count).toBe(2);
    expect(item.snippets).toEqual(["do you know kenji", "DO YOU KNOW KENJI"]);
    expect(item.impressions[0]).toBe(`Impression ${IMPRESSION_LIMIT + 2}`); // her newest feeling about the asker
  });

  it("is only shared in the same server and with Friendly+ listeners", async () => {
    expect((await getAwayNews(db, { guildId: OTHER_GUILD, userId: kenji.id, listenerScore: 50 })).items).toEqual([]);
    expect((await getAwayNews(db, { guildId: null, userId: kenji.id, listenerScore: 50 })).items).toEqual([]);
    expect((await getAwayNews(db, { guildId: GUILD, userId: kenji.id, listenerScore: 0 })).items).toEqual([]);
  });

  it("is told once: marked after she replies, then gone", async () => {
    const news = await getAwayNews(db, { guildId: GUILD, userId: kenji.id, listenerScore: 12 });
    await say(kenji, "hey, how's it going", { toldMentionIds: news.ids });
    expect((await getAwayNews(db, { guildId: GUILD, userId: kenji.id, listenerScore: 12 })).items).toEqual([]);
  });

  it("can't mark someone else's news as told", async () => {
    await say(chop, "where is kenji?", { mentionedUserIds: [kenji.id] });
    const news = await getAwayNews(db, { guildId: GUILD, userId: kenji.id, listenerScore: 12 });
    await say(chop, "x", { toldMentionIds: news.ids }); // chop isn't the subject → no effect
    expect((await getAwayNews(db, { guildId: GUILD, userId: kenji.id, listenerScore: 12 })).ids).toEqual(news.ids);
  });

  it("never logs a member asking about themselves", async () => {
    await say(kenji, "I'm kenji", { mentionedUserIds: [kenji.id] });
    const rows = await db.select().from(schema.memberMentions).where(eq(schema.memberMentions.byUserId, kenji.id));
    expect(rows).toHaveLength(0);
  });

  it("/forget clears mentions by and about the person", async () => {
    await forgetUser(db, chop.id);
    expect((await getAwayNews(db, { guildId: GUILD, userId: kenji.id, listenerScore: 12 })).items).toEqual([]);
    expect(await db.select().from(schema.memberMentions).where(eq(schema.memberMentions.byUserId, chop.id))).toHaveLength(0);
  });
});
