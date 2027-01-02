/** How long she keeps what people wrote. Facts, her feelings and the score aren't touched by this. */
import { sql, type Db } from "@zt/db";
import { HISTORY_LIMIT } from "./memory";

export const MESSAGE_KEEP_DAYS = 90;

const cutoff = (now: Date, keepDays: number) => new Date(now.getTime() - keepDays * 86_400_000).toISOString();

/** postgres.js returns the rows themselves, PGlite (tests) wraps them. */
function countOf(result: unknown): number {
  const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { n: number }[];
  return rows[0]?.n ?? 0;
}

/**
 * Delete old chat messages, but always keep what she reads when she replies: each member's
 * newest messages in each server and in DMs. Someone who comes back after a year isn't a stranger.
 */
export async function pruneMessages(db: Db, now = new Date(), keepDays = MESSAGE_KEEP_DAYS): Promise<number> {
  // Same order as the history in getChatContext. Null guild ids (DMs) count as one place.
  const result = await db.execute(sql`
    with ranked as (
      select id, created_at, row_number() over (partition by user_id, guild_id order by created_at desc, id desc) as newest
      from messages
    ), gone as (
      delete from messages using ranked
      where messages.id = ranked.id and ranked.newest > ${HISTORY_LIMIT} and ranked.created_at < ${cutoff(now, keepDays)}::timestamptz
      returning 1
    )
    select count(*)::int as n from gone`);
  return countOf(result);
}

/** "Who asked about you" keeps a piece of the asker's message, so it ends with the messages. */
export async function pruneMentions(db: Db, now = new Date(), keepDays = MESSAGE_KEEP_DAYS): Promise<number> {
  const result = await db.execute(sql`
    with gone as (delete from member_mentions where created_at < ${cutoff(now, keepDays)}::timestamptz returning 1)
    select count(*)::int as n from gone`);
  return countOf(result);
}
