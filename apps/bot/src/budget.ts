import { BUDGET_REASON_LABEL, budgetDecision, formatUsd, priceFor, type BudgetDecision } from "@zt/core";
import { getDb } from "@zt/db";

const CACHE_MS = 15_000;
const cache = new Map<string, { at: number; value: BudgetDecision }>();
let lastState = "normal";

/** Gemma (and any model priced at $0) keeps working when a budget is reached. */
export const isFreeModel = (model: string) => {
  const p = priceFor(model);
  return !!p && p.input === 0 && p.output === 0;
};

/**
 * Is a cost budget reached for this reply? Cached briefly (spend changes slowly and
 * this runs on every reply). If the check fails, she keeps using every model.
 */
export async function budgetFor(guildId: string | null, serverHourlyBudgetUsd: number | null): Promise<BudgetDecision> {
  const key = `${guildId ?? "dm"}:${serverHourlyBudgetUsd ?? "-"}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value: BudgetDecision;
  try {
    value = await budgetDecision(getDb(), { guildId, serverHourlyBudgetUsd });
  } catch (err) {
    console.warn("[budget] check failed, using all models:", err instanceof Error ? err.message : err);
    value = { freeOnly: false };
  }
  cache.set(key, { at: Date.now(), value });
  // Log global state changes once (server caps are noisy and visible in the admin).
  const state = value.freeOnly && value.reason !== "server" ? value.reason : "normal";
  if (state !== lastState) {
    lastState = state;
    console.log(
      value.freeOnly && value.reason !== "server"
        ? `[budget] ${BUDGET_REASON_LABEL[value.reason]} (${formatUsd(value.spent)} of ${formatUsd(value.cap)}): free models only`
        : "[budget] back under budget: all models",
    );
  }
  return value;
}
