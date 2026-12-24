"use server";

import { revalidatePath } from "next/cache";
import { createLore, deleteLore, getLoreForPrompt, setLoreEnabled, updateLore, validateLoreInput } from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_EXPIRED, hasRole } from "./guard";

export type LoreActionResult = { ok: true; id?: number } | { ok: false; error: string };

const fail = (error: string): LoreActionResult => ({ ok: false, error });
const validId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0;

/** Create (id = null) or update an entry. Input is validated again here, whatever the form did. */
export async function saveLoreAction(id: number | null, raw: unknown): Promise<LoreActionResult> {
  if (!(await hasRole("owner"))) return fail(SESSION_EXPIRED);
  if (id !== null && !validId(id)) return fail("Invalid entry id");
  const v = validateLoreInput(raw);
  if (!v.ok) return fail(v.error);
  const res = id === null ? await createLore(getDb(), v.value) : await updateLore(getDb(), id, v.value);
  if (res.ok) revalidatePath("/lore");
  return res;
}

export async function toggleLoreAction(id: number, enabled: boolean): Promise<LoreActionResult> {
  if (!(await hasRole("owner"))) return fail(SESSION_EXPIRED);
  if (!validId(id)) return fail("Invalid entry id");
  await setLoreEnabled(getDb(), id, enabled === true);
  revalidatePath("/lore");
  return { ok: true };
}

export async function deleteLoreAction(id: number): Promise<LoreActionResult> {
  if (!(await hasRole("owner"))) return fail(SESSION_EXPIRED);
  if (!validId(id)) return fail("Invalid entry id");
  await deleteLore(getDb(), id);
  revalidatePath("/lore");
  return { ok: true };
}

export type LoreTestResult =
  | { ok: true; core: string[]; matched: { title: string; spoiler: boolean }[] }
  | { ok: false; error: string };

/** "Which lore would she get for this message?" Same code path as the bot. */
export async function testLoreAction(message: string): Promise<LoreTestResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  const text = typeof message === "string" ? message.slice(0, 500) : "";
  if (!text.trim()) return { ok: false, error: "Type a message to test." };
  const r = await getLoreForPrompt(getDb(), { message: text }, { fresh: true }); // show current data, not the cache
  return { ok: true, core: r.core.map((c) => c.title), matched: r.matched.map((m) => ({ title: m.title, spoiler: m.spoiler })) };
}
