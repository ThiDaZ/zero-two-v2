import { listEnv, requireEnv } from "@zt/config";

export const env = {
  token: requireEnv("DISCORD_TOKEN"),
  /**
   * Legacy: before per-server settings, these were the "chat channels" everywhere.
   * Now only used once, to seed the settings of a server the first time it syncs.
   * Manage reply settings in the admin (Servers page) instead.
   */
  legacyChatChannelIds: new Set(listEnv("BOT_CHANNEL_IDS")),
};

/** Reply cooldown in DMs (servers use their own setting). */
export const DM_COOLDOWN_MS = 3000;
