import { adminSessions, adminUsers, and, desc, eq, gt, isNull, lte, ne, or, sql, type AdminUser, type Db } from "@zt/db";
import {
  SESSION_IDLE_MS,
  SESSION_MAX_MS,
  SESSION_TOUCH_MS,
  hashSessionToken,
  looksLikeSessionToken,
  newSessionToken,
} from "./admin-session";

/** Who may be signed in right now, from the admin's settings. Checked on every request. */
export interface AdminAccess {
  /** Null = Discord login is off, so Discord sessions don't work. */
  ownerDiscordId: string | null;
  /** Fingerprint of the current password login. Null = password login is off. */
  credentialVersion: string | null;
}

export interface AdminSession {
  id: number;
  method: "discord" | "password";
  role: AdminUser["role"];
  /** Discord name; null for a password login. */
  name: string | null;
  device: string;
  createdAt: Date;
  lastSeenAt: Date;
}

/**
 * Discord login: returns the admin user, or null when this account has no access
 * (nothing is stored for it). Only the owner has access for now.
 */
export async function signInDiscordAdmin(
  db: Db,
  input: { discordId: string; name: string; ownerDiscordId: string | null },
  now = new Date(),
): Promise<AdminUser | null> {
  if (!input.ownerDiscordId || input.discordId !== input.ownerDiscordId) return null;
  const [user] = await db
    .insert(adminUsers)
    .values({ discordId: input.discordId, name: input.name, role: "owner", createdAt: now, lastLoginAt: now })
    .onConflictDoUpdate({
      target: adminUsers.discordId,
      set: { name: input.name, role: "owner", lastLoginAt: now },
      setWhere: isNull(adminUsers.disabledAt),
    })
    .returning();
  return user ?? null; // no row back = disabled
}

/** How someone just proved who they are. */
export type AdminLogin = { method: "discord"; adminUserId: number } | { method: "password"; credentialVersion: string };

/** Starts a session and returns the token for the cookie. It can't be read back later. */
export async function createAdminSession(db: Db, input: AdminLogin & { device: string }, now = new Date()): Promise<string> {
  const token = newSessionToken();
  await db.insert(adminSessions).values({
    ...input,
    tokenHash: hashSessionToken(token),
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_MAX_MS),
  });
  // Housekeeping only, so it never blocks a login.
  await db
    .delete(adminSessions)
    .where(or(lte(adminSessions.expiresAt, now), lte(adminSessions.lastSeenAt, idleSince(now))))
    .catch(() => {});
  return token;
}

const idleSince = (now: Date) => new Date(now.getTime() - SESSION_IDLE_MS);

/** Not expired, not idle, and its login is still allowed. */
function isLive(access: AdminAccess, now: Date) {
  const discord = access.ownerDiscordId
    ? and(
        eq(adminSessions.method, "discord"),
        eq(adminUsers.role, "owner"),
        eq(adminUsers.discordId, access.ownerDiscordId),
        isNull(adminUsers.disabledAt),
      )
    : sql`false`;
  const password = access.credentialVersion
    ? and(eq(adminSessions.method, "password"), eq(adminSessions.credentialVersion, access.credentialVersion))
    : sql`false`;
  return and(gt(adminSessions.expiresAt, now), gt(adminSessions.lastSeenAt, idleSince(now)), or(discord, password));
}

const liveSessions = (db: Db, access: AdminAccess, now: Date, only?: ReturnType<typeof eq>) =>
  db
    .select({
      id: adminSessions.id,
      method: adminSessions.method,
      // Password sessions have no user row: that login is always the owner.
      role: sql<AdminUser["role"]>`coalesce(${adminUsers.role}, 'owner')`,
      name: adminUsers.name,
      device: adminSessions.device,
      createdAt: adminSessions.createdAt,
      lastSeenAt: adminSessions.lastSeenAt,
    })
    .from(adminSessions)
    .leftJoin(adminUsers, eq(adminUsers.id, adminSessions.adminUserId))
    .where(and(isLive(access, now), only))
    .orderBy(desc(adminSessions.lastSeenAt), desc(adminSessions.id));

/** The session behind a cookie, or null when it's signed out. Throws when the database is down. */
export async function getAdminSession(
  db: Db,
  token: string | undefined,
  access: AdminAccess,
  now = new Date(),
): Promise<AdminSession | null> {
  if (!looksLikeSessionToken(token)) return null;
  const [session] = await liveSessions(db, access, now, eq(adminSessions.tokenHash, hashSessionToken(token)));
  if (!session) return null;
  if (now.getTime() - session.lastSeenAt.getTime() >= SESSION_TOUCH_MS) {
    await db
      .update(adminSessions)
      .set({ lastSeenAt: now })
      .where(eq(adminSessions.id, session.id))
      .catch(() => {});
  }
  return session;
}

/**
 * The owner's signed-in browsers, most recently active first. Every session is the
 * owner's today; once there are more roles, these three need to filter by user.
 */
export async function listAdminSessions(db: Db, access: AdminAccess, now = new Date()): Promise<AdminSession[]> {
  return liveSessions(db, access, now);
}

export async function endAdminSession(db: Db, id: number): Promise<void> {
  await db.delete(adminSessions).where(eq(adminSessions.id, id));
}

/** "Log out everywhere else": ends every session but this one. */
export async function endOtherAdminSessions(db: Db, keepId: number): Promise<void> {
  await db.delete(adminSessions).where(ne(adminSessions.id, keepId));
}
