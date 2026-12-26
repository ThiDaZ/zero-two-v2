import { InteractionContextType, MessageFlags, SlashCommandBuilder } from "discord.js";
import { MONTHS, formatBirthday, getReplySettings, isValidBirthday, removeBirthday, setBirthday, upsertUser } from "@zt/core";
import { getDb } from "@zt/db";
import type { SlashCommand } from "./index";

export const birthdayCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("birthday")
    .setDescription("Tell Zero Two your birthday, for this server only")
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) =>
      s
        .setName("set")
        .setDescription("Save your birthday: day and month, no year")
        .addIntegerOption((o) => o.setName("day").setDescription("Day of the month").setMinValue(1).setMaxValue(31).setRequired(true))
        .addIntegerOption((o) =>
          o
            .setName("month")
            .setDescription("Month")
            .setRequired(true)
            .addChoices(MONTHS.map((name, i) => ({ name, value: i + 1 }))),
        ),
    )
    .addSubcommand((s) => s.setName("remove").setDescription("Make her forget your birthday in this server")),

  async execute(interaction) {
    const { guildId, user } = interaction;
    if (!guildId) {
      await interaction.reply({ content: "Use this in a server, not here~", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const say = (content: string) => interaction.editReply({ content, allowedMentions: { parse: [] } });
    const db = getDb();

    if (interaction.options.getSubcommand() === "remove") {
      const removed = await removeBirthday(db, guildId, user.id);
      await say(removed ? `Fine, ${formatBirthday(removed)} is just another day now. Forgotten.` : "You never told me your birthday here.");
      return;
    }

    const day = interaction.options.getInteger("day", true);
    const month = interaction.options.getInteger("month", true);
    if (!isValidBirthday(month, day)) {
      await say(`${MONTHS[month - 1]} doesn't have a day ${day}. Nice try~`);
      return;
    }
    if (!(await getReplySettings(db, guildId)).birthdaysEnabled) {
      await say("Birthdays are switched off in this server, so I didn't save it. Someone with Manage Server can turn them on in `/zerotwo settings`.");
      return;
    }
    await upsertUser(db, { id: user.id, username: user.username, displayName: user.globalName });
    await setBirthday(db, { guildId, userId: user.id, month, day });
    await say(
      `${formatBirthday({ month, day })}, got it. 🍯 I'll wish you a happy birthday **where everyone in this server can see it**, without pinging you. It's only saved for this server.\n-# Changed your mind? \`/birthday remove\``,
    );
  },
};
