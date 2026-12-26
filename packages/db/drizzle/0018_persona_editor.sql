CREATE TYPE "public"."persona_job_kind" AS ENUM('check', 'chat');--> statement-breakpoint
CREATE TYPE "public"."persona_job_status" AS ENUM('queued', 'running', 'done', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "persona_draft" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"content" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "persona_draft_single_row" CHECK ("persona_draft"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "persona_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" "persona_job_kind" NOT NULL,
	"status" "persona_job_status" DEFAULT 'queued' NOT NULL,
	"content" jsonb NOT NULL,
	"input" jsonb,
	"result" jsonb,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "persona_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"content" jsonb NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bot_settings" ADD COLUMN "persona_version_id" integer;--> statement-breakpoint
CREATE INDEX "persona_jobs_status_idx" ON "persona_jobs" USING btree ("status","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "persona_jobs_one_check_idx" ON "persona_jobs" USING btree ("kind") WHERE "persona_jobs"."kind" = 'check' and "persona_jobs"."status" in ('queued', 'running');--> statement-breakpoint
ALTER TABLE "bot_settings" ADD CONSTRAINT "bot_settings_persona_version_id_persona_versions_id_fk" FOREIGN KEY ("persona_version_id") REFERENCES "public"."persona_versions"("id") ON DELETE set null ON UPDATE no action;