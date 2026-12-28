import { and, asc, botSettings, desc, eq, guildMembers, guilds, inArray, isNull, messages, notInArray, sql, users, type Db, type GuildChannel } from "@zt/db";
import { DEFAULT_REPLY_SETTINGS, SERVER_ADMIN_FIELDS, validateGuildSettings, type ReplySettings, type ServerAdminPatch } from "./reply-rules";
import { managerRoleError } from "./server-setup";

// ── Sync from the bot ────────────────────────────────────────────────────────

export interface GuildInfo {
  id: string;
  name: string;
  icon: string | null;
  memberCount: number | null;
  channels: GuildChannel[];
  /** When the bot joined (from Discord). */
  joinedAt?: Date | null;
}

/**
 * Upsert a server the bot is in. Settings are only set when the row is new:
 * `legacyChatChannelIds` (the old BOT_CHANNEL_IDS env) seeds "Mentions + chat
 * channels" for the server those channels belong to; otherwise the default applies.
 */
export async function syncGuild(db: Db, info: GuildInfo, opts: { legacyChatChannelIds?: string[] } = {}): Promise<void> {
  const known = new Set(info.channels.map((c) => c.id));
  const legacy = (opts.legacyChatChannelIds ?? []).filter((id) => known.has(id));
  const now = new Date();
  await db
    .insert(guilds)
    .values({
      id: info.id,
      name: info.name,
      icon: info.icon,
      memberCount: info.memberCount,
      channels: info.channels,
      syncedAt: now,
      ...(info.joinedAt ? { joinedAt: info.joinedAt } : {}),
      ...(legacy.length ? { replyMode: "mentions_and_channels" as const, chatChannelIds: legacy } : {}),
    })
    .onConflictDoUpdate({
      target: guilds.id,
      set: {
        name: info.name,
        icon: info.icon,
        memberCount: info.memberCount,
        channels: info.channels,
        syncedAt: now,
        leftAt: null,
        ...(info.joinedAt ? { joinedAt: info.joinedAt } : {}), // a rejoin gets the new date
      },
    });
  clearGuildCache(info.id);
}

export async function markGuildLeft(db: Db, guildId: string): Promise<void> {
  await db.update(guilds).set({ leftAt: new Date() }).where(and(eq(guilds.id, guildId), isNull(guilds.leftAt)));
  clearGuildCache(guildId);
}

/** At startup: servers in the DB the bot is no longer in (removed while offline). */
export async function markMissingGuildsLeft(db: Db, activeIds: string[]): Promise<number> {
  const rows = await db
    .update(guilds)
    .set({ leftAt: new Date() })
    .where(activeIds.length ? and(isNull(guilds.leftAt), notInArray(guilds.id, activeIds)) : isNull(guilds.leftAt))
    .returning({ id: guilds.id });
  return rows.length;
}

// ── Settings for the bot (cached) ────────────────────────────────────────────

const settingsColumns = {
  replyMode: guilds.replyMode,
  chatChannelIds: guilds.chatChannelIds,
  ignoredChannelIds: guilds.ignoredChannelIds,
  respondToName: guilds.respondToName,
  cooldownSeconds: guilds.cooldownSeconds,
  memberHourlyLimit: guilds.memberHourlyLimit,
  serverHourlyLimit: guilds.serverHourlyLimit,
  serverHourlyBudgetUsd: guilds.serverHourlyBudgetUsd,
  reactionsEnabled: guilds.reactionsEnabled,
  welcomeBacksEnabled: guilds.welcomeBacksEnabled,
  birthdaysEnabled: guilds.birthdaysEnabled,
};

const CACHE_MS = 30_000;
const guildCache = new Map<string, { at: number; value: ReplySettings }>();
let botCache: { at: number; dmsEnabled: boolean } | null = null;

/** Reply settings for a server; defaults if it isn't synced yet. `maxAgeMs`: how old a cached copy may be. */
export async function getReplySettings(db: Db, guildId: string, now = Date.now(), maxAgeMs = CACHE_MS): Promise<ReplySettings> {
  const hit = guildCache.get(guildId);
  if (hit && now - hit.at < maxAgeMs) return hit.value;
  const [row] = await db
    .select(settingsColumns)
    .from(guilds)
    .where(eq(guilds.id, guildId));
  const value = row ?? DEFAULT_REPLY_SETTINGS;
  guildCache.set(guildId, { at: now, value });
  return value;
}

/** Load every server's settings in one query, so chat she doesn't answer never needs the database. */
export async function warmGuildCache(db: Db, now = Date.now()): Promise<void> {
  const rows = await db.select({ id: guilds.id, settings: settingsColumns }).from(guilds).where(isNull(guilds.leftAt));
  for (const r of rows) guildCache.set(r.id, { at: now, value: r.settings });
}

export function clearGuildCache(guildId?: string): void {
  if (guildId) guildCache.delete(guildId);
  else guildCache.clear();
  botCache = null;
}

export async function getDmsEnabled(db: Db, now = Date.now()): Promise<boolean> {
  if (botCache && now - botCache.at < CACHE_MS) return botCache.dmsEnabled;
  const [row] = await db.select({ dmsEnabled: botSettings.dmsEnabled }).from(botSettings).where(eq(botSettings.id, 1));
  botCache = { at: now, dmsEnabled: row?.dmsEnabled ?? true };
  return botCache.dmsEnabled;
}

export async function setDmsEnabled(db: Db, enabled: boolean): Promise<void> {
  await db
    .insert(botSettings)
    .values({ id: 1, dmsEnabled: enabled, updatedAt: new Date() })
    .onConflictDoUpdate({ target: botSettings.id, set: { dmsEnabled: enabled, updatedAt: new Date() } });
  botCache = null;
}

// ── Admin ────────────────────────────────────────────────────────────────────

export type SettingsWriteResult = { ok: true } | { ok: false; error: string };

/** Validate against the server's synced channels, then save. */
export async function updateGuildSettings(db: Db, guildId: string, raw: unknown): Promise<SettingsWriteResult> {
  const [row] = await db.select({ channels: guilds.channels }).from(guilds).where(eq(guilds.id, guildId));
  if (!row) return { ok: false, error: "That server isn't known yet." };
  const v = validateGuildSettings(raw, row.channels.map((c) => c.id));
  if (!v.ok) return v;
  await db
    .update(guilds)
    .set({ ...v.value, settingsUpdatedAt: new Date() })
    .where(eq(guilds.id, guildId));
  clearGuildCache(guildId);
  return { ok: true };
}

export interface ServerSettings {
  settings: ReplySettings;
  announceChannelId: string | null;
  /** Members with this role may use `/zerotwo` too. */
  managerRoleId: string | null;
  channels: GuildChannel[];
}

/** Fresh from the database (not the bot's cache), for `/zerotwo`. Null = not synced yet. */
export async function getServerSettings(db: Db, guildId: string): Promise<ServerSettings | null> {
  const [row] = await db
    .select({ settings: settingsColumns, announceChannelId: guilds.announceChannelId, managerRoleId: guilds.managerRoleId, channels: guilds.channels })
    .from(guilds)
    .where(eq(guilds.id, guildId));
  return row ?? null;
}

/**
 * Change some settings from inside the server. Only SERVER_ADMIN_FIELDS are used, whatever
 * is passed; the rest keeps its current value, so it can't undo a change made elsewhere.
 */
export async function patchGuildSettings(db: Db, guildId: string, patch: ServerAdminPatch): Promise<SettingsWriteResult> {
  const result = await db.transaction(async (tx): Promise<SettingsWriteResult> => {
    const [row] = await tx.select({ settings: settingsColumns, channels: guilds.channels }).from(guilds).where(eq(guilds.id, guildId)).for("update");
    if (!row) return { ok: false, error: "That server isn't known yet." };
    const known = row.channels.map((c) => c.id);
    // Channels deleted since the last save must not block an unrelated change.
    const next = {
      ...row.settings,
      chatChannelIds: row.settings.chatChannelIds.filter((id) => known.includes(id)),
      ignoredChannelIds: row.settings.ignoredChannelIds.filter((id) => known.includes(id)),
    };
    for (const field of SERVER_ADMIN_FIELDS) if (patch[field] !== undefined) Object.assign(next, { [field]: patch[field] });
    // A channel is in one list only: the newest pick wins, like in the admin.
    if (patch.chatChannelIds) next.ignoredChannelIds = next.ignoredChannelIds.filter((id) => !patch.chatChannelIds!.includes(id));
    else if (patch.ignoredChannelIds) next.chatChannelIds = next.chatChannelIds.filter((id) => !patch.ignoredChannelIds!.includes(id));

    const v = validateGuildSettings(next, known);
    if (!v.ok) return v;
    await tx.update(guilds).set({ ...v.value, settingsUpdatedAt: new Date() }).where(eq(guilds.id, guildId));
    return { ok: true };
  });
  clearGuildCache(guildId);
  return result;
}

/** Pick (or clear, with null) the channel announcements are posted to. Must be one of the server's synced channels. */
export async function setAnnounceChannel(db: Db, guildId: string, channelId: string | null): Promise<SettingsWriteResult> {
  const [row] = await db.select({ channels: guilds.channels }).from(guilds).where(eq(guilds.id, guildId));
  if (!row) return { ok: false, error: "That server isn't known yet." };
  if (channelId !== null && !row.channels.some((c) => c.id === channelId)) {
    return { ok: false, error: "That channel no longer exists. Refresh and pick again." };
  }
  await db.update(guilds).set({ announceChannelId: channelId }).where(eq(guilds.id, guildId));
  return { ok: true };
}

/** Pick (or clear, with null) the role that may use `/zerotwo`. The caller must have checked Manage Server. */
export async function setManagerRole(db: Db, guildId: string, roleId: string | null): Promise<SettingsWriteResult> {
  const error = managerRoleError(guildId, roleId);
  if (error) return { ok: false, error };
  const rows = await db.update(guilds).set({ managerRoleId: roleId }).where(eq(guilds.id, guildId)).returning({ id: guilds.id });
  return rows.length ? { ok: true } : { ok: false, error: "That server isn't known yet." };
}

/** True for one caller per server, ever: that one posts the welcome message. */
export async function claimWelcome(db: Db, guildId: string): Promise<boolean> {
  const rows = await db
    .update(guilds)
    .set({ welcomedAt: new Date() })
    .where(and(eq(guilds.id, guildId), isNull(guilds.welcomedAt)))
    .returning({ id: guilds.id });
  return rows.length > 0;
}

/** It couldn't be posted, so the next start may try again. */
export async function releaseWelcome(db: Db, guildId: string): Promise<void> {
  await db.update(guilds).set({ welcomedAt: null }).where(eq(guilds.id, guildId));
}

export interface GuildListRow {
  id: string;
  name: string;
  icon: string | null;
  memberCount: number | null;
  joinedAt: Date;
  leftAt: Date | null;
  replyMode: ReplySettings["replyMode"];
  chatChannelCount: number;
  /** Members she has talked to here. */
  knownMembers: number;
  messages7d: number;
  lastMessageAt: Date | null;
}

export async function listGuilds(db: Db): Promise<GuildListRow[]> {
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [rows, members, activity] = await Promise.all([
    db
      .select({
        id: guilds.id,
        name: guilds.name,
        icon: guilds.icon,
        memberCount: guilds.memberCount,
        joinedAt: guilds.joinedAt,
        leftAt: guilds.leftAt,
        replyMode: guilds.replyMode,
        chatChannelCount: sql<number>`cardinality(${guilds.chatChannelIds})::int`,
      })
      .from(guilds)
      .orderBy(sql`${guilds.leftAt} is not null`, asc(guilds.name)),
    db.select({ guildId: guildMembers.guildId, n: sql<number>`count(*)::int` }).from(guildMembers).groupBy(guildMembers.guildId),
    db
      .select({
        guildId: messages.guildId,
        n7: sql<number>`count(*) filter (where ${messages.createdAt} >= ${since}::timestamptz)::int`,
        last: sql<Date | null>`max(${messages.createdAt})`,
      })
      .from(messages)
      .where(eq(messages.role, "user"))
      .groupBy(messages.guildId),
  ]);
  const m = new Map(members.map((x) => [x.guildId, x.n]));
  const a = new Map(activity.map((x) => [x.guildId, x]));
  return rows.map((r) => ({
    ...r,
    knownMembers: m.get(r.id) ?? 0,
    messages7d: a.get(r.id)?.n7 ?? 0,
    lastMessageAt: a.get(r.id)?.last ? new Date(a.get(r.id)!.last!) : null,
  }));
}

export interface GuildDetail {
  guild: typeof guilds.$inferSelect;
  members: { id: string; name: string; affection: number; lastSeenAt: Date }[];
  messages7d: number;
  messagesTotal: number;
}

export async function getGuildDetail(db: Db, guildId: string): Promise<GuildDetail | null> {
  const [guild] = await db.select().from(guilds).where(eq(guilds.id, guildId));
  if (!guild) return null;
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [members, [counts]] = await Promise.all([
    db
      .select({
        id: users.id,
        nick: guildMembers.displayName,
        displayName: users.displayName,
        username: users.username,
        affection: users.affection,
        lastSeenAt: guildMembers.lastSeenAt,
      })
      .from(guildMembers)
      .innerJoin(users, eq(users.id, guildMembers.userId))
      .where(eq(guildMembers.guildId, guildId))
      .orderBy(desc(guildMembers.lastSeenAt))
      .limit(200),
    db
      .select({
        n7: sql<number>`count(*) filter (where ${messages.createdAt} >= ${since}::timestamptz)::int`,
        total: sql<number>`count(*)::int`,
      })
      .from(messages)
      .where(and(eq(messages.guildId, guildId), eq(messages.role, "user"))),
  ]);
  return {
    guild,
    members: members.map((u) => ({ id: u.id, name: u.nick ?? u.displayName ?? u.username, affection: u.affection, lastSeenAt: u.lastSeenAt })),
    messages7d: counts?.n7 ?? 0,
    messagesTotal: counts?.total ?? 0,
  };
}

export async function getGuildName(db: Db, guildId: string): Promise<string | null> {
  const [row] = await db.select({ name: guilds.name }).from(guilds).where(eq(guilds.id, guildId));
  return row?.name ?? null;
}

/** For the Members page filter. */
export async function guildMemberIds(db: Db, guildIds: string[]): Promise<Map<string, string[]>> {
  if (!guildIds.length) return new Map();
  const rows = await db
    .select({ guildId: guildMembers.guildId, userId: guildMembers.userId })
    .from(guildMembers)
    .where(inArray(guildMembers.guildId, guildIds));
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.userId, [...(out.get(r.userId) ?? []), r.guildId]);
  return out;
}
