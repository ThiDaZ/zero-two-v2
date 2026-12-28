import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./test-db";
import { type Db } from "@zt/db";
import { forgetUser, getChatContext, recordExchange, setAffection, setMinor } from "./memory";
import { getMentionedPeople, matchMentionedMembers, withinOneEdit } from "./people";

describe("matchMentionedMembers (pure)", () => {
  const members = [
    { userId: "1", names: ["Daniel", "daniel_dev"] },
    { userId: "2", names: ["Ichigo", null] },
    { userId: "3", names: ["Al"] }, // too short to match by name
  ];

  it("matches whole-word names case-insensitively", () => {
    expect(matchMentionedMembers("do you know daniel?", members, [])).toEqual(["1"]);
    expect(matchMentionedMembers("what about DANIEL_DEV", members, [])).toEqual(["1"]);
  });
  it("does not match inside other words", () => {
    expect(matchMentionedMembers("danielss is cool", members, [])).toEqual([]);
    expect(matchMentionedMembers("ichigofan", members, [])).toEqual([]);
  });
  it("ignores names shorter than 3 chars", () => {
    expect(matchMentionedMembers("al is here", members, [])).toEqual([]);
  });
  it("puts explicit @mentions first, ignores unknown mentions, caps the count", () => {
    expect(matchMentionedMembers("daniel and ichigo", members, ["2", "999"])).toEqual(["2", "1"]);
    expect(matchMentionedMembers("daniel ichigo", members, [], 1)).toEqual(["1"]);
  });

  it("tolerates one typo for names of 5+ letters, exact matches first", () => {
    const real = [
      { userId: "a", names: ["Danial", "danial"] },
      { userId: "b", names: ["Daniel"] },
    ];
    expect(matchMentionedMembers("do you know daniel?", [real[0]!], [])).toEqual(["a"]);
    expect(matchMentionedMembers("do you know daniel?", real, [])).toEqual(["b", "a"]);
    expect(matchMentionedMembers("ichgo?", members, [])).toEqual(["2"]); // missing letter
    expect(matchMentionedMembers("thidxyz", [real[0]!], [])).toEqual([]); // 2+ edits
    expect(matchMentionedMembers("bal", [{ userId: "s", names: ["Bob"] }], [])).toEqual([]); // short names stay exact
  });
});

describe("withinOneEdit", () => {
  it.each([
    ["daniel", "danial", true],
    ["ichgo", "ichigo", true],
    ["ichigoo", "ichigo", true],
    ["daniel", "daniel", true],
    ["daniel", "dennis", false],
    ["abc", "abcde", false],
  ])("%s vs %s → %s", (a, b, ok) => expect(withinOneEdit(a, b)).toBe(ok));
});

describe("getMentionedPeople (DB, server-scoped)", () => {
  let db: Db;
  const daniel = { id: "200000000000000001", username: "daniel", displayName: "Daniel" };
  const alt = { id: "200000000000000002", username: "alt_account", displayName: "Alt" };
  const GUILD = "900000000000000001";
  const OTHER_GUILD = "900000000000000002";

  beforeAll(async () => {
    db = await createTestDb();

    await getChatContext(db, daniel, GUILD);
    await recordExchange(db, {
      userId: daniel.id, guildId: GUILD, channelId: "c", userText: "I made honey toast", replyText: "Mine!",
      rawDelta: 5, newFact: "Makes honey toast", guildDisplayName: "Daniel",
    });
    await getChatContext(db, alt, GUILD);
  });

  const ask = (guildId: string | null, askerScore: number, text = "do you know daniel?") =>
    getMentionedPeople(db, { guildId, askerId: alt.id, askerScore, text, mentionedIds: [] });

  it("recalls a member of the same server", async () => {
    const r = await ask(GUILD, 20);
    expect(r.people.map((p) => p.name)).toEqual(["Daniel"]);
    expect(r.people[0]!.score).toBe(5);
    expect(r.people[0]!.facts).toEqual(["Makes honey toast"]);
  });

  it("works with an explicit @mention too", async () => {
    const r = await getMentionedPeople(db, { guildId: GUILD, askerId: alt.id, askerScore: 20, text: "@Daniel", mentionedIds: [daniel.id] });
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
    const r = await getMentionedPeople(db, { guildId: GUILD, askerId: daniel.id, askerScore: 50, text: "I am daniel", mentionedIds: [] });
    expect(r.people).toEqual([]);
  });

  it("stage reflects current affection", async () => {
    await setAffection(db, daniel.id, 90);
    expect((await ask(GUILD, 20)).people[0]!.stage.id).toBe("darling");
  });

  it("facts and feelings from a DM or another server stay out", async () => {
    for (const guildId of [null, OTHER_GUILD]) {
      await recordExchange(db, { userId: daniel.id, guildId, channelId: "c", userText: "x", replyText: "y", rawDelta: 0, newFact: "Got fired", newImpression: "Sad today." });
    }
    expect((await ask(GUILD, 50)).people[0]).toMatchObject({ facts: ["Makes honey toast"], impressions: [] });
  });

  it("shares no details about someone under 18, and no Darling", async () => {
    await setMinor(db, daniel.id, true);
    expect((await ask(GUILD, 100)).people[0]).toMatchObject({ facts: [], impressions: [], stage: { label: "Best friend" } });
    await setMinor(db, daniel.id, false);
  });

  it("/forget removes them from what others can learn", async () => {
    await forgetUser(db, daniel.id);
    expect((await ask(GUILD, 50)).people).toEqual([]);
  });
});
