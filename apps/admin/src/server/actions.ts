"use server";

import { revalidatePath } from "next/cache";
import { AFFECTION_MAX, AFFECTION_MIN, deleteMemories, forgetUser, setAffection, setMinor } from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_EXPIRED, hasRole } from "./guard";

export type ActionResult = { ok: true } | { ok: false, error: string };

const SNOWFLAKE = /^\d{5,25}$/;

function fail(error: string): ActionResult {
  return { ok: false, error };
}

function refresh(userId: string) {
  revalidatePath("/users");
  revalidatePath(`/users/${userId}`);
}

export async function setAffectionAction(userId: string, score: number): Promise<ActionResult> {
  if (!(await hasRole("owner"))) return fail(SESSION_EXPIRED);
  if (!SNOWFLAKE.test(userId)) return fail("Invalid user id");
  if (!Number.isInteger(score) || score < AFFECTION_MIN || score > AFFECTION_MAX) {
    return fail(`Score must be a whole number from ${AFFECTION_MIN} to ${AFFECTION_MAX}`);
  }
  await setAffection(getDb(), userId, score, "admin");
  refresh(userId);
  return { ok: true };
}

export async function forgetUserAction(userId: string, resetAffection: boolean): Promise<ActionResult> {
  if (!(await hasRole("owner"))) return fail(SESSION_EXPIRED);
  if (!SNOWFLAKE.test(userId)) return fail("Invalid user id");
  await forgetUser(getDb(), userId, { resetAffection: resetAffection === true });
  refresh(userId);
  return { ok: true };
}

export async function setMinorAction(userId: string, minor: boolean): Promise<ActionResult> {
  if (!(await hasRole("owner"))) return fail(SESSION_EXPIRED);
  if (!SNOWFLAKE.test(userId)) return fail("Invalid user id");
  await setMinor(getDb(), userId, minor === true);
  refresh(userId);
  return { ok: true };
}

export async function deleteFactAction(userId: string, factId: number): Promise<ActionResult> {
  if (!(await hasRole("owner"))) return fail(SESSION_EXPIRED);
  if (!SNOWFLAKE.test(userId)) return fail("Invalid user id");
  if (!Number.isInteger(factId) || factId <= 0) return fail("Invalid fact id");
  await deleteMemories(getDb(), userId, [factId]);
  refresh(userId);
  return { ok: true };
}
