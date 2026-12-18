import type { Metadata } from "next";
import { getUsageSnapshot, PRICES_CHECKED, type UsageSnapshot } from "@zt/core";
import { getDb } from "@zt/db";
import { requireAdmin } from "@/server/guard";
import { USAGE_TIME_ZONE } from "@/server/usageConfig";
import { UsageView } from "./UsageView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Usage" };

export default async function UsagePage() {
  await requireAdmin(); // outside the try below, so the redirect isn't swallowed
  let snapshot: UsageSnapshot | null = null;
  let error: string | null = null;
  try {
    // Same snapshot the live stream sends, so the first paint and updates match.
    snapshot = await getUsageSnapshot(getDb(), { days: 30, timeZone: USAGE_TIME_ZONE });
  } catch (err) {
    console.error("[admin] usage", err);
    error = "Could not load usage. Run pnpm db:migrate (migration 0005).";
  }
  return <UsageView initial={snapshot} error={error} pricesChecked={PRICES_CHECKED} />;
}
