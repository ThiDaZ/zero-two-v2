import { PermissionFlagsBits, type Client, type Message } from "discord.js";
import {
  BIRTHDAY_POST_HOUR,
  REACTION_COOLDOWN_MS,
  birthdayChannel,
  birthdayWish,
  claimBirthdays,
  dueBirthdayPosts,
  isUnwishedBirthday,
  localDay,
  removeBirthday,
  unclaimBirthdays,
  welcomeBackDays,
  type ReplySettings,
} from "@zt/core";
import type { Touches } from "@zt/ai";
import { getDb, type User } from "@zt/db";
import { checkTarget } from "./announcer";
import { addJob } from "./background";
import { env } from "./env";

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

// ── In a reply ───────────────────────────────────────────────────────────────

const lastReactionAt = new Map<string, number>();

/** Reactions are for servers only: switched on, allowed by Discord, and not too soon after the last one here. */
function canReact(message: Message, settings: ReplySettings | null): boolean {
  if (!settings?.reactionsEnabled || !message.inGuild()) return false;
  if (Date.now() - (lastReactionAt.get(message.channelId) ?? 0) < REACTION_COOLDOWN_MS) return false;
  const me = message.guild.members.me;
  return !!me && message.channel.permissionsFor(me).has([PermissionFlagsBits.AddReactions, PermissionFlagsBits.ReadMessageHistory]);
}

/** What makes this reply special, if anything. A failure here never costs the reply. */
export async function touchesFor(message: Message, settings: ReplySettings | null, user: User): Promise<Touches> {
  let birthday = false;
  // With a chat channel she posts the wish there instead (startBirthdays).
  if (message.guildId && settings?.birthdaysEnabled && !birthdayChannel(settings)) {
    birthday = await isUnwishedBirthday(getDb(), { guildId: message.guildId, userId: user.id, today: localDay(new Date(), env.timeZone) }).catch((err) => {
      console.warn("[touches] birthday not checked:", msg(err));
      return false;
    });
  }
  return {
    canReact: canReact(message, settings),
    daysAway: settings?.welcomeBacksEnabled === false ? null : welcomeBackDays(user),
    birthday,
  };
}

/** After the reply was sent: add her reaction, and remember that she said happy birthday. */
export async function finishTouches(message: Message, touches: Touches, reaction: string | null): Promise<void> {
  if (reaction) {
    lastReactionAt.set(message.channelId, Date.now());
    await message.react(reaction).catch((err) => console.warn("[touches] reaction not added:", msg(err)));
  }
  if (touches.birthday && message.guildId) {
    await claimBirthdays(getDb(), message.guildId, [message.author.id], localDay(new Date(), env.timeZone).year).catch((err) =>
      console.warn("[touches] birthday not marked:", msg(err)),
    );
  }
}

// ── Birthday posts ───────────────────────────────────────────────────────────

const POLL_MS = 10 * 60 * 1000;
const UNKNOWN_MEMBER = 10007;

/** Members who are still in the server. Someone who left has their birthday deleted. */
async function stillHere(client: Client<true>, guildId: string, userIds: string[]): Promise<string[]> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return [];
  const here: string[] = [];
  for (const id of userIds) {
    try {
      await guild.members.fetch({ user: id, force: true });
      here.push(id);
    } catch (err) {
      if ((err as { code?: unknown }).code === UNKNOWN_MEMBER) await removeBirthday(getDb(), guildId, id);
      else console.warn("[birthdays] member not checked:", msg(err));
    }
  }
  return here;
}

/** Posts today's wishes that are due. Exported so it can be tried without waiting for the timer. */
export async function postBirthdays(client: Client<true>, now = new Date()): Promise<void> {
  const today = localDay(now, env.timeZone);
  if (today.hour < BIRTHDAY_POST_HOUR) return;
  const db = getDb();
  for (const post of await dueBirthdayPosts(db, today)) {
    try {
      if (!client.guilds.cache.has(post.guildId)) continue;
      const target = await checkTarget(client, post.channelId);
      if (!target.ok) {
        console.warn(`[birthdays] ${post.guildId}: ${target.error}`);
        continue;
      }
      const claimed = await claimBirthdays(db, post.guildId, await stillHere(client, post.guildId, post.userIds), today.year);
      if (!claimed.length) continue;
      try {
        await target.send(birthdayWish(claimed));
        console.log(`[birthdays] wished ${claimed.length} member(s) in ${post.guildId}`);
      } catch (err) {
        await unclaimBirthdays(db, post.guildId, claimed);
        throw err;
      }
    } catch (err) {
      console.error(`[birthdays] ${post.guildId}, will retry:`, msg(err));
    }
  }
}

export function startBirthdays(client: Client<true>): void {
  const go = addJob("birthdays", () => postBirthdays(client), POLL_MS);
  if (!env.wakeUrl) return;
  // Nothing polls, so watch the clock (no database) and post at the birthday hour.
  let lastDay = "";
  setInterval(() => {
    const { year, month, day, hour } = localDay(new Date(), env.timeZone);
    const today = `${year}-${month}-${day}`;
    if (hour < BIRTHDAY_POST_HOUR || today === lastDay) return;
    lastDay = today;
    void go();
  }, 60_000).unref();
}
