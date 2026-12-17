import { sql } from "drizzle-orm";
import { index, integer, pgEnum, pgTable, primaryKey, serial, text, timestamp } from "drizzle-orm/pg-core";

export const messageRole = pgEnum("message_role", ["user", "assistant"]);

/** One row per Discord user who has talked to the bot. Relationship is global per user (MVP). */
export const users = pgTable("users", {
  id: text("id").primaryKey(), // Discord user ID (snowflake)
  username: text("username").notNull(),
  displayName: text("display_name"),
  affection: integer("affection").notNull().default(0), // -100..100
  messageCount: integer("message_count").notNull().default(0),
  lastInteractionAt: timestamp("last_interaction_at", { withTimezone: true }),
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
  (t) => [index("messages_user_created_idx").on(t.userId, t.createdAt)],
);

/** Long-term facts she remembers about a user ("likes pizza", "calls himself Hiro"). */
export const memories = pgTable(
  "memories",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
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
