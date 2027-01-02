/**
 * An error as text for the logs, without what people wrote. Database errors carry the query's
 * values (messages, facts) and Discord errors the message she tried to send.
 */
export function safeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  if ("query" in err && "params" in err) {
    const cause = err.cause instanceof Error ? err.cause.message : "query failed";
    return `Database error: ${cause}`;
  }
  return err.stack ?? `${err.name}: ${err.message}`;
}
