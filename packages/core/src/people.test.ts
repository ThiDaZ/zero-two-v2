import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@zt/db/schema";
import { type Db } from "@zt/db";
import { forgetUser, getChatContext, recordExchange, setAffection } from "./memory";
import { getMentionedPeople, matchMentionedMembers, withinOneEdit } from "./people";

describe("matchMentionedMembers (pure)", () => {
  const members = [
    { userId: "1", names: ["Thidas", "thidas_dev"] },
    { userId: "2", names: ["Ichigo", null] },
    { userId: "3", names: ["Al"] }, // too short to match by name
  ];

  it("matches whole-word names case-insensitively", () => {
    expect(matchMentionedMembers("do you know thidas?", members, [])).toEqual(["1"]);
    expect(matchMentionedMembers("what about THIDAS_DEV", members, [])).toEqual(["1"]);
  });
  it("does not match inside other words", () => {
    expect(matchMentionedMembers("thidasss is cool", members, [])).toEqual([]);
    expect(matchMentionedMembers("ichigofan", members, [])).toEqual([]);
  });
  it("ignores names shorter than 3 chars", () => {
    expect(matchMentionedMembers("al is here", members, [])).toEqual([]);
  });
  it("puts explicit @mentions first, ignores unknown mentions, caps the count", () => {
    expect(matchMentionedMembers("thidas and ichigo", members, ["2", "999"])).toEqual(["2", "1"]);
    expect(matchMentionedMembers("thidas ichigo", members, [], 1)).toEqual(["1"]);
  });

  it("tolerates one typo for names of 5+ letters, exact matches first", () => {
    const real = [
      { userId: "a", names: ["ThiDaZ", "thidaz"] },
      { userId: "b", names: ["Thidas"] },
    ];
    expect(matchMentionedMembers("do you know thidas?", [real[0]!], [])).toEqual(["a"]);
    expect(matchMentionedMembers("do you know thidas?", real, [])).toEqual(["b", "a"]);
    expect(matchMentionedMembers("ichgo?", members, [])).toEqual(["2"]); // missing letter
    expect(matchMentionedMembers("thidxyz", [real[0]!], [])).toEqual([]); // 2+ edits
    expect(matchMentionedMembers("bal", [{ userId: "s", names: ["Bob"] }], [])).toEqual([]); // short names stay exact
  });
});

describe("withinOneEdit", () => {
  it.each([
    ["thidas", "thidaz", true],
    ["ichgo", "ichigo", true],
    ["ichigoo", "ichigo", true],
    ["thidas", "thidas", true],
    ["thidas", "thomas", false],
    ["abc", "abcde", false],
  ])("%s vs %s → %s", (a, b, ok) => expect(withinOneEdit(a, b)).toBe(ok));
});

describe("getMentionedPeople (DB, server-scoped)", () => {
  let db: Db;
  const thidas = { id: "200000000000000001", username: "thidas", displayName: "Thidas" };
  const alt = { id: "200000000000000002", username: "alt_account", displayName: "Alt" };
  const GUILD = "900000000000000001";
  const OTHER_GUILD = "900000000000000002";

  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: fileURLToPath(new URL("../../db/drizzle", import.meta.url)) });
    db = pg as unknown as Db;

    await getChatContext(db, thidas);
    await recordExchange(db, {
      userId: thidas.id, guildId: GUILD, channelId: "c", userText: "I made honey toast", replyText: "Mine!",
      rawDelta: 5, newFact: "Makes honey toast", guildDisplayName: "Thidas",
    });
    await getChatContext(db, alt);
  });

  const ask = (guildId: string | null, askerScore: number, text = "do you know thidas?") =>
    getMentionedPeople(db, { guildId, askerId: alt.id, askerScore, text, mentionedIds: [] });

  it("recalls a member of the same server", async () => {
    const r = await ask(GUILD, 20);
    expect(r.people.map((p) => p.name)).toEqual(["Thidas"]);
    expect(r.people[0]!.score).toBe(5);
    expect(r.people[0]!.facts).toEqual(["Makes honey toast"]);
  });

  it("works with an explicit @mention too", async () => {
    const r = await getMentionedPeople(db, { guildId: GUILD, askerId: alt.id, askerScore: 20, text: "@Thidas", mentionedIds: [thidas.id] });
    expect(r.people).toHaveLength(1);
  });

  it("withholds facts from askers below Friendly", async () => {
    const r = await ask(GUILD, 0);
    expect(r.factsShared).toBe(false);
    expect(r.people[0]!.facts).toEqual([]);
    expect(r.people[0]!.stage.id).toBe("stranger");
  });

  it("knows nobody from another server, or in DMs", async () => {
    expect((await ask(OTHER_GUILD, 50)).people).toEqual([]);
    expect((await ask(null, 50)).people).toEqual([]);
  });

  it("never returns the asker themselves", async () => {
    const r = await getMentionedPeople(db, { guildId: GUILD, askerId: thidas.id, askerScore: 50, text: "I am thidas", mentionedIds: [] });
    expect(r.people).toEqual([]);
  });

  it("stage reflects current affection", async () => {
    await setAffection(db, thidas.id, 90);
    expect((await ask(GUILD, 20)).people[0]!.stage.id).toBe("darling");
  });

  it("/forget removes them from what others can learn", async () => {
    await forgetUser(db, thidas.id);
    expect((await ask(GUILD, 50)).people).toEqual([]);
  });
});
