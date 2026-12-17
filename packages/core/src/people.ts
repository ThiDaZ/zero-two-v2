import { and, desc, eq, guildMembers, inArray, memories, ne, users, type Db } from "@zt/db";
import { canShareOthersFacts, stageFor, type Stage } from "./relationship";

export const MAX_PEOPLE_PER_MESSAGE = 3;
export const FACTS_PER_PERSON = 5;
const MIN_NAME_LENGTH = 3;

export interface MemberName {
  userId: string;
  names: (string | null | undefined)[];
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Names this long may match with one typo ("thidas" ↔ "thidaz"). Shorter names must match exactly. */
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
}

export interface PeopleContext {
  people: KnownPerson[];
  /** Whether facts were allowed for this asker (prompt tells her to keep quiet otherwise). */
  factsShared: boolean;
}

/**
 * Other members of THIS server that the message talks about. Never looks outside
 * the given guild; returns nothing for DMs (no guildId).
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

  const factRows = factsShared
    ? await db
        .select({ userId: memories.userId, content: memories.content })
        .from(memories)
        .where(inArray(memories.userId, ids))
        .orderBy(desc(memories.createdAt), desc(memories.id))
    : [];

  const people = ids.map((id) => {
    const r = rows.find((x) => x.userId === id)!;
    return {
      userId: id,
      name: r.serverName ?? r.globalName ?? r.username,
      stage: stageFor(r.affection),
      score: r.affection,
      facts: factRows.filter((f) => f.userId === id).slice(0, FACTS_PER_PERSON).map((f) => f.content),
    };
  });
  return { people, factsShared };
}
