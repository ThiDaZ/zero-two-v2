import {
  ActionRowBuilder,
  ContainerBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type ChannelSelectMenuBuilder,
  type Guild,
} from "discord.js";
import { REPLY_MODES, REPLY_MODE_INFO, type ServerAccess, type ServerSettings } from "@zt/core";
import { CHAT_TYPES, COLOR, MENU_MAX, TOGGLES, addManagerRole, addToggle, announceMenu, applyClick, channelMenu, runMenu, text, type ToggleField } from "../server-menu";
import { runSetup } from "../setup";
import type { SlashCommand } from "./index";

const COOLDOWNS = [0, 3, 5, 10, 30, 60, 300, 600];
const cooldownLabel = (s: number) => (s === 0 ? "No cooldown" : s >= 60 && s % 60 === 0 ? `${s / 60} minute${s === 60 ? "" : "s"}` : `${s} seconds`);

/** The whole menu, drawn from what's saved. `note` says what the last click did. */
function settingsView(s: ServerSettings, note: string, closed: boolean, who: ServerAccess, guild: Guild | null) {
  const { settings } = s;
  const mode = REPLY_MODE_INFO[settings.replyMode];
  const cooldowns = [...new Set([...COOLDOWNS, settings.cooldownSeconds])].sort((a, b) => a - b);
  const row = (menu: StringSelectMenuBuilder | ChannelSelectMenuBuilder) => {
    if (closed) menu.setDisabled(true);
    return new ActionRowBuilder<StringSelectMenuBuilder | ChannelSelectMenuBuilder>().addComponents(menu);
  };

  const box = new ContainerBuilder()
    .setAccentColor(COLOR)
    .addTextDisplayComponents(text("## Zero Two in this server\nEvery change is saved right away."), text(`**When she replies**\n${mode.description}`))
    .addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId("zt:replyMode")
          .addOptions(REPLY_MODES.map((m) => ({ value: m, label: REPLY_MODE_INFO[m].label, default: m === settings.replyMode }))),
      ),
    )
    .addTextDisplayComponents(text(`**Chat channels**\nShe answers every message here.${mode.needsChannels ? "" : ` Not used by “${mode.label}”.`}`))
    .addActionRowComponents(row(channelMenu("chatChannelIds", settings.chatChannelIds, s, { max: MENU_MAX, placeholder: "No chat channels", types: CHAT_TYPES })))
    .addTextDisplayComponents(text("**Ignored channels**\nShe never replies here, even when mentioned."))
    .addActionRowComponents(row(channelMenu("ignoredChannelIds", settings.ignoredChannelIds, s, { max: MENU_MAX, placeholder: "No ignored channels", types: CHAT_TYPES })))
    .addTextDisplayComponents(text("**Announcements**\nWhere she posts maintenance and update notes. Never pings."))
    .addActionRowComponents(row(announceMenu(s)))
    .addTextDisplayComponents(text("**Cooldown**\nHow long she waits between two replies to the same person."))
    .addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId("zt:cooldownSeconds")
          .addOptions(cooldowns.map((c) => ({ value: String(c), label: cooldownLabel(c), default: c === settings.cooldownSeconds }))),
      ),
    )
    .addSeparatorComponents(new SeparatorBuilder());

  for (const field of Object.keys(TOGGLES) as ToggleField[]) addToggle(box, field, s, closed);
  if (who.manageServer) addManagerRole(box, s, guild, closed);
  if (note) box.addSeparatorComponents(new SeparatorBuilder()).addTextDisplayComponents(text(note));
  return { components: [box] };
}

export const zerotwoCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("zerotwo")
    .setDescription("Set up Zero Two in this server")
    .setContexts(InteractionContextType.Guild)
    // Only decides who sees it, and most mods have this one. Who may use it is checked in runMenu.
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand((s) => s.setName("setup").setDescription("First time here? A short guided setup"))
    .addSubcommand((s) => s.setName("settings").setDescription("When and where she replies, announcements, little touches and the mod role")),

  async execute(interaction) {
    const { guildId, guild } = interaction;
    if (!guildId) {
      await interaction.reply({ content: "This only works in a server~", flags: MessageFlags.Ephemeral });
      return;
    }
    if (interaction.options.getSubcommand() === "setup") return runSetup(interaction, guildId);
    await runMenu(interaction, guildId, (_s, who) => ({
      command: "/zerotwo settings",
      view: (s, note, closed) => settingsView(s, note, closed, who, guild),
      click: async (click, s) => {
        const result = await applyClick(click, guildId, s);
        return { note: result.ok ? "✅ Saved." : `⚠️ Not saved. ${result.error}` };
      },
    }));
  },
};
