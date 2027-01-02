import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  escapeMarkdown,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import {
  deleteMemories,
  getOwnMemories,
  memoryListText,
  memoryOptionLabel,
  pageMemories,
  stageFor,
  type MemoryItem,
  type OwnMemories,
} from "@zt/core";
import { getDb } from "@zt/db";
import type { SlashCommand } from "./index";

/** Buttons are removed after this long without a click. */
const IDLE_MS = 120_000;
const COLOR = 0xe0457b;

const button = (id: string, label: string, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(`memories:${id}`).setLabel(label).setStyle(style);

function listView(own: OwnMemories, wantedPage: number, note = "") {
  const stage = stageFor(own.affection, own.minor);
  const { items, page, pages } = pageMemories(own.memories, wantedPage);
  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle("What I remember about you")
    .setDescription(memoryListText(items, escapeMarkdown) || "Nothing yet. Talk to me more and maybe I'll keep something~")
    .addFields({ name: "Relationship", value: `${stage.emoji} ${stage.label}` });
  const footer = [items.length && "I only use each one where you told me.", pages > 1 && `Page ${page + 1} of ${pages}`].filter(Boolean).join(" · ");
  if (footer) embed.setFooter({ text: footer });

  const components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  if (items.length) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("memories:pick")
          .setPlaceholder("Pick one to delete")
          .addOptions(items.map((m) => ({ label: memoryOptionLabel(m), value: String(m.id) }))),
      ),
    );
  }
  if (pages > 1) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button("prev", "Previous").setDisabled(page === 0),
        button("next", "Next").setDisabled(page === pages - 1),
      ),
    );
  }
  return { content: note, embeds: [embed], components, allowedMentions: { parse: [] } };
}

function confirmView(memory: MemoryItem) {
  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle("Forget this one?")
    .setDescription(
      `> ${escapeMarkdown(memory.content)}\n\nThis can't be undone. Our recent chat stays, so I might still bring it up or pick it up again. To wipe everything, use \`/forget\`.`,
    );
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button("delete", "Yes, forget it", ButtonStyle.Danger),
    button("cancel", "Keep it"),
  );
  return { content: "", embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

export const memoriesCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("memories")
    .setDescription("See what Zero Two remembers about you, and delete single memories (only you see this)"),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const db = getDb();
    const userId = interaction.user.id; // always the caller; there is no option to pick someone else

    let own = await getOwnMemories(db, userId);
    let page = 0;
    let picked: MemoryItem | undefined;
    // Each click brings a fresh 15-minute token, so later edits go through the latest one.
    let latest: ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction = interaction;
    const message = await interaction.editReply(listView(own, page));

    while (own.memories.length) {
      const click = await message
        .awaitMessageComponent({ filter: (i) => i.user.id === userId, time: IDLE_MS })
        .catch(() => null); // idle, or the message was dismissed
      if (!click) {
        await latest.editReply({ components: [] }).catch(() => {});
        return;
      }
      if (!click.isButton() && !click.isStringSelectMenu()) continue;
      await click.deferUpdate();
      latest = click;

      let note = "";
      if (click.isStringSelectMenu()) {
        picked = own.memories.find((m) => String(m.id) === click.values[0]);
        if (picked) {
          await click.editReply(confirmView(picked));
          continue;
        }
      } else if (click.customId === "memories:delete" && picked) {
        const deleted = await deleteMemories(db, userId, [picked.id]);
        note = deleted ? "Gone. I won't keep that one anymore." : "That one was already gone.";
        own = await getOwnMemories(db, userId);
      } else if (click.customId === "memories:prev") page--;
      else if (click.customId === "memories:next") page++;

      picked = undefined;
      page = pageMemories(own.memories, page).page;
      await click.editReply(listView(own, page, note));
    }
  },
};
