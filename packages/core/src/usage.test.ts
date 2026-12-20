import { beforeAll, describe, expect, it } from "vitest";
import { aiCalls, type Db } from "@zt/db";
import { createTestDb } from "./test-db";
import { buildErrorLog, estimateCost, getErrorLog, getRecentAiCalls, getUsageCursor, getUsageSummary, localDate, pruneAiCalls, recordAiCall, summarize } from "./usage";

describe("estimateCost", () => {
  it("uses paid rates per 1M tokens; Gemma is free; unknown is null", () => {
    expect(estimateCost("gemini-3.1-flash-lite", 1_000_000, 1_000_000)).toBeCloseTo(1.75);
    expect(estimateCost("gemini-3.1-flash-lite", 1900, 90)).toBeCloseTo(0.00061, 5);
    expect(estimateCost("gemma-4-26b-a4b-it", 5_000_000, 1_000_000)).toBe(0);
    expect(estimateCost("some-new-model", 10, 10)).toBeNull();
  });
});

describe("summarize", () => {
  const now = new Date("2026-12-18T10:00:00Z"); // 15:30 in Colombo
  const tz = "Asia/Colombo";
  const row = (day: string, model: string, fallback: boolean, ok: number, failed = 0) => ({
    day, model, fallback, ok, failed, input: ok * 2000, output: ok * 100, latency: ok * 1500,
  });

  it("fills every day, splits fallback replies, totals cost and share", () => {
    const s = summarize(
      [
        row("2026-12-18", "gemma-4-26b-a4b-it", false, 6, 2),
        row("2026-12-18", "gemini-3.1-flash-lite", true, 2),
        row("2026-12-16", "gemma-4-26b-a4b-it", false, 4),
        row("2026-11-01", "gemma-4-26b-a4b-it", false, 99), // outside the window
      ],
      [{ code: "503", count: 2 }],
      { days: 7, timeZone: tz, now },
    );
    expect(s.days.map((d) => d.date)).toEqual(["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
    expect(s.totals).toMatchObject({ repliesToday: 8, replies7d: 12, replies: 12, failed: 2, unpricedModels: [] });
    expect(s.totals.fallbackShare).toBeCloseTo(2 / 12);
    expect(s.totals.cost).toBeCloseTo(estimateCost("gemini-3.1-flash-lite", 4000, 200)!);
    expect(s.models[0]).toMatchObject({ model: "gemma-4-26b-a4b-it", replies: 10, failed: 2, avgLatencyMs: 1500, cost: 0 });
    expect(s.totals.avgTokensPerReply).toBe(2100);
  });

  it("counts image replies, their cost and tokens separately", () => {
    const s = summarize(
      [
        row("2026-12-18", "gemma-4-26b-a4b-it", false, 5),
        { ...row("2026-12-18", "gemini-3.1-flash-lite", true, 2), withImages: true, input: 6000 },
        { ...row("2026-12-17", "gemma-4-26b-a4b-it", false, 1, 1), withImages: true },
      ],
      [],
      { days: 7, timeZone: tz, now },
    );
    expect(s.totals).toMatchObject({ replies: 8, imageReplies: 3 });
    expect(s.totals.imageCost).toBeCloseTo(estimateCost("gemini-3.1-flash-lite", 6000, 200)!);
    expect(s.totals.avgTokensPerImageReply).toBe(Math.round((6000 + 200 + 2000 + 100) / 3));
    expect(s.days.at(-1)!.imageReplies).toBe(2);
    expect(s.models.find((m) => m.model === "gemma-4-26b-a4b-it")).toMatchObject({ replies: 6, imageReplies: 1 });
  });

  it("no image replies → zeros, not NaN", () => {
    const s = summarize([row("2026-12-18", "gemma-4-26b-a4b-it", false, 3)], [], { days: 1, timeZone: tz, now });
    expect(s.totals).toMatchObject({ imageReplies: 0, imageCost: 0, avgTokensPerImageReply: 0 });
  });

  it("flags models without a known price", () => {
    const s = summarize([row("2026-12-18", "mystery-model", false, 1)], [], { days: 1, timeZone: tz, now });
    expect(s.totals.unpricedModels).toEqual(["mystery-model"]);
    expect(s.models[0]!.cost).toBeNull();
  });

  it("localDate respects the time zone", () => {
    const lateUtc = new Date("2026-12-18T20:00:00Z");
    expect(localDate(lateUtc, "UTC")).toBe("2026-12-18");
    expect(localDate(lateUtc, "Asia/Colombo")).toBe("2026-12-19");
  });
});

describe("buildErrorLog", () => {
  const now = Date.parse("2026-12-18T10:00:00Z");
  const at = (secAgo: number) => new Date(now - secAgo * 1000);
  const fail = (id: number, requestId: string | null, secAgo = 600) => ({ id, model: "gemma", error: "503", errorMessage: "503 UNAVAILABLE", latencyMs: 400, requestId, createdAt: at(secAgo) });

  it("marks recovered (with the rescuing model), failed, pending and unknown", () => {
    const attempts = [
      { id: 1, model: "gemma", ok: false, latencyMs: 400, requestId: "aa" },
      { id: 2, model: "lite", ok: true, latencyMs: 900, requestId: "aa" },
      { id: 3, model: "gemma", ok: false, latencyMs: 400, requestId: "bb" },
      { id: 4, model: "lite", ok: false, latencyMs: 30000, requestId: "bb" },
      { id: 5, model: "gemma", ok: false, latencyMs: 400, requestId: "cc" },
      { id: 6, model: "bad-model", ok: false, latencyMs: 200, requestId: "dd", gaveUp: true },
    ];
    const log = buildErrorLog([fail(6, "dd", 5), fail(5, "cc", 10), fail(4, "bb"), fail(3, "bb"), fail(1, "aa"), fail(0, null)], attempts, now);
    expect(log.map((e) => [e.id, e.outcome, e.attempt, e.attempts])).toEqual([
      [6, "failed", 1, 1], // gave up seconds ago: failed right away, not "pending"
      [5, "pending", 1, 1],
      [4, "failed", 2, 2],
      [3, "failed", 1, 2],
      [1, "recovered", 1, 2],
      [0, "unknown", 0, 0],
    ]);
    expect(log[4]!.recoveredBy).toEqual({ model: "lite", latencyMs: 900 });
    expect(log[1]!.at).toBe(at(10).toISOString());
  });
});

describe("usage DB", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
  });

  it("records calls and groups them by local day", async () => {
    const now = new Date("2026-12-18T10:00:00Z");
    const base = { inputTokens: 1900, outputTokens: 90, latencyMs: 1200 };
    await recordAiCall(db, { model: "gemma-4-26b-a4b-it", ok: true, ...base, createdAt: now });
    await recordAiCall(db, { model: "gemma-4-26b-a4b-it", ok: false, error: "503", inputTokens: 0, outputTokens: 0, createdAt: now });
    await recordAiCall(db, { model: "gemini-3.1-flash-lite", ok: true, fallback: true, ...base, createdAt: now });
    // 20:00 UTC on the 17th = 01:30 on the 18th in Colombo
    await recordAiCall(db, { model: "gemma-4-26b-a4b-it", ok: true, ...base, createdAt: new Date("2026-12-17T20:00:00Z") });

    const s = await getUsageSummary(db, { days: 7, timeZone: "Asia/Colombo", now });
    expect(s.totals).toMatchObject({ repliesToday: 3, replies: 3, failed: 1 });
    expect(s.errors).toEqual([{ code: "503", count: 1 }]);
    expect(s.totals.fallbackShare).toBeCloseTo(1 / 3);
    expect(s.totals.cost).toBeCloseTo(estimateCost("gemini-3.1-flash-lite", 1900, 90)!);

    const utc = await getUsageSummary(db, { days: 7, timeZone: "UTC", now });
    expect(utc.days.at(-2)!.replies).toBe(1); // same call lands on the 17th in UTC
    expect((await getUsageSummary(db, { timeZone: "Not/AZone", now })).timeZone).toBe("UTC");
  });

  it("image calls are grouped apart and show in the latest calls (migration 0014)", async () => {
    const now = new Date("2026-12-19T10:00:00Z");
    await recordAiCall(db, { model: "gemma-4-26b-a4b-it", ok: true, inputTokens: 2600, outputTokens: 80, images: 2, createdAt: now });
    await recordAiCall(db, { model: "gemma-4-26b-a4b-it", ok: true, inputTokens: 1900, outputTokens: 80, createdAt: now });
    const s = await getUsageSummary(db, { days: 1, timeZone: "UTC", now });
    expect(s.totals).toMatchObject({ replies: 2, imageReplies: 1, avgTokensPerImageReply: 2680 });
    expect(s.models[0]).toMatchObject({ model: "gemma-4-26b-a4b-it", replies: 2, imageReplies: 1 });
    const recent = await getRecentAiCalls(db, 2);
    expect(recent.map((r) => r.images)).toEqual([0, 2]);
  });

  it("cursor changes on new rows and on prune; recent is newest-first with ISO dates", async () => {
    const before = await getUsageCursor(db);
    await recordAiCall(db, { model: "gemma-4-26b-a4b-it", ok: true, inputTokens: 5, outputTokens: 1 });
    const after = await getUsageCursor(db);
    expect(after).not.toBe(before);
    expect(await getUsageCursor(db)).toBe(after); // stable when nothing changed
    const recent = await getRecentAiCalls(db, 2);
    expect(recent).toHaveLength(2);
    expect(recent[0]!.id).toBeGreaterThan(recent[1]!.id);
    expect(recent[0]!.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });

  it("error log links a failure to the fallback that answered", async () => {
    await recordAiCall(db, { model: "gemma-4-26b-a4b-it", ok: false, error: "503", errorMessage: "503 UNAVAILABLE", requestId: "req1" });
    await recordAiCall(db, { model: "gemini-3.1-flash-lite", ok: true, fallback: true, latencyMs: 800, requestId: "req1" });
    const [top] = await getErrorLog(db, { limit: 1 });
    expect(top).toMatchObject({ code: "503", message: "503 UNAVAILABLE", outcome: "recovered", attempt: 1, attempts: 2, recoveredBy: { model: "gemini-3.1-flash-lite", latencyMs: 800 } });
  });

  it("prunes old rows only", async () => {
    await db.insert(aiCalls).values({ model: "old", ok: true, createdAt: new Date(Date.now() - 400 * 86_400_000) });
    const c = await getUsageCursor(db);
    expect(await pruneAiCalls(db, 180)).toBe(1);
    expect(await getUsageCursor(db)).not.toBe(c);
  });
});
