import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  SectionBuilder,
  TextDisplayBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ContainerBuilder,
  type Guild,
  type MessageComponentInteraction,
} from "discord.js";
import {
  birthdayChannel,
  canSetUp,
  getServerSettings,
  patchGuildSettings,
  safeError,
  setAnnounceChannel,
  setManagerRole,
  type ReplyMode,
  type ServerAccess,
  type ServerAdminPatch,
  type ServerSettings,
  type SettingsWriteResult,
} from "@zt/core";
import { getDb } from "@zt/db";
import { checkTarget } from "./announcer";

/** What `/zerotwo settings` and `/zerotwo setup` share: who may use them, the inputs, and saving a click. */

/** A menu closes after this long without a click. */
const IDLE_MS = 5 * 60_000;
export const COLOR = 0xe0457b;
/** Discord's limit for one select menu. The admin allows longer lists. */
export const MENU_MAX = 25;

export const TOGGLES = {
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
export type ToggleField = keyof typeof TOGGLES;

export const CHAT_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildVoice] as const;

export const text = (content: string) => new TextDisplayBuilder().setContent(content);

export function channelMenu(id: string, picked: string[], s: ServerSettings, opts: { max: number; placeholder: string; types: readonly (typeof CHAT_TYPES)[number][] }) {
  const known = picked.filter((p) => s.channels.some((c) => c.id === p)); // Discord rejects deleted channels
  const menu = new ChannelSelectMenuBuilder().setCustomId(`zt:${id}`).setChannelTypes(...opts.types).setMinValues(0).setMaxValues(opts.max);
  // Saving from a menu that can't show the whole list would drop the rest.
  if (known.length > MENU_MAX) menu.setPlaceholder(`${known.length} channels, too many for this menu`).setDisabled(true);
  else menu.setPlaceholder(opts.placeholder).setDefaultChannels(known);
  return menu;
}

export const announceMenu = (s: ServerSettings) =>
  channelMenu("announce", s.announceChannelId ? [s.announceChannelId] : [], s, {
    max: 1,
    placeholder: "No announcements in this server",
    types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
  });

export function addToggle(box: ContainerBuilder, field: ToggleField, s: ServerSettings, closed: boolean): void {
  const on = s.settings[field];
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

/** Only shown to members with Manage Server (and checked again when saving). */
export function addManagerRole(box: ContainerBuilder, s: ServerSettings, guild: Guild | null, closed: boolean): void {
  const menu = new RoleSelectMenuBuilder().setCustomId("zt:managerRole").setMinValues(0).setMaxValues(1).setPlaceholder("No mod role").setDisabled(closed);
  if (s.managerRoleId && guild?.roles.cache.has(s.managerRoleId)) menu.setDefaultRoles(s.managerRoleId); // Discord rejects deleted roles
  box
    .addTextDisplayComponents(text("**Mod role**\nMembers with this role can use `/zerotwo` too. Everyone with **Manage Server** always can."))
    .addActionRowComponents(new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(menu));
}

export type MenuStart = ChatInputCommandInteraction | ButtonInteraction;

/** From the interaction itself, so it's what they're allowed to do right now. */
export function accessOf(i: MenuStart | MessageComponentInteraction): ServerAccess {
  const roles = i.member?.roles;
  return {
    manageServer: !!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
    roleIds: !roles ? [] : Array.isArray(roles) ? roles : [...roles.cache.keys()],
  };
}

const DENIED = "Only members with **Manage Server** or this server's mod role can change how I behave here~";

/** Turns a click into a saved change. Everything is checked again here and in core. */
export async function applyClick(click: MessageComponentInteraction, guildId: string, s: ServerSettings): Promise<SettingsWriteResult> {
  const db = getDb();
  const [, field, toggle, wanted] = click.customId.split(":");
  const save = (patch: ServerAdminPatch) => patchGuildSettings(db, guildId, patch);

  if (click.isButton() && field === "toggle" && toggle && Object.hasOwn(TOGGLES, toggle)) return save({ [toggle]: wanted === "on" });
  if (click.isStringSelectMenu()) {
    if (field === "replyMode") return save({ replyMode: click.values[0] as ReplyMode });
    if (field === "cooldownSeconds") return save({ cooldownSeconds: Number(click.values[0]) });
  }
  if (click.isRoleSelectMenu() && field === "managerRole") {
    // Otherwise a mod could hand out the access they were given.
    if (!accessOf(click).manageServer) return { ok: false, error: "Only members with **Manage Server** can change the mod role." };
    const role = click.roles.first();
    if (role && "managed" in role && role.managed) return { ok: false, error: "That role belongs to a bot. Pick one your mods have." };
    return setManagerRole(db, guildId, click.values[0] ?? null);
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

export interface Menu {
  view(s: ServerSettings, note: string, closed: boolean): { components: ContainerBuilder[] };
  /** Returns the note to show. `done` closes the menu with one last view. */
  click(click: MessageComponentInteraction, s: ServerSettings): Promise<{ note: string; done?: boolean }>;
  command: string;
}

/** Opens a menu only the caller sees and keeps it going until it's done or idle. Access is checked on every click. */
export async function runMenu(interaction: MenuStart, guildId: string, open: (s: ServerSettings, who: ServerAccess) => Menu): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const load = () => getServerSettings(getDb(), guildId);
  const first = await load();
  const who = accessOf(interaction);
  if (!canSetUp(who, first?.managerRoleId ?? null)) {
    await interaction.editReply({ content: DENIED });
    return;
  }
  if (!first) {
    await interaction.editReply({ content: "I'm still getting to know this server. Try again in a minute." });
    return;
  }
  let current = first;
  const menu = open(first, who);
  const draw = (note: string, closed = false) =>
    ({ ...menu.view(current, note, closed), flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }) as const;
  // Each click brings a fresh 15-minute token, so the last edit goes through the latest one.
  let latest: MenuStart | MessageComponentInteraction = interaction;
  const message = await interaction.editReply(draw(""));
  const collector = message.createMessageComponentCollector({ idle: IDLE_MS, filter: (i) => i.user.id === interaction.user.id });

  collector.on("collect", async (click) => {
    try {
      await click.deferUpdate();
      latest = click;
      current = (await load()) ?? current;
      // They may have lost the permission or the role while the menu was open.
      if (!canSetUp(accessOf(click), current.managerRoleId)) return void collector.stop("denied");
      const result = await menu.click(click, current);
      current = (await load()) ?? current;
      if (result.done) collector.stop("done");
      await click.editReply(draw(result.note, result.done));
    } catch (err) {
      console.error("[command:zerotwo]", safeError(err));
      await click.editReply(draw("⚠️ Something broke, so that may not be saved. Try again.")).catch(() => {});
    }
  });
  collector.on("end", (_clicks, reason) => {
    if (reason === "done") return;
    const note = reason === "denied" ? `⚠️ ${DENIED}` : `-# Closed. Run \`${menu.command}\` to change something.`;
    void latest.editReply(draw(note, true)).catch(() => {});
  });
}
