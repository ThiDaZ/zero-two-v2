import { and, botLease, eq, lt, or, sql, type Db } from "@zt/db";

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

export interface LeaseClaim {
  key: string;
  holder: string;
  host?: string | null;
  ttlMs?: number;
  now?: Date;
}

/**
 * Take the lease if it's free, expired, or already ours (then it's a renewal).
 * Atomic: two processes racing for it can't both win. True = we hold it.
 */
export async function claimLease(db: Db, c: LeaseClaim): Promise<boolean> {
  const now = c.now ?? new Date();
  const expiresAt = new Date(now.getTime() + (c.ttlMs ?? LEASE_TTL_MS));
  const rows = await db
    .insert(botLease)
    .values({ key: c.key, holder: c.holder, host: c.host ?? null, acquiredAt: now, expiresAt })
    .onConflictDoUpdate({
      target: botLease.key,
      set: {
        holder: c.holder,
        host: c.host ?? null,
        expiresAt,
        // A renewal keeps the original time; a takeover starts a new one.
        acquiredAt: sql`case when ${botLease.holder} = ${c.holder} then ${botLease.acquiredAt} else excluded.acquired_at end`,
      },
      setWhere: or(eq(botLease.holder, c.holder), lt(botLease.expiresAt, now)),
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
