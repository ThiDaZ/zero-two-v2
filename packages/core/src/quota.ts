/**
 * Quota guard: hourly reply limits per member and per server, so one busy server
 * can't use up the shared free-tier model quota. Pure: shared by the bot (decision
 * and wording) and the admin (labels, defaults, validation).
 */

export const DEFAULT_MEMBER_HOURLY_LIMIT = 30;
export const DEFAULT_SERVER_HOURLY_LIMIT = 150;
export const MEMBER_LIMIT_RANGE = { min: 1, max: 300 } as const;
export const SERVER_LIMIT_RANGE = { min: 1, max: 3000 } as const;
export const QUOTA_WINDOW_MS = 60 * 60 * 1000;

export type QuotaScope = "member" | "server";

export interface QuotaLimits {
  member: number;
  /** Null in DMs (no server). */
  server: number | null;
}

/** Server overrides (null = default). DMs only have a member limit. */
export function effectiveLimits(
  overrides: { memberHourlyLimit: number | null; serverHourlyLimit: number | null } | null,
  inServer: boolean,
): QuotaLimits {
  return {
    member: overrides?.memberHourlyLimit ?? DEFAULT_MEMBER_HOURLY_LIMIT,
    server: inServer ? (overrides?.serverHourlyLimit ?? DEFAULT_SERVER_HOURLY_LIMIT) : null,
  };
}

/** Replies in the last hour, and when the oldest one that counts toward the limit expires. */
export interface WindowUsage {
  count: number;
  /** When `count` drops below the limit again. Null if it's already below. */
  freesAt: Date | null;
}

export type QuotaDecision = { ok: true } | { ok: false; scope: QuotaScope; limit: number; retryAt: Date };

/** The member limit is checked first: one chatty member gets their own message, not "the server is busy". */
export function checkQuota(usage: { member: WindowUsage; server: WindowUsage | null }, limits: QuotaLimits, now = new Date()): QuotaDecision {
  const over = (u: WindowUsage, limit: number) => u.count >= limit;
  const retry = (u: WindowUsage) => u.freesAt ?? new Date(now.getTime() + QUOTA_WINDOW_MS);
  if (over(usage.member, limits.member)) return { ok: false, scope: "member", limit: limits.member, retryAt: retry(usage.member) };
  if (usage.server && limits.server !== null && over(usage.server, limits.server)) {
    return { ok: false, scope: "server", limit: limits.server, retryAt: retry(usage.server) };
  }
  return { ok: true };
}

/** "a minute", "12 minutes", "an hour". */
export function waitText(retryAt: Date, now = new Date()): string {
  const min = Math.max(1, Math.ceil((retryAt.getTime() - now.getTime()) / 60_000));
  if (min >= 60) return "an hour";
  return min === 1 ? "a minute" : `${min} minutes`;
}

const MEMBER_LINES = [
  "You've had me all to yourself for a while, Darling. Let me breathe. Come back in {wait}.",
  "Mm, that's enough of me for now. I'll be all yours again in {wait}.",
  "Greedy, aren't you? Give it {wait}, then we can keep going.",
];

const SERVER_LINES = [
  "Too many of you at once... Give me {wait} to catch my breath.",
  "This place is so loud right now. I'm taking a short break, back in {wait}.",
  "Everyone wants a piece of me today. Wait {wait}, okay?",
];

/** Her one-time, in-character notice when a limit is hit. `seed` picks the line (e.g. the message id). */
export function quotaNotice(scope: QuotaScope, retryAt: Date, seed: string, now = new Date()): string {
  const lines = scope === "member" ? MEMBER_LINES : SERVER_LINES;
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return lines[h % lines.length]!.replace("{wait}", waitText(retryAt, now));
}

/** One limit from the admin form: null/empty = default, otherwise a whole number in range. */
export function parseLimit(raw: unknown, range: { min: number; max: number }): { ok: true; value: number | null } | { ok: false } {
  if (raw === null || raw === undefined || raw === "") return { ok: true, value: null };
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < range.min || raw > range.max) return { ok: false };
  return { ok: true, value: raw };
}
