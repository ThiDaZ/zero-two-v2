import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { birthdays, eq, guilds, users, type Db } from "@zt/db";
import { claimBirthdays, dueBirthdayPosts, isUnwishedBirthday, removeBirthday, setBirthday, unclaimBirthdays } from "./birthday-db";
import { forgetUser, upsertUser } from "./memory";
import { createTestDb } from "./test-db";

const today = { year: 2026, month: 12, day: 24 };
const xmasEve = { month: 12, day: 24 };

describe("birthdays", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
  });
  beforeEach(async () => {
    await db.delete(users);
    await db.delete(guilds);
    for (const id of ["daniel", "kenji"]) await upsertUser(db, { id, username: id });
    const on = { birthdaysEnabled: true, replyMode: "channels_only" as const, chatChannelIds: ["11111", "22222"] };
    await db.insert(guilds).values([
      { id: "g1", name: "One", ...on },
      { id: "g2", name: "Two", ...on },
    ]);
  });
  const set = (userId: string, guildId = "g1", date = xmasEve) => setBirthday(db, { guildId, userId, ...date });

  it("stays in the server it was shared in", async () => {
    await set("daniel");
    expect(await isUnwishedBirthday(db, { guildId: "g1", userId: "daniel", today })).toBe(true);
    expect(await isUnwishedBirthday(db, { guildId: "g2", userId: "daniel", today })).toBe(false);
    expect((await dueBirthdayPosts(db, today)).map((p) => p.guildId)).toEqual(["g1"]);
  });

  it("groups a server's birthdays into one post, in its first chat channel", async () => {
    await set("daniel");
    await set("kenji");
    const [post, ...rest] = await dueBirthdayPosts(db, today);
    expect(rest).toEqual([]);
    expect(post).toMatchObject({ guildId: "g1", channelId: "11111" });
    expect(post!.userIds.sort()).toEqual(["daniel", "kenji"]);
    expect(await dueBirthdayPosts(db, { ...today, day: 25 })).toEqual([]);
  });

  it("wishes once a year, even after changing the date", async () => {
    await set("daniel");
    expect(await claimBirthdays(db, "g1", ["daniel"], 2026)).toEqual(["daniel"]);
    expect(await claimBirthdays(db, "g1", ["daniel"], 2026)).toEqual([]);
    await set("daniel", "g1", { month: 12, day: 25 });
    expect(await dueBirthdayPosts(db, { ...today, day: 25 })).toEqual([]);
    expect(await dueBirthdayPosts(db, { year: 2027, month: 12, day: 25 })).toHaveLength(1);
  });

  it("a failed post can be tried again", async () => {
    await set("daniel");
    await claimBirthdays(db, "g1", ["daniel"], 2026);
    await unclaimBirthdays(db, "g1", ["daniel"]);
    expect(await dueBirthdayPosts(db, today)).toHaveLength(1);
  });

  it("posts nothing when birthdays are off, she's gone, or there's no chat channel", async () => {
    await set("daniel");
    for (const change of [{ birthdaysEnabled: false }, { leftAt: new Date() }, { chatChannelIds: [] }, { replyMode: "mentions" as const }, { replyMode: "off" as const }]) {
      await db.update(guilds).set({ birthdaysEnabled: true, leftAt: null, chatChannelIds: ["11111"], replyMode: "channels_only", ...change }).where(eq(guilds.id, "g1"));
      expect(await dueBirthdayPosts(db, today), JSON.stringify(change)).toEqual([]);
    }
  });

  it("can be removed, and /forget removes it everywhere", async () => {
    await set("daniel");
    await set("daniel", "g2");
    expect(await removeBirthday(db, "g1", "daniel")).toEqual(xmasEve);
    expect(await removeBirthday(db, "g1", "daniel")).toBeNull();
    expect(await db.select().from(birthdays)).toHaveLength(1);
    await forgetUser(db, "daniel");
    expect(await db.select().from(birthdays)).toEqual([]);
  });

  it("refuses dates that don't exist", async () => {
    await expect(set("daniel", "g1", { month: 2, day: 30 })).rejects.toThrow();
  });
});
