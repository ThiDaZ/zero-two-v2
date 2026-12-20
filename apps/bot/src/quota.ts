import {
  checkQuota,
  effectiveLimits,
  hourlyUsage,
  quotaNotice,
  recordQuotaHit,
  type QuotaScope,
  type ReplySettings,
} from "@zt/core";
import { getDb } from "@zt/db";

/** Who was already told, until when. Single bot instance (lease), so memory is enough; a restart may repeat one notice. */
const notifiedUntil = new Map<string, number>();

const key = (scope: QuotaScope, guildId: string | null, userId: string) =>
  scope === "member" ? `m:${guildId ?? "dm"}:${userId}` : `s:${guildId}`;

function prune(now: number) {
  if (notifiedUntil.size < 1000) return;
  for (const [k, until] of notifiedUntil) if (until <= now) notifiedUntil.delete(k);
}

export type QuotaGate = { action: "reply" } | { action: "notify"; text: string } | { action: "silent" };

/**
 * Hourly limits before any model call. Over a limit: an in-character notice once per
 * window (per member, or per server for the server limit), silence after that.
 * If the check itself fails, she replies anyway (the limits protect quota, they're not security).
 */
export async function quotaGate(q: {
  userId: string;
  guildId: string | null;
  settings: ReplySettings | null;
  messageId: string;
}): Promise<QuotaGate> {
  const db = getDb();
  const limits = effectiveLimits(q.settings, !!q.guildId);
  let decision;
  try {
    decision = checkQuota(await hourlyUsage(db, { userId: q.userId, guildId: q.guildId, limits }), limits);
  } catch (err) {
    console.warn("[quota] check failed, replying anyway:", err instanceof Error ? err.message : err);
    return { action: "reply" };
  }
  if (decision.ok) return { action: "reply" };

  const now = Date.now();
  const k = key(decision.scope, q.guildId, q.userId);
  if ((notifiedUntil.get(k) ?? 0) > now) return { action: "silent" };
  prune(now);
  notifiedUntil.set(k, decision.retryAt.getTime());
  void recordQuotaHit(db, { scope: decision.scope, userId: q.userId, guildId: q.guildId, limit: decision.limit }).catch((err) =>
    console.warn("[quota] could not log hit:", err instanceof Error ? err.message : err),
  );
  console.log(`[quota] ${decision.scope} limit (${decision.limit}/h) hit in ${q.guildId ?? "DMs"} until ${decision.retryAt.toISOString()}`);
  return { action: "notify", text: quotaNotice(decision.scope, decision.retryAt, q.messageId) };
}
