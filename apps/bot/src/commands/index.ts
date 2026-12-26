import type { ChatInputCommandInteraction, SlashCommandOptionsOnlyBuilder, SlashCommandSubcommandsOnlyBuilder } from "discord.js";
import { birthdayCommand } from "./birthday";
import { forgetCommand } from "./forget";
import { memoriesCommand } from "./memories";
import { relationshipCommand } from "./relationship";
import { zerotwoCommand } from "./zerotwo";

export interface SlashCommand {
  data: SlashCommandOptionsOnlyBuilder | SlashCommandSubcommandsOnlyBuilder;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}

export const commands: SlashCommand[] = [relationshipCommand, memoriesCommand, birthdayCommand, zerotwoCommand, forgetCommand];
export const commandMap = new Map(commands.map((c) => [c.data.name, c]));
