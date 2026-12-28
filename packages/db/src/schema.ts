import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, index, integer, jsonb, pgEnum, pgTable, primaryKey, serial, smallint, text, timestamp, uniqueIndex, vector } from "drizzle-orm/pg-core";

export const messageRole = pgEnum("message_role", ["user", "assistant"]);

/** One row per Discord user who has talked to the bot. Relationship is global per user (MVP). */
export const users = pgTable("users", {
  id: text("id").primaryKey(), // Discord user ID (snowflake)
  username: text("username").notNull(),
  displayName: text("display_name"),
  affection: integer("affection").notNull().default(0), // -100..100
  messageCount: integer("message_count").notNull().default(0),
  lastInteractionAt: timestamp("last_interaction_at", { withTimezone: true }),
  /** When they said they're under 18. Kept until the admin clears it, also through `/forget`. */
  minorAt: timestamp("minor_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => sql`now()`),
});

/** Chat history used for short-term context. */
export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    guildId: text("guild_id"),
    channelId: text("channel_id").notNull(),
    role: messageRole("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("messages_user_created_idx").on(t.userId, t.createdAt),
    // Hourly per-server reply counts (quota guard).
    index("messages_guild_created_idx").on(t.guildId, t.createdAt),
  ],
);

/**
 * What she remembers about a user. Only used in the place it was said.
 * - fact: something they told her about themselves ("Has a cat named Mochi").
 * - impression: her own first-person feeling about them ("Pushy. Tried to scare me.").
 */
export const memoryKind = pgEnum("memory_kind", ["fact", "impression"]);

export const memories = pgTable(
  "memories",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: memoryKind("kind").notNull().default("fact"),
    /** The server it was said in. Null = a DM. */
    guildId: text("guild_id"),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("memories_user_idx").on(t.userId)],
);

/** Audit trail of every affection change (shown in admin). */
export const relationshipEvents = pgTable(
  "relationship_events",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    scoreAfter: integer("score_after").notNull(),
    reason: text("reason"), // "chat" | "admin" | "reset" ...
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rel_events_user_created_idx").on(t.userId, t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Memory = typeof memories.$inferSelect;
export type RelationshipEvent = typeof relationshipEvents.$inferSelect;
export type GuildMember = typeof guildMembers.$inferSelect;

/**
 * Who she has talked to in which server. Used so she can recall other members,
 * but only within the same server (never across servers or in DMs).
 */
export const guildMembers = pgTable(
  "guild_members",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    displayName: text("display_name"), // server nickname / display name at last message
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] }), index("guild_members_guild_idx").on(t.guildId)],
);

/**
 * "Someone asked me about you": logged when a member talks about another member
 * of the same server. She brings it up the next time that member chats (toldAt set then).
 */
export const memberMentions = pgTable(
  "member_mentions",
  {
    id: serial("id").primaryKey(),
    guildId: text("guild_id").notNull(),
    aboutUserId: text("about_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    byUserId: text("by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    snippet: text("snippet").notNull(), // what the asker said (trimmed)
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    toldAt: timestamp("told_at", { withTimezone: true }),
  },
  (t) => [index("member_mentions_about_idx").on(t.guildId, t.aboutUserId, t.toldAt)],
);

export type MemberMention = typeof memberMentions.$inferSelect;

/** Size of the lore vectors; must match the embedder in packages/ai/src/providers/embedder.ts. */
export const LORE_EMBEDDING_DIMENSIONS = 768;

export const loreKind = pgEnum("lore_kind", ["character", "place", "term", "event", "self"]);

/**
 * Darling in the FranXX lore, written from Zero Two's point of view.
 * Picked by keyword triggers first, then by meaning (`embedding`, filled by the bot).
 */
export const loreEntries = pgTable(
  "lore_entries",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    kind: loreKind("kind").notNull().default("term"),
    /** Lowercase trigger words/phrases matched as whole words in the chat. */
    keywords: text("keywords").array().notNull().default(sql`'{}'::text[]`),
    content: text("content").notNull(),
    /** Late-story spoiler: only shared when someone clearly asks. */
    spoiler: boolean("spoiler").notNull().default(false),
    /** Always in the prompt (short core world summary), regardless of keywords. */
    alwaysOn: boolean("always_on").notNull().default(false),
    enabled: boolean("enabled").notNull().default(true),
    /** Tie-breaker when more entries match than fit in the prompt. */
    priority: integer("priority").notNull().default(0),
    embedding: vector("embedding", { dimensions: LORE_EMBEDDING_DIMENSIONS }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => sql`now()`),
  },
  (t) => [uniqueIndex("lore_entries_title_idx").on(sql`lower(${t.title})`)],
);

export type LoreEntry = typeof loreEntries.$inferSelect;
export type NewLoreEntry = typeof loreEntries.$inferInsert;

/**
 * One row per model request (including busy/failed attempts), for the admin's
 * Usage page: replies per day, fallback share, errors and estimated cost.
 * No message text is stored here.
 */
export const aiCalls = pgTable(
  "ai_calls",
  {
    id: serial("id").primaryKey(),
    model: text("model").notNull(),
    ok: boolean("ok").notNull(),
    /** True when a later model in the chain answered (the primary was busy/slow). */
    fallback: boolean("fallback").notNull().default(false),
    inputTokens: integer("input_tokens").notNull().default(0),
    /** Answer tokens plus thinking tokens (both are billed as output). */
    outputTokens: integer("output_tokens").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    /** Short error code for failed calls: "503", "429", "timeout", "empty"… */
    error: text("error"),
    /** Provider's error message (redacted, truncated). Never contains prompt/message text. */
    errorMessage: text("error_message"),
    /** Groups the attempts of one reply, so a failure can show which fallback rescued it. */
    requestId: text("request_id"),
    /** The last failed attempt of a reply: nothing answered, so she couldn't reply. */
    gaveUp: boolean("gave_up").notNull().default(false),
    /** Who the reply was for (cost per server / member). Null in DMs, and for calls before migration 0013. */
    guildId: text("guild_id"),
    userId: text("user_id"),
    /** Images sent with this call (vision; they cost extra input tokens). 0 = text only. */
    images: integer("images").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_calls_created_at_idx").on(t.createdAt),
    index("ai_calls_request_id_idx").on(t.requestId),
    index("ai_calls_guild_created_idx").on(t.guildId, t.createdAt),
  ],
);

export type AiCall = typeof aiCalls.$inferSelect;
export type NewAiCall = typeof aiCalls.$inferInsert;

/**
 * When she replies in a server:
 * - off: never (slash commands still work)
 * - mentions: @mention or a reply to her message, in any channel
 * - mentions_and_channels: every message in chatChannelIds, mentions elsewhere
 * - channels_only: only inside chatChannelIds (every message there)
 */
export const replyMode = pgEnum("reply_mode", ["off", "mentions", "mentions_and_channels", "channels_only"]);

/** A text channel she can see, synced by the bot (so the admin can pick channels by name). */
export interface GuildChannel {
  id: string;
  name: string;
  /** Category name, if any. */
  category: string | null;
  position: number;
}

/** Servers the bot is (or was) in, with per-server reply settings. Kept in sync by the bot. */
export const guilds = pgTable("guilds", {
  id: text("id").primaryKey(), // Discord guild ID
  name: text("name").notNull(),
  /** Icon hash for cdn.discordapp.com/icons/{id}/{hash}.png */
  icon: text("icon"),
  memberCount: integer("member_count"),
  channels: jsonb("channels").$type<GuildChannel[]>().notNull().default(sql`'[]'::jsonb`),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  /** Set when the bot is removed; cleared if it's added back. */
  leftAt: timestamp("left_at", { withTimezone: true }),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  // ── settings ──
  replyMode: replyMode("reply_mode").notNull().default("mentions"),
  chatChannelIds: text("chat_channel_ids").array().notNull().default(sql`'{}'::text[]`),
  ignoredChannelIds: text("ignored_channel_ids").array().notNull().default(sql`'{}'::text[]`),
  /** "zero two" / "02" in a message counts as a mention. */
  respondToName: boolean("respond_to_name").notNull().default(false),
  cooldownSeconds: integer("cooldown_seconds").notNull().default(3),
  /** Replies per member per hour in this server. Null = the default. */
  memberHourlyLimit: integer("member_hourly_limit"),
  /** Replies per hour for the whole server. Null = the default. */
  serverHourlyLimit: integer("server_hourly_limit"),
  /** Estimated USD per hour for this server; over it she only uses free models here. Null = no cap. */
  serverHourlyBudgetUsd: doublePrecision("server_hourly_budget_usd"),
  /** She sometimes adds an emoji reaction to a message she replies to. */
  reactionsEnabled: boolean("reactions_enabled").notNull().default(true),
  /** A warmer hello when someone close to her returns after a long time. */
  welcomeBacksEnabled: boolean("welcome_backs_enabled").notNull().default(true),
  /** `/birthday` and birthday wishes. */
  birthdaysEnabled: boolean("birthdays_enabled").notNull().default(false),
  settingsUpdatedAt: timestamp("settings_updated_at", { withTimezone: true }),
  /** Where announcements (maintenance, updates) are posted. Null = this server gets none. */
  announceChannelId: text("announce_channel_id"),
  /** Members with this role may use `/zerotwo` without Manage Server. Null = nobody extra. */
  managerRoleId: text("manager_role_id"),
  /** When she posted her welcome message. Null = not yet. */
  welcomedAt: timestamp("welcomed_at", { withTimezone: true }),
});

export type Guild = typeof guilds.$inferSelect;
export type NewGuild = typeof guilds.$inferInsert;

/** The editable part of her persona. Rules, safety and the output format stay in code (packages/ai). */
export interface PersonaContent {
  /** WHO YOU ARE */
  identity: string;
  /** HOW YOU TALK */
  voice: string;
  examples: { stage: string; user: string; reply: string }[];
}

/** Every persona that went live from the admin. Never edited, so going back is always possible. */
export const personaVersions = pgTable("persona_versions", {
  id: serial("id").primaryKey(),
  content: jsonb("content").$type<PersonaContent>().notNull(),
  /** What changed, in the owner's words. */
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The one draft being edited (a single row, id = 1). */
export const personaDraft = pgTable(
  "persona_draft",
  {
    id: smallint("id").primaryKey().default(1),
    content: jsonb("content").$type<PersonaContent>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("persona_draft_single_row", sql`${t.id} = 1`)],
);

export const personaJobKind = pgEnum("persona_job_kind", ["check", "chat"]);
export const personaJobStatus = pgEnum("persona_job_status", ["queued", "running", "done", "failed", "cancelled"]);

/** Work the admin asks the bot to do with a persona (the bot has the AI key): a safety check or one test reply. */
export const personaJobs = pgTable(
  "persona_jobs",
  {
    id: serial("id").primaryKey(),
    kind: personaJobKind("kind").notNull(),
    status: personaJobStatus("status").notNull().default("queued"),
    /** The persona to use, copied when asked, so later edits can't slip in. */
    content: jsonb("content").$type<PersonaContent>().notNull(),
    input: jsonb("input"),
    result: jsonb("result"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Touched while the bot works on it; when it goes quiet, the bot stopped. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("persona_jobs_status_idx").on(t.status, t.kind),
    // One check at a time: they share the free AI quota with live chat.
    uniqueIndex("persona_jobs_one_check_idx").on(t.kind).where(sql`${t.kind} = 'check' and ${t.status} in ('queued', 'running')`),
  ],
);

export type PersonaVersion = typeof personaVersions.$inferSelect;
export type PersonaJob = typeof personaJobs.$inferSelect;

/** Global bot settings (a single row, id = 1). */
export const releaseNotesMode = pgEnum("release_notes_mode", ["off", "draft", "post"]);

export const botSettings = pgTable(
  "bot_settings",
  {
    id: smallint("id").primaryKey().default(1),
    dmsEnabled: boolean("dms_enabled").notNull().default(true),
    /** What the bot does with the CHANGELOG entry when a new version starts. */
    releaseNotes: releaseNotesMode("release_notes").notNull().default("draft"),
    /** Estimated spend caps in USD (paid rates). Over a cap she only uses free models. Null = no cap. */
    budgetHourlyUsd: doublePrecision("budget_hourly_usd").default(0.1),
    budgetDailyUsd: doublePrecision("budget_daily_usd").default(1),
    /** The persona she uses. Null = the built-in one in packages/ai. */
    personaVersionId: integer("persona_version_id").references(() => personaVersions.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("bot_settings_single_row", sql`${t.id} = 1`)],
);

export type BotSettings = typeof botSettings.$inferSelect;

/**
 * Who may run the bot right now. Exactly one process per Discord application
 * holds the lease and connects to Discord; others wait. Prevents double replies
 * during Render's zero-downtime deploys (old + new instance overlap ~60s) and if
 * a laptop runs the same token as production.
 */
export const botLease = pgTable("bot_lease", {
  /** Discord application (client) ID: a dev bot with its own app never waits on production. */
  key: text("key").primaryKey(),
  /** Random per-process id. */
  holder: text("holder").notNull(),
  /** Where the holder runs (e.g. "render" / hostname), for the logs. */
  host: text("host"),
  acquiredAt: timestamp("acquired_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** Where the admin tells this bot there's work, so it doesn't have to keep asking the database. Null = it polls. */
  wakeUrl: text("wake_url"),
  /** Random per process; only good for that one request. */
  wakeToken: text("wake_token"),
});

export const announcementKind = pgEnum("announcement_kind", ["maintenance", "update", "notice"]);
export const announcementStatus = pgEnum("announcement_status", ["draft", "scheduled", "sending", "sent", "cancelled"]);
export const announcementSource = pgEnum("announcement_source", ["manual", "release"]);
export const deliveryPhase = pgEnum("delivery_phase", ["main", "back"]);
export const deliveryStatus = pgEnum("delivery_status", ["sent", "failed"]);

/** Messages the admin sends to every server that picked an announcements channel. The bot delivers them. */
export const announcements = pgTable(
  "announcements",
  {
    id: serial("id").primaryKey(),
    kind: announcementKind("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** For updates, e.g. "2.3.0". */
    version: text("version"),
    /** When to post. Now, or later for scheduled ones. */
    sendAt: timestamp("send_at", { withTimezone: true }).notNull().defaultNow(),
    status: announcementStatus("status").notNull().default("scheduled"),
    /** "release" = created by the bot from CHANGELOG.md when a new version started. */
    source: announcementSource("source").notNull().default("manual"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** Maintenance only: post `backMessage` once a new version of the bot is running. */
    backOnline: boolean("back_online").notNull().default(false),
    backMessage: text("back_message"),
    /** Git commit of the bot that posted the notice; "back online" waits for a different one. */
    sentByCommit: text("sent_by_commit"),
    backPostedAt: timestamp("back_posted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("announcements_due_idx").on(t.status, t.sendAt),
    // A version gets at most one automatic release announcement, however often the bot restarts.
    uniqueIndex("announcements_release_version_idx").on(t.version).where(sql`${t.source} = 'release'`),
  ],
);

export type Announcement = typeof announcements.$inferSelect;

/** One row per server per message (the notice, and its "back online" follow-up). */
export const announcementDeliveries = pgTable(
  "announcement_deliveries",
  {
    announcementId: integer("announcement_id")
      .notNull()
      .references(() => announcements.id, { onDelete: "cascade" }),
    guildId: text("guild_id").notNull(),
    phase: deliveryPhase("phase").notNull().default("main"),
    status: deliveryStatus("status").notNull(),
    channelId: text("channel_id"),
    messageId: text("message_id"),
    error: text("error"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.announcementId, t.guildId, t.phase] })],
);

export const quotaScope = pgEnum("quota_scope", ["member", "server"]);

/** One row each time someone hits an hourly limit (she tells them once per window). Shown on the Usage page. */
export const quotaHits = pgTable(
  "quota_hits",
  {
    id: serial("id").primaryKey(),
    scope: quotaScope("scope").notNull(),
    userId: text("user_id").notNull(),
    /** Null in DMs. */
    guildId: text("guild_id"),
    limit: integer("limit").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("quota_hits_at_idx").on(t.at)],
);

/** Admin login tries per IP in the current window. In the database because every serverless instance has its own memory. */
export const loginAttempts = pgTable("login_attempts", {
  /** Client IP. */
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull(),
  /** End of the window; the row is stale afterwards and gets deleted. */
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

/** "owner" does everything. Later roles (e.g. a server manager) get added here. */
export const adminRole = pgEnum("admin_role", ["owner"]);

/** People who signed in to the admin with Discord. Accounts without access are never stored. */
export const adminUsers = pgTable("admin_users", {
  id: serial("id").primaryKey(),
  discordId: text("discord_id").notNull().unique(),
  name: text("name").notNull(),
  role: adminRole("role").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }).notNull().defaultNow(),
  /** Set = can't sign in, and open sessions stop working. */
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
});

export type AdminUser = typeof adminUsers.$inferSelect;

export const adminLoginMethod = pgEnum("admin_login_method", ["discord", "password"]);

/** One row per signed-in browser. Logging out deletes the row. */
export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: serial("id").primaryKey(),
    /** SHA-256 of the cookie's token, so a leaked table can't be used to sign in. */
    tokenHash: text("token_hash").notNull().unique(),
    method: adminLoginMethod("method").notNull(),
    /** Null for password sessions: that login is always the owner. */
    adminUserId: integer("admin_user_id").references(() => adminUsers.id, { onDelete: "cascade" }),
    /** Password sessions: fingerprint of the login used, so changing the password ends them. */
    credentialVersion: text("credential_version"),
    /** e.g. "Firefox on Linux". */
    device: text("device").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check(
      "admin_sessions_method_check",
      sql`(${t.method} = 'discord' and ${t.adminUserId} is not null) or (${t.method} = 'password' and ${t.adminUserId} is null and ${t.credentialVersion} is not null)`,
    ),
  ],
);

/** Birthdays shared with `/birthday`, for one server only. Never a year, so no ages. */
export const birthdays = pgTable(
  "birthdays",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    month: smallint("month").notNull(),
    day: smallint("day").notNull(),
    /** The last year she wished them a happy birthday here, so it happens once. */
    wishedYear: integer("wished_year"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    index("birthdays_date_idx").on(t.month, t.day),
    check("birthdays_date_check", sql`${t.month} between 1 and 12 and ${t.day} between 1 and 31`),
  ],
);
