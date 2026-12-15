/**
 * Register slash commands. With DISCORD_GUILD_ID set they appear instantly in
 * that server (dev); without it they are registered globally (can take a while).
 */
import { REST, Routes } from "discord.js";
import { optionalEnv, requireEnv } from "@zt/config";
import { commands } from "./commands/index";

const token = requireEnv("DISCORD_TOKEN");
const clientId = requireEnv("DISCORD_CLIENT_ID");
const guildId = optionalEnv("DISCORD_GUILD_ID");

const rest = new REST().setToken(token);
const body = commands.map((c) => c.data.toJSON());
const route = guildId ? Routes.applicationGuildCommands(clientId, guildId) : Routes.applicationCommands(clientId);

await rest.put(route, { body });
console.log(`Registered ${body.length} commands ${guildId ? `to guild ${guildId}` : "globally"}.`);
