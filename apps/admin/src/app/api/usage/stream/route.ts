import { getUsageCursor, getUsageSnapshot, localDate } from "@zt/core";
import { getDb } from "@zt/db";
import { isAdmin } from "@/server/guard";
import { SSE_HEADERS, createUsageStream } from "@/server/usageStream";
import { USAGE_TIME_ZONE } from "@/server/usageConfig";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Live Usage page: an SSE stream of snapshots, pushed when ai_calls changes. */
export async function GET(request: Request) {
  if (!(await isAdmin())) return new Response("Authentication required", { status: 401 });

  const db = getDb();
  const stream = createUsageStream({
    signal: request.signal,
    // Today's date is part of the cursor so "Replies today" resets at midnight even with no traffic.
    getCursor: async () => `${await getUsageCursor(db)}@${localDate(new Date(), USAGE_TIME_ZONE)}`,
    getSnapshot: () => getUsageSnapshot(db, { timeZone: USAGE_TIME_ZONE, days: 30 }),
  });
  return new Response(stream, { headers: SSE_HEADERS });
}
