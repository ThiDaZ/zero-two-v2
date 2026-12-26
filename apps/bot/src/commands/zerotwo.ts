import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContainerBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SectionBuilder,
  SeparatorBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  type ChatInputCommandInteraction,
  type MessageComponentInteraction,
} from "discord.js";
import {
  REPLY_MODES,
  REPLY_MODE_INFO,
  birthdayChannel,
  getServerSettings,
  patchGuildSettings,
  setAnnounceChannel,
  type ReplyMode,
  type ServerAdminPatch,
  type ServerSettings,
  type SettingsWriteResult,
} from "@zt/core";
import { getDb } from "@zt/db";
import { checkTarget } from "../announcer";
import type { SlashCommand } from "./index";

/** The menu closes after this long without a click. */
const IDLE_MS = 5 * 60_000;
const COLOR = 0xe0457b;
/** Discord's limit for one select menu. The admin allows longer lists. */
const MENU_MAX = 25;

const COOLDOWNS = [0, 3, 5, 10, 30, 60, 300, 600];
const cooldownLabel = (s: number) => (s === 0 ? "No cooldown" : s >= 60 && s % 60 === 0 ? `${s / 60} minute${s === 60 ? "" : "s"}` : `${s} seconds`);

const TOGGLES = {
  respondToName: { label: "Answer to her name", help: () => "“zero two”, “02” or “002” counts as a mention." },
  reactionsEnabled: { label: "Emoji reactions", help: () => "She sometimes reacts to a message she replies to." },
  welcomeBacksEnabled: { label: "Welcome-backs", help: () => "A warm hello when someone close returns after 14+ days." },
  birthdaysEnabled: {
    label: "Birthday wishes",
    help: ({ settings }: ServerSettings) => {
      const channel = birthdayChannel(settings);
      return `Members use \`/birthday set\`. ${channel ? `Posted in <#${channel}>.` : "Without a chat channel, she says it in a reply."}`;
    },
  },
} as const;
type ToggleField = keyof typeof TOGGLES;

const CHAT_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildVoice] as const;

const text = (content: string) => new TextDisplayBuilder().setContent(content);

function channelMenu(id: string, picked: string[], s: ServerSettings, opts: { max: number; placeholder: string; types: readonly (typeof CHAT_TYPES)[number][] }) {
  const known = picked.filter((p) => s.channels.some((c) => c.id === p)); // Discord rejects deleted channels
  const menu = new ChannelSelectMenuBuilder().setCustomId(`zt:${id}`).setChannelTypes(...opts.types).setMinValues(0).setMaxValues(opts.max);
  // Saving from a menu that can't show the whole list would drop the rest.
  if (known.length > MENU_MAX) menu.setPlaceholder(`${known.length} channels, too many for this menu`).setDisabled(true);
  else menu.setPlaceholder(opts.placeholder).setDefaultChannels(known);
  return menu;
}

/** The whole menu, drawn from what's saved. `note` says what the last click did. */
function settingsView(s: ServerSettings, note: string, closed = false) {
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
    .addActionRowComponents(
      row(
        channelMenu("announce", s.announceChannelId ? [s.announceChannelId] : [], s, {
          max: 1,
          placeholder: "No announcements in this server",
          types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
        }),
      ),
    )
    .addTextDisplayComponents(text("**Cooldown**\nHow long she waits between two replies to the same person."))
    .addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId("zt:cooldownSeconds")
          .addOptions(cooldowns.map((c) => ({ value: String(c), label: cooldownLabel(c), default: c === settings.cooldownSeconds }))),
      ),
    )
    .addSeparatorComponents(new SeparatorBuilder());

  for (const field of Object.keys(TOGGLES) as ToggleField[]) {
    const on = settings[field];
    box.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(text(`**${TOGGLES[field].label}: ${on ? "on" : "off"}**\n${TOGGLES[field].help(s)}`))
        .setButtonAccessory(
          new ButtonBuilder()
            // The wanted state is in the id, so a double click can't flip it back.
            .setCustomId(`zt:toggle:${field}:${on ? "off" : "on"}`)
            .setLabel(on ? "Turn off" : "Turn on")
            .setStyle(on ? ButtonStyle.Secondary : ButtonStyle.Primary)
            .setDisabled(closed),
        ),
    );
  }
  if (note) box.addSeparatorComponents(new SeparatorBuilder()).addTextDisplayComponents(text(note));
  return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } } as const;
}

/** Turns a click into a saved change. Everything is checked again here and in core. */
async function applyClick(click: MessageComponentInteraction, guildId: string, s: ServerSettings): Promise<SettingsWriteResult> {
  const db = getDb();
  const [, field, toggle, wanted] = click.customId.split(":");
  const save = (patch: ServerAdminPatch) => patchGuildSettings(db, guildId, patch);

  if (click.isButton() && field === "toggle" && toggle && Object.hasOwn(TOGGLES, toggle)) return save({ [toggle]: wanted === "on" });
  if (click.isStringSelectMenu()) {
    if (field === "replyMode") return save({ replyMode: click.values[0] as ReplyMode });
    if (field === "cooldownSeconds") return save({ cooldownSeconds: Number(click.values[0]) });
  }
  if (click.isChannelSelectMenu()) {
    const hidden = click.values.find((id) => !s.channels.some((c) => c.id === id));
    if (hidden) return { ok: false, error: `I can't see <#${hidden}>. Give me **View Channel** there first.` };
    if (field === "chatChannelIds" || field === "ignoredChannelIds") return save({ [field]: click.values });
    if (field === "announce") {
      const channelId = click.values[0] ?? null;
      const target = channelId && click.client.isReady() ? await checkTarget(click.client, channelId) : null;
      if (target && !target.ok) return { ok: false, error: target.error };
      return setAnnounceChannel(db, guildId, channelId);
    }
  }
  return { ok: false, error: "I don't know that button. Run the command again." };
}

async function settings(interaction: ChatInputCommandInteraction, guildId: string): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const first = await getServerSettings(getDb(), guildId);
  if (!first) {
    await interaction.editReply({ content: "I'm still getting to know this server. Try again in a minute." });
    return;
  }
  let current = first;
  // Each click brings a fresh 15-minute token, so the last edit goes through the latest one.
  let latest: ChatInputCommandInteraction | MessageComponentInteraction = interaction;
  const message = await interaction.editReply(settingsView(current, ""));
  const collector = message.createMessageComponentCollector({ idle: IDLE_MS, filter: (i) => i.user.id === interaction.user.id });

  collector.on("collect", async (click) => {
    try {
      await click.deferUpdate();
      latest = click;
      // They may have lost the permission while the menu was open.
      if (!canManage(click)) return void collector.stop("denied");
      const result = await applyClick(click, guildId, current);
      current = (await getServerSettings(getDb(), guildId)) ?? current;
      await click.editReply(settingsView(current, result.ok ? "✅ Saved." : `⚠️ Not saved. ${result.error}`));
    } catch (err) {
      console.error("[command:zerotwo]", err);
      await click.editReply(settingsView(current, "⚠️ Something broke, so that may not be saved. Try again.")).catch(() => {});
    }
  });
  collector.on("end", (_clicks, reason) => {
    const note = reason === "denied" ? "⚠️ You need **Manage Server** for this." : "-# Closed. Run `/zerotwo settings` to change something.";
    void latest.editReply(settingsView(current, note, true)).catch(() => {});
  });
}

const canManage = (i: ChatInputCommandInteraction | MessageComponentInteraction) => !!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);

export const zerotwoCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("zerotwo")
    .setDescription("Set up Zero Two in this server")
    .setContexts(InteractionContextType.Guild)
    // Hides it from everyone else. Servers can change that, so it's checked again below.
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName("settings").setDescription("When and where she replies, announcements and little touches")),

  async execute(interaction) {
    if (!interaction.guildId || !canManage(interaction)) {
      await interaction.reply({ content: "Only members with **Manage Server** can change how I behave here~", flags: MessageFlags.Ephemeral });
      return;
    }
    await settings(interaction, interaction.guildId);
  },
};
