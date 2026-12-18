import type { Client } from "discord.js";
import { commands } from "./index";

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The commands as Discord expects them. */
export const commandBody = () => commands.map((c) => c.data.toJSON());

/**
 * Register slash commands for every server (global), straight from the code.
 * Runs at startup, so a deploy always updates them: no env vars, no manual step.
 * Discord's bulk overwrite is idempotent: unchanged commands don't count as new.
 *
 * Also removes leftover server-only copies (from the old DISCORD_GUILD_ID setup or
 * `commands:deploy --guild`), which would otherwise show every command twice there.
 */
export async function syncCommands(client: Client<true>): Promise<void> {
  try {
    const set = await client.application.commands.set(commandBody());
    console.log(`[commands] registered ${set.size} globally: ${[...set.values()].map((c) => `/${c.name}`).join(", ")}`);
  } catch (err) {
    console.error("[commands] global registration failed:", msg(err));
    return; // keep any server copies: they're the only working ones then
  }

  // Sequential and best-effort: a server that didn't grant the commands scope just returns 403.
  const cleared: string[] = [];
  for (const guild of client.guilds.cache.values()) {
    try {
      const own = await guild.commands.fetch();
      if (own.size === 0) continue;
      await guild.commands.set([]);
      cleared.push(guild.name);
    } catch {
      /* no access to that server's commands; nothing of ours there */
    }
  }
  if (cleared.length) console.log(`[commands] removed duplicate server-only commands in: ${cleared.join(", ")}`);
}
