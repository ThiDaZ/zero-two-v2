import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { affectionBar, getChatContext, stageFor } from "@zt/core";
import { getDb } from "@zt/db";
import type { SlashCommand } from "./index";

export const relationshipCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("relationship")
    .setDescription("See how Zero Two feels about you (or someone else)")
    .addUserOption((o) => o.setName("user").setDescription("Whose relationship to check").setRequired(false)),

  async execute(interaction) {
    const target = interaction.options.getUser("user") ?? interaction.user;
    if (target.bot) {
      await interaction.reply({ content: "Bots? Boring. 😒" });
      return;
    }

    await interaction.deferReply(); // the database may need a moment to wake up
    const { user, facts } = await getChatContext(getDb(), {
      id: target.id,
      username: target.username,
      displayName: target.globalName,
    });
    const stage = stageFor(user.affection);

    const embed = new EmbedBuilder()
      .setColor(0xe0457b)
      .setAuthor({ name: target.globalName ?? target.username, iconURL: target.displayAvatarURL() })
      .setTitle(`${stage.emoji} ${stage.label}`)
      .setDescription(`${affectionBar(user.affection)} **${user.affection}** / 100`)
      .addFields(
        { name: "Messages", value: String(user.messageCount), inline: true },
        { name: "Things she remembers", value: String(facts.length), inline: true },
      );

    await interaction.editReply({ embeds: [embed] });
  },
};
