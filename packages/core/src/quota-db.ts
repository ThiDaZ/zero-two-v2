import { and, desc, eq, guilds, isNull, messages, quotaHits, sql, users, type Db } from "@zt/db";
import { QUOTA_WINDOW_MS, type QuotaLimits, type QuotaScope, type WindowUsage } from "./quota";

/**
 * Replies in the last hour, counted from the messages she saved (one "user" row per
 * reply). `limit`: also returns when the count drops below it again.
 */
async function windowUsage(db: Db, where: ReturnType<typeof and>, limit: number, now: Date): Promise<WindowUsage> {
  const since = new Date(now.getTime() - QUOTA_WINDOW_MS);
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      // The limit-th newest reply: once it's an hour old, the count is below the limit again.
      nth: sql<string | null>`(array_agg(${messages.createdAt} order by ${messages.createdAt} desc))[${limit}]`,
    })
    .from(messages)
    .where(and(where, eq(messages.role, "user"), sql`${messages.createdAt} > ${since.toISOString()}::timestamptz`));
  const count = row?.count ?? 0;
  const nth = row?.nth ? new Date(row.nth) : null;
  return { count, freesAt: count >= limit && nth ? new Date(nth.getTime() + QUOTA_WINDOW_MS) : null };
}

/** Member usage in this server (or in DMs), and the whole server's usage. */
export async function hourlyUsage(
  db: Db,
  q: { userId: string; guildId: string | null; limits: QuotaLimits; now?: Date },
): Promise<{ member: WindowUsage; server: WindowUsage | null }> {
  const now = q.now ?? new Date();
  const place = q.guildId ? eq(messages.guildId, q.guildId) : isNull(messages.guildId);
  const [member, server] = await Promise.all([
    windowUsage(db, and(eq(messages.userId, q.userId), place), q.limits.member, now),
    q.guildId && q.limits.server !== null ? windowUsage(db, eq(messages.guildId, q.guildId), q.limits.server, now) : null,
  ]);
  return { member, server };
}

/** The whole server's replies in the last hour (server page). */
export async function serverHourlyUsage(db: Db, guildId: string, limit: number, now = new Date()): Promise<WindowUsage> {
  return windowUsage(db, eq(messages.guildId, guildId), limit, now);
}

export async function recordQuotaHit(db: Db, hit: { scope: QuotaScope; userId: string; guildId: string | null; limit: number }): Promise<void> {
  await db.insert(quotaHits).values(hit);
}

export interface QuotaHitRow {
  scope: QuotaScope;
  guildId: string | null;
  guildName: string | null;
  /** Member limit hits: who. Null for server limit hits (everyone was talking). */
  userId: string | null;
  userName: string | null;
  hits: number;
  lastAt: Date;
}

/** Limit hits in the last `days`, grouped by scope + server (+ member for member limits). */
export async function listQuotaHits(db: Db, days = 7, now = new Date()): Promise<QuotaHitRow[]> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const memberKey = sql<string | null>`case when ${quotaHits.scope} = 'member' then ${quotaHits.userId} end`;
  const rows = await db
    .select({
      scope: quotaHits.scope,
      guildId: quotaHits.guildId,
      guildName: guilds.name,
      userId: memberKey,
      userName: sql<string | null>`max(case when ${quotaHits.scope} = 'member' then coalesce(${users.displayName}, ${users.username}) end)`,
      hits: sql<number>`count(*)::int`,
      lastAt: sql<string>`max(${quotaHits.at})`,
    })
    .from(quotaHits)
    .leftJoin(guilds, eq(guilds.id, quotaHits.guildId))
    .leftJoin(users, eq(users.id, quotaHits.userId))
    .where(sql`${quotaHits.at} > ${since.toISOString()}::timestamptz`)
    .groupBy(quotaHits.scope, quotaHits.guildId, guilds.name, memberKey)
    .orderBy(desc(sql`max(${quotaHits.at})`))
    .limit(50);
  return rows.map((r) => ({ ...r, lastAt: new Date(r.lastAt) }));
}

/** Keep the hit log small. */
export async function pruneQuotaHits(db: Db, keepDays = 30, now = new Date()): Promise<number> {
  const rows = await db
    .delete(quotaHits)
    .where(sql`${quotaHits.at} < ${new Date(now.getTime() - keepDays * 86_400_000).toISOString()}::timestamptz`)
    .returning({ id: quotaHits.id });
  return rows.length;
}
