import {
  and,
  asc,
  desc,
  eq,
  guildMembers,
  inArray,
  memories,
  messages,
  notInArray,
  relationshipEvents,
  sql,
  users,
  type Db,
  type Memory,
  type Message,
  type User,
} from "@zt/db";
import { applyDelta, clampScore, type AffectionChange } from "./relationship";
import { touchGuildMember } from "./people";

export const HISTORY_LIMIT = 15;
export const FACT_LIMIT = 30;
const FACT_MAX_LENGTH = 200;

export interface DiscordIdentity {
  id: string;
  username: string;
  displayName?: string | null;
}

/** Create the user on first contact, refresh their names afterwards. */
export async function upsertUser(db: Db, who: DiscordIdentity): Promise<User> {
  const [row] = await db
    .insert(users)
    .values({ id: who.id, username: who.username, displayName: who.displayName ?? null })
    .onConflictDoUpdate({
      target: users.id,
      set: { username: who.username, displayName: who.displayName ?? null },
    })
    .returning();
  return row!;
}

export interface ChatContext {
  user: User;
  /** Oldest → newest. */
  history: Pick<Message, "role" | "content" | "createdAt">[];
  facts: string[];
}

export async function getChatContext(db: Db, who: DiscordIdentity): Promise<ChatContext> {
  const user = await upsertUser(db, who);
  const [recent, facts] = await Promise.all([
    db
      .select({ role: messages.role, content: messages.content, createdAt: messages.createdAt })
      .from(messages)
      .where(eq(messages.userId, who.id))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(HISTORY_LIMIT),
    db
      .select({ content: memories.content })
      .from(memories)
      .where(eq(memories.userId, who.id))
      .orderBy(asc(memories.createdAt)),
  ]);
  return { user, history: recent.reverse(), facts: facts.map((f) => f.content) };
}

function cleanFact(fact: unknown): string | null {
  if (typeof fact !== "string") return null;
  const f = fact.replace(/\s+/g, " ").trim().slice(0, FACT_MAX_LENGTH);
  return f.length >= 3 ? f : null;
}

export interface RecordExchangeInput {
  userId: string;
  guildId: string | null;
  channelId: string;
  userText: string;
  replyText: string;
  /** Raw, untrusted delta from the model; clamped here. */
  rawDelta: unknown;
  newFact?: unknown;
  /** Server nickname/display name, stored for recall by other members of the same server. */
  guildDisplayName?: string | null;
}

/** Persist one user→bot exchange, apply the affection change and store any new fact. */
export async function recordExchange(db: Db, input: RecordExchangeInput): Promise<AffectionChange> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ affection: users.affection })
      .from(users)
      .where(eq(users.id, input.userId))
      .for("update");
    if (!current) throw new Error(`User ${input.userId} not found; call upsertUser first`);

    const change = applyDelta(current.affection, input.rawDelta);
    const now = new Date();

    await tx.insert(messages).values([
      { userId: input.userId, guildId: input.guildId, channelId: input.channelId, role: "user", content: input.userText, createdAt: now },
      { userId: input.userId, guildId: input.guildId, channelId: input.channelId, role: "assistant", content: input.replyText, createdAt: new Date(now.getTime() + 1) },
    ]);

    await tx
      .update(users)
      .set({
        affection: change.after,
        messageCount: sql`${users.messageCount} + 1`,
        lastInteractionAt: now,
      })
      .where(eq(users.id, input.userId));

    if (change.delta !== 0) {
      await tx.insert(relationshipEvents).values({
        userId: input.userId,
        delta: change.delta,
        scoreAfter: change.after,
        reason: "chat",
      });
    }

    if (input.guildId) {
      await touchGuildMember(tx, { guildId: input.guildId, userId: input.userId, displayName: input.guildDisplayName });
    }

    const fact = cleanFact(input.newFact);
    if (fact) {
      const existing = await tx
        .select({ id: memories.id })
        .from(memories)
        .where(and(eq(memories.userId, input.userId), sql`lower(${memories.content}) = lower(${fact})`))
        .limit(1);
      if (existing.length === 0) {
        await tx.insert(memories).values({ userId: input.userId, content: fact });
        // Keep only the newest FACT_LIMIT facts.
        const keep = tx
          .select({ id: memories.id })
          .from(memories)
          .where(eq(memories.userId, input.userId))
          .orderBy(desc(memories.createdAt), desc(memories.id))
          .limit(FACT_LIMIT);
        await tx.delete(memories).where(and(eq(memories.userId, input.userId), notInArray(memories.id, keep)));
      }
    }

    return change;
  });
}

/** Set a score directly (admin), with an audit event. */
export async function setAffection(db: Db, userId: string, score: number, reason = "admin"): Promise<number> {
  return db.transaction(async (tx) => {
    const [current] = await tx.select({ affection: users.affection }).from(users).where(eq(users.id, userId)).for("update");
    if (!current) throw new Error(`User ${userId} not found`);
    const after = clampScore(score);
    if (after !== current.affection) {
      await tx.update(users).set({ affection: after }).where(eq(users.id, userId));
      await tx.insert(relationshipEvents).values({ userId, delta: after - current.affection, scoreAfter: after, reason });
    }
    return after;
  });
}

/**
 * Wipe chat history + facts, and server membership so other members can no longer
 * ask her about this person. Affection is kept unless resetAffection is true.
 */
export async function forgetUser(db: Db, userId: string, opts: { resetAffection?: boolean } = {}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(messages).where(eq(messages.userId, userId));
    await tx.delete(memories).where(eq(memories.userId, userId));
    await tx.delete(guildMembers).where(eq(guildMembers.userId, userId));
  });
  if (opts.resetAffection) await setAffection(db, userId, 0, "reset");
}

export async function deleteMemories(db: Db, userId: string, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await db.delete(memories).where(and(eq(memories.userId, userId), inArray(memories.id, ids)));
}

export type { Memory };
