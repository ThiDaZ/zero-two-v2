-- pgvector for the lore embedding column (Step 2: RAG). Supported on Neon.
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."lore_kind" AS ENUM('character', 'place', 'term', 'event', 'self');--> statement-breakpoint
CREATE TABLE "lore_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"kind" "lore_kind" DEFAULT 'term' NOT NULL,
	"keywords" text[] DEFAULT '{}'::text[] NOT NULL,
	"content" text NOT NULL,
	"spoiler" boolean DEFAULT false NOT NULL,
	"always_on" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"embedding" vector(768),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "lore_entries_title_idx" ON "lore_entries" USING btree (lower("title"));