CREATE TYPE "public"."reply_mode" AS ENUM('off', 'mentions', 'mentions_and_channels', 'channels_only');--> statement-breakpoint
CREATE TABLE "bot_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"dms_enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bot_settings_single_row" CHECK ("bot_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "guilds" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"icon" text,
	"member_count" integer,
	"channels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reply_mode" "reply_mode" DEFAULT 'mentions' NOT NULL,
	"chat_channel_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"ignored_channel_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"respond_to_name" boolean DEFAULT false NOT NULL,
	"cooldown_seconds" integer DEFAULT 3 NOT NULL,
	"settings_updated_at" timestamp with time zone
);
--> statement-breakpoint
INSERT INTO "bot_settings" ("id") VALUES (1) ON CONFLICT DO NOTHING;