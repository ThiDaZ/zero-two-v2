"use server";

import { revalidatePath } from "next/cache";
import { createLoreEmbedderFromEnv } from "@zt/ai";
import { createLore, deleteLore, getLoreForPrompt, setLoreEnabled, updateLore, validateLoreInput } from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_EXPIRED, hasRole } from "./guard";
import { wakeBot } from "./wakeBot";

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
  if (res.ok) {
    wakeBot();
    revalidatePath("/lore");
  }
  return res;
}

export async function toggleLoreAction(id: number, enabled: boolean): Promise<LoreActionResult> {
  if (!(await hasRole("owner"))) return fail(SESSION_EXPIRED);
  if (!validId(id)) return fail("Invalid entry id");
  await setLoreEnabled(getDb(), id, enabled === true);
  wakeBot();
  revalidatePath("/lore");
  return { ok: true };
}

export async function deleteLoreAction(id: number): Promise<LoreActionResult> {
  if (!(await hasRole("owner"))) return fail(SESSION_EXPIRED);
  if (!validId(id)) return fail("Invalid entry id");
  await deleteLore(getDb(), id);
  wakeBot();
  revalidatePath("/lore");
  return { ok: true };
}

export type LoreTestResult =
  | { ok: true; core: string[]; matched: { title: string; spoiler: boolean; byMeaning: boolean }[]; meaning: "on" | "no-key" | "failed" }
  | { ok: false; error: string };

// One per process, so its pause after a rate limit is remembered.
let embedder: ReturnType<typeof createLoreEmbedderFromEnv> | undefined;

/** "Which lore would she get for this message?" Same code path as the bot. */
export async function testLoreAction(message: string): Promise<LoreTestResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  const text = typeof message === "string" ? message.slice(0, 500) : "";
  if (!text.trim()) return { ok: false, error: "Type a message to test." };
  embedder ??= createLoreEmbedderFromEnv();
  const search = embedder;
  let failed = false;
  const r = await getLoreForPrompt(
    getDb(),
    { message: text },
    {
      fresh: true, // show current data, not the cache
      embedder: search && {
        document: search.document,
        query: async (q) => {
          const vector = await search.query(q);
          failed = !vector;
          return vector;
        },
      },
    },
  );
  return {
    ok: true,
    core: r.core.map((c) => c.title),
    matched: r.matched.map((m) => ({ title: m.title, spoiler: m.spoiler, byMeaning: m.via === "meaning" })),
    meaning: !search ? "no-key" : failed ? "failed" : "on",
  };
}
