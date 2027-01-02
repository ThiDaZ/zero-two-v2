import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, type Guild, type TextChannel } from "discord.js";
import { claimWelcome, releaseWelcome } from "@zt/core";
import { getDb } from "@zt/db";

/** Handled in index.ts, not by a collector, so the button still works after a restart. */
export const SETUP_BUTTON_ID = "zerotwo-setup";
const MAX_TRIES = 3;

const WELCOME = `So this is the new place. I'm **Zero Two**~
Mention me and I'll answer. I remember the people I talk to, so be interesting.

**Running this server?** Press the button to choose where I talk. It takes a minute, and only you see it.
-# For members with Manage Server. You can also use \`/zerotwo setup\` later. I'm an AI playing a character.`;

/** Where Discord posts join messages, else the first text channels she can write in. */
function welcomeChannels(guild: Guild): TextChannel[] {
  const me = guild.members.me;
  if (!me) return [];
  const all = [...guild.channels.cache.values()].filter((c): c is TextChannel => c.type === ChannelType.GuildText);
  all.sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition);
  return [...new Set([guild.systemChannel, ...all])].filter(
    (c): c is TextChannel => !!c && c.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]),
  );
}

/** One message per server, ever. `/zerotwo setup` works without it. */
export async function postWelcome(guild: Guild): Promise<void> {
  const db = getDb();
  if (!(await claimWelcome(db, guild.id))) return;
  const button = new ButtonBuilder().setCustomId(SETUP_BUTTON_ID).setLabel("Set me up").setStyle(ButtonStyle.Primary);
  for (const channel of welcomeChannels(guild).slice(0, MAX_TRIES)) {
    try {
      await channel.send({ content: WELCOME, components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)], allowedMentions: { parse: [] } });
      console.log(`[welcome] posted in ${guild.name} (${guild.id})`);
      return;
    } catch (err) {
      console.warn(`[welcome] #${channel.name} in ${guild.id} failed:`, err instanceof Error ? err.message : err);
    }
  }
  await releaseWelcome(db, guild.id);
  console.warn(`[welcome] no channel to post in: ${guild.name} (${guild.id})`);
}
