import { and, botLease, eq, gt, isNotNull, lt, or, sql, type Db } from "@zt/db";

/**
 * A lease in Postgres so only one process runs the bot per Discord application.
 * Postgres advisory locks don't survive Neon's pooled (PgBouncer) connections,
 * so this is a plain row with an expiry that the holder keeps renewing.
 */

/**
 * The lease key: the bot's user id, from the first segment of its token (base64
 * of the id). Only that public part is read; the secret part is never touched.
 */
export function botIdFromToken(token: string): string | null {
  const first = token.split(".")[0] ?? "";
  const id = Buffer.from(first, "base64").toString("utf8");
  return /^\d{17,20}$/.test(id) ? id : null;
}

export const LEASE_TTL_MS = 45_000;
export const LEASE_RENEW_MS = 10_000;
export const LEASE_POLL_MS = 5_000;

/**
 * For a bot that lets the database sleep (Neon's free plan has ~400 awake hours a month, and
 * every renewal wakes it for 5 minutes). Long is fine: a normal stop hands the lease over at
 * once, and after a crash `mayTakeOver` applies.
 */
export const SLEEPY_LEASE_TTL_MS = 7 * 3_600_000;
export const SLEEPY_LEASE_RENEW_MS = 3 * 3_600_000;

/** Render stops the old instance 60 s after the new one is up, and kills it 30 s later. */
export const TAKE_OVER_AFTER_MS = 3 * 60_000;

/**
 * May we take a lease that hasn't expired? Only on Render, where the platform guarantees the
 * holder is gone: it was this very instance (the process restarted), or another instance of
 * this service and we've waited longer than Render lets an old one live.
 */
export function mayTakeOver(q: { host: string; serviceId: string | undefined; holderHost: string | null; waitedMs: number }): boolean {
  if (!q.serviceId?.startsWith("srv-") || !q.holderHost?.startsWith(`render:${q.serviceId}-`)) return false;
  return q.holderHost === q.host || q.waitedMs >= TAKE_OVER_AFTER_MS;
}

export interface LeaseClaim {
  key: string;
  holder: string;
  host?: string | null;
  ttlMs?: number;
  /** Take it from this holder even though it hasn't expired (see mayTakeOver). */
  takeOverFrom?: string;
  wake?: { url: string; token: string } | null;
  now?: Date;
}

/**
 * Take the lease if it's free, expired, or already ours (then it's a renewal).
 * Atomic: two processes racing for it can't both win. True = we hold it.
 */
export async function claimLease(db: Db, c: LeaseClaim): Promise<boolean> {
  const now = c.now ?? new Date();
  const expiresAt = new Date(now.getTime() + (c.ttlMs ?? LEASE_TTL_MS));
  const wake = { wakeUrl: c.wake?.url ?? null, wakeToken: c.wake?.token ?? null };
  const rows = await db
    .insert(botLease)
    .values({ key: c.key, holder: c.holder, host: c.host ?? null, acquiredAt: now, expiresAt, ...wake })
    .onConflictDoUpdate({
      target: botLease.key,
      set: {
        holder: c.holder,
        host: c.host ?? null,
        expiresAt,
        ...wake,
        // A renewal keeps the original time; a takeover starts a new one.
        acquiredAt: sql`case when ${botLease.holder} = ${c.holder} then ${botLease.acquiredAt} else excluded.acquired_at end`,
      },
      setWhere: or(eq(botLease.holder, c.holder), lt(botLease.expiresAt, now), c.takeOverFrom ? eq(botLease.holder, c.takeOverFrom) : undefined),
    })
    .returning({ holder: botLease.holder });
  return rows[0]?.holder === c.holder;
}

/** Give the lease up (on shutdown) so the next process can take over at once. */
export async function releaseLease(db: Db, key: string, holder: string): Promise<void> {
  await db.delete(botLease).where(and(eq(botLease.key, key), eq(botLease.holder, holder)));
}

export async function getLease(db: Db, key: string) {
  const [row] = await db.select().from(botLease).where(eq(botLease.key, key));
  return row ?? null;
}

/** Running bots that want to be told when the admin leaves work for them. */
export async function wakeTargets(db: Db, now = new Date()): Promise<{ url: string; token: string }[]> {
  const rows = await db
    .select({ url: botLease.wakeUrl, token: botLease.wakeToken })
    .from(botLease)
    .where(and(gt(botLease.expiresAt, now), isNotNull(botLease.wakeUrl), isNotNull(botLease.wakeToken)));
  return rows.map((r) => ({ url: r.url!, token: r.token! }));
}
