ALTER TABLE "ai_calls" ADD COLUMN "guild_id" text;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "bot_settings" ADD COLUMN "budget_hourly_usd" double precision DEFAULT 0.1;--> statement-breakpoint
ALTER TABLE "bot_settings" ADD COLUMN "budget_daily_usd" double precision DEFAULT 1;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN "server_hourly_budget_usd" double precision;--> statement-breakpoint
CREATE INDEX "ai_calls_guild_created_idx" ON "ai_calls" USING btree ("guild_id","created_at");