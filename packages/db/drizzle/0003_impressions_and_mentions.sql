CREATE TYPE "public"."memory_kind" AS ENUM('fact', 'impression');--> statement-breakpoint
CREATE TABLE "member_mentions" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"about_user_id" text NOT NULL,
	"by_user_id" text NOT NULL,
	"snippet" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"told_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "memories" ADD COLUMN "kind" "memory_kind" DEFAULT 'fact' NOT NULL;--> statement-breakpoint
ALTER TABLE "member_mentions" ADD CONSTRAINT "member_mentions_about_user_id_users_id_fk" FOREIGN KEY ("about_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_mentions" ADD CONSTRAINT "member_mentions_by_user_id_users_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "member_mentions_about_idx" ON "member_mentions" USING btree ("guild_id","about_user_id","told_at");