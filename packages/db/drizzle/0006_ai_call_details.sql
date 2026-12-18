ALTER TABLE "ai_calls" ADD COLUMN "error_message" text;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD COLUMN "request_id" text;--> statement-breakpoint
CREATE INDEX "ai_calls_request_id_idx" ON "ai_calls" USING btree ("request_id");