import { and, eq, loginAttempts, lte, ne, sql, type Db } from "@zt/db";

/** Admin login: this many tries per IP per window, then locked until the window ends. */
export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/**
 * Count one try and say how long to wait: 0 = go ahead and check the password.
 * Call it *before* checking. One atomic upsert does both, so parallel guesses
 * (even on different instances) can't get more than MAX_LOGIN_ATTEMPTS through.
 * Trying while locked doesn't extend the lock.
 */
export async function takeLoginAttempt(db: Db, key: string, now = new Date()): Promise<number> {
  const nowSql = sql`${now.toISOString()}::timestamptz`;
  const expired = sql`${loginAttempts.resetAt} <= ${nowSql}`;
  const [row] = await db
    .insert(loginAttempts)
    .values({ key, attempts: 1, resetAt: new Date(now.getTime() + LOGIN_WINDOW_MS) })
    .onConflictDoUpdate({
      target: loginAttempts.key,
      set: {
        attempts: sql`case when ${expired} then 1 else least(${loginAttempts.attempts} + 1, ${MAX_LOGIN_ATTEMPTS + 1}::int) end`,
        resetAt: sql`case when ${expired} then excluded.reset_at else ${loginAttempts.resetAt} end`,
      },
    })
    .returning();

  // A new window: also drop other IPs' finished ones. Only housekeeping, so it never blocks a login.
  if (row!.attempts === 1) {
    await db
      .delete(loginAttempts)
      .where(and(lte(loginAttempts.resetAt, now), ne(loginAttempts.key, key)))
      .catch(() => {});
  }
  return row!.attempts > MAX_LOGIN_ATTEMPTS ? Math.max(1, row!.resetAt.getTime() - now.getTime()) : 0;
}

/** After a successful login. */
export async function clearLoginAttempts(db: Db, key: string): Promise<void> {
  await db.delete(loginAttempts).where(eq(loginAttempts.key, key));
}
