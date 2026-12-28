import {
  and,
  announcementDeliveries,
  announcements,
  botSettings,
  desc,
  eq,
  guilds,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
  type Announcement,
  type Db,
} from "@zt/db";
import type { AnnouncementInput } from "./announcements";

export type DeliveryPhase = "main" | "back";

/** Saved as "scheduled"; the bot posts it once `sendAt` (now if unset) has passed. */
export async function createAnnouncement(db: Db, input: AnnouncementInput, now = new Date()): Promise<number> {
  const [row] = await db
    .insert(announcements)
    .values({
      kind: input.kind,
      title: input.title,
      body: input.body,
      version: input.version,
      sendAt: input.sendAt ?? now,
      backOnline: input.backOnline,
      backMessage: input.backMessage,
    })
    .returning({ id: announcements.id });
  return row!.id;
}

/** Only a draft or a scheduled one that hasn't started sending can be cancelled. */
export async function cancelAnnouncement(db: Db, id: number): Promise<boolean> {
  const rows = await db
    .update(announcements)
    .set({ status: "cancelled" })
    .where(and(eq(announcements.id, id), inArray(announcements.status, ["draft", "scheduled"])))
    .returning({ id: announcements.id });
  return rows.length > 0;
}

/** Approve a draft: the bot posts it on its next check. */
export async function sendDraft(db: Db, id: number, now = new Date()): Promise<boolean> {
  const rows = await db
    .update(announcements)
    .set({ status: "scheduled", sendAt: now })
    .where(and(eq(announcements.id, id), eq(announcements.status, "draft")))
    .returning({ id: announcements.id });
  return rows.length > 0;
}

// ── Release notes (CHANGELOG.md → announcement when a new version starts) ────

export type ReleaseNotesMode = "off" | "draft" | "post";
export const RELEASE_NOTES_MODES: readonly ReleaseNotesMode[] = ["off", "draft", "post"];

export async function getReleaseNotesMode(db: Db): Promise<ReleaseNotesMode> {
  const [row] = await db.select({ mode: botSettings.releaseNotes }).from(botSettings).where(eq(botSettings.id, 1));
  return row?.mode ?? "draft";
}

export async function setReleaseNotesMode(db: Db, mode: ReleaseNotesMode): Promise<void> {
  await db
    .insert(botSettings)
    .values({ id: 1, releaseNotes: mode, updatedAt: new Date() })
    .onConflictDoUpdate({ target: botSettings.id, set: { releaseNotes: mode, updatedAt: new Date() } });
}

export type ReleaseCreateResult =
  | { created: true; id: number; status: "draft" | "scheduled" }
  | { created: false; reason: "off" | "exists" };

/**
 * Create the announcement for a release, once per version: a version that already has
 * any announcement (automatic or posted by hand, even a discarded draft) is skipped.
 * "draft" waits for Send in the admin; "post" goes out on the next check.
 */
export async function createReleaseAnnouncement(
  db: Db,
  input: AnnouncementInput,
  mode: ReleaseNotesMode,
  now = new Date(),
): Promise<ReleaseCreateResult> {
  if (mode === "off") return { created: false, reason: "off" };
  const version = input.version!;
  const [existing] = await db
    .select({ id: announcements.id })
    .from(announcements)
    .where(sql`ltrim(${announcements.version}, 'v') = ${version}`)
    .limit(1);
  if (existing) return { created: false, reason: "exists" };
  const status = mode === "post" ? ("scheduled" as const) : ("draft" as const);
  const rows = await db
    .insert(announcements)
    .values({
      kind: "update",
      source: "release",
      title: input.title,
      body: input.body,
      version,
      sendAt: now,
      status,
    })
    .onConflictDoNothing() // two instances racing at startup: the unique index keeps one
    .returning({ id: announcements.id });
  return rows[0] ? { created: true, id: rows[0].id, status } : { created: false, reason: "exists" };
}

/**
 * Announcements to deliver now: due scheduled ones (atomically moved to "sending"),
 * plus any left in "sending" by a crash. Delivery skips servers that already have a row.
 */
export async function claimDueAnnouncements(db: Db, now = new Date()): Promise<Announcement[]> {
  await db
    .update(announcements)
    .set({ status: "sending" })
    .where(and(eq(announcements.status, "scheduled"), lte(announcements.sendAt, now)));
  return db.select().from(announcements).where(eq(announcements.status, "sending")).orderBy(announcements.sendAt);
}

/** When the next scheduled one is due, or null. */
export async function nextAnnouncementAt(db: Db): Promise<Date | null> {
  const [row] = await db
    .select({ sendAt: announcements.sendAt })
    .from(announcements)
    .where(eq(announcements.status, "scheduled"))
    .orderBy(announcements.sendAt)
    .limit(1);
  return row?.sendAt ?? null;
}

export interface AnnouncementTarget {
  guildId: string;
  guildName: string;
  channelId: string;
}

/** Servers she's in that picked an announcements channel. */
export async function announcementTargets(db: Db): Promise<AnnouncementTarget[]> {
  return db
    .select({ guildId: guilds.id, guildName: guilds.name, channelId: sql<string>`${guilds.announceChannelId}` })
    .from(guilds)
    .where(and(isNotNull(guilds.announceChannelId), isNull(guilds.leftAt)))
    .orderBy(guilds.name);
}

/** Servers that already got this phase (so a resumed run doesn't post twice). */
export async function deliveredGuildIds(db: Db, announcementId: number, phase: DeliveryPhase): Promise<Set<string>> {
  const rows = await db
    .select({ guildId: announcementDeliveries.guildId })
    .from(announcementDeliveries)
    .where(and(eq(announcementDeliveries.announcementId, announcementId), eq(announcementDeliveries.phase, phase)));
  return new Set(rows.map((r) => r.guildId));
}

export async function recordDelivery(
  db: Db,
  d: { announcementId: number; guildId: string; phase: DeliveryPhase; ok: boolean; channelId: string | null; messageId?: string | null; error?: string | null },
): Promise<void> {
  const values = {
    announcementId: d.announcementId,
    guildId: d.guildId,
    phase: d.phase,
    status: d.ok ? ("sent" as const) : ("failed" as const),
    channelId: d.channelId,
    messageId: d.messageId ?? null,
    error: d.error ? d.error.slice(0, 300) : null,
    at: new Date(),
  };
  await db
    .insert(announcementDeliveries)
    .values(values)
    .onConflictDoUpdate({
      target: [announcementDeliveries.announcementId, announcementDeliveries.guildId, announcementDeliveries.phase],
      set: values,
    });
}

export async function finishAnnouncement(db: Db, id: number, commit: string | null, now = new Date()): Promise<void> {
  await db.update(announcements).set({ status: "sent", sentAt: now, sentByCommit: commit }).where(eq(announcements.id, id));
}

/**
 * Maintenance notices whose "back online" follow-up is due: sent before this process
 * started, and (when the host reports a git commit) sent by a *different* version.
 * A plain restart of the same version on Render therefore doesn't count. Older than
 * 7 days: dropped (the update clearly happened long ago).
 */
export async function dueBackOnline(db: Db, opts: { commit: string | null; startedAt: Date; now?: Date }): Promise<Announcement[]> {
  const now = opts.now ?? new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  return db
    .select()
    .from(announcements)
    .where(
      and(
        eq(announcements.status, "sent"),
        eq(announcements.backOnline, true),
        isNull(announcements.backPostedAt),
        lt(announcements.sentAt, opts.startedAt),
        sql`${announcements.sentAt} > ${weekAgo.toISOString()}::timestamptz`,
        opts.commit ? or(isNull(announcements.sentByCommit), sql`${announcements.sentByCommit} <> ${opts.commit}`) : undefined,
      ),
    );
}

export async function markBackPosted(db: Db, id: number, now = new Date()): Promise<void> {
  await db.update(announcements).set({ backPostedAt: now }).where(eq(announcements.id, id));
}

// ── Admin ────────────────────────────────────────────────────────────────────

export interface AnnouncementListRow extends Announcement {
  sent: number;
  failed: number;
  backSent: number;
  backFailed: number;
}

export async function listAnnouncements(db: Db, limit = 50): Promise<AnnouncementListRow[]> {
  const rows = await db.select().from(announcements).orderBy(desc(announcements.createdAt)).limit(limit);
  if (!rows.length) return [];
  const counts = await db
    .select({
      id: announcementDeliveries.announcementId,
      phase: announcementDeliveries.phase,
      status: announcementDeliveries.status,
      n: sql<number>`count(*)::int`,
    })
    .from(announcementDeliveries)
    .where(inArray(announcementDeliveries.announcementId, rows.map((r) => r.id)))
    .groupBy(announcementDeliveries.announcementId, announcementDeliveries.phase, announcementDeliveries.status);
  const n = (id: number, phase: DeliveryPhase, status: "sent" | "failed") =>
    counts.find((c) => c.id === id && c.phase === phase && c.status === status)?.n ?? 0;
  return rows.map((r) => ({
    ...r,
    sent: n(r.id, "main", "sent"),
    failed: n(r.id, "main", "failed"),
    backSent: n(r.id, "back", "sent"),
    backFailed: n(r.id, "back", "failed"),
  }));
}

export interface DeliveryRow {
  guildId: string;
  guildName: string | null;
  phase: DeliveryPhase;
  ok: boolean;
  channelId: string | null;
  messageId: string | null;
  error: string | null;
  at: Date;
}

export async function getDeliveries(db: Db, announcementId: number): Promise<DeliveryRow[]> {
  const rows = await db
    .select({
      guildId: announcementDeliveries.guildId,
      guildName: guilds.name,
      phase: announcementDeliveries.phase,
      status: announcementDeliveries.status,
      channelId: announcementDeliveries.channelId,
      messageId: announcementDeliveries.messageId,
      error: announcementDeliveries.error,
      at: announcementDeliveries.at,
    })
    .from(announcementDeliveries)
    .leftJoin(guilds, eq(guilds.id, announcementDeliveries.guildId))
    .where(eq(announcementDeliveries.announcementId, announcementId))
    .orderBy(announcementDeliveries.phase, guilds.name);
  return rows.map(({ status, ...r }) => ({ ...r, ok: status === "sent" }));
}

/** For the compose form: how many servers it will reach. */
export async function announcementReach(db: Db): Promise<{ withChannel: number; withoutChannel: number }> {
  const [r] = await db
    .select({
      withChannel: sql<number>`count(*) filter (where ${guilds.announceChannelId} is not null)::int`,
      withoutChannel: sql<number>`count(*) filter (where ${guilds.announceChannelId} is null)::int`,
    })
    .from(guilds)
    .where(isNull(guilds.leftAt));
  return { withChannel: r?.withChannel ?? 0, withoutChannel: r?.withoutChannel ?? 0 };
}
