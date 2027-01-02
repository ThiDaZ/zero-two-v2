import { listEnv, requireEnv } from "@zt/config";
import { isPrimaryBot } from "@zt/core";

const isTimeZone = (tz: string) => {
  try {
    return !!new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    return false;
  }
};
const timeZone = process.env.ADMIN_TIMEZONE?.trim();
const isPrimary = isPrimaryBot(process.env);

export const env = {
  token: requireEnv("DISCORD_TOKEN"),
  /**
   * Legacy: before per-server settings, these were the "chat channels" everywhere.
   * Now only used once, to seed the settings of a server the first time it syncs.
   * Manage reply settings in the admin (Servers page) instead.
   */
  legacyChatChannelIds: new Set(listEnv("BOT_CHANNEL_IDS")),
  /** Production (Render), not a local copy: see core/primary.ts. */
  isPrimary,
  /**
   * Production on Render: the admin can reach her here when there's work, so she doesn't have
   * to keep asking and Neon can sleep. Null (a local bot, another host) = she polls.
   */
  wakeUrl: isPrimary && process.env.PORT && process.env.RENDER_EXTERNAL_URL ? `${process.env.RENDER_EXTERNAL_URL}/wake` : null,
  /** Decides which day it is for birthdays (same setting and default as the admin). */
  timeZone: timeZone && isTimeZone(timeZone) ? timeZone : "Asia/Colombo",
};

/** Reply cooldown in DMs (servers use their own setting). */
export const DM_COOLDOWN_MS = 3000;
