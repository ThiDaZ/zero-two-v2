import { Collection, type Client, type Message } from "discord.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, guilds, messages, sql, users, type Db } from "@zt/db";
import { createTestDb } from "@zt/core/test-db";
import { createMessageHandler } from "./messageCreate";

const ME = "1";
const GUILD = "g1";
const HEADACHE = "Ugh... my head hurts. Try again in a bit, okay?";

let db: Db;
let errors: string;
/** What the AI does for the next message. */
let answer: () => Promise<string>;
let aiCalls = 0;

const handle = createMessageHandler({ user: { id: ME } } as unknown as Client, {
  name: "fake",
  generate: () => {
    aiCalls++;
    return answer();
  },
});

/** Sends a message that @mentions her and returns what she posted. */
async function say(content: string, { user = "u1", channel = "c1", guildId = GUILD as string | null } = {}): Promise<string[]> {
  const posted: string[] = [];
  const post = async (m: { content: string }) => void posted.push(m.content);
  await handle({
    id: String(Math.random()),
    author: { id: user, username: user, globalName: user, bot: false },
    guildId,
    channelId: channel,
    channel: { id: channel, isThread: () => false, sendTyping: async () => {}, send: post },
    guild: { members: { me: { roles: { botRole: null } } } },
    member: null,
    content,
    inGuild: () => false,
    embeds: [],
    attachments: new Collection(),
    reference: null,
    mentions: { users: new Collection([[ME, {}]]), roles: new Collection(), members: new Collection(), repliedUser: null },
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
  ]);
});

beforeEach(() => {
  answer = ok;
  aiCalls = 0;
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
    expect(aiCalls).toBe(1);
  });

  it("saves nothing", async () => {
    await say("hello?", { user: "u5", channel: "f" });
    expect(await db.select().from(messages).where(eq(messages.userId, "u5"))).toEqual([]);
    expect((await db.select().from(users).where(eq(users.id, "u5")))[0]?.affection).toBe(0);
  });
});
