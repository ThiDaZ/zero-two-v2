import type { Metadata } from "next";
import { getUsageSummary, PRICES_CHECKED, type UsageSummary } from "@zt/core";
import { getDb } from "@zt/db";
import { requireAdmin } from "@/server/guard";
import { UsageView } from "./UsageView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Usage" };

/** Days are counted in this zone. Gemini's daily quota resets at midnight Pacific. */
const TIME_ZONE = process.env.ADMIN_TIMEZONE || "Asia/Colombo";

export default async function UsagePage() {
  await requireAdmin(); // outside the try below, so the redirect isn't swallowed
  let summary: UsageSummary | null = null;
  let error: string | null = null;
  try {
    summary = await getUsageSummary(getDb(), { days: 30, timeZone: TIME_ZONE });
  } catch (err) {
    console.error("[admin] usage", err);
    error = "Could not load usage. Run pnpm db:migrate (migration 0005).";
  }
  return <UsageView summary={summary} error={error} pricesChecked={PRICES_CHECKED} />;
}
