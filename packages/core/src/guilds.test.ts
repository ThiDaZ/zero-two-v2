import { beforeAll, describe, expect, it } from "vitest";
import { eq, guilds, type Db } from "@zt/db";
import {
  clearGuildCache,
  getDmsEnabled,
  getGuildDetail,
  getReplySettings,
  getServerSettings,
  listGuilds,
  markGuildLeft,
  markMissingGuildsLeft,
  patchGuildSettings,
  setDmsEnabled,
  syncGuild,
  updateGuildSettings,
  warmGuildCache,
  type GuildInfo,
} from "./guilds";
import { recordExchange, upsertUser } from "./memory";
import { DEFAULT_REPLY_SETTINGS, type ServerAdminPatch } from "./reply-rules";
import { createTestDb } from "./test-db";

const info = (id: string, over: Partial<GuildInfo> = {}): GuildInfo => ({
  id,
  name: `Server ${id}`,
  icon: null,
  memberCount: 10,
  channels: [
    { id: `${id}1`, name: "general", category: "Text", position: 0 },
    { id: `${id}2`, name: "zero-two", category: "Text", position: 1 },
  ],
  ...over,
});

describe("guilds DB", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
  });

  it("new servers get the default; legacy BOT_CHANNEL_IDS seed the matching server only", async () => {
    await syncGuild(db, info("11111"), { legacyChatChannelIds: ["222222", "999"] });
    await syncGuild(db, info("22222"), { legacyChatChannelIds: ["222222", "999"] });
    expect(await getReplySettings(db, "11111")).toMatchObject({ replyMode: "mentions", chatChannelIds: [] });
    expect(await getReplySettings(db, "22222")).toMatchObject({ replyMode: "mentions_and_channels", chatChannelIds: ["222222"] });
  });

  it("re-sync updates details but never resets settings", async () => {
    expect(await updateGuildSettings(db, "11111", { ...DEFAULT_REPLY_SETTINGS, replyMode: "channels_only", chatChannelIds: ["111112"] })).toEqual({ ok: true });
    await syncGuild(db, info("11111", { name: "Renamed" }), { legacyChatChannelIds: [] });
    const d = await getGuildDetail(db, "11111");
    expect(d?.guild).toMatchObject({ name: "Renamed", replyMode: "channels_only", chatChannelIds: ["111112"] });
  });

  it("stores Discord's join date when given", async () => {
    const joinedAt = new Date("2024-03-01T10:00:00Z");
    await syncGuild(db, info("33333", { joinedAt }));
    expect((await getGuildDetail(db, "33333"))?.guild.joinedAt.toISOString()).toBe(joinedAt.toISOString());
    await markGuildLeft(db, "33333"); // keep the later assertions about active servers unchanged
  });

  it("settings are validated against the server's channels", async () => {
    expect(await updateGuildSettings(db, "11111", { ...DEFAULT_REPLY_SETTINGS, chatChannelIds: ["222221"] })).toMatchObject({ ok: false });
    expect(await updateGuildSettings(db, "nope", DEFAULT_REPLY_SETTINGS)).toEqual({ ok: false, error: "That server isn't known yet." });
  });

  it("unknown servers fall back to defaults; settings are cached", async () => {
    expect(await getReplySettings(db, "77777")).toEqual(DEFAULT_REPLY_SETTINGS);
    const t = 5_000_000;
    clearGuildCache();
    expect((await getReplySettings(db, "11111", t)).replyMode).toBe("channels_only");
    await db.update(guilds).set({ replyMode: "off" }); // behind the cache's back
    expect((await getReplySettings(db, "11111", t + 1000)).replyMode).toBe("channels_only");
    expect((await getReplySettings(db, "11111", t + 31_000)).replyMode).toBe("off");
  });

  it("a warmed cache answers without the database, as long as allowed", async () => {
    clearGuildCache();
    await warmGuildCache(db, 1000);
    const broken = null as unknown as Db; // would throw if used
    expect(await getReplySettings(broken, "22222", 10 * 3_600_000, Infinity)).toMatchObject({ replyMode: "off" }); // set by the test above
    await expect(getReplySettings(broken, "22222", 10 * 3_600_000)).rejects.toThrow();
    clearGuildCache();
  });

  it("left / rejoined / removed while offline", async () => {
    await markGuildLeft(db, "11111");
    expect((await getGuildDetail(db, "11111"))?.guild.leftAt).toBeInstanceOf(Date);
    await syncGuild(db, info("11111"));
    expect((await getGuildDetail(db, "11111"))?.guild.leftAt).toBeNull();
    expect(await markMissingGuildsLeft(db, ["11111"])).toBe(1); // 22222 is gone
    const list = await listGuilds(db);
    expect(list.map((g) => [g.id, !!g.leftAt])).toEqual([
      ["11111", false],
      ["22222", true],
      ["33333", true], // removed servers sort last
    ]);
  });

  it("list and detail include member and message stats", async () => {
    await upsertUser(db, { id: "55555", username: "alice", displayName: "Alice" });
    await recordExchange(db, {
      userId: "55555",
      guildId: "11111",
      channelId: "111111",
      userText: "hi",
      replyText: "hey",
      rawDelta: 0,
      newFact: null,
      guildDisplayName: "Ali",
    });
    const [g] = (await listGuilds(db)).filter((x) => x.id === "11111");
    expect(g).toMatchObject({ knownMembers: 1, messages7d: 1, chatChannelCount: 1 }); // kept from the earlier settings
    const d = await getGuildDetail(db, "11111");
    expect(d?.members).toEqual([expect.objectContaining({ id: "55555", name: "Ali" })]);
    expect(d).toMatchObject({ messages7d: 1, messagesTotal: 1 });
  });

  it("DM switch", async () => {
    expect(await getDmsEnabled(db)).toBe(true);
    await setDmsEnabled(db, false);
    expect(await getDmsEnabled(db)).toBe(false);
  });
});

describe("patchGuildSettings (/zerotwo settings)", () => {
  let db: Db;
  const G = "44444";
  const general = "444441";
  const chat = "444442";
  beforeAll(async () => {
    db = await createTestDb();
    await syncGuild(db, info(G));
  });
  const patch = (p: ServerAdminPatch) => patchGuildSettings(db, G, p);
  const now = async () => (await getServerSettings(db, G))!.settings;

  it("changes only what was picked, and the bot sees it at once", async () => {
    await updateGuildSettings(db, G, { ...DEFAULT_REPLY_SETTINGS, memberHourlyLimit: 7, cooldownSeconds: 9 });
    await getReplySettings(db, G); // cached
    expect(await patch({ respondToName: true })).toEqual({ ok: true });
    expect(await getReplySettings(db, G)).toEqual({ ...DEFAULT_REPLY_SETTINGS, memberHourlyLimit: 7, cooldownSeconds: 9, respondToName: true });
  });

  it("can't touch the limits or the cost cap", async () => {
    await patch({ memberHourlyLimit: 300, serverHourlyLimit: 3000, serverHourlyBudgetUsd: 100, birthdaysEnabled: true } as ServerAdminPatch);
    expect(await now()).toMatchObject({ memberHourlyLimit: 7, serverHourlyLimit: null, serverHourlyBudgetUsd: null, birthdaysEnabled: true });
  });

  it("follows the same rules as the admin and saves nothing when they fail", async () => {
    const before = await now();
    for (const bad of [{ replyMode: "channels_only" as const }, { cooldownSeconds: 601 }, { cooldownSeconds: 1.5 }, { chatChannelIds: ["99999"] }]) {
      expect(await patch(bad), JSON.stringify(bad)).toMatchObject({ ok: false });
    }
    expect(await now()).toEqual(before);
    expect(await patchGuildSettings(db, "nope", {})).toMatchObject({ ok: false });
    expect(await getServerSettings(db, "nope")).toBeNull();
  });

  it("keeps a channel in one list", async () => {
    await patch({ chatChannelIds: [general, chat] });
    await patch({ ignoredChannelIds: [general] });
    expect(await now()).toMatchObject({ chatChannelIds: [chat], ignoredChannelIds: [general] });
    await patch({ chatChannelIds: [general] });
    expect(await now()).toMatchObject({ chatChannelIds: [general], ignoredChannelIds: [] });
  });

  it("a deleted channel doesn't block other changes", async () => {
    await db.update(guilds).set({ ignoredChannelIds: ["99999"] }).where(eq(guilds.id, G));
    expect(await patch({ reactionsEnabled: false })).toEqual({ ok: true });
    expect(await now()).toMatchObject({ reactionsEnabled: false, ignoredChannelIds: [] });
  });
});
