import { and, birthdays, eq, guilds, inArray, isNull, ne, or, type Db } from "@zt/db";
import { birthdayChannel } from "./reply-rules";
import { birthdaysOn, isValidBirthday, type LocalDay } from "./touches";

type Today = Pick<LocalDay, "year" | "month" | "day">;

/** Saves or changes a birthday for one server. The user must exist (upsertUser). */
export async function setBirthday(db: Db, b: { guildId: string; userId: string; month: number; day: number }): Promise<void> {
  if (!isValidBirthday(b.month, b.day)) throw new Error("Not a real date");
  // Changing the date keeps wishedYear, so nobody gets several birthdays a year that way.
  await db
    .insert(birthdays)
    .values({ guildId: b.guildId, userId: b.userId, month: b.month, day: b.day })
    .onConflictDoUpdate({ target: [birthdays.guildId, birthdays.userId], set: { month: b.month, day: b.day } });
}

/** Returns the deleted date, or null when there was none. */
export async function removeBirthday(db: Db, guildId: string, userId: string): Promise<{ month: number; day: number } | null> {
  const [row] = await db
    .delete(birthdays)
    .where(and(eq(birthdays.guildId, guildId), eq(birthdays.userId, userId)))
    .returning({ month: birthdays.month, day: birthdays.day });
  return row ?? null;
}

const isToday = (today: Today) =>
  or(...birthdaysOn(today).map((d) => and(eq(birthdays.month, d.month), eq(birthdays.day, d.day))));
const notWished = (year: number) => or(isNull(birthdays.wishedYear), ne(birthdays.wishedYear, year));

/** Is it this member's birthday here, and has she not said so yet? */
export async function isUnwishedBirthday(db: Db, q: { guildId: string; userId: string; today: Today }): Promise<boolean> {
  const rows = await db
    .select({ userId: birthdays.userId })
    .from(birthdays)
    .where(and(eq(birthdays.guildId, q.guildId), eq(birthdays.userId, q.userId), isToday(q.today), notWished(q.today.year)));
  return rows.length > 0;
}

/** Most names in one post; the rest follow in the next one. */
const MAX_PER_POST = 20;

export interface BirthdayPost {
  guildId: string;
  channelId: string;
  userIds: string[];
}

/** Today's wishes to post: one per server that has birthdays on and a chat channel. */
export async function dueBirthdayPosts(db: Db, today: Today): Promise<BirthdayPost[]> {
  const rows = await db
    .select({ guildId: birthdays.guildId, userId: birthdays.userId, replyMode: guilds.replyMode, chatChannelIds: guilds.chatChannelIds })
    .from(birthdays)
    .innerJoin(guilds, eq(guilds.id, birthdays.guildId))
    .where(and(eq(guilds.birthdaysEnabled, true), isNull(guilds.leftAt), isToday(today), notWished(today.year)))
    .orderBy(birthdays.createdAt);
  const posts = new Map<string, BirthdayPost>();
  for (const r of rows) {
    const channelId = birthdayChannel(r);
    if (!channelId) continue; // she says it in a reply instead
    const post = posts.get(r.guildId) ?? { guildId: r.guildId, channelId, userIds: [] };
    if (post.userIds.length < MAX_PER_POST) post.userIds.push(r.userId);
    posts.set(r.guildId, post);
  }
  return [...posts.values()];
}

/**
 * Marks members as wished this year and returns the ones that weren't yet. Atomic, and
 * done before posting, so a crash or a second process can't wish anyone twice.
 */
export async function claimBirthdays(db: Db, guildId: string, userIds: string[], year: number): Promise<string[]> {
  if (!userIds.length) return [];
  const rows = await db
    .update(birthdays)
    .set({ wishedYear: year })
    .where(and(eq(birthdays.guildId, guildId), inArray(birthdays.userId, userIds), notWished(year)))
    .returning({ userId: birthdays.userId });
  return rows.map((r) => r.userId);
}

/** The post failed: let a later try wish them. */
export async function unclaimBirthdays(db: Db, guildId: string, userIds: string[]): Promise<void> {
  if (!userIds.length) return;
  await db
    .update(birthdays)
    .set({ wishedYear: null })
    .where(and(eq(birthdays.guildId, guildId), inArray(birthdays.userId, userIds)));
}
