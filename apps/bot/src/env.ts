import { listEnv, requireEnv } from "@zt/config";

export const env = {
  token: requireEnv("DISCORD_TOKEN"),
  /** Channels where she answers every message; elsewhere only on @mention or reply. */
  chatChannelIds: new Set(listEnv("BOT_CHANNEL_IDS")),
};

/** Minimum gap between two replies to the same user (protects the free API quota). */
export const USER_COOLDOWN_MS = 3000;
