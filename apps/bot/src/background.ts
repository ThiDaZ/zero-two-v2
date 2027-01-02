import { oneAtATime } from "@zt/core";
import { env } from "./env";

/**
 * Work that waits in the database (announcements, persona jobs, lore to index, birthdays).
 *
 * Neon sleeps after 5 minutes without a query, and its free plan only covers ~400 awake hours a
 * month. So in production nothing polls: jobs run when the admin says so (/wake), right after a
 * chat (the database is awake anyway), on their own timers, and every few hours just in case.
 */
export const BACKSTOP_MS = 3 * 3_600_000;
const NUDGE_GAP_MS = 60_000;

const jobs: (() => Promise<void>)[] = [];
let lastNudge = 0;

/** Runs it now and from then on. `pollMs`: how often without a wake address. */
export function addJob(name: string, run: () => Promise<void>, pollMs: number): () => Promise<void> {
  const go = oneAtATime(run, (err) => console.warn(`[${name}] failed, will retry:`, err instanceof Error ? err.message : err));
  jobs.push(go);
  void go();
  setInterval(() => void go(), env.wakeUrl ? BACKSTOP_MS : pollMs).unref();
  return go;
}

export function runJobs(): void {
  for (const go of jobs) void go();
}

/** The database was just used: a good moment to look for work. */
export function nudge(now = Date.now()): void {
  if (!env.wakeUrl || now - lastNudge < NUDGE_GAP_MS) return;
  lastNudge = now;
  runJobs();
}
