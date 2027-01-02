import { pruneAiCalls, pruneMentions, pruneMessages, pruneQuotaHits, safeError } from "@zt/core";
import { getDb } from "@zt/db";

const DAY_MS = 86_400_000;

/** Deletes what's past its keep time. Each part on its own, so one failing doesn't stop the others. */
export async function cleanUp(): Promise<void> {
  const db = getDb();
  const parts: [what: string, run: () => Promise<number>][] = [
    ["chat messages", () => pruneMessages(db)],
    ["mentions", () => pruneMentions(db)],
    ["model calls", () => pruneAiCalls(db)],
    ["limit hits", () => pruneQuotaHits(db)],
  ];
  for (const [what, run] of parts) {
    try {
      const n = await run();
      if (n) console.log(`[cleanup] deleted ${n} old ${what}`);
    } catch (err) {
      console.warn(`[cleanup] ${what} failed, next try tomorrow:`, safeError(err));
    }
  }
}

/** Now and once a day; rare enough to let the database sleep. */
export function startCleanup(): void {
  void cleanUp();
  setInterval(() => void cleanUp(), DAY_MS).unref();
}
