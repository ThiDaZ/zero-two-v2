CREATE TYPE "public"."announcement_kind" AS ENUM('maintenance', 'update', 'notice');--> statement-breakpoint
CREATE TYPE "public"."announcement_status" AS ENUM('scheduled', 'sending', 'sent', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."delivery_phase" AS ENUM('main', 'back');--> statement-breakpoint
CREATE TYPE "public"."delivery_status" AS ENUM('sent', 'failed');--> statement-breakpoint
CREATE TABLE "announcement_deliveries" (
	"announcement_id" integer NOT NULL,
	"guild_id" text NOT NULL,
	"phase" "delivery_phase" DEFAULT 'main' NOT NULL,
	"status" "delivery_status" NOT NULL,
	"channel_id" text,
	"message_id" text,
	"error" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "announcement_deliveries_announcement_id_guild_id_phase_pk" PRIMARY KEY("announcement_id","guild_id","phase")
);
--> statement-breakpoint
CREATE TABLE "announcements" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" "announcement_kind" NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"version" text,
	"send_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" "announcement_status" DEFAULT 'scheduled' NOT NULL,
	"sent_at" timestamp with time zone,
	"back_online" boolean DEFAULT false NOT NULL,
	"back_message" text,
	"sent_by_commit" text,
	"back_posted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "announce_channel_id" text;--> statement-breakpoint
ALTER TABLE "announcement_deliveries" ADD CONSTRAINT "announcement_deliveries_announcement_id_announcements_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."announcements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcements_due_idx" ON "announcements" USING btree ("status","send_at");