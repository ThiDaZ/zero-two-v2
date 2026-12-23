/**
 * Is this the bot members see (production), or a local copy?
 *
 * A local dev bot has its own token but often shares production's database. Only the
 * primary bot may do work that counts once for everyone: release notes, sending
 * announcements, and marking servers as left.
 *
 * Render sets RENDER_SERVICE_NAME, so production needs no config. BOT_PRIMARY
 * (true/false) overrides it, e.g. for another host or a local database of your own.
 */
export function isPrimaryBot(env: Record<string, string | undefined>): boolean {
  const override = env.BOT_PRIMARY?.trim().toLowerCase();
  if (override === "true") return true;
  if (override === "false") return false;
  return !!env.RENDER_SERVICE_NAME;
}
