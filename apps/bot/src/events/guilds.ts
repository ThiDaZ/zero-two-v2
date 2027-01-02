import { ChannelType, Events, type Client, type Guild, type GuildBasedChannel } from "discord.js";
import { markGuildLeft, markMissingGuildsLeft, syncGuild, welcomeIsFresh, type GuildInfo } from "@zt/core";
import { getDb, type GuildChannel } from "@zt/db";
import { env } from "../env";
import { postWelcome } from "../welcome";

/** Channel types people chat in (threads/forum posts follow their parent's settings). */
const CHAT_TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildVoice]);

function channelsOf(guild: Guild): GuildChannel[] {
  const pos = (c: { rawPosition?: number }) => c.rawPosition ?? 0;
  return [...guild.channels.cache.values()]
    .filter((c): c is GuildBasedChannel & { name: string } => CHAT_TYPES.has(c.type) && c.viewable)
    .sort(
      (a, b) =>
        // Discord's order: by category (uncategorised first), text before voice, then position.
        (a.parent ? pos(a.parent) : -1) - (b.parent ? pos(b.parent) : -1) ||
        (a.parentId ?? "").localeCompare(b.parentId ?? "") || // categories can share a position
        Number(a.type === ChannelType.GuildVoice) - Number(b.type === ChannelType.GuildVoice) ||
        pos(a as { rawPosition?: number }) - pos(b as { rawPosition?: number }) ||
        a.id.localeCompare(b.id),
    )
    .map((c, i) => ({ id: c.id, name: c.name, category: c.parent?.name ?? null, position: i }));
}

export function guildInfo(guild: Guild): GuildInfo {
  return {
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    memberCount: guild.memberCount ?? null,
    channels: channelsOf(guild),
    joinedAt: guild.joinedAt ?? null,
  };
}

const log = (what: string) => (err: unknown) => console.warn(`[guilds] ${what} failed:`, err instanceof Error ? err.message : err);

async function sync(guild: Guild): Promise<void> {
  // The old BOT_CHANNEL_IDS env only seeds settings for servers seen for the first time.
  await syncGuild(getDb(), guildInfo(guild), { legacyChatChannelIds: [...env.legacyChatChannelIds] });
}

/** Keep the guilds table in step with Discord so the admin can manage every server she's in. */
export function registerGuildSync(client: Client): void {
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  /** Channel edits come in bursts (e.g. reordering); sync once after they settle. */
  const syncSoon = (guild: Guild) => {
    clearTimeout(pending.get(guild.id));
    pending.set(
      guild.id,
      setTimeout(() => {
        pending.delete(guild.id);
        void sync(guild).catch(log(`sync ${guild.id}`));
      }, 2000),
    );
  };

  client.once(Events.ClientReady, async (c) => {
    const all = [...c.guilds.cache.values()];
    for (const g of all) await sync(g).catch(log(`sync ${g.id}`));
    // A local bot is in other servers than production, so it can't tell which ones production left.
    const gone = env.isPrimary ? await markMissingGuildsLeft(getDb(), all.map((g) => g.id)).catch((err) => (log("mark missing")(err), 0)) : 0;
    // Added while she was restarting: Discord sends no join event for those.
    for (const g of all) if (welcomeIsFresh(g.joinedAt)) await postWelcome(g).catch(log(`welcome ${g.id}`));
    console.log(`[guilds] synced ${all.length} server(s)${gone ? `, ${gone} marked as left` : ""}`);
  });

  client.on(Events.GuildCreate, (g) => {
    console.log(`[guilds] joined ${g.name} (${g.id})`);
    // The setup needs the synced row, so the button comes after it.
    void sync(g)
      .then(() => postWelcome(g))
      .catch(log(`join ${g.id}`));
  });
  client.on(Events.GuildDelete, (g) => {
    if (!g.available) return; // Discord outage, not a removal
    console.log(`[guilds] removed from ${g.name} (${g.id})`);
    if (env.isPrimary) void markGuildLeft(getDb(), g.id).catch(log(`leave ${g.id}`));
  });
  client.on(Events.GuildUpdate, (_old, g) => syncSoon(g));
  client.on(Events.ChannelCreate, (ch) => syncSoon(ch.guild));
  client.on(Events.ChannelUpdate, (_old, ch) => {
    if ("guild" in ch) syncSoon(ch.guild);
  });
  client.on(Events.ChannelDelete, (ch) => {
    if ("guild" in ch) syncSoon(ch.guild);
  });
}
