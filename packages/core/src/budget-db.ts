import { aiCalls, botSettings, desc, eq, guilds, messages, sql, users, type Db } from "@zt/db";
import {
  DEFAULT_DAILY_BUDGET_USD,
  DEFAULT_HOURLY_BUDGET_USD,
  decideBudget,
  type BudgetCaps,
  type BudgetDecision,
  type GlobalBudget,
  type Spend,
} from "./budget";
import { DEFAULT_MEMBER_HOURLY_LIMIT, DEFAULT_SERVER_HOURLY_LIMIT, QUOTA_WINDOW_MS, type WindowUsage } from "./quota";
import { serverHourlyUsage } from "./quota-db";
import type { ReplySettings } from "./reply-rules";
import { estimateCost } from "./usage";

const HOUR = QUOTA_WINDOW_MS;
const DAY = 24 * HOUR;

export interface SpendResult {
  usd: number;
  /** Models without a known price were used: the real figure is higher. */
  unpriced: string[];
}

/** Estimated spend since `since` (all servers, or one), from the tokens logged per call. */
export async function spendSince(db: Db, since: Date, guildId?: string): Promise<SpendResult> {
  const rows = await db
    .select({
      model: aiCalls.model,
      input: sql<number>`coalesce(sum(${aiCalls.inputTokens}), 0)::int`,
      output: sql<number>`coalesce(sum(${aiCalls.outputTokens}), 0)::int`,
    })
    .from(aiCalls)
    .where(
      guildId
        ? sql`${aiCalls.createdAt} > ${since.toISOString()}::timestamptz and ${aiCalls.guildId} = ${guildId}`
        : sql`${aiCalls.createdAt} > ${since.toISOString()}::timestamptz`,
    )
    .groupBy(aiCalls.model);
  let usd = 0;
  const unpriced: string[] = [];
  for (const r of rows) {
    const c = estimateCost(r.model, r.input, r.output);
    if (c === null) unpriced.push(r.model);
    else usd += c;
  }
  return { usd, unpriced };
}

/** Spend in the last hour and 24 hours, plus this server's last hour. Rolling windows, like the reply limits. */
export async function currentSpend(db: Db, guildId: string | null, now = new Date()): Promise<Spend> {
  const [hour, day, server] = await Promise.all([
    spendSince(db, new Date(now.getTime() - HOUR)),
    spendSince(db, new Date(now.getTime() - DAY)),
    guildId ? spendSince(db, new Date(now.getTime() - HOUR), guildId) : null,
  ]);
  return { hour: hour.usd, day: day.usd, serverHour: server ? server.usd : null };
}

export async function getGlobalBudget(db: Db): Promise<GlobalBudget> {
  const [row] = await db
    .select({ hourly: botSettings.budgetHourlyUsd, daily: botSettings.budgetDailyUsd })
    .from(botSettings)
    .where(eq(botSettings.id, 1));
  // No settings row yet: the column defaults.
  return row ?? { hourly: DEFAULT_HOURLY_BUDGET_USD, daily: DEFAULT_DAILY_BUDGET_USD };
}

export async function setGlobalBudget(db: Db, b: GlobalBudget): Promise<void> {
  const set = { budgetHourlyUsd: b.hourly, budgetDailyUsd: b.daily, updatedAt: new Date() };
  await db.insert(botSettings).values({ id: 1, ...set }).onConflictDoUpdate({ target: botSettings.id, set });
}

/** Should this reply use free models only? */
export async function budgetDecision(
  db: Db,
  q: { guildId: string | null; serverHourlyBudgetUsd: number | null; now?: Date },
): Promise<BudgetDecision> {
  const [global, spend] = await Promise.all([getGlobalBudget(db), currentSpend(db, q.guildId, q.now)]);
  const caps: BudgetCaps = { hourly: global.hourly, daily: global.daily, serverHourly: q.guildId ? q.serverHourlyBudgetUsd : null };
  return decideBudget(spend, caps);
}

// ── Admin ────────────────────────────────────────────────────────────────────

export interface BudgetStatus {
  caps: GlobalBudget;
  spend: { hour: number; day: number };
  /** What happens to the next reply right now (ignoring per-server caps). */
  decision: BudgetDecision;
  unpriced: string[];
}

export async function getBudgetStatus(db: Db, now = new Date()): Promise<BudgetStatus> {
  const [caps, hour, day] = await Promise.all([
    getGlobalBudget(db),
    spendSince(db, new Date(now.getTime() - HOUR)),
    spendSince(db, new Date(now.getTime() - DAY)),
  ]);
  return {
    caps,
    spend: { hour: hour.usd, day: day.usd },
    decision: decideBudget({ hour: hour.usd, day: day.usd, serverHour: null }, { ...caps, serverHourly: null }),
    unpriced: [...new Set([...hour.unpriced, ...day.unpriced])],
  };
}

export interface ServerLimitDetails {
  replies: WindowUsage & { limit: number; isDefault: boolean };
  memberLimit: { limit: number; isDefault: boolean };
  /** Most active members in the last hour. */
  topMembers: { userId: string; name: string; count: number }[];
  cost: { hour: number; day: number };
  budget: number | null;
}

/** Everything the server page's Limits card shows. */
export async function getServerLimitDetails(
  db: Db,
  guildId: string,
  settings: Pick<ReplySettings, "memberHourlyLimit" | "serverHourlyLimit" | "serverHourlyBudgetUsd">,
  now = new Date(),
): Promise<ServerLimitDetails> {
  const serverLimit = settings.serverHourlyLimit ?? DEFAULT_SERVER_HOURLY_LIMIT;
  const since = new Date(now.getTime() - HOUR).toISOString();
  const [replies, top, hour, day] = await Promise.all([
    serverHourlyUsage(db, guildId, serverLimit, now),
    db
      .select({
        userId: messages.userId,
        name: sql<string>`max(coalesce(${users.displayName}, ${users.username}))`,
        count: sql<number>`count(*)::int`,
      })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.userId))
      .where(sql`${messages.guildId} = ${guildId} and ${messages.role} = 'user' and ${messages.createdAt} > ${since}::timestamptz`)
      .groupBy(messages.userId)
      .orderBy(desc(sql`count(*)`))
      .limit(5),
    spendSince(db, new Date(now.getTime() - HOUR), guildId),
    spendSince(db, new Date(now.getTime() - DAY), guildId),
  ]);
  return {
    replies: { ...replies, limit: serverLimit, isDefault: settings.serverHourlyLimit === null },
    memberLimit: { limit: settings.memberHourlyLimit ?? DEFAULT_MEMBER_HOURLY_LIMIT, isDefault: settings.memberHourlyLimit === null },
    topMembers: top.map((t) => ({ ...t, name: t.name ?? t.userId })),
    cost: { hour: hour.usd, day: day.usd },
    budget: settings.serverHourlyBudgetUsd,
  };
}

export interface ServerSpend {
  /** "dm": DMs (member known, no server). "untagged": calls from before migration 0013. */
  kind: "server" | "dm" | "untagged";
  guildId: string | null;
  guildName: string | null;
  usd: number;
}

/** Spend per server in the last 24 hours (Usage page). */
export async function spendByServer(db: Db, now = new Date()): Promise<ServerSpend[]> {
  const since = new Date(now.getTime() - DAY).toISOString();
  const rows = await db
    .select({
      guildId: aiCalls.guildId,
      guildName: guilds.name,
      dm: sql<boolean>`${aiCalls.guildId} is null and ${aiCalls.userId} is not null`,
      model: aiCalls.model,
      input: sql<number>`sum(${aiCalls.inputTokens})::int`,
      output: sql<number>`sum(${aiCalls.outputTokens})::int`,
    })
    .from(aiCalls)
    .leftJoin(guilds, eq(guilds.id, aiCalls.guildId))
    .where(sql`${aiCalls.createdAt} > ${since}::timestamptz`)
    .groupBy(aiCalls.guildId, guilds.name, sql`${aiCalls.guildId} is null and ${aiCalls.userId} is not null`, aiCalls.model);
  const by = new Map<string, ServerSpend>();
  for (const r of rows) {
    const kind = r.guildId ? "server" : r.dm ? "dm" : "untagged";
    const k = r.guildId ?? kind;
    const e = by.get(k) ?? { kind, guildId: r.guildId, guildName: r.guildName, usd: 0 };
    e.usd += estimateCost(r.model, r.input, r.output) ?? 0;
    by.set(k, e);
  }
  return [...by.values()].sort((a, b) => b.usd - a.usd);
}
