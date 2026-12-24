import { getUsageCursor, getUsageSnapshot, localDate } from "@zt/core";
import { getDb } from "@zt/db";
import { hasRole } from "@/server/guard";
import { SSE_HEADERS, createUsageStream } from "@/server/usageStream";
import { USAGE_TIME_ZONE } from "@/server/usageConfig";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Vercel Hobby caps functions at 300s. */
export const maxDuration = 300;

/**
 * Recycle the stream before the platform cuts it: on Vercel just under maxDuration
 * (EventSource reconnects by itself), elsewhere every 30 minutes.
 */
const STREAM_MAX_MS = process.env.VERCEL ? (maxDuration - 15) * 1000 : 30 * 60_000;

/** Live Usage page: an SSE stream of snapshots, pushed when ai_calls changes. */
export async function GET(request: Request) {
  if (!(await hasRole("owner"))) return new Response("Authentication required", { status: 401 });

  const db = getDb();
  const stream = createUsageStream({
    signal: request.signal,
    maxMs: STREAM_MAX_MS,
    // Today's date is part of the cursor so "Replies today" resets at midnight even with no traffic.
    getCursor: async () => `${await getUsageCursor(db)}@${localDate(new Date(), USAGE_TIME_ZONE)}`,
    getSnapshot: () => getUsageSnapshot(db, { timeZone: USAGE_TIME_ZONE, days: 30 }),
  });
  return new Response(stream, { headers: SSE_HEADERS });
}
