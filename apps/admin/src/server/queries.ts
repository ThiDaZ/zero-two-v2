import "server-only";
import { asc, count, desc, eq, getDb, memories, messages, relationshipEvents, users } from "@zt/db";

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

export async function getUserDetail(id: string) {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, id));
  if (!user) return null;
  const [facts, recent, events] = await Promise.all([
    db.select().from(memories).where(eq(memories.userId, id)).orderBy(asc(memories.createdAt)),
    db.select().from(messages).where(eq(messages.userId, id)).orderBy(desc(messages.createdAt), desc(messages.id)).limit(50),
    db
      .select()
      .from(relationshipEvents)
      .where(eq(relationshipEvents.userId, id))
      .orderBy(desc(relationshipEvents.createdAt), desc(relationshipEvents.id))
      .limit(100),
  ]);
  return { user, facts, messages: recent.reverse(), events };
}

export type UserDetail = NonNullable<Awaited<ReturnType<typeof getUserDetail>>>;
