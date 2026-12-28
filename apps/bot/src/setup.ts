import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  PermissionFlagsBits,
  SeparatorBuilder,
  StringSelectMenuBuilder,
  type Guild,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import { REPLY_MODE_INFO, patchGuildSettings, type ReplyMode, type ServerAccess, type ServerSettings } from "@zt/core";
import { getDb } from "@zt/db";
import { CHAT_TYPES, COLOR, MENU_MAX, addManagerRole, addToggle, announceMenu, applyClick, channelMenu, runMenu, text, type MenuStart } from "./server-menu";

/** The guided first-time setup: where she talks, announcements, extras, then a summary. */

const STEPS = ["talk", "announce", "extras", "done"] as const;
type Step = (typeof STEPS)[number];

/** "Off" isn't offered: nobody sets her up to switch her off. It's in `/zerotwo settings`. */
const MODES: { value: ReplyMode; label: string; description: string }[] = [
  { value: "mentions_and_channels", label: "Her own channel, and mentions everywhere", description: "Answers everything in the channels you pick, and mentions anywhere else." },
  { value: "channels_only", label: "Only her own channel", description: "Answers everything in the channels you pick, and nowhere else." },
  { value: "mentions", label: "Only when mentioned", description: "Answers when someone mentions her or replies to her, in any channel." },
];

/** Not saved until Next, because a mode that needs a channel is invalid before one is picked. */
interface Draft {
  replyMode: ReplyMode;
  chatChannelIds: string[];
}

/** Permissions she needs to chat in these channels but doesn't have. */
export function missingPermissions(guild: Guild | null, channelIds: string[]): string[] {
  const me = guild?.members.me;
  if (!guild || !me) return [];
  return channelIds.flatMap((id) => {
    const channel = guild.channels.cache.get(id);
    if (!channel) return [];
    const perms = channel.permissionsFor(me);
    const forum = channel.type === ChannelType.GuildForum;
    const missing = [
      [PermissionFlagsBits.ViewChannel, "View Channel"],
      forum ? [PermissionFlagsBits.SendMessagesInThreads, "Send Messages in Threads"] : [PermissionFlagsBits.SendMessages, "Send Messages"],
      [PermissionFlagsBits.ReadMessageHistory, "Read Message History"],
    ].filter(([flag]) => !perms.has(flag as bigint));
    return missing.length ? [`⚠️ In <#${id}> I still need: ${missing.map(([, name]) => name).join(", ")}.`] : [];
  });
}

const button = (id: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`zs:${id}`).setLabel(label).setStyle(style);
const row = (...items: MessageActionRowComponentBuilder[]) => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...items);

export async function runSetup(interaction: MenuStart, guildId: string): Promise<void> {
  const { guild } = interaction;
  await runMenu(interaction, guildId, (first, who) => {
    let step: Step = "talk";
    const offered = MODES.some((m) => m.value === first.settings.replyMode);
    const draft: Draft = {
      replyMode: offered ? first.settings.replyMode : "mentions",
      chatChannelIds: first.settings.chatChannelIds.filter((id) => first.channels.some((c) => c.id === id)),
    };
    return {
      command: "/zerotwo setup",
      view: (s, note, closed) => ({ components: [setupView(step, draft, s, who, guild, note, closed)] }),
      click: async (click, s) => {
        const [prefix, field] = click.customId.split(":");
        if (prefix === "zt") {
          const result = await applyClick(click, guildId, s);
          return { note: result.ok ? "✅ Saved." : `⚠️ Not saved. ${result.error}` };
        }
        if (field === "mode" && click.isStringSelectMenu()) {
          draft.replyMode = MODES.find((m) => m.value === click.values[0])?.value ?? draft.replyMode;
        } else if (field === "channels" && click.isChannelSelectMenu()) {
          const hidden = click.values.find((id) => !s.channels.some((c) => c.id === id));
          if (hidden) return { note: `⚠️ I can't see <#${hidden}>. Give me **View Channel** there first.` };
          draft.chatChannelIds = click.values;
        } else if (field === "back") {
          step = STEPS[Math.max(0, STEPS.indexOf(step) - 1)]!;
        } else if (field === "next") {
          if (step === "talk") {
            const usesChannels = REPLY_MODE_INFO[draft.replyMode].needsChannels;
            const saved = await patchGuildSettings(getDb(), guildId, { replyMode: draft.replyMode, ...(usesChannels ? { chatChannelIds: draft.chatChannelIds } : {}) });
            if (!saved.ok) return { note: `⚠️ ${saved.error}` };
          }
          step = STEPS[STEPS.indexOf(step) + 1] ?? "done";
          return { note: "", done: step === "done" };
        }
        return { note: "" };
      },
    };
  });
}

function setupView(step: Step, draft: Draft, s: ServerSettings, who: ServerAccess, guild: Guild | null, note: string, closed: boolean): ContainerBuilder {
  const box = new ContainerBuilder().setAccentColor(COLOR);
  if (step === "done") return box.addTextDisplayComponents(text(summary(s, guild)));

  const next = button("next", step === "extras" ? "Finish" : "Next", ButtonStyle.Primary).setDisabled(closed);
  if (step === "talk") {
    const usesChannels = REPLY_MODE_INFO[draft.replyMode].needsChannels;
    box
      .addTextDisplayComponents(text("## Let's set me up\n-# Step 1 of 3. Only you can see this.\n**Where should I talk?**"))
      .addActionRowComponents(
        row(new StringSelectMenuBuilder().setCustomId("zs:mode").setDisabled(closed).addOptions(MODES.map((m) => ({ ...m, default: m.value === draft.replyMode })))),
      );
    if (usesChannels) {
      const menu = channelMenu("chatChannelIds", draft.chatChannelIds, s, { max: MENU_MAX, placeholder: "Pick a channel", types: CHAT_TYPES }).setCustomId("zs:channels");
      if (closed) menu.setDisabled(true);
      box.addTextDisplayComponents(text("**Which channels?**\nI answer every message there, so a channel just for me works best.")).addActionRowComponents(row(menu));
      const missing = missingPermissions(guild, draft.chatChannelIds);
      if (missing.length) box.addTextDisplayComponents(text(missing.slice(0, 5).join("\n")));
      if (!draft.chatChannelIds.length) next.setDisabled(true);
    }
  } else if (step === "announce") {
    const menu = announceMenu(s);
    if (closed) menu.setDisabled(true);
    if (!s.announceChannelId) next.setLabel("Skip");
    box
      .addTextDisplayComponents(text("## News from me\n-# Step 2 of 3\n**Where can I post updates and maintenance notes?**\nThey're rare and never ping anyone. No channel means you won't get them."))
      .addActionRowComponents(row(menu));
  } else {
    box.addTextDisplayComponents(text("## Little extras\n-# Step 3 of 3. Saved as you click."));
    addToggle(box, "birthdaysEnabled", s, closed);
    addToggle(box, "reactionsEnabled", s, closed);
    if (who.manageServer) addManagerRole(box, s, guild, closed);
  }
  if (note) box.addTextDisplayComponents(text(note));
  box.addSeparatorComponents(new SeparatorBuilder());
  return box.addActionRowComponents(step === "talk" ? row(next) : row(button("back", "Back").setDisabled(closed), next));
}

function summary(s: ServerSettings, guild: Guild | null): string {
  const { settings } = s;
  const usesChannels = REPLY_MODE_INFO[settings.replyMode].needsChannels;
  const channels = usesChannels ? settings.chatChannelIds : [];
  const shown = channels.slice(0, 5).map((id) => `<#${id}>`).join(", ") + (channels.length > 5 ? ` and ${channels.length - 5} more` : "");
  const where = { off: "nowhere, I'm switched off", mentions: "when someone mentions me", mentions_and_channels: `in ${shown}, and when someone mentions me`, channels_only: `only in ${shown}` };
  const warnings = missingPermissions(guild, channels).slice(0, 5);
  return [
    "## All done~",
    `**I reply:** ${where[settings.replyMode]}`,
    `**News:** ${s.announceChannelId ? `<#${s.announceChannelId}>` : "none"}`,
    `**Birthday wishes:** ${settings.birthdaysEnabled ? "on" : "off"}`,
    `**Emoji reactions:** ${settings.reactionsEnabled ? "on" : "off"}`,
    `**Can change this:** everyone with Manage Server${s.managerRoleId ? `, and <@&${s.managerRoleId}>` : ""}`,
    ...(warnings.length ? ["", ...warnings] : []),
    "",
    "Mention me to say hi. You can change all of this with `/zerotwo settings`.",
  ].join("\n");
}
