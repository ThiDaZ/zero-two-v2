import "server-only";
import { asc, count, desc, eq, getDb, guilds, memberMentions, memories, messages, or, relationshipEvents, users } from "@zt/db";

export async function listUsers() {
  const db = getDb();
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      affection: users.affection,
      messageCount: users.messageCount,
      lastInteractionAt: users.lastInteractionAt,
      facts: count(memories.id),
    })
    .from(users)
    .leftJoin(memories, eq(memories.userId, users.id))
    .groupBy(users.id)
    .orderBy(desc(users.lastInteractionAt));
  return rows;
}

export type UserRow = Awaited<ReturnType<typeof listUsers>>[number];

/** Just the display name, for the page title. */
export async function getUserName(id: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ username: users.username, displayName: users.displayName })
    .from(users)
    .where(eq(users.id, id));
  return row ? (row.displayName ?? row.username) : null;
}

export async function getUserDetail(id: string) {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, id));
  if (!user) return null;
  const [factRows, recent, events, mentionRows, people, servers] = await Promise.all([
    db.select().from(memories).where(eq(memories.userId, id)).orderBy(asc(memories.createdAt)),
    db.select().from(messages).where(eq(messages.userId, id)).orderBy(desc(messages.createdAt), desc(messages.id)).limit(50),
    db
      .select()
      .from(relationshipEvents)
      .where(eq(relationshipEvents.userId, id))
      .orderBy(desc(relationshipEvents.createdAt), desc(relationshipEvents.id))
      .limit(100),
    db
      .select()
      .from(memberMentions)
      .where(or(eq(memberMentions.aboutUserId, id), eq(memberMentions.byUserId, id)))
      .orderBy(desc(memberMentions.createdAt), desc(memberMentions.id))
      .limit(50),
    db.select({ id: users.id, username: users.username, displayName: users.displayName }).from(users),
    db.select({ id: guilds.id, name: guilds.name }).from(guilds),
  ]);

  const placeOf = (guildId: string | null) => (guildId ? (servers.find((s) => s.id === guildId)?.name ?? "Unknown server") : "DMs");

  const nameOf = (uid: string) => {
    const p = people.find((x) => x.id === uid);
    return p ? (p.displayName ?? p.username) : uid;
  };
  // "asked_about_them": someone asked about this member; "they_asked": this member asked about someone.
  const mentions = mentionRows.map((m) => ({
    id: m.id,
    direction: m.aboutUserId === id ? ("asked_about_them" as const) : ("they_asked" as const),
    otherUserId: m.aboutUserId === id ? m.byUserId : m.aboutUserId,
    otherName: nameOf(m.aboutUserId === id ? m.byUserId : m.aboutUserId),
    snippet: m.snippet,
    createdAt: m.createdAt,
    toldAt: m.toldAt,
  }));

  const facts = factRows.map((f) => ({ ...f, place: placeOf(f.guildId) }));
  const chat = recent.reverse().map((m) => ({ ...m, place: placeOf(m.guildId) }));
  return { user, facts, messages: chat, events, mentions };
}

export type UserDetail = NonNullable<Awaited<ReturnType<typeof getUserDetail>>>;
