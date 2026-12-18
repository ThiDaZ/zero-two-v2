/**
 * Manual slash-command tool, mainly for testing. Normally you don't need it:
 * the bot registers its commands for every server each time it starts.
 *
 *   pnpm commands:deploy                      register globally (all servers)
 *   pnpm commands:deploy --guild <id>         register in one server only (instant; for testing)
 *   pnpm commands:deploy --clear-guild <id>   remove that server-only copy again
 *
 * Only DISCORD_TOKEN is needed: the application id comes from the token.
 */
import { parseArgs } from "node:util";
import { REST, Routes } from "discord.js";
import { requireEnv } from "@zt/config";
import { botIdFromToken } from "@zt/core";
import { commandBody } from "./commands/register";

const { values } = parseArgs({
  options: { guild: { type: "string" }, "clear-guild": { type: "string" }, help: { type: "boolean", short: "h" } },
  strict: true,
});

const SNOWFLAKE = /^\d{17,20}$/;
if (values.help) {
  console.log("Usage: pnpm commands:deploy [--guild <serverId> | --clear-guild <serverId>]");
  process.exit(0);
}
for (const [flag, v] of [
  ["--guild", values.guild],
  ["--clear-guild", values["clear-guild"]],
] as const) {
  if (v !== undefined && !SNOWFLAKE.test(v)) {
    console.error(`${flag} needs a server id (right-click the server → Copy Server ID).`);
    process.exit(1);
  }
}
if (values.guild && values["clear-guild"]) {
  console.error("Use either --guild or --clear-guild, not both.");
  process.exit(1);
}

const token = requireEnv("DISCORD_TOKEN");
const appId = botIdFromToken(token);
if (!appId) {
  console.error("DISCORD_TOKEN doesn't look like a bot token.");
  process.exit(1);
}

const rest = new REST().setToken(token);
if (values["clear-guild"]) {
  await rest.put(Routes.applicationGuildCommands(appId, values["clear-guild"]), { body: [] });
  console.log(`Removed the server-only commands from ${values["clear-guild"]}.`);
} else {
  const body = commandBody();
  const route = values.guild ? Routes.applicationGuildCommands(appId, values.guild) : Routes.applicationCommands(appId);
  await rest.put(route, { body });
  console.log(
    values.guild
      ? `Registered ${body.length} commands in server ${values.guild} only. The bot removes this copy on its next start; or run --clear-guild.`
      : `Registered ${body.length} commands globally.`,
  );
}
