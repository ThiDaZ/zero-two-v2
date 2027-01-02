import { beforeAll, describe, expect, it } from "vitest";
import { eq, memberMentions, memories, messages, users, type Db } from "@zt/db";
import { HISTORY_LIMIT, getChatContext } from "./memory";
import { MESSAGE_KEEP_DAYS, pruneMentions, pruneMessages } from "./retention";
import { createTestDb } from "./test-db";

const NOW = new Date("2027-06-01T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

let db: Db;
/** `n` messages, `days` old; the highest number is the newest. */
const add = (userId: string, guildId: string | null, n: number, days: number, label: string) =>
  db.insert(messages).values(
    Array.from({ length: n }, (_, i) => ({
      userId,
      guildId,
      channelId: "c",
      role: "user" as const,
      content: `${label} ${i}`,
      createdAt: new Date(daysAgo(days).getTime() + i * 1000),
    })),
  );
const left = async (userId: string) => (await db.select().from(messages).where(eq(messages.userId, userId))).map((m) => `${m.guildId ?? "dm"}:${m.content}`);

beforeAll(async () => {
  db = await createTestDb();
  await db.insert(users).values(["old", "mixed", "fresh"].map((id) => ({ id, username: id })));
  await add("old", "a", 20, 200, "a");
  await add("old", "b", 3, 200, "b");
  await add("old", null, 20, 200, "dm");
  await add("mixed", "a", 20, 200, "old");
  await add("mixed", "a", 20, 10, "new");
  await add("fresh", "a", 40, MESSAGE_KEEP_DAYS - 1, "x");
  await db.insert(memories).values({ userId: "old", guildId: "a", kind: "fact", content: "Likes tea", createdAt: daysAgo(400) });
  await db.insert(memberMentions).values([100, 80].map((d) => ({ guildId: "a", aboutUserId: "old", byUserId: "fresh", snippet: `${d} days`, createdAt: daysAgo(d) })));
});

describe("pruneMessages", () => {
  it("deletes only old messages she no longer reads", async () => {
    const before = (await getChatContext(db, { id: "old", username: "old" }, "a")).history;
    expect(await pruneMessages(db, NOW)).toBe(5 + 5 + 20);

    const old = await left("old");
    expect(old.filter((m) => m.startsWith("a:"))).toHaveLength(HISTORY_LIMIT);
    expect(old).not.toContain("a:a 4");
    expect(old).toContain("a:a 5");
    expect(old.filter((m) => m.startsWith("b:"))).toHaveLength(3); // every place has its own 15
    expect(old.filter((m) => m.startsWith("dm:"))).toHaveLength(HISTORY_LIMIT);
    expect((await left("mixed")).filter((m) => m.startsWith("a:new"))).toHaveLength(20);
    expect(await left("mixed")).toHaveLength(20);
    expect(await left("fresh")).toHaveLength(40);

    const after = await getChatContext(db, { id: "old", username: "old" }, "a");
    expect(after.history).toEqual(before); // what she reads is the same
    expect(after.facts).toEqual(["Likes tea"]);
  });

  it("has nothing left to do the second time", async () => {
    expect(await pruneMessages(db, NOW)).toBe(0);
  });
});

it("pruneMentions deletes old snippets", async () => {
  expect(await pruneMentions(db, NOW)).toBe(1);
  expect((await db.select().from(memberMentions)).map((m) => m.snippet)).toEqual(["80 days"]);
});
