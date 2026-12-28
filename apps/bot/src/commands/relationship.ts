import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { affectionBar, getOwnMemories, stageFor } from "@zt/core";
import { getDb } from "@zt/db";
import type { SlashCommand } from "./index";

export const relationshipCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("relationship").setDescription("See how Zero Two feels about you"),

  async execute(interaction) {
    await interaction.deferReply(); // the database may need a moment to wake up
    const me = interaction.user; // always the caller; other people's scores are theirs to show
    const own = await getOwnMemories(getDb(), me.id);
    const stage = stageFor(own.affection, own.minor);

    const embed = new EmbedBuilder()
      .setColor(0xe0457b)
      .setAuthor({ name: me.globalName ?? me.username, iconURL: me.displayAvatarURL() })
      .setTitle(`${stage.emoji} ${stage.label}`)
      .setDescription(`${affectionBar(own.affection)} **${own.affection}** / 100`)
      .addFields(
        { name: "Messages", value: String(own.messageCount), inline: true },
        { name: "Things she remembers", value: String(own.memories.filter((m) => m.kind === "fact").length), inline: true },
      );

    await interaction.editReply({ embeds: [embed] });
  },
};
