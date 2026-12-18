CREATE TABLE "bot_lease" (
	"key" text PRIMARY KEY NOT NULL,
	"holder" text NOT NULL,
	"host" text,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
