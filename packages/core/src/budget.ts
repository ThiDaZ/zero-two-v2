/**
 * Cost budgets: estimated spend caps in USD (at paid rates; on the free tier the real
 * cost is $0). Over a cap she keeps chatting on free models only (Gemma). Pure:
 * shared by the bot (decision) and the admin (defaults, validation).
 */

export const DEFAULT_HOURLY_BUDGET_USD = 0.1;
export const DEFAULT_DAILY_BUDGET_USD = 1;
export const BUDGET_RANGE = { min: 0, max: 100 } as const;
export const BUDGET_DECIMALS = 2;

export interface BudgetCaps {
  /** Null = no cap. */
  hourly: number | null;
  daily: number | null;
  /** This server's own hourly cap (null = none, or a DM). */
  serverHourly: number | null;
}

export interface Spend {
  hour: number;
  day: number;
  /** This server's spend in the last hour; null in DMs. */
  serverHour: number | null;
}

export type BudgetReason = "hourly" | "daily" | "server";
export type BudgetDecision = { freeOnly: false } | { freeOnly: true; reason: BudgetReason; cap: number; spent: number };

/** Daily first (the bigger promise), then hourly, then this server's cap. A cap of 0 means "free models only". */
export function decideBudget(spend: Spend, caps: BudgetCaps): BudgetDecision {
  if (caps.daily !== null && spend.day >= caps.daily) return { freeOnly: true, reason: "daily", cap: caps.daily, spent: spend.day };
  if (caps.hourly !== null && spend.hour >= caps.hourly) return { freeOnly: true, reason: "hourly", cap: caps.hourly, spent: spend.hour };
  if (caps.serverHourly !== null && spend.serverHour !== null && spend.serverHour >= caps.serverHourly) {
    return { freeOnly: true, reason: "server", cap: caps.serverHourly, spent: spend.serverHour };
  }
  return { freeOnly: false };
}

export const BUDGET_REASON_LABEL: Record<BudgetReason, string> = {
  daily: "Daily budget reached",
  hourly: "Hourly budget reached",
  server: "This server's hourly budget reached",
};

/** When she's on free models only and those are busy too. */
export const BUDGET_BUSY_NOTICE = "I'm saving my strength right now, and the rest of me is busy. Try again in a little while, Darling.";

/** "$0.00", "$0.0042", "$1.25": small amounts keep enough digits to mean something. */
export function formatUsd(n: number): string {
  if (n === 0) return "$0.00";
  if (Math.abs(n) < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

/** One budget from a form: null/empty = no cap; otherwise 0–100 with at most 2 decimals. */
export function parseBudget(raw: unknown): { ok: true; value: number | null } | { ok: false } {
  if (raw === null || raw === undefined || raw === "") return { ok: true, value: null };
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < BUDGET_RANGE.min || raw > BUDGET_RANGE.max) return { ok: false };
  if (Math.abs(Math.round(raw * 100) - raw * 100) > 1e-6) return { ok: false };
  return { ok: true, value: Math.round(raw * 100) / 100 };
}

export interface GlobalBudget {
  hourly: number | null;
  daily: number | null;
}

export type GlobalBudgetValidation = { ok: true; value: GlobalBudget } | { ok: false; error: string };

export function validateGlobalBudget(raw: unknown): GlobalBudgetValidation {
  const r = (raw ?? {}) as Record<string, unknown>;
  const range = `$${BUDGET_RANGE.min}–$${BUDGET_RANGE.max} with up to ${BUDGET_DECIMALS} decimals, or empty for no cap`;
  const hourly = parseBudget(r.hourly);
  if (!hourly.ok) return { ok: false, error: `Hourly budget: ${range}.` };
  const daily = parseBudget(r.daily);
  if (!daily.ok) return { ok: false, error: `Daily budget: ${range}.` };
  if (hourly.value !== null && daily.value !== null && hourly.value > daily.value) {
    return { ok: false, error: "The hourly budget can't be higher than the daily budget." };
  }
  return { ok: true, value: { hourly: hourly.value, daily: daily.value } };
}
