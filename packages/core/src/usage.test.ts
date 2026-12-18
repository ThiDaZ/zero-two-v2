import { beforeAll, describe, expect, it } from "vitest";
import { aiCalls, type Db } from "@zt/db";
import { createTestDb } from "./test-db";
import { estimateCost, getUsageSummary, localDate, pruneAiCalls, recordAiCall, summarize } from "./usage";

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

  it("prunes old rows only", async () => {
    await db.insert(aiCalls).values({ model: "old", ok: true, createdAt: new Date(Date.now() - 400 * 86_400_000) });
    expect(await pruneAiCalls(db, 180)).toBe(1);
  });
});
