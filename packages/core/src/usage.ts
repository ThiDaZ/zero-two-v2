import { aiCalls, desc, sql, type Db, type NewAiCall } from "@zt/db";

/**
 * Paid-tier prices in USD per 1M tokens, from https://ai.google.dev/gemini-api/docs/pricing
 * (checked 2026-12-18). Gemma is free-tier only. Update here when Google changes prices.
 * On the free tier everything costs $0; these are "what it would cost with billing on".
 */
export const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
};
export const PRICES_CHECKED = "2026-12-18";

/** Price for a model, or null if unknown. Gemma models are free. */
export function priceFor(model: string): { input: number; output: number } | null {
  if (/^gemma-/i.test(model)) return { input: 0, output: 0 };
  return MODEL_PRICES[model] ?? null;
}

/** Estimated USD at paid rates; null when the model's price is unknown. */
export function estimateCost(model: string, inputTokens: number, outputTokens: number): number | null {
  const p = priceFor(model);
  if (!p) return null;
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

export async function recordAiCall(db: Db, call: NewAiCall): Promise<void> {
  await db.insert(aiCalls).values(call);
}

/** Delete rows older than `keepDays` (the panel shows 30 days; keep some history). */
export async function pruneAiCalls(db: Db, keepDays = 180): Promise<number> {
  const rows = await db
    .delete(aiCalls)
    .where(sql`${aiCalls.createdAt} < now() - make_interval(days => ${keepDays})`)
    .returning({ id: aiCalls.id });
  return rows.length;
}

export interface UsageDay {
  date: string; // YYYY-MM-DD in the chosen time zone
  replies: number;
  fallbackReplies: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  cost: number;
}

export interface UsageModel {
  model: string;
  replies: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  avgLatencyMs: number;
  /** null = price unknown for this model. */
  cost: number | null;
}

export interface UsageSummary {
  timeZone: string;
  days: UsageDay[];
  models: UsageModel[];
  errors: { code: string; count: number }[];
  totals: {
    repliesToday: number;
    replies7d: number;
    replies: number;
    failed: number;
    inputTokens: number;
    outputTokens: number;
    cost: number;
    /** Share of replies answered by a fallback model (0–1). */
    fallbackShare: number;
    avgTokensPerReply: number;
    /** Some calls used a model with no known price (cost is a lower bound). */
    unpricedModels: string[];
  };
}

/** YYYY-MM-DD for `date` in `timeZone`. */
export function localDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

interface Row {
  day: string;
  model: string;
  fallback: boolean;
  ok: number;
  failed: number;
  input: number;
  output: number;
  latency: number;
}

/** Build the summary from grouped rows. Pure, so the maths is unit-tested without a DB. */
export function summarize(rows: Row[], errors: { code: string; count: number }[], opts: { days: number; timeZone: string; now: Date }): UsageSummary {
  const keys: string[] = [];
  for (let i = opts.days - 1; i >= 0; i--) keys.push(localDate(new Date(opts.now.getTime() - i * 86_400_000), opts.timeZone));
  const uniq = [...new Set(keys)];
  const byDay = new Map<string, UsageDay>(
    uniq.map((date) => [date, { date, replies: 0, fallbackReplies: 0, failed: 0, inputTokens: 0, outputTokens: 0, cost: 0 }]),
  );
  const byModel = new Map<string, UsageModel & { latencySum: number }>();
  const unpriced = new Set<string>();

  for (const r of rows) {
    const day = byDay.get(r.day);
    if (!day) continue; // outside the window
    const cost = estimateCost(r.model, r.input, r.output);
    if (cost === null) unpriced.add(r.model);
    day.replies += r.ok;
    if (r.fallback) day.fallbackReplies += r.ok;
    day.failed += r.failed;
    day.inputTokens += r.input;
    day.outputTokens += r.output;
    day.cost += cost ?? 0;

    const m = byModel.get(r.model) ?? { model: r.model, replies: 0, failed: 0, inputTokens: 0, outputTokens: 0, avgLatencyMs: 0, cost: 0, latencySum: 0 };
    m.replies += r.ok;
    m.failed += r.failed;
    m.inputTokens += r.input;
    m.outputTokens += r.output;
    m.latencySum += r.latency;
    m.cost = cost === null || m.cost === null ? null : m.cost + cost;
    byModel.set(r.model, m);
  }

  const days = [...byDay.values()];
  const models = [...byModel.values()]
    .map(({ latencySum, ...m }) => ({ ...m, avgLatencyMs: m.replies ? Math.round(latencySum / m.replies) : 0 }))
    .sort((a, b) => b.replies - a.replies || a.model.localeCompare(b.model));
  const sum = (f: (d: UsageDay) => number, list = days) => list.reduce((n, d) => n + f(d), 0);
  const replies = sum((d) => d.replies);
  const fallbackReplies = sum((d) => d.fallbackReplies);
  const tokens = sum((d) => d.inputTokens + d.outputTokens);

  return {
    timeZone: opts.timeZone,
    days,
    models,
    errors: [...errors].sort((a, b) => b.count - a.count),
    totals: {
      repliesToday: days.at(-1)?.replies ?? 0,
      replies7d: sum((d) => d.replies, days.slice(-7)),
      replies,
      failed: sum((d) => d.failed),
      inputTokens: sum((d) => d.inputTokens),
      outputTokens: sum((d) => d.outputTokens),
      cost: sum((d) => d.cost),
      fallbackShare: replies ? fallbackReplies / replies : 0,
      avgTokensPerReply: replies ? Math.round(tokens / replies) : 0,
      unpricedModels: [...unpriced].sort(),
    },
  };
}

/** postgres-js only binds strings in raw sql`` (PGlite also takes Dates, so tests wouldn't catch it). */
const iso = (d: Date) => d.toISOString();

/** Usage for the last `days` days (incl. today), grouped by day in `timeZone`. */
export async function getUsageSummary(db: Db, opts: { days?: number; timeZone?: string; now?: Date } = {}): Promise<UsageSummary> {
  const days = Math.min(Math.max(opts.days ?? 30, 1), 90);
  const timeZone = opts.timeZone && isValidTimeZone(opts.timeZone) ? opts.timeZone : "UTC";
  const now = opts.now ?? new Date();
  // One extra day of margin; summarize() drops anything outside the local-date window.
  const since = new Date(now.getTime() - (days + 1) * 86_400_000);
  const dayExpr = sql<string>`to_char(${aiCalls.createdAt} at time zone ${timeZone}, 'YYYY-MM-DD')`;

  const [rows, errors] = await Promise.all([
    db
      .select({
        day: dayExpr,
        model: aiCalls.model,
        fallback: aiCalls.fallback,
        ok: sql<number>`count(*) filter (where ${aiCalls.ok})::int`,
        failed: sql<number>`count(*) filter (where not ${aiCalls.ok})::int`,
        input: sql<number>`coalesce(sum(${aiCalls.inputTokens}), 0)::int`,
        output: sql<number>`coalesce(sum(${aiCalls.outputTokens}), 0)::int`,
        latency: sql<number>`coalesce(sum(${aiCalls.latencyMs}) filter (where ${aiCalls.ok}), 0)::bigint`,
      })
      .from(aiCalls)
      .where(sql`${aiCalls.createdAt} >= ${iso(since)}::timestamptz and ${aiCalls.createdAt} <= ${iso(now)}::timestamptz`)
      .groupBy(sql`1, 2, 3`), // by position: the time-zone parameter makes the day expression unequal to itself
    db
      .select({ code: sql<string>`coalesce(${aiCalls.error}, 'error')`, count: sql<number>`count(*)::int` })
      .from(aiCalls)
      .where(sql`not ${aiCalls.ok} and ${aiCalls.createdAt} >= ${iso(new Date(now.getTime() - days * 86_400_000))}::timestamptz and ${aiCalls.createdAt} <= ${iso(now)}::timestamptz`)
      .groupBy(sql`1`),
  ]);

  return summarize(
    rows.map((r) => ({ ...r, latency: Number(r.latency) })),
    errors,
    { days, timeZone, now },
  );
}

/**
 * Change marker for live updates: the newest row id plus the row count (count also
 * changes when old rows are pruned). One index-only query, cheap to poll.
 */
export async function getUsageCursor(db: Db): Promise<string> {
  const [row] = await db.select({ max: sql<number>`coalesce(max(${aiCalls.id}), 0)::int`, n: sql<number>`count(*)::int` }).from(aiCalls);
  return `${row?.max ?? 0}:${row?.n ?? 0}`;
}

export interface RecentAiCall {
  id: number;
  model: string;
  ok: boolean;
  fallback: boolean;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  error: string | null;
  /** ISO string (safe to send over JSON / SSE). */
  createdAt: string;
}

/** Newest calls first, for the "Latest calls" feed. */
export async function getRecentAiCalls(db: Db, limit = 8): Promise<RecentAiCall[]> {
  const rows = await db
    .select({
      id: aiCalls.id,
      model: aiCalls.model,
      ok: aiCalls.ok,
      fallback: aiCalls.fallback,
      inputTokens: aiCalls.inputTokens,
      outputTokens: aiCalls.outputTokens,
      latencyMs: aiCalls.latencyMs,
      error: aiCalls.error,
      createdAt: aiCalls.createdAt,
    })
    .from(aiCalls)
    .orderBy(desc(aiCalls.id))
    .limit(Math.min(Math.max(limit, 1), 50));
  return rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt).toISOString() }));
}

/** Everything the Usage page shows, in one serialisable object (page render + SSE). */
export interface UsageSnapshot {
  summary: UsageSummary;
  recent: RecentAiCall[];
  /** ISO time the snapshot was built. */
  at: string;
}

export async function getUsageSnapshot(db: Db, opts: { timeZone?: string; days?: number } = {}): Promise<UsageSnapshot> {
  const [summary, recent] = await Promise.all([getUsageSummary(db, opts), getRecentAiCalls(db)]);
  return { summary, recent, at: new Date().toISOString() };
}
