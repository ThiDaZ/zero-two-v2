CREATE TYPE "public"."announcement_source" AS ENUM('manual', 'release');--> statement-breakpoint
CREATE TYPE "public"."release_notes_mode" AS ENUM('off', 'draft', 'post');--> statement-breakpoint
ALTER TYPE "public"."announcement_status" ADD VALUE 'draft' BEFORE 'scheduled';--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "source" "announcement_source" DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "bot_settings" ADD COLUMN "release_notes" "release_notes_mode" DEFAULT 'draft' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "announcements_release_version_idx" ON "announcements" USING btree ("version") WHERE "announcements"."source" = 'release';