import { PermissionFlagsBits, type Client } from "discord.js";
import {
  announcementTargets,
  claimDueAnnouncements,
  deliveredGuildIds,
  dueBackOnline,
  finishAnnouncement,
  formatAnnouncement,
  formatBackOnline,
  markBackPosted,
  nextAnnouncementAt,
  recordDelivery,
  type DeliveryPhase,
} from "@zt/core";
import { getDb, type Announcement } from "@zt/db";
import { BACKSTOP_MS, addJob } from "./background";
import { env } from "./env";

const POLL_MS = 15_000;
const RETRY_MS = 5 * 60_000;
/** Pause between servers: well under Discord's rate limits. */
const SEND_GAP_MS = 1200;
/** After startup, before posting "back online": let the gateway and server cache settle. */
const BACK_ONLINE_DELAY_MS = 15_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

export type TargetCheck = { ok: true; send: (content: string) => Promise<string> } | { ok: false; error: string };

/** Can she post in this channel? Resolves the channel and checks her permissions there. */
export async function checkTarget(client: Client<true>, channelId: string): Promise<TargetCheck> {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || channel.isDMBased() || !channel.isTextBased() || !("guild" in channel)) {
    return { ok: false, error: "Channel not found (deleted, or she can't see it)." };
  }
  const perms = channel.permissionsFor(client.user);
  const sendFlag = channel.isThread() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
  const missing = [
    [PermissionFlagsBits.ViewChannel, "View Channel"],
    [sendFlag, channel.isThread() ? "Send Messages in Threads" : "Send Messages"],
  ]
    .filter(([flag]) => !perms?.has(flag as bigint))
    .map(([, name]) => name);
  if (missing.length) return { ok: false, error: `Missing permission in #${channel.name}: ${missing.join(", ")}.` };
  return {
    ok: true,
    // Never pings anyone, whatever the text says.
    send: async (content) => (await channel.send({ content, allowedMentions: { parse: [] } })).id,
  };
}

/** Post one phase of an announcement to every target server that hasn't got it yet. */
async function deliver(client: Client<true>, a: Announcement, phase: DeliveryPhase): Promise<{ sent: number; failed: number }> {
  const db = getDb();
  const [targets, done] = await Promise.all([announcementTargets(db), deliveredGuildIds(db, a.id, phase)]);
  const content = phase === "main" ? formatAnnouncement(a) : formatBackOnline(a.backMessage);
  let sent = 0;
  let failed = 0;
  for (const t of targets) {
    if (done.has(t.guildId)) continue;
    let result: { ok: boolean; messageId?: string; error?: string };
    try {
      const check = await checkTarget(client, t.channelId);
      result = check.ok ? { ok: true, messageId: await check.send(content) } : { ok: false, error: check.error };
    } catch (err) {
      result = { ok: false, error: msg(err) };
    }
    await recordDelivery(db, { announcementId: a.id, guildId: t.guildId, phase, ok: result.ok, channelId: t.channelId, messageId: result.messageId, error: result.error });
    if (result.ok) sent++;
    else {
      failed++;
      console.warn(`[announce] #${a.id} ${phase} → ${t.guildName}: ${result.error}`);
    }
    await sleep(SEND_GAP_MS);
  }
  return { sent, failed };
}

/**
 * Delivers announcements written in the admin (it can't reach Discord itself, so
 * it leaves them in the database). Posts due ones, and once after startup posts
 * "back online" for maintenance notices if a new version is now running.
 */
export function startAnnouncer(client: Client<true>, opts: { startedAt: Date; commit: string | null }): void {
  const db = getDb();
  setTimeout(async () => {
    try {
      for (const a of await dueBackOnline(db, opts)) {
        const r = await deliver(client, a, "back");
        await markBackPosted(db, a.id);
        console.log(`[announce] #${a.id} back online: sent to ${r.sent} server(s)${r.failed ? `, ${r.failed} failed` : ""}`);
      }
    } catch (err) {
      console.error("[announce] back-online failed:", msg(err));
    }
  }, BACK_ONLINE_DELAY_MS).unref();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const go = addJob("announce", async () => {
    clearTimeout(timer);
    let next: number | null = null;
    try {
      for (const a of await claimDueAnnouncements(db)) {
        const r = await deliver(client, a, "main");
        await finishAnnouncement(db, a.id, opts.commit);
        console.log(`[announce] #${a.id} "${a.title}": sent to ${r.sent} server(s)${r.failed ? `, ${r.failed} failed` : ""}`);
      }
      next = (await nextAnnouncementAt(db))?.getTime() ?? null;
    } catch (err) {
      console.error("[announce] delivery failed, will retry:", msg(err));
      next = Date.now() + RETRY_MS;
    }
    // Later than the next regular run: that one sets the timer.
    if (env.wakeUrl && next !== null && next - Date.now() < BACKSTOP_MS) timer = setTimeout(() => void go(), Math.max(1000, next - Date.now()));
  }, POLL_MS);
}
