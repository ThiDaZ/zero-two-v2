import { listEnv, requireEnv } from "@zt/config";
import { isPrimaryBot } from "@zt/core";

export const env = {
  token: requireEnv("DISCORD_TOKEN"),
  /**
   * Legacy: before per-server settings, these were the "chat channels" everywhere.
   * Now only used once, to seed the settings of a server the first time it syncs.
   * Manage reply settings in the admin (Servers page) instead.
   */
  legacyChatChannelIds: new Set(listEnv("BOT_CHANNEL_IDS")),
  /** Production (Render), not a local copy: see core/primary.ts. */
  isPrimary: isPrimaryBot(process.env),
};

/** Reply cooldown in DMs (servers use their own setting). */
export const DM_COOLDOWN_MS = 3000;
