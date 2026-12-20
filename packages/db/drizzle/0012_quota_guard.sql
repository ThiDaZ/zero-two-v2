CREATE TYPE "public"."quota_scope" AS ENUM('member', 'server');--> statement-breakpoint
CREATE TABLE "quota_hits" (
	"id" serial PRIMARY KEY NOT NULL,
	"scope" "quota_scope" NOT NULL,
	"user_id" text NOT NULL,
	"guild_id" text,
	"limit" integer NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "member_hourly_limit" integer;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "server_hourly_limit" integer;--> statement-breakpoint
CREATE INDEX "quota_hits_at_idx" ON "quota_hits" USING btree ("at");--> statement-breakpoint
CREATE INDEX "messages_guild_created_idx" ON "messages" USING btree ("guild_id","created_at");