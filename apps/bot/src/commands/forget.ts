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
      content: `This will permanently delete ${what}, in every server and in DMs. If you ever said you're under 18, she keeps only that, to stay safe with you. Continue?`,
      components: [row],
      flags: MessageFlags.Ephemeral,
      withResponse: true,
    });

    const click = await prompt
      .resource!.message!.awaitMessageComponent({
        componentType: ComponentType.Button,
        filter: (i) => i.user.id === interaction.user.id,
        time: 30_000,
      })
      .catch(() => null);
    if (!click) {
      await interaction.editReply({ content: "Timed out, nothing was deleted.", components: [] });
      return;
    }
    await click.deferUpdate();

    if (click.customId !== "forget:confirm") {
      await click.editReply({ content: "Cancelled. She still remembers you~", components: [] });
      return;
    }

    try {
      const db = getDb();
      await upsertUser(db, { id: interaction.user.id, username: interaction.user.username, displayName: interaction.user.globalName });
      await forgetUser(db, interaction.user.id, { resetAffection });
    } catch (err) {
      console.error("[command:forget]", err instanceof Error ? err.name : "failed");
      await click.editReply({ content: "Something broke, so I may still remember you. Try again in a bit.", components: [] });
      return;
    }
    await click.editReply({ content: "Done. ...Who are you again? 😏", components: [] });
  },
};
