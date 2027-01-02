import type { ChatInputCommandInteraction } from "discord.js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { guilds, users, type Db } from "@zt/db";
import { getChatContext, getOwnMemories, recordExchange, setAffection } from "@zt/core";
import { createTestDb } from "@zt/core/test-db";
import { forgetCommand } from "./forget";
import { memoriesCommand } from "./memories";
import { relationshipCommand } from "./relationship";

type Sent = { content?: string; embeds?: { data: Record<string, unknown> }[]; flags?: number; components?: unknown[] };
type Click = { customId: string; values?: string[] };

let db: Db;

beforeAll(async () => {
  db = await createTestDb();
  (globalThis as unknown as { __ztDb: Db }).__ztDb = db;
  await db.insert(guilds).values({ id: "g1", name: "Honeycomb" });
});

const kenji = { id: "k", username: "kenji" };
const mika = { id: "m", username: "mika" };

beforeEach(async () => {
  await db.delete(users);
  for (const who of [kenji, mika]) {
    await getChatContext(db, who, "g1");
    await recordExchange(db, { userId: who.id, guildId: "g1", channelId: "c", userText: "hi", replyText: "hey", rawDelta: 5, newFact: `Is ${who.username}` });
  }
});

/** Runs a command as `who`, making these clicks (none left = they wait until it times out). Returns everything shown. */
async function run(command: { execute(i: ChatInputCommandInteraction): Promise<void> }, who: typeof kenji, clicks: Click[] = [], reset: boolean | null = null): Promise<Sent[]> {
  const shown: Sent[] = [];
  const show = async (m: Sent) => {
    shown.push(m);
    return message;
  };
  const message = {
    awaitMessageComponent: async ({ filter }: { filter: (i: unknown) => boolean }) => {
      expect(filter({ user: { id: "someone else" } })).toBe(false);
      const click = clicks.shift();
      if (!click) throw new Error("time");
      return { ...click, user: who, deferUpdate: async () => {}, editReply: show, isButton: () => !click.values, isStringSelectMenu: () => !!click.values };
    },
  };
  await command.execute({
    user: { ...who, globalName: null, displayAvatarURL: () => "https://cdn.discordapp.com/a.png" },
    options: { getBoolean: () => reset, getUser: () => mika },
    reply: async (m: Sent) => {
      shown.push(m);
      return { resource: { message } };
    },
    deferReply: async (m: Sent = {}) => void shown.push(m),
    editReply: show,
  } as unknown as ChatInputCommandInteraction);
  return shown;
}

const EPHEMERAL = 64;
const facts = async (id: string) => (await getOwnMemories(db, id)).memories.map((m) => m.content);
const historyOf = async (who: typeof kenji) => (await getChatContext(db, who, "g1")).history.length;

describe("/forget", () => {
  it("asks first, only to them, then deletes just their things and keeps the score", async () => {
    const shown = await run(forgetCommand, kenji, [{ customId: "forget:confirm" }]);
    expect(shown[0]!.flags).toBe(EPHEMERAL);
    expect(shown.at(-1)!.content).toContain("Done");
    expect([await facts("k"), await historyOf(kenji)]).toEqual([[], 0]);
    expect((await getOwnMemories(db, "k")).affection).toBe(5);
    expect([await facts("m"), await historyOf(mika)]).toEqual([["Is mika"], 2]);
  });

  it("resets the score only when asked", async () => {
    await run(forgetCommand, kenji, [{ customId: "forget:confirm" }], true);
    expect((await getOwnMemories(db, "k")).affection).toBe(0);
  });

  it("deletes nothing on cancel or when they don't answer", async () => {
    expect((await run(forgetCommand, kenji, [{ customId: "forget:cancel" }])).at(-1)!.content).toContain("Cancelled");
    expect((await run(forgetCommand, kenji)).at(-1)!.content).toContain("nothing was deleted");
    expect([await facts("k"), await historyOf(kenji)]).toEqual([["Is kenji"], 2]);
  });
});

describe("/memories", () => {
  const text = (m: Sent) => String(m.embeds?.[0]?.data.description);

  it("shows only their own, only to them, with the place", async () => {
    const shown = await run(memoriesCommand, kenji);
    expect(shown[0]!.flags).toBe(EPHEMERAL);
    expect(text(shown[1]!)).toContain("Is kenji · *Honeycomb*");
    expect(text(shown[1]!)).not.toContain("mika");
  });

  it("deletes one after they confirm", async () => {
    const id = String((await getOwnMemories(db, "k")).memories[0]!.id);
    await run(memoriesCommand, kenji, [{ customId: "memories:pick", values: [id] }, { customId: "memories:cancel" }]);
    expect(await facts("k")).toEqual(["Is kenji"]);
    await run(memoriesCommand, kenji, [{ customId: "memories:pick", values: [id] }, { customId: "memories:delete" }]);
    expect(await facts("k")).toEqual([]);
  });

  it("can't touch someone else's, even with their id", async () => {
    const id = String((await getOwnMemories(db, "m")).memories[0]!.id);
    await run(memoriesCommand, kenji, [{ customId: "memories:pick", values: [id] }, { customId: "memories:delete" }]);
    expect(await facts("m")).toEqual(["Is mika"]);
  });
});

describe("/relationship", () => {
  it("shows the caller's own score, and saves nothing for a stranger", async () => {
    await setAffection(db, "m", 90);
    const mine = (await run(relationshipCommand, kenji)).at(-1)!;
    expect(String(mine.embeds![0]!.data.description)).toContain("**5** / 100");
    await run(relationshipCommand, { id: "new", username: "new" });
    expect((await db.select().from(users)).map((u) => u.id).sort()).toEqual(["k", "m"]);
  });
});
