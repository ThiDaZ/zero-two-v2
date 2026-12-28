import { and, desc, eq, guildMembers, inArray, isNull, memberMentions, memories, ne, users, type Db } from "@zt/db";
import { canShareOthersFacts, stageFor, type Stage } from "./relationship";

export const MAX_PEOPLE_PER_MESSAGE = 3;
export const FACTS_PER_PERSON = 5;
export const IMPRESSIONS_PER_PERSON = 2;
/** "While you were away": at most this many askers, with their latest few messages each. */
export const MAX_AWAY_ASKERS = 3;
export const SNIPPETS_PER_ASKER = 3;
const MIN_NAME_LENGTH = 3;

export interface MemberName {
  userId: string;
  names: (string | null | undefined)[];
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Names this long may match with one typo ("daniel" ↔ "danial"). Shorter names must match exactly. */
const FUZZY_MIN_LENGTH = 5;

/** True when a and b differ by at most one insert, delete or substitution. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Words of the message (Unicode letters/digits/underscore), lowercased. */
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];

/**
 * Pure: which known members does this message talk about?
 * Explicit @mentions come first, then whole-word name matches (case-insensitive,
 * Unicode-aware). Names shorter than 3 chars are ignored to avoid false hits.
 */
export function matchMentionedMembers(
  text: string,
  members: MemberName[],
  mentionedIds: string[],
  limit = MAX_PEOPLE_PER_MESSAGE,
): string[] {
  const known = new Set(members.map((m) => m.userId));
  const found: string[] = [];
  const add = (id: string) => {
    if (found.length < limit && !found.includes(id)) found.push(id);
  };

  for (const id of mentionedIds) if (known.has(id)) add(id);

  const cleanNames = (m: MemberName) =>
    [...new Set(m.names.map((n) => n?.trim()).filter((n): n is string => !!n && n.length >= MIN_NAME_LENGTH))];

  // 1) Exact whole-word (or whole-phrase, for names with spaces) matches.
  for (const m of members) {
    const hit = cleanNames(m).some((n) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(n)}(?![\\p{L}\\p{N}_])`, "iu").test(text));
    if (hit) add(m.userId);
  }

  // 2) One-typo matches for single-word names of 5+ letters.
  const words = wordsOf(text).filter((w) => w.length >= FUZZY_MIN_LENGTH - 1);
  for (const m of members) {
    const hit = cleanNames(m)
      .map((n) => n.toLowerCase())
      .filter((n) => n.length >= FUZZY_MIN_LENGTH && /^[\p{L}\p{N}_]+$/u.test(n))
      .some((n) => words.some((w) => withinOneEdit(w, n)));
    if (hit) add(m.userId);
  }
  return found;
}

/** Keep server membership fresh (called with each saved exchange in a server). */
export async function touchGuildMember(
  db: Pick<Db, "insert">,
  input: { guildId: string; userId: string; displayName?: string | null },
): Promise<void> {
  const now = new Date();
  await db
    .insert(guildMembers)
    .values({ guildId: input.guildId, userId: input.userId, displayName: input.displayName ?? null, lastSeenAt: now })
    .onConflictDoUpdate({
      target: [guildMembers.guildId, guildMembers.userId],
      set: { displayName: input.displayName ?? null, lastSeenAt: now },
    });
}

export interface KnownPerson {
  userId: string;
  name: string;
  stage: Stage;
  score: number;
  /** Empty when the asker isn't trusted enough to hear them. */
  facts: string[];
  /** Her own feelings about them (also withheld from untrusted askers). */
  impressions: string[];
}

export interface PeopleContext {
  people: KnownPerson[];
  /** Whether facts were allowed for this asker (prompt tells her to keep quiet otherwise). */
  factsShared: boolean;
}

/**
 * Other members of THIS server that the message talks about. Never looks outside
 * the given guild (their facts and her feelings neither); returns nothing for DMs (no guildId).
 */
export async function getMentionedPeople(
  db: Db,
  input: { guildId: string | null; askerId: string; askerScore: number; text: string; mentionedIds: string[] },
): Promise<PeopleContext> {
  const factsShared = canShareOthersFacts(input.askerScore);
  if (!input.guildId) return { people: [], factsShared };

  const rows = await db
    .select({
      userId: guildMembers.userId,
      serverName: guildMembers.displayName,
      globalName: users.displayName,
      username: users.username,
      affection: users.affection,
      minorAt: users.minorAt,
    })
    .from(guildMembers)
    .innerJoin(users, eq(users.id, guildMembers.userId))
    .where(and(eq(guildMembers.guildId, input.guildId), ne(guildMembers.userId, input.askerId)))
    .orderBy(desc(guildMembers.lastSeenAt))
    .limit(500);

  const ids = matchMentionedMembers(
    input.text,
    rows.map((r) => ({ userId: r.userId, names: [r.serverName, r.globalName, r.username] })),
    input.mentionedIds,
  );
  if (ids.length === 0) return { people: [], factsShared };

  const memoryRows = factsShared
    ? await db
        .select({ userId: memories.userId, kind: memories.kind, content: memories.content })
        .from(memories)
        .where(and(inArray(memories.userId, ids), eq(memories.guildId, input.guildId)))
        .orderBy(desc(memories.createdAt), desc(memories.id))
    : [];
  // Nobody gets details about someone under 18, however much she likes the asker.
  const shareable = ids.filter((id) => !rows.find((r) => r.userId === id)!.minorAt);
  const pick = (id: string, kind: "fact" | "impression", n: number) =>
    memoryRows.filter((m) => m.userId === id && m.kind === kind && shareable.includes(id)).slice(0, n).map((m) => m.content);

  const people = ids.map((id) => {
    const r = rows.find((x) => x.userId === id)!;
    return {
      userId: id,
      name: r.serverName ?? r.globalName ?? r.username,
      stage: stageFor(r.affection, !!r.minorAt),
      score: r.affection,
      facts: pick(id, "fact", FACTS_PER_PERSON),
      impressions: pick(id, "impression", IMPRESSIONS_PER_PERSON),
    };
  });
  return { people, factsShared };
}

export interface AwayNewsItem {
  askerId: string;
  askerName: string;
  /** How she feels about the asker. */
  stage: Stage;
  score: number;
  impressions: string[];
  /** What the asker said, oldest → newest (latest few). */
  snippets: string[];
  /** Total times this asker brought them up while they were away. */
  count: number;
}

export interface AwayNews {
  /** member_mentions rows covered by `items`; mark them told after she replies. */
  ids: number[];
  items: AwayNewsItem[];
}

const NO_NEWS: AwayNews = { ids: [], items: [] };

/**
 * "While you were away, X asked about you": pending mentions about this member in
 * THIS server. Only shared with members she's at least Friendly with; otherwise
 * they stay pending until she is.
 */
export async function getAwayNews(
  db: Db,
  input: { guildId: string | null; userId: string; listenerScore: number },
): Promise<AwayNews> {
  if (!input.guildId || !canShareOthersFacts(input.listenerScore)) return NO_NEWS;

  const rows = await db
    .select({
      id: memberMentions.id,
      byUserId: memberMentions.byUserId,
      snippet: memberMentions.snippet,
      createdAt: memberMentions.createdAt,
      serverName: guildMembers.displayName,
      globalName: users.displayName,
      username: users.username,
      affection: users.affection,
      minorAt: users.minorAt,
    })
    .from(memberMentions)
    .innerJoin(users, eq(users.id, memberMentions.byUserId))
    .leftJoin(guildMembers, and(eq(guildMembers.guildId, memberMentions.guildId), eq(guildMembers.userId, memberMentions.byUserId)))
    .where(
      and(
        eq(memberMentions.guildId, input.guildId),
        eq(memberMentions.aboutUserId, input.userId),
        isNull(memberMentions.toldAt),
      ),
    )
    .orderBy(desc(memberMentions.createdAt), desc(memberMentions.id))
    .limit(50);
  if (rows.length === 0) return NO_NEWS;

  // Group by asker, most recent askers first.
  const askerIds = [...new Set(rows.map((r) => r.byUserId))].slice(0, MAX_AWAY_ASKERS);
  const impressionRows = await db
    .select({ userId: memories.userId, content: memories.content })
    .from(memories)
    .where(and(inArray(memories.userId, askerIds), eq(memories.kind, "impression"), eq(memories.guildId, input.guildId)))
    .orderBy(desc(memories.createdAt), desc(memories.id));

  const items = askerIds.map((askerId) => {
    const mine = rows.filter((r) => r.byUserId === askerId);
    const r = mine[0]!;
    return {
      askerId,
      askerName: r.serverName ?? r.globalName ?? r.username,
      stage: stageFor(r.affection, !!r.minorAt),
      score: r.affection,
      impressions: impressionRows.filter((i) => i.userId === askerId).slice(0, IMPRESSIONS_PER_PERSON).map((i) => i.content),
      snippets: mine.slice(0, SNIPPETS_PER_ASKER).reverse().map((m) => m.snippet),
      count: mine.length,
    };
  });
  return { ids: rows.filter((r) => askerIds.includes(r.byUserId)).map((r) => r.id), items };
}
