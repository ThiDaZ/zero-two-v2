"use server";

import { revalidatePath } from "next/cache";
import { setGlobalBudget, validateGlobalBudget } from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_EXPIRED, hasRole } from "./guard";

export type BudgetResult = { ok: true } | { ok: false; error: string };

/** Validated again here (same rules as the form). The bot picks it up within ~15 s. */
export async function saveGlobalBudgetAction(raw: unknown): Promise<BudgetResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  const v = validateGlobalBudget(raw);
  if (!v.ok) return v;
  await setGlobalBudget(getDb(), v.value);
  revalidatePath("/usage");
  return { ok: true };
}
