import type { ChatInputCommandInteraction, SlashCommandOptionsOnlyBuilder } from "discord.js";
import { forgetCommand } from "./forget";
import { relationshipCommand } from "./relationship";

export interface SlashCommand {
  data: SlashCommandOptionsOnlyBuilder;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}

export const commands: SlashCommand[] = [relationshipCommand, forgetCommand];
export const commandMap = new Map(commands.map((c) => [c.data.name, c]));
