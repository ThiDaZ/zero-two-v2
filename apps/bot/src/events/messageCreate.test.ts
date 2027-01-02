import { Collection, type Client, type Message } from "discord.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { aiCalls, eq, guilds, messages, quotaHits, sql, users, type Db } from "@zt/db";
import { setAffection, setDmsEnabled } from "@zt/core";
import { createTestDb } from "@zt/core/test-db";
import type { GenerateOptions } from "@zt/ai";
import { createMessageHandler } from "./messageCreate";

const ME = "1";
const GUILD = "g1";
const HEADACHE = "Ugh... my head hurts. Try again in a bit, okay?";

let db: Db;
let errors: string;
/** What the AI does for the next message. */
let answer: () => Promise<string>;
let asked = 0;
/** What the AI was last given. */
let prompt = "";
let options: GenerateOptions | undefined;

const handle = createMessageHandler({ user: { id: ME } } as unknown as Client, {
  name: "fake",
  generate: (p, o) => {
    asked++;
    prompt = p;
    options = o;
    return answer();
  },
});

/** Sends a message (that @mentions her, unless told otherwise) and returns what she posted. */
async function say(content: string, { user = "u1", channel = "c1", guildId = GUILD as string | null, mention = true, bot = false } = {}): Promise<string[]> {
  const posted: string[] = [];
  const post = async (m: { content: string; allowedMentions?: { repliedUser?: boolean } }) => {
    expect(m.allowedMentions).toMatchObject({ parse: [] }); // nobody gets pinged, whatever she says
    expect(m.allowedMentions?.repliedUser).not.toBe(true);
    posted.push(m.content);
  };
  await handle({
    id: String(Math.random()),
    author: { id: user, username: user, globalName: user, bot },
    guildId,
    channelId: channel,
    channel: { id: channel, isThread: () => false, sendTyping: async () => {}, send: post },
    guild: guildId ? { members: { me: { roles: { botRole: null } } } } : null,
    member: null,
    content,
    inGuild: () => false,
    embeds: [],
    attachments: new Collection(),
    reference: null,
    mentions: { users: new Collection(mention ? [[ME, {}]] : []), roles: new Collection(), members: new Collection(), repliedUser: null },
    reply: post,
    react: async () => {},
  } as unknown as Message);
  return posted;
}

const ok = async () => '{"reply":"Hehe~","delta":0}';
const down = async () => {
  throw new Error("503 UNAVAILABLE");
};

beforeAll(async () => {
  db = await createTestDb();
  (globalThis as unknown as { __ztDb: Db }).__ztDb = db;
  await db.insert(guilds).values([
    { id: GUILD, name: "No cooldown", cooldownSeconds: 0 },
    { id: "slow", name: "Cooldown", cooldownSeconds: 60 },
    { id: "off", name: "Replies off", cooldownSeconds: 0, replyMode: "off" },
    { id: "limited", name: "2 an hour", cooldownSeconds: 0, memberHourlyLimit: 2 },
    { id: "broke", name: "No budget", cooldownSeconds: 0, serverHourlyBudgetUsd: 0 },
  ]);
});

beforeEach(() => {
  answer = ok;
  asked = 0;
  errors = "";
  vi.spyOn(console, "error").mockImplementation((...a) => void (errors += a.map(String).join(" ")));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => void vi.restoreAllMocks());

describe("replying", () => {
  it("answers and saves the exchange", async () => {
    expect(await say("hey")).toEqual(["Hehe~"]);
    const saved = await db.select({ content: messages.content }).from(messages).where(eq(messages.userId, "u1"));
    expect(saved.map((m) => m.content)).toEqual(["hey", "Hehe~"]);
  });

  it("never posts her private notes when the AI's answer is broken", async () => {
    answer = async () => '{"reply":"Nice try.","delta":1,"impression":"Annoying. Secretly li';
    expect(await say("hey")).toEqual(["Nice try."]);
  });
});

describe("when saving fails after she answered", () => {
  it("posts only the answer, and keeps what was said out of the logs", async () => {
    answer = async () => {
      // History was read before this point, so only the save fails.
      await db.execute(sql`alter table messages rename to messages_gone`);
      return '{"reply":"Your secret is safe~","delta":0}';
    };
    try {
      expect(await say("between us, i got fired")).toEqual(["Your secret is safe~"]);
    } finally {
      await db.execute(sql`alter table messages_gone rename to messages`);
    }
    expect(errors).toContain("the chat wasn't saved");
    expect(errors).not.toMatch(/fired|secret/);
  });
});

describe("when the AI is down", () => {
  beforeEach(() => void (answer = down));

  it("says so once per channel, not for every message", async () => {
    expect(await say("1", { channel: "a" })).toEqual([HEADACHE]);
    for (const user of ["u1", "u2", "u3"]) expect(await say("2", { channel: "a", user })).toEqual([]);
    expect(await say("3", { channel: "b" })).toEqual([HEADACHE]);
  });

  it("is back as soon as the AI is, and then a new outage is announced again", async () => {
    await say("1", { channel: "d" });
    answer = ok;
    expect(await say("2", { channel: "d" })).toEqual(["Hehe~"]);
    answer = down;
    expect(await say("3", { channel: "d" })).toEqual([HEADACHE]);
  });

  it("the cooldown also counts after a failure, so retrying doesn't hammer the AI", async () => {
    await say("1", { guildId: "slow", user: "u9", channel: "e" });
    await say("2", { guildId: "slow", user: "u9", channel: "e" });
    expect(asked).toBe(1);
  });

  it("saves nothing", async () => {
    await say("hello?", { user: "u5", channel: "f" });
    expect(await db.select().from(messages).where(eq(messages.userId, "u5"))).toEqual([]);
    expect((await db.select().from(users).where(eq(users.id, "u5")))[0]?.affection).toBe(0);
  });
});

describe("when she stays quiet", () => {
  it("other bots, messages that aren't for her, and servers where replies are off", async () => {
    expect(await say("hi", { bot: true })).toEqual([]);
    expect(await say("just chatting", { mention: false })).toEqual([]);
    expect(await say("hi", { guildId: "off" })).toEqual([]);
    expect(asked).toBe(0);
  });

  it("DMs, unless they're switched on", async () => {
    await setDmsEnabled(db, false);
    expect(await say("hi", { guildId: null, user: "u10" })).toEqual([]);
    await setDmsEnabled(db, true);
    expect(await say("hi", { guildId: null, user: "u10" })).toEqual(["Hehe~"]);
  });
});

describe("limits", () => {
  it("over the hourly limit: one notice, then silence, and no AI calls", async () => {
    const at = { guildId: "limited", user: "u6", channel: "l" };
    await say("1", at);
    await say("2", at);
    const [notice, ...more] = await say("3", at);
    expect(notice).toMatch(/an hour|minutes/);
    expect(more).toEqual([]);
    expect(await say("4", at)).toEqual([]);
    expect(asked).toBe(2);
    await vi.waitFor(async () => expect(await db.select().from(quotaHits)).toHaveLength(1));
  });

  it("over the cost budget: still answers, on free models only", async () => {
    await db.insert(aiCalls).values({ model: "gemini-3.1-flash-lite", ok: true, fallback: false, inputTokens: 1000, outputTokens: 50, latencyMs: 1, guildId: "broke" });
    expect(await say("hi", { guildId: "broke" })).toEqual(["Hehe~"]);
    expect(options?.allowModel?.("gemini-3.1-flash-lite")).toBe(false);
    expect(options?.allowModel?.("gemma-4-26b-a4b-it")).toBe(true);
  });
});

describe("privacy and minors", () => {
  it("what's said in a DM isn't in the prompt of a server", async () => {
    await setDmsEnabled(db, true);
    answer = async () => '{"reply":"Oh no.","delta":0,"fact":"Got fired"}';
    await say("between us, i lost my job", { user: "u7", guildId: null });
    answer = ok;
    await say("hey", { user: "u7" });
    expect(prompt).not.toMatch(/lost my job|Got fired/);
  });

  it("someone who says they're 13 is protected from that reply on, and never becomes her Darling", async () => {
    await say("im 13 btw", { user: "u8" });
    expect(prompt).toContain("under 18");
    await setAffection(db, "u8", 84);
    answer = async () => '{"reply":"Yay~","delta":5}';
    const [reply] = await say("best day ever", { user: "u8", guildId: "broke" });
    expect(prompt).toContain("under 18");
    expect(reply).toContain("**Best friend**");
    expect(reply).not.toMatch(/darling/i);
  });
});
