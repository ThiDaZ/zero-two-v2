/**
 * Discord invite ("Add to server") links. The client ID is public (it's in every
 * invite link), so it's fine to send to the browser.
 */

/**
 * Only what she needs. Changing this changes what server admins are asked to grant.
 * View Channels, Send Messages, Send Messages in Threads, Read Message History, Add Reactions.
 */
export const BOT_PERMISSIONS = {
  AddReactions: 1n << 6n,
  ViewChannel: 1n << 10n,
  SendMessages: 1n << 11n,
  ReadMessageHistory: 1n << 16n,
  SendMessagesInThreads: 1n << 38n,
} as const;

export const BOT_PERMISSION_LABELS = ["View channels", "Send messages", "Send messages in threads", "Read message history", "Add reactions"];

export const permissionBits = (): string => Object.values(BOT_PERMISSIONS).reduce((a, b) => a | b, 0n).toString();

const SNOWFLAKE = /^\d{17,20}$/;

/** Null when the client ID is missing or malformed (the admin then shows a setup hint). */
export function readClientId(env: Record<string, string | undefined> = process.env): string | null {
  const id = env.DISCORD_CLIENT_ID?.trim() ?? "";
  return SNOWFLAKE.test(id) ? id : null;
}

/** `guildId` preselects (and locks) a server, e.g. to add her back after she was removed. */
export function inviteUrl(clientId: string, guildId?: string): string {
  const url = new URL("https://discord.com/oauth2/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("scope", "bot applications.commands");
  url.searchParams.set("permissions", permissionBits());
  url.searchParams.set("integration_type", "0"); // add to a server, not to a user account
  if (guildId && SNOWFLAKE.test(guildId)) {
    url.searchParams.set("guild_id", guildId);
    url.searchParams.set("disable_guild_select", "true");
  }
  return url.toString();
}
