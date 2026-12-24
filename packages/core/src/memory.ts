import {
  and,
  asc,
  birthdays,
  desc,
  eq,
  guildMembers,
  inArray,
  isNull,
  memberMentions,
  memories,
  messages,
  notInArray,
  or,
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
/** Impressions kept per user, and how many of the newest go into the prompt. */
export const IMPRESSION_LIMIT = 10;
export const IMPRESSIONS_IN_PROMPT = 5;
const MEMORY_MAX_LENGTH = 200;
const SNIPPET_MAX_LENGTH = 200;

export type MemoryKind = "fact" | "impression";
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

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
  /** Things they told her about themselves. */
  facts: string[];
  /** Her own feelings about them, oldest → newest (most recent few). */
  impressions: string[];
}

export async function getChatContext(db: Db, who: DiscordIdentity): Promise<ChatContext> {
  const user = await upsertUser(db, who);
  const [recent, facts, impressions] = await Promise.all([
    db
      .select({ role: messages.role, content: messages.content, createdAt: messages.createdAt })
      .from(messages)
      .where(eq(messages.userId, who.id))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(HISTORY_LIMIT),
    db
      .select({ content: memories.content })
      .from(memories)
      .where(and(eq(memories.userId, who.id), eq(memories.kind, "fact")))
      .orderBy(asc(memories.createdAt), asc(memories.id)),
    db
      .select({ content: memories.content })
      .from(memories)
      .where(and(eq(memories.userId, who.id), eq(memories.kind, "impression")))
      .orderBy(desc(memories.createdAt), desc(memories.id))
      .limit(IMPRESSIONS_IN_PROMPT),
  ]);
  return {
    user,
    history: recent.reverse(),
    facts: facts.map((f) => f.content),
    impressions: impressions.reverse().map((i) => i.content),
  };
}

function cleanText(value: unknown, max = MEMORY_MAX_LENGTH): string | null {
  if (typeof value !== "string") return null;
  const t = value.replace(/\s+/g, " ").trim().slice(0, max);
  return t.length >= 3 && t.toLowerCase() !== "null" ? t : null;
}

/** Add a fact/impression once (case-insensitive) and keep only the newest `limit` of that kind. */
async function addMemory(tx: Tx, userId: string, kind: MemoryKind, content: string, limit: number): Promise<void> {
  const existing = await tx
    .select({ id: memories.id })
    .from(memories)
    .where(and(eq(memories.userId, userId), eq(memories.kind, kind), sql`lower(${memories.content}) = lower(${content})`))
    .limit(1);
  if (existing.length) return;

  await tx.insert(memories).values({ userId, kind, content });
  const keep = tx
    .select({ id: memories.id })
    .from(memories)
    .where(and(eq(memories.userId, userId), eq(memories.kind, kind)))
    .orderBy(desc(memories.createdAt), desc(memories.id))
    .limit(limit);
  await tx
    .delete(memories)
    .where(and(eq(memories.userId, userId), eq(memories.kind, kind), notInArray(memories.id, keep)));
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
  /** Her first-person feeling about the speaker after this message (untrusted, cleaned here). */
  newImpression?: unknown;
  /** Server nickname/display name, stored for recall by other members of the same server. */
  guildDisplayName?: string | null;
  /** Other members of this server the speaker talked about → logged so she can tell them later. */
  mentionedUserIds?: string[];
  /** "While you were away" items she was given for this reply → marked as told. */
  toldMentionIds?: number[];
}

/** Persist one user→bot exchange: messages, affection, memories, mentions. */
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

      const about = [...new Set(input.mentionedUserIds ?? [])].filter((id) => id !== input.userId);
      if (about.length) {
        const snippet = input.userText.replace(/\s+/g, " ").trim().slice(0, SNIPPET_MAX_LENGTH);
        await tx
          .insert(memberMentions)
          .values(about.map((aboutUserId) => ({ guildId: input.guildId!, aboutUserId, byUserId: input.userId, snippet })));
      }
    }

    if (input.toldMentionIds?.length) {
      await tx
        .update(memberMentions)
        .set({ toldAt: now })
        .where(and(inArray(memberMentions.id, input.toldMentionIds), eq(memberMentions.aboutUserId, input.userId), isNull(memberMentions.toldAt)));
    }

    const fact = cleanText(input.newFact);
    if (fact) await addMemory(tx, input.userId, "fact", fact, FACT_LIMIT);

    const impression = cleanText(input.newImpression);
    if (impression) await addMemory(tx, input.userId, "impression", impression, IMPRESSION_LIMIT);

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
 * Wipe chat history, facts, impressions, birthdays, server membership and any "asked about"
 * logs by or about this person. Affection is kept unless resetAffection is true.
 */
export async function forgetUser(db: Db, userId: string, opts: { resetAffection?: boolean } = {}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(messages).where(eq(messages.userId, userId));
    await tx.delete(memories).where(eq(memories.userId, userId));
    await tx.delete(birthdays).where(eq(birthdays.userId, userId));
    await tx.delete(guildMembers).where(eq(guildMembers.userId, userId));
    await tx
      .delete(memberMentions)
      .where(or(eq(memberMentions.aboutUserId, userId), eq(memberMentions.byUserId, userId)));
  });
  if (opts.resetAffection) await setAffection(db, userId, 0, "reset");
}

export interface OwnMemories {
  affection: number;
  /** Facts, then impressions; each oldest → newest. */
  memories: Pick<Memory, "id" | "kind" | "content">[];
}

/** Everything she keeps about one member, for `/memories`. Read-only: doesn't create the user. */
export async function getOwnMemories(db: Db, userId: string): Promise<OwnMemories> {
  const [[user], rows] = await Promise.all([
    db.select({ affection: users.affection }).from(users).where(eq(users.id, userId)),
    db
      .select({ id: memories.id, kind: memories.kind, content: memories.content })
      .from(memories)
      .where(eq(memories.userId, userId))
      .orderBy(asc(memories.kind), asc(memories.createdAt), asc(memories.id)),
  ]);
  return { affection: user?.affection ?? 0, memories: rows };
}

/** Delete this member's memories by id (other members' ids are ignored). Returns how many were deleted. */
export async function deleteMemories(db: Db, userId: string, ids: number[]): Promise<number> {
  if (ids.length === 0) return 0;
  const deleted = await db
    .delete(memories)
    .where(and(eq(memories.userId, userId), inArray(memories.id, ids)))
    .returning({ id: memories.id });
  return deleted.length;
}

export type { Memory };
