-- Backfill server membership from existing chat history so members who already
-- talked to her (before guild_members existed) are recognised in their server.
INSERT INTO "guild_members" ("guild_id", "user_id", "display_name", "last_seen_at")
SELECT m."guild_id", m."user_id", u."display_name", max(m."created_at")
FROM "messages" m
JOIN "users" u ON u."id" = m."user_id"
WHERE m."guild_id" IS NOT NULL
GROUP BY m."guild_id", m."user_id", u."display_name"
ON CONFLICT ("guild_id", "user_id") DO NOTHING;
