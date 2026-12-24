import type { Metadata } from "next";
import {
  getBudgetStatus,
  getUsageSnapshot,
  listQuotaHits,
  PRICES_CHECKED,
  spendByServer,
  type BudgetStatus,
  type QuotaHitRow,
  type UsageSnapshot,
} from "@zt/core";
import { getDb } from "@zt/db";
import { requireRole } from "@/server/guard";
import { USAGE_TIME_ZONE } from "@/server/usageConfig";
import { UsageView } from "./UsageView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Usage" };

export default async function UsagePage() {
  await requireRole("owner"); // outside the try below, so the redirect isn't swallowed
  let snapshot: UsageSnapshot | null = null;
  let error: string | null = null;
  try {
    // Same snapshot the live stream sends, so the first paint and updates match.
    snapshot = await getUsageSnapshot(getDb(), { days: 30, timeZone: USAGE_TIME_ZONE });
  } catch (err) {
    console.error("[admin] usage", err);
    error = "Could not load usage. Run pnpm db:migrate (migration 0005).";
  }
  // Separate from the snapshot: a missing migration here shouldn't hide the rest of the page.
  let limitHits: QuotaHitRow[] | null = null;
  let budget: { status: BudgetStatus; byServer: Awaited<ReturnType<typeof spendByServer>> } | null = null;
  try {
    const [hits, status, byServer] = await Promise.all([listQuotaHits(getDb(), 7), getBudgetStatus(getDb()), spendByServer(getDb())]);
    limitHits = hits;
    budget = { status, byServer };
  } catch (err) {
    console.error("[admin] limits/budget", err);
  }
  return <UsageView initial={snapshot} error={error} pricesChecked={PRICES_CHECKED} limitHits={limitHits} budget={budget} />;
}
