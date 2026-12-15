import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import { forgetUser, upsertUser } from "@zt/core";
import { getDb } from "@zt/db";
import type { SlashCommand } from "./index";

export const forgetCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("forget")
    .setDescription("Make Zero Two forget your chat history and what she knows about you")
    .addBooleanOption((o) =>
      o.setName("reset_relationship").setDescription("Also reset affection to 0 (default: keep it)").setRequired(false),
    ),

  async execute(interaction) {
    const resetAffection = interaction.options.getBoolean("reset_relationship") ?? false;
    const what = resetAffection
      ? "your chat history, everything she remembers about you **and your relationship score**"
      : "your chat history and everything she remembers about you (relationship score is kept)";

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("forget:confirm").setLabel("Yes, forget").setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId("forget:cancel").setLabel("Cancel").setStyle(ButtonStyle.Secondary),
    );

    const prompt = await interaction.reply({
      content: `This will permanently delete ${what}. Continue?`,
      components: [row],
      flags: MessageFlags.Ephemeral,
      withResponse: true,
    });

    try {
      const click = await prompt.resource!.message!.awaitMessageComponent({
        componentType: ComponentType.Button,
        filter: (i) => i.user.id === interaction.user.id,
        time: 30_000,
      });

      if (click.customId !== "forget:confirm") {
        await click.update({ content: "Cancelled. She still remembers you~", components: [] });
        return;
      }

      const db = getDb();
      await upsertUser(db, { id: interaction.user.id, username: interaction.user.username, displayName: interaction.user.globalName });
      await forgetUser(db, interaction.user.id, { resetAffection });
      await click.update({ content: "Done. ...Who are you again? 😏", components: [] });
    } catch {
      await interaction.editReply({ content: "Timed out, nothing was deleted.", components: [] });
    }
  },
};
