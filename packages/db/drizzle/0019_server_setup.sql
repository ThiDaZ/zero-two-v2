ALTER TABLE "guilds" ADD COLUMN "manager_role_id" text;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "welcomed_at" timestamp with time zone;--> statement-breakpoint
-- Servers she's already in don't get a welcome message.
UPDATE "guilds" SET "welcomed_at" = now();
