-- Label existing memories with the server they were said in: each was saved together with a message.
-- No message close enough = left as a DM, so it's never shown in a server.
UPDATE "memories" m
SET "guild_id" = (
  SELECT g."guild_id" FROM "messages" g
  WHERE g."user_id" = m."user_id" AND abs(extract(epoch from g."created_at" - m."created_at")) < 10
  ORDER BY abs(extract(epoch from g."created_at" - m."created_at"))
  LIMIT 1
)
WHERE m."guild_id" IS NULL;
