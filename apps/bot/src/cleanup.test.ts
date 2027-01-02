import { expect, it, vi } from "vitest";
import { aiCalls, messages, sql, users, type Db } from "@zt/db";
import { createTestDb } from "@zt/core/test-db";
import { cleanUp } from "./cleanup";

it("deletes old rows, and one failing part doesn't stop the others", async () => {
  const db = await createTestDb();
  (globalThis as unknown as { __ztDb: Db }).__ztDb = db;
  const old = new Date(Date.now() - 200 * 86_400_000);
  await db.insert(users).values({ id: "u", username: "u" });
  await db.insert(messages).values(Array.from({ length: 20 }, () => ({ userId: "u", guildId: "g", channelId: "c", role: "user" as const, content: "x", createdAt: old })));
  await db.insert(aiCalls).values({ model: "m", ok: true, fallback: false, inputTokens: 1, outputTokens: 1, latencyMs: 1, createdAt: old });
  await db.execute(sql`alter table member_mentions rename to mentions_away`);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});

  await cleanUp();

  expect(warn).toHaveBeenCalledOnce();
  expect(await db.select().from(messages)).toHaveLength(15);
  expect(await db.select().from(aiCalls)).toHaveLength(0);
});
